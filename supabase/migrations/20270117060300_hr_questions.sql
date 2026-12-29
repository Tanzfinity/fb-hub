-- Taventra Hub · Listening: Ask HR (plan "HR: the 7 pillars", task 20).
--  * Read by the person and by people who may open HR records for their property, with two-step sign-in. Never by a manager.
--  * It is not Speak up. Only the person can take their words there (the app opens Speak up with them typed in); no function here
--    moves a question.
--  * The person can delete their question. The answer is always the same, also when HR has to keep its records (a hold): it then
--    leaves the person's page and is deleted when the hold ends. Saying "kept" would tell somebody about a hold.
--  * HR's log says that a question was opened or answered, never whose: more people read that log than may read questions.
-- Test: supabase/tests/hr_listening_test.sql. Rollback: docs/rollback/2027-01-17-hr-listening.sql.
insert into private.hr_log_actions (action) values ('view_question'), ('answer_question') on conflict do nothing;

create table private.hr_questions (
  id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  asked_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  answered boolean not null default false,                  -- HR wrote last
  removed boolean not null default false,                   -- the person deleted it; a hold keeps it
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_questions_org_idx on private.hr_questions (organisation_id, last_at);
create index hr_questions_member_idx on private.hr_questions (membership_id, organisation_id);
create table private.hr_question_notes (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references private.hr_questions (id) on delete cascade,
  from_person boolean not null,
  by_name text not null,
  words text not null check (char_length(words) between 2 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index hr_question_notes_question_idx on private.hr_question_notes (question_id, created_at);
alter table private.hr_questions enable row level security;
alter table private.hr_question_notes enable row level security;
revoke all on private.hr_questions, private.hr_question_notes from public, anon, authenticated, service_role;

-- People who may read a person's question: HR of their property, never the person as their own HR.
create function private.hr_question_readers(p_membership uuid)
returns table (user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select m.user_id, private.person_name(p.preferred_name, p.full_name)
  from public.memberships t join public.memberships m on m.organisation_id = t.organisation_id and m.id <> t.id and m.status = 'active' and m.deleted_at is null
  join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.view'
  join public.profiles p on p.id = m.user_id
  where t.id = p_membership and private.person_module_ok(t.organisation_id, m.user_id, 'hr_pay')
    and (exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
         or exists (select 1 from public.employee_assignments x join public.employee_assignments y on y.location_id = x.location_id
                    where x.membership_id = m.id and y.membership_id = t.id
                      and (not y.added_from_elsewhere or not exists (select 1 from public.employee_assignments o where o.membership_id = y.membership_id and not o.added_from_elsewhere))));
$$;

create function private.check_hr_question(q private.hr_questions)
returns text
language sql stable security definer set search_path = '' as $$
  select case when q.id is null then null
              when private.my_membership(q.organisation_id) = q.membership_id then case when not q.removed and private.module_member(q.organisation_id, 'hr_pay') then 'person' end
              when private.hr_can_person(q.membership_id, 'hr.view') then 'hr' end;
$$;

create function private.hr_question_thread(p_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('from_person', n.from_person, 'by', n.by_name, 'words', n.words, 'at', n.created_at) order by n.created_at, n.id), '[]') from private.hr_question_notes n where n.question_id = p_id;
$$;

-- One unread notice is enough.
create function private.hr_question_tell_hr(p_org uuid, p_membership uuid)
returns void
language sql security definer set search_path = '' as $$
  select private.notify(p_org, r.user_id, 'hr.question', 'A question for HR', 'Open it in Taventra Hub to read it.', '/staff/surveys/questions') from private.hr_question_readers(p_membership) r
  where not exists (select 1 from public.notifications n where n.organisation_id = p_org and n.recipient_id = r.user_id and n.kind = 'hr.question' and n.title = 'A question for HR' and n.read_at is null);
$$;

create function public.hr_ask(p_org uuid, p_words text, p_client_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); v_words text;
begin
  perform private.require_listening(p_org, 'ask_hr');
  v_words := private.hr_words(p_words, 2000);
  if p_client_id is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if (select count(*) from private.hr_questions q where q.membership_id = v_me and q.asked_at > now() - interval '1 day') >= 10 then
    raise exception 'You can ask 10 questions a day. Ask the rest tomorrow.' using errcode = 'P0001';
  end if;
  insert into private.hr_questions (id, organisation_id, membership_id) values (p_client_id, p_org, v_me) on conflict (id) do nothing;
  if not found then return; end if;
  insert into private.hr_question_notes (question_id, from_person, by_name, words) values (p_client_id, true, private.my_name(), v_words);
  perform private.hr_question_tell_hr(p_org, v_me);
end;
$$;

create function public.hr_my_questions(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org);
begin
  perform private.require_hr_member(p_org);
  return jsonb_build_object('on', private.hr_listening_on(p_org, 'ask_hr'), 'speak_up', private.hr_part_on(p_org, 'speak_up'),
    'readers', (select coalesce(jsonb_agg(distinct r.name order by r.name), '[]') from private.hr_question_readers(v_me) r),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'answered', q.answered, 'last_at', q.last_at, 'notes', private.hr_question_thread(q.id)) order by q.last_at desc, q.id), '[]')
                  from private.hr_questions q where q.membership_id = v_me and not q.removed));
end;
$$;

-- For HR: people of their properties, waiting ones first, without the words.
create function public.hr_questions(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org);
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return jsonb_build_object('on', private.hr_listening_on(p_org, 'ask_hr'), 'questions', (
    select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', private.person_name(p.preferred_name, p.full_name), 'answered', q.answered, 'last_at', q.last_at) order by q.answered, q.last_at desc, q.id), '[]')
    from private.hr_questions q join public.memberships m on m.id = q.membership_id join public.profiles p on p.id = m.user_id
    where q.organisation_id = p_org and q.membership_id <> v_me and not q.removed and q.membership_id in (select private.rls_hr_people('hr.view'))));
end;
$$;

create function public.hr_question(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q private.hr_questions; v_as text;
begin
  select * into q from private.hr_questions where id = p_id;
  v_as := private.check_hr_question(q);
  if v_as is null or q.removed then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  if v_as = 'hr' then perform private.hr_log(q.organisation_id, null, 'view_question', null); end if;
  return jsonb_build_object('id', q.id, 'answered', q.answered, 'notes', private.hr_question_thread(q.id),
    'name', (select private.person_name(p.preferred_name, p.full_name) from public.memberships m join public.profiles p on p.id = m.user_id where m.id = q.membership_id));
end;
$$;

create function public.hr_question_say(p_id uuid, p_words text)
returns void
language plpgsql security definer set search_path = '' as $$
declare q private.hr_questions; v_as text; v_words text;
begin
  select * into q from private.hr_questions where id = p_id for update;
  v_as := private.check_hr_question(q);
  if v_as is null or q.removed then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  v_words := private.hr_words(p_words, 2000);
  if (select count(*) from private.hr_question_notes n where n.question_id = q.id) >= 50 then raise exception 'This question is long enough. Please talk to each other, or ask a new one.' using errcode = 'P0001'; end if;
  insert into private.hr_question_notes (question_id, from_person, by_name, words) values (q.id, v_as = 'person', private.my_name(), v_words);
  update private.hr_questions set last_at = now(), answered = v_as = 'hr' where id = q.id;
  if v_as = 'person' then perform private.hr_question_tell_hr(q.organisation_id, q.membership_id);
  else
    perform private.hr_log(q.organisation_id, null, 'answer_question', null);
    perform private.notify(q.organisation_id, m.user_id, 'hr.question', 'HR answered your question', 'Open it in Taventra Hub to read it.', '/me/ask-hr') from public.memberships m where m.id = q.membership_id;
  end if;
end;
$$;

create function public.hr_delete_question(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare q private.hr_questions;
begin
  select * into q from private.hr_questions where id = p_id for update;
  if private.check_hr_question(q) is distinct from 'person' then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  if private.hr_held(q.organisation_id, 'questions', q.id, q.membership_id) then update private.hr_questions set removed = true where id = q.id;
  else delete from private.hr_questions where id = q.id; end if;
end;
$$;

create function private.hr_purge_questions(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from private.hr_questions q where q.id in (
    select z.id from private.hr_questions z
    where (z.removed or (z.last_at at time zone 'Europe/London')::date + make_interval(months => private.hr_keep_months(z.organisation_id, 'questions')) < p_today)
      and not private.hr_held(z.organisation_id, 'questions', z.id, z.membership_id)
    order by z.last_at, z.id limit greatest(coalesce(p_limit, 500), 1));
  get diagnostics n = row_count;
  return n;
end;
$$;
insert into private.hr_retention_kinds (kind, sort, name, default_months, min_months, max_months, purge_fn) values ('questions', 9, 'Questions to HR', 24, 1, 120, 'hr_purge_questions');

revoke all on function private.hr_question_readers(uuid), private.check_hr_question(private.hr_questions), private.hr_question_thread(uuid), private.hr_question_tell_hr(uuid, uuid), private.hr_purge_questions(date, integer) from public, anon, authenticated;
revoke all on function public.hr_ask(uuid, text, uuid), public.hr_my_questions(uuid), public.hr_questions(uuid), public.hr_question(uuid), public.hr_question_say(uuid, text), public.hr_delete_question(uuid) from public, anon;
grant execute on function public.hr_ask(uuid, text, uuid), public.hr_my_questions(uuid), public.hr_questions(uuid), public.hr_question(uuid), public.hr_question_say(uuid, text), public.hr_delete_question(uuid) to authenticated;
