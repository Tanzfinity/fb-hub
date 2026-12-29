-- Taventra Hub · Letters and contracts to sign in the app (plan "HR: the 7 pillars", task 2).
--
--  * private.hr_letters: one row a letter. HR writes a draft, reads it as the person will, and sends exactly what was read
--    (its fingerprint). From then on the words never change: a change is a new letter that can replace an unsigned one.
--  * Only the person signs, with their typed name, and only for the text on their screen. On a phone that wasn't signed in
--    during the last 10 minutes the password comes first: the page signs in again on the side and signs with that session.
--  * HR needs hr.view, two-step sign-in and a person in reach (their properties). Nobody writes or sends their own letter.
--  * The notice and My work say only that there is a letter. The HR access log says who did what, never what is in it.
--  * A contract signed on paper stays a file on the profile, as before. Either one counts as "has a contract".
-- Sources: written statement items, gov.uk/employment-contracts-and-conditions (read 29/12/2026, used in the page's form).
-- Whether a typed name is enough, Scotland included, is a question for a solicitor.
-- hr_send_letter also gives the union statement with a contract (private.hr_statement_with_contract, next migration).
-- Previous hr_documents_overview: 20270116200040. action_items_for and action_kind_departments are patched in place.
-- Test: supabase/tests/hr_letters_test.sql.
insert into private.hr_log_actions (action) values ('save_letter'), ('send_letter'), ('view_letter'), ('view_letter_list'), ('take_back_letter'), ('delete_draft_letter'), ('purge_letter')
on conflict do nothing;

create table private.hr_letter_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 2 and 80),
  version integer not null check (version >= 1),
  kind text not null check (kind in ('contract', 'change', 'offer', 'other')),
  content jsonb not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index hr_letter_templates_name_idx on private.hr_letter_templates (organisation_id, lower(name), version);
create index hr_letter_templates_created_by_idx on private.hr_letter_templates (created_by);

create table private.hr_letters (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  kind text not null check (kind in ('contract', 'change', 'offer', 'other')),
  content jsonb not null,
  fingerprint text,                                            -- of what was sent; what a signature stands for
  state text not null default 'draft' check (state in ('draft', 'sent', 'signed', 'refused', 'replaced')),
  replaces_id uuid references private.hr_letters (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  sent_by uuid references public.profiles (id) on delete set null,
  signed_for_by text check (char_length(signed_for_by) between 1 and 200),   -- the name of the sender, for the employer
  sent_at timestamptz,
  opened_at timestamptz,
  signed_name text check (char_length(signed_name) between 2 and 120),
  signed_at timestamptz,
  closed_at timestamptz,                                       -- refused, replaced or taken back
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check ((state = 'draft') = (sent_at is null)),
  check (num_nulls(fingerprint, signed_for_by, sent_at) in (0, 3)),
  check ((state = 'signed') = (signed_at is not null)),
  check (num_nulls(signed_name, signed_at) in (0, 2))
);
create index hr_letters_member_idx on private.hr_letters (membership_id, organisation_id);
create index hr_letters_org_idx on private.hr_letters (organisation_id);
create index hr_letters_replaces_idx on private.hr_letters (replaces_id);
create index hr_letters_created_by_idx on private.hr_letters (created_by);
create index hr_letters_sent_by_idx on private.hr_letters (sent_by);

create table private.hr_letter_notes (
  id bigint generated always as identity primary key,
  letter_id uuid not null references private.hr_letters (id) on delete cascade,
  from_person boolean not null,
  by_name text not null,
  body text not null check (char_length(body) between 2 and 1000),
  created_at timestamptz not null default now()
);
create index hr_letter_notes_letter_idx on private.hr_letter_notes (letter_id);

alter table private.hr_letter_templates enable row level security;
alter table private.hr_letters enable row level security;
alter table private.hr_letter_notes enable row level security;
revoke all on private.hr_letter_templates, private.hr_letters, private.hr_letter_notes from public, anon, authenticated;

-- What was sent stays as it is, whoever writes to the table. The nightly clean-up says so in a setting of its own transaction.
create function private.tg_hr_letter_kept()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.state <> 'draft' and pg_catalog.pg_trigger_depth() = 1 and coalesce(current_setting('taventra.hr_purge', true), '') <> 'on' then
      raise exception 'A letter that was sent is kept.' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if old.state <> 'draft' and (new.id, new.organisation_id, new.membership_id, new.kind, new.content, new.fingerprint, new.sent_at, new.signed_for_by)
       is distinct from (old.id, old.organisation_id, old.membership_id, old.kind, old.content, old.fingerprint, old.sent_at, old.signed_for_by)
     or old.state in ('signed', 'refused', 'replaced') and (new.state, new.signed_name, new.signed_at, new.closed_at)
       is distinct from (old.state, old.signed_name, old.signed_at, old.closed_at)
     or old.state = 'sent' and new.state = 'draft' then
    raise exception 'A letter that was sent does not change. Write a new one.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger hr_letters_kept before update or delete on private.hr_letters for each row execute function private.tg_hr_letter_kept();

-- What a letter may hold, and nothing else.
create function private.hr_letter_clean(p jsonb)
returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  c_check constant text := 'Please check the details and try again.';
  x jsonb; v_items jsonb := '[]'; v_sections jsonb := '[]';
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 200000
     or jsonb_typeof(coalesce(p -> 'items', '[]')) <> 'array' or jsonb_typeof(coalesce(p -> 'sections', '[]')) <> 'array'
     or jsonb_array_length(coalesce(p -> 'items', '[]')) > 40 or jsonb_array_length(coalesce(p -> 'sections', '[]')) > 40 then
    raise exception '%', c_check using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p ->> 'title', ''))) not between 2 and 120 then raise exception 'Give the letter a title (2 to 120 characters).' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p ->> 'employer', ''))) not between 2 and 160 then raise exception 'Give the name of the employer.' using errcode = 'P0001'; end if;
  if char_length(coalesce(p ->> 'employer_address', '')) > 400 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for x in select v from jsonb_array_elements(coalesce(p -> 'items', '[]')) with ordinality a(v, i) order by i loop
    if jsonb_typeof(x) <> 'object' or coalesce(x ->> 'key', '') !~ '^[a-z][a-z_]{1,39}$' or char_length(btrim(coalesce(x ->> 'label', ''))) not between 1 and 120
       or char_length(coalesce(x ->> 'value', '')) > 2000 then raise exception '%', c_check using errcode = 'P0001'; end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('key', x ->> 'key', 'label', btrim(x ->> 'label'), 'value', btrim(coalesce(x ->> 'value', ''))));
  end loop;
  for x in select v from jsonb_array_elements(coalesce(p -> 'sections', '[]')) with ordinality a(v, i) order by i loop
    if jsonb_typeof(x) <> 'object' or char_length(coalesce(x ->> 'heading', '')) > 120 or char_length(coalesce(x ->> 'text', '')) > 6000 then
      raise exception 'A part of a letter can hold up to 6,000 characters.' using errcode = 'P0001';
    end if;
    if btrim(coalesce(x ->> 'heading', '') || coalesce(x ->> 'text', '')) <> '' then
      v_sections := v_sections || jsonb_build_array(jsonb_build_object('heading', btrim(coalesce(x ->> 'heading', '')), 'text', btrim(coalesce(x ->> 'text', ''))));
    end if;
  end loop;
  return jsonb_build_object('title', btrim(p ->> 'title'), 'employer', btrim(p ->> 'employer'), 'employer_address', btrim(coalesce(p ->> 'employer_address', '')),
    'items', v_items, 'sections', v_sections);
end;
$$;

-- The code of a letter: this letter, this person, these words.
create function private.hr_letter_print(l private.hr_letters)
returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(jsonb_build_object('letter', l.id, 'person', l.membership_id, 'kind', l.kind, 'content', l.content)::text, 'sha256'), 'hex');
$$;

-- HR for one person: allowed, two-step, in reach, and never for themselves.
create function private.require_hr_letters(p_membership uuid)
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select m.organisation_id into v_org from public.memberships m where m.id = p_membership;
  if v_org is null or not private.hr_can(v_org, 'hr.view') or not private.can_manage_member(p_membership, 'hr.view') then
    raise exception 'You cannot open letters of this person.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

create function private.signed_in_lately(p_minutes integer)
returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof((select auth.jwt()) -> 'amr') = 'array' then (select auth.jwt()) -> 'amr' else '[]'::jsonb end) a
    where jsonb_typeof(a) = 'object' and a ->> 'method' in ('password', 'totp') and a ->> 'timestamp' ~ '^[0-9]{1,12}(\.[0-9]+)?$'
      and (a ->> 'timestamp')::numeric >= extract(epoch from now()) - p_minutes * 60);
$$;

-- A new draft (p_id null) or a changed one. p_seen: the draft's updated_at on the page.
create function public.hr_save_letter(p_id uuid, p_membership uuid, p_kind text, p_content jsonb, p_seen timestamptz, p_replaces uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  l private.hr_letters;
  v_org uuid := private.require_hr_letters(p_membership);
  v_id uuid;
begin
  if p_membership is not distinct from private.my_membership(v_org) then
    raise exception 'Somebody else has to prepare your own letter.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('contract', 'change', 'offer', 'other') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_replaces is not null and not exists (select 1 from private.hr_letters x where x.id = p_replaces and x.membership_id = p_membership and x.state in ('sent', 'refused')) then
    raise exception 'Only a letter that is waiting can be replaced.' using errcode = 'P0001';
  end if;
  if p_id is null then
    if exists (select 1 from public.memberships m where m.id = p_membership and m.deleted_at is not null) then
      raise exception 'You cannot open letters of this person.' using errcode = '42501';
    end if;
    insert into private.hr_letters (organisation_id, membership_id, kind, content, replaces_id, created_by)
    values (v_org, p_membership, p_kind, private.hr_letter_clean(p_content), p_replaces, (select auth.uid())) returning id into v_id;
  else
    select * into l from private.hr_letters where id = p_id and membership_id = p_membership for update;
    if l.id is null then raise exception 'You cannot open letters of this person.' using errcode = '42501'; end if;
    if l.state <> 'draft' then raise exception 'This letter was sent already. Write a new one.' using errcode = 'P0001'; end if;
    if l.updated_at is distinct from p_seen then raise exception 'Somebody else changed this letter in the meantime. Load the page again.' using errcode = 'P0001'; end if;
    update private.hr_letters set kind = p_kind, content = private.hr_letter_clean(p_content), updated_at = clock_timestamp() where id = l.id;
    v_id := l.id;
  end if;
  perform private.hr_log(v_org, p_membership, 'save_letter', jsonb_build_object('letter_id', v_id));
  return v_id;
end;
$$;

create function public.hr_delete_draft(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare l private.hr_letters;
begin
  select * into l from private.hr_letters where id = p_id for update;
  perform private.require_hr_letters(l.membership_id);
  if l.state <> 'draft' then raise exception 'A letter that was sent is kept.' using errcode = 'P0001'; end if;
  delete from private.hr_letters where id = l.id;
  perform private.hr_log(l.organisation_id, l.membership_id, 'delete_draft_letter', jsonb_build_object('letter_id', l.id));
end;
$$;

create function private.hr_letter_json(l private.hr_letters, p_hr boolean)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', l.id, 'kind', l.kind, 'state', l.state, 'content', l.content,
    'fingerprint', coalesce(l.fingerprint, private.hr_letter_print(l)), 'person', private.person_name(p.full_name, p.preferred_name),
    'sent_at', l.sent_at, 'signed_for_by', l.signed_for_by, 'signed_name', l.signed_name, 'signed_at', l.signed_at, 'opened_at', l.opened_at, 'closed_at', l.closed_at,
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('from_person', n.from_person, 'by_name', n.by_name, 'body', n.body, 'at', n.created_at) order by n.id), '[]'::jsonb)
              from private.hr_letter_notes n where n.letter_id = l.id))
    || case when p_hr then jsonb_build_object('membership_id', l.membership_id, 'updated_at', l.updated_at, 'replaces_id', l.replaces_id,
              'mine', l.membership_id is not distinct from private.my_membership(l.organisation_id)) else '{}'::jsonb end
  from public.memberships m left join public.profiles p on p.id = m.user_id where m.id = l.membership_id;
$$;

create function public.hr_letter(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l private.hr_letters;
begin
  select * into l from private.hr_letters where id = p_id;
  perform private.require_hr_letters(l.membership_id);
  perform private.hr_log(l.organisation_id, l.membership_id, 'view_letter', jsonb_build_object('letter_id', l.id));
  return private.hr_letter_json(l, true);
end;
$$;

-- p_seen_fingerprint: the letter as it was read on the page. Pressing twice sends once.
create function public.hr_send_letter(p_id uuid, p_seen_fingerprint text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l private.hr_letters;
  v_name text; v_statement text;
begin
  select * into l from private.hr_letters where id = p_id for update;
  perform private.require_hr_letters(l.membership_id);
  if l.membership_id is not distinct from private.my_membership(l.organisation_id) then
    raise exception 'Somebody else has to send your own letter.' using errcode = '42501';
  end if;
  if l.state = 'sent' and l.fingerprint = p_seen_fingerprint then return jsonb_build_object('statement', null); end if;
  if l.state <> 'draft' then raise exception 'This letter was sent already. Write a new one.' using errcode = 'P0001'; end if;
  if private.hr_letter_print(l) is distinct from p_seen_fingerprint then
    raise exception 'This letter was changed after you opened it. Read it again before you send it.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships m where m.id = l.membership_id and m.status = 'active' and m.deleted_at is null) then
    raise exception 'This person can''t sign in at the moment, so the letter would not reach them.' using errcode = 'P0001';
  end if;
  select private.person_name(p.full_name, p.preferred_name) into v_name from public.profiles p where p.id = (select auth.uid());
  update private.hr_letters set state = 'sent', fingerprint = p_seen_fingerprint, sent_at = now(), sent_by = (select auth.uid()), signed_for_by = v_name where id = l.id;
  if l.replaces_id is not null then
    update private.hr_letters set state = 'replaced', closed_at = now() where id = l.replaces_id and state = 'sent';
  end if;
  perform private.hr_log(l.organisation_id, l.membership_id, 'send_letter', jsonb_build_object('letter_id', l.id));
  if l.kind = 'contract' then v_statement := private.hr_statement_with_contract(l.organisation_id, l.membership_id); end if;
  perform private.notify(l.organisation_id, m.user_id, 'hr.letter', 'There is a letter for you', 'Open it in Taventra Hub to read it.', '/me/letters/' || l.id)
  from public.memberships m where m.id = l.membership_id;
  return jsonb_build_object('statement', v_statement);     -- given, not_ready (the union statement isn't set up), or null
end;
$$;

create function public.hr_take_back_letter(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare l private.hr_letters;
begin
  select * into l from private.hr_letters where id = p_id for update;
  perform private.require_hr_letters(l.membership_id);
  if l.state = 'replaced' then return; end if;
  if l.state <> 'sent' then raise exception 'Only a letter that is waiting can be taken back.' using errcode = 'P0001'; end if;
  update private.hr_letters set state = 'replaced', closed_at = now() where id = l.id;
  perform private.hr_log(l.organisation_id, l.membership_id, 'take_back_letter', jsonb_build_object('letter_id', l.id));
end;
$$;

-- The letters of everybody in reach, without what is in them.
create function public.hr_letters_list(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see letters.' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'membership_id', l.membership_id, 'name', private.person_name(p.preferred_name, p.full_name),
           'kind', l.kind, 'state', l.state, 'sent_at', l.sent_at, 'signed_at', l.signed_at, 'updated_at', l.updated_at, 'opened', l.opened_at is not null,
           'asked', coalesce((select n.from_person from private.hr_letter_notes n where n.letter_id = l.id order by n.id desc limit 1), false))
         order by coalesce(l.signed_at, l.sent_at, l.updated_at) desc, l.id), '[]'::jsonb) into v_out
  from private.hr_letters l
  join public.memberships m on m.id = l.membership_id
  left join public.profiles p on p.id = m.user_id
  where l.organisation_id = p_org and l.membership_id in (select private.rls_manageable_members('hr.view'));
  perform private.hr_log(p_org, null, 'view_letter_list', null);
  return v_out;
end;
$$;

-- People at work without a signed contract in the app and without one on file. Agency workers have theirs with the agency.
create function public.hr_unsigned(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see letters.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name), 'starts_on', m.starts_on,
              'waiting', exists (select 1 from private.hr_letters l where l.membership_id = m.id and l.kind = 'contract' and l.state = 'sent'))
            order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
          from public.memberships m
          left join public.profiles p on p.id = m.user_id
          left join public.staff_profiles s on s.membership_id = m.id
          where m.organisation_id = p_org and m.deleted_at is null and (m.ends_on is null or m.ends_on >= private.org_today(p_org))
            and s.employment_type is distinct from 'agency'
            and m.id in (select private.rls_manageable_members('hr.view'))
            and not exists (select 1 from private.hr_letters l where l.membership_id = m.id and l.kind = 'contract' and l.state = 'signed')
            and not exists (select 1 from private.staff_documents d where d.membership_id = m.id and d.kind = 'contract'));
end;
$$;

-- The person's own side. No two-step sign-in: a person always sees their own.
create function private.my_hr_letter(p_id uuid)
returns private.hr_letters
language plpgsql security definer set search_path = '' as $$
declare l private.hr_letters;
begin
  select * into l from private.hr_letters where id = p_id for update;
  if l.id is null or l.state = 'draft' or private.my_membership(l.organisation_id) is distinct from l.membership_id
     or not private.module_member(l.organisation_id, 'hr_pay') then
    raise exception 'There is no such letter for you.' using errcode = '42501';
  end if;
  return l;
end;
$$;

create function public.hr_my_letters(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mid uuid := private.my_membership(p_org);
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'state', l.state, 'title', l.content ->> 'title', 'sent_at', l.sent_at, 'signed_at', l.signed_at)
            order by l.sent_at desc, l.id), '[]'::jsonb)
          from private.hr_letters l where l.membership_id = v_mid and l.state <> 'draft');
end;
$$;

create function public.hr_my_letter(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l private.hr_letters := private.my_hr_letter(p_id);
begin
  if l.opened_at is null then
    update private.hr_letters set opened_at = now() where id = l.id returning * into l;
  end if;
  return private.hr_letter_json(l, false) || jsonb_build_object('password_first', not private.signed_in_lately(10));
end;
$$;

create function public.hr_sign_letter(p_id uuid, p_seen_fingerprint text, p_name text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l private.hr_letters := private.my_hr_letter(p_id);
  v_name text := btrim(coalesce(p_name, ''));
begin
  if p_seen_fingerprint is distinct from l.fingerprint then
    raise exception 'This isn''t the letter that was sent to you. Load the page again.' using errcode = 'P0001';
  end if;
  if l.state <> 'signed' then
    if l.state <> 'sent' then raise exception 'This letter can''t be signed any more.' using errcode = 'P0001'; end if;
    if char_length(v_name) not between 2 and 120 then raise exception 'Type your full name to sign.' using errcode = 'P0001'; end if;
    if not private.signed_in_lately(10) then raise exception 'Type your password again to sign.' using errcode = 'P0001'; end if;
    update private.hr_letters set state = 'signed', signed_name = v_name, signed_at = now() where id = l.id returning * into l;
    perform private.notify(l.organisation_id, l.sent_by, 'hr.letter', 'A letter was signed', 'Open HR documents to see it.', '/staff/documents/letters/' || l.id)
    where private.hr_letter_sender_still(l);
  end if;
  return jsonb_build_object('signed_name', l.signed_name, 'signed_at', l.signed_at);
end;
$$;

create function private.hr_letter_sender_still(l private.hr_letters)
returns boolean
language sql stable security definer set search_path = '' as $$
  select l.sent_by in (select private.members_with_permission(l.organisation_id, 'hr.view'));
$$;

create function public.hr_refuse_letter(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare l private.hr_letters := private.my_hr_letter(p_id);
begin
  if l.state = 'refused' then return; end if;
  if l.state <> 'sent' then raise exception 'This letter isn''t waiting for you any more.' using errcode = 'P0001'; end if;
  update private.hr_letters set state = 'refused', closed_at = now() where id = l.id;
  perform private.notify(l.organisation_id, l.sent_by, 'hr.letter', 'A letter has an answer', 'Open HR documents to see it.', '/staff/documents/letters/' || l.id)
  where private.hr_letter_sender_still(l);
end;
$$;

-- "I have a question", and the answer. Both can read all of it.
create function public.hr_letter_say(p_id uuid, p_text text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  l private.hr_letters;
  v_text text := btrim(coalesce(p_text, ''));
  v_person boolean;
  v_name text;
begin
  select * into l from private.hr_letters where id = p_id;
  v_person := l.id is not null and private.my_membership(l.organisation_id) is not distinct from l.membership_id;
  if v_person then l := private.my_hr_letter(p_id);
  else perform private.require_hr_letters(l.membership_id); select * into l from private.hr_letters where id = p_id for update; end if;
  if l.state = 'draft' then raise exception 'Send the letter first.' using errcode = 'P0001'; end if;
  if char_length(v_text) not between 2 and 1000 then raise exception 'Write 2 to 1,000 characters.' using errcode = 'P0001'; end if;
  if (select count(*) from private.hr_letter_notes n where n.letter_id = l.id) >= 50 then raise exception 'This letter has enough questions and answers. Please talk to each other.' using errcode = 'P0001'; end if;
  select private.person_name(p.preferred_name, p.full_name) into v_name from public.profiles p where p.id = (select auth.uid());
  insert into private.hr_letter_notes (letter_id, from_person, by_name, body) values (l.id, v_person, v_name, v_text);
  if v_person then
    perform private.notify(l.organisation_id, l.sent_by, 'hr.letter', 'A question about a letter', 'Open HR documents to read it.', '/staff/documents/letters/' || l.id)
    where private.hr_letter_sender_still(l);
  else
    perform private.notify(l.organisation_id, m.user_id, 'hr.letter', 'There is an answer for you', 'Open it in Taventra Hub to read it.', '/me/letters/' || l.id)
    from public.memberships m where m.id = l.membership_id;
  end if;
end;
$$;

-- The business's own templates: saving one with a name that exists makes its next version.
create function public.hr_save_letter_template(p_org uuid, p_name text, p_kind text, p_content jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, '')); v_n integer;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot change letter templates.' using errcode = '42501'; end if;
  if char_length(v_name) not between 2 and 80 then raise exception 'Give the template a name (2 to 80 characters).' using errcode = 'P0001'; end if;
  if p_kind is null or p_kind not in ('contract', 'change', 'offer', 'other') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  perform 1 from public.organisations where id = p_org for update;
  if (select count(distinct lower(t.name)) from private.hr_letter_templates t where t.organisation_id = p_org) >= 50
     and not exists (select 1 from private.hr_letter_templates t where t.organisation_id = p_org and lower(t.name) = lower(v_name)) then
    raise exception 'You can keep up to 50 templates.' using errcode = 'P0001';
  end if;
  select coalesce(max(t.version), 0) + 1 into v_n from private.hr_letter_templates t where t.organisation_id = p_org and lower(t.name) = lower(v_name);
  insert into private.hr_letter_templates (organisation_id, name, version, kind, content, created_by)
  values (p_org, v_name, v_n, p_kind, private.hr_letter_clean(p_content), (select auth.uid()));
end;
$$;

create function public.hr_letter_templates(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see letter templates.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by lower(x.name)), '[]'::jsonb)
          from (select distinct on (lower(t.name)) t.id, t.name, t.version, t.kind, t.content, t.created_at
                from private.hr_letter_templates t where t.organisation_id = p_org order by lower(t.name), t.version desc) x);
end;
$$;

-- Clean-up: letters follow the "contracts" time, counted from the end of employment, like the files.
create or replace function private.hr_purge_contracts(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform set_config('taventra.hr_purge', 'on', true);
  with due as (
    select l.id from private.hr_letters l join public.memberships m on m.id = l.membership_id
    where (m.ends_on is not null or m.deleted_at is not null)
      and coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) + make_interval(months => private.hr_keep_months(l.organisation_id, 'contracts')) < p_today
      and not private.hr_held(l.organisation_id, 'contracts', l.id, l.membership_id)
    order by l.updated_at, l.id limit greatest(coalesce(p_limit, 500), 1) for update of l skip locked
  ), gone as (
    delete from private.hr_letters l using due where l.id = due.id returning l.id, l.organisation_id, l.membership_id
  ), logged as (
    insert into private.hr_access_log (organisation_id, actor_id, membership_id, action, detail)
    select g.organisation_id, null, g.membership_id, 'purge_letter', jsonb_build_object('letter_id', g.id) from gone g
  )
  select count(*) into n from gone;
  perform set_config('taventra.hr_purge', '', true);
  return n + private.hr_purge_documents('contracts', p_today, p_limit);
end;
$$;

-- HR documents: a contract signed in the app counts like one on file. Only the "documents" part changed.
do $mig$
declare d text := pg_get_functiondef('public.hr_documents_overview(uuid)'::regprocedure); o text;
begin
  o := 'from private.staff_documents x where x.membership_id = m.id';
  if position(o in d) = 0 then raise exception 'hr_documents_overview is not the expected version; nothing changed.'; end if;
  d := replace(d, o, 'from (select s1.id, s1.kind, s1.uploaded_at, s1.check_again_on, s1.checked_on, s1.membership_id from private.staff_documents s1
          union all select l1.id, ''contract'', l1.signed_at, null::date, null::date, l1.membership_id from private.hr_letters l1
                    where l1.kind = ''contract'' and l1.state = ''signed'') x where x.membership_id = m.id');
  execute d;
end
$mig$;

-- My work: what waits for the person themselves in HR. A later stage adds its own rows here (create or replace).
create function private.hr_attention(p_org uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_mid uuid := private.my_membership(p_org);
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then return; end if;
  return query
  select 'letter_to_sign', 3, 'There is a letter for you', null::text, l.sent_at, '/me/letters/' || l.id, l.id, null::uuid
  from private.hr_letters l where l.membership_id = v_mid and l.state = 'sent';
end;
$$;

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  o := '  -- Recipe costing: a priced dish whose expected GP';
  if position(o in d) = 0 or position('hr_attention' in d) > 0 then raise exception 'action_items_for is not the expected version; nothing changed.'; end if;
  d := replace(d, o, $q$  -- HR: what waits for the person themselves (letters to sign). The function decides; it reads nothing about others.
  if v_all or p_kinds && array['letter_to_sign']::text[] then
    return query select ha.* from private.hr_attention(p_organisation_id) ha where v_all or ha.kind = any (p_kinds);
  end if;

$q$ || o);
  execute d;
  d := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  o := $q$    ('sop_acknowledgement',          array['mine']),$q$;
  if position(o in d) = 0 then raise exception 'action_kind_departments is not the expected version; nothing changed.'; end if;
  d := replace(d, o, o || $q$
    ('letter_to_sign',               array['mine']),$q$);
  execute d;
end
$mig$;

revoke all on function private.tg_hr_letter_kept(), private.hr_letter_clean(jsonb), private.hr_letter_print(private.hr_letters), private.require_hr_letters(uuid),
  private.signed_in_lately(integer), private.hr_letter_json(private.hr_letters, boolean), private.my_hr_letter(uuid), private.hr_letter_sender_still(private.hr_letters),
  private.hr_attention(uuid) from public, anon, authenticated;
grant execute on function private.hr_attention(uuid) to authenticated;
revoke all on function public.hr_save_letter(uuid, uuid, text, jsonb, timestamptz, uuid), public.hr_delete_draft(uuid), public.hr_letter(uuid), public.hr_send_letter(uuid, text),
  public.hr_take_back_letter(uuid), public.hr_letters_list(uuid), public.hr_unsigned(uuid), public.hr_my_letters(uuid), public.hr_my_letter(uuid),
  public.hr_sign_letter(uuid, text, text), public.hr_refuse_letter(uuid), public.hr_letter_say(uuid, text), public.hr_save_letter_template(uuid, text, text, jsonb),
  public.hr_letter_templates(uuid) from public, anon;
grant execute on function public.hr_save_letter(uuid, uuid, text, jsonb, timestamptz, uuid), public.hr_delete_draft(uuid), public.hr_letter(uuid), public.hr_send_letter(uuid, text),
  public.hr_take_back_letter(uuid), public.hr_letters_list(uuid), public.hr_unsigned(uuid), public.hr_my_letters(uuid), public.hr_my_letter(uuid),
  public.hr_sign_letter(uuid, text, text), public.hr_refuse_letter(uuid), public.hr_letter_say(uuid, text), public.hr_save_letter_template(uuid, text, text, jsonb),
  public.hr_letter_templates(uuid) to authenticated;
