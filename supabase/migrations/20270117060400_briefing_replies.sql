-- Taventra Hub · Listening: answers to a briefing (plan "HR: the 7 pillars", task 20).
-- Off until the publisher ticks it for a briefing. An answer is read by the person who published it and the person who sent it, nobody else,
-- whatever their role. It works without HR & Payroll. Test: supabase/tests/hr_listening_test.sql (Z5). Rollback: docs/rollback/2027-01-17-hr-listening.sql.
alter table public.briefings add column allow_replies boolean not null default false;
grant insert (allow_replies) on public.briefings to authenticated;

create table private.briefing_replies (
  id uuid primary key default gen_random_uuid(),
  briefing_id uuid not null,
  organisation_id uuid not null,
  membership_id uuid not null,                              -- the reader whose thread this is
  from_reader boolean not null,
  words text not null check (char_length(words) between 2 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (briefing_id, organisation_id) references public.briefings (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index briefing_replies_briefing_idx on private.briefing_replies (briefing_id, organisation_id);
create index briefing_replies_member_idx on private.briefing_replies (membership_id, organisation_id);
alter table private.briefing_replies enable row level security;
revoke all on private.briefing_replies from public, anon, authenticated, service_role;

create function private.briefing_reach(b public.briefings)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(b.id is not null and private.module_member(b.organisation_id, 'briefings')
    and (b.published_by = (select auth.uid()) or b.archived_at is null and private.briefing_audience(b.organisation_id, b.location_id, b.department_id, (select auth.uid()))), false);
$$;

-- p_person: whose question the publisher answers; empty for a reader.
create function public.briefing_reply(p_briefing uuid, p_person uuid, p_words text)
returns void
language plpgsql security definer set search_path = '' as $$
declare b public.briefings; v_me uuid; v_mine boolean; v_words text := btrim(coalesce(p_words, ''));
begin
  select * into b from public.briefings where id = p_briefing;
  if not private.briefing_reach(b) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  v_me := private.my_membership(b.organisation_id); v_mine := b.published_by = (select auth.uid());
  if coalesce(v_mine, false) then
    if not exists (select 1 from private.briefing_replies r where r.briefing_id = b.id and r.membership_id = p_person) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  elsif p_person is not null then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  if not b.allow_replies or b.archived_at is not null or not exists (select 1 from public.memberships m where m.organisation_id = b.organisation_id and m.user_id = b.published_by and m.status = 'active') then
    raise exception 'This briefing doesn''t take answers.' using errcode = 'P0001';
  end if;
  if char_length(v_words) not between 2 and 1000 then raise exception 'Write 2 to 1,000 characters.' using errcode = 'P0001'; end if;
  if (select count(*) from private.briefing_replies r where r.briefing_id = b.id and r.membership_id = coalesce(p_person, v_me)) >= 30 then raise exception 'There are enough answers here. Please talk to each other.' using errcode = 'P0001'; end if;
  insert into private.briefing_replies (briefing_id, organisation_id, membership_id, from_reader, words) values (b.id, b.organisation_id, coalesce(p_person, v_me), not coalesce(v_mine, false), v_words);
  perform private.notify(b.organisation_id, case when v_mine then (select m.user_id from public.memberships m where m.id = p_person) else b.published_by end,
    'briefing.reply', 'An answer to a briefing', 'Open it in Taventra Hub to read it.', '/briefings/' || b.id);
end;
$$;

-- The publisher gets every thread, a reader their own.
create function public.briefing_replies(p_briefing uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.briefings; v_me uuid; v_mine boolean;
begin
  select * into b from public.briefings where id = p_briefing;
  if not private.briefing_reach(b) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  v_me := private.my_membership(b.organisation_id); v_mine := coalesce(b.published_by = (select auth.uid()), false);
  return jsonb_build_object('mine', v_mine, 'open', b.allow_replies and b.archived_at is null
      and exists (select 1 from public.memberships m where m.organisation_id = b.organisation_id and m.user_id = b.published_by and m.status = 'active'),
    'threads', (select coalesce(jsonb_agg(jsonb_build_object('person', t.membership_id, 'name', t.name, 'notes', t.notes) order by t.last desc, t.membership_id), '[]') from (
      select r.membership_id, private.person_name(p.preferred_name, p.full_name) as name, max(r.created_at) as last,
        jsonb_agg(jsonb_build_object('from_reader', r.from_reader, 'words', r.words, 'at', r.created_at) order by r.created_at, r.id) as notes
      from private.briefing_replies r join public.memberships m on m.id = r.membership_id join public.profiles p on p.id = m.user_id
      where r.briefing_id = b.id and (v_mine or r.membership_id = v_me) group by r.membership_id, p.preferred_name, p.full_name) t));
end;
$$;
revoke all on function private.briefing_reach(public.briefings) from public, anon, authenticated;
revoke all on function public.briefing_reply(uuid, uuid, text), public.briefing_replies(uuid) from public, anon;
grant execute on function public.briefing_reply(uuid, uuid, text), public.briefing_replies(uuid) to authenticated;
