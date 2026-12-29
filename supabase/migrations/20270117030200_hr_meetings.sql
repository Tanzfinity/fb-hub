-- Taventra Hub · One-to-ones, reviews, improvement plans and feedback (plan "HR: the 7 pillars", task 8).
--
--  * private.hr_meetings: a one-to-one or review (planned, then written up) and an improvement plan (a review with goals, the
--    help offered and dates). private.hr_meeting_notes: the words of both sides, added and never changed.
--  * The person sees all of it, and can add to it. Nothing is written about somebody here that they can't read.
--  * An improvement plan is seen by the person, their managers and HR. A manager in the same role as the person (two department
--    managers of one kitchen) sees it only if they wrote it. It is in no list and no count (hr_growing_list, My work, notices).
--  * HR reads improvement plans, and after somebody has left, everything. Nobody else opens a leaver's records.
--  * Records follow the "contracts" time in HR set-up ("Contracts, signed letters, goals and one-to-ones") and holds.
-- Test: supabase/tests/hr_meetings_test.sql.
create table private.hr_meetings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  kind text not null check (kind in ('one_to_one', 'review', 'improvement')),
  planned_at timestamptz,
  held_on date,
  help text check (char_length(help) between 2 and 4000),
  ends_on date,
  cancelled_at timestamptz,
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null check (char_length(by_name) between 1 and 200),
  created_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check (planned_at is not null or held_on is not null),
  check ((kind = 'improvement') = (help is not null)),
  check ((kind = 'improvement') = (ends_on is not null)),
  check (kind <> 'improvement' or (held_on is not null and ends_on >= held_on)),
  check (cancelled_at is null or held_on is null)
);
create index hr_meetings_member_idx on private.hr_meetings (membership_id, organisation_id);
create index hr_meetings_org_idx on private.hr_meetings (organisation_id);
create index hr_meetings_by_user_idx on private.hr_meetings (by_user);

create table private.hr_meeting_notes (
  id bigint generated always as identity primary key,
  meeting_id uuid not null references private.hr_meetings (id) on delete cascade,
  from_person boolean not null,
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null,
  body text not null check (char_length(body) between 2 and 4000),
  created_at timestamptz not null default now()
);
create index hr_meeting_notes_meeting_idx on private.hr_meeting_notes (meeting_id);
create index hr_meeting_notes_by_user_idx on private.hr_meeting_notes (by_user);

create table private.hr_feedback (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  from_person boolean not null,
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null,
  body text not null check (char_length(body) between 2 and 2000),
  created_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_feedback_member_idx on private.hr_feedback (membership_id, organisation_id);
create index hr_feedback_org_idx on private.hr_feedback (organisation_id);
create index hr_feedback_by_user_idx on private.hr_feedback (by_user);

alter table private.hr_goals add column plan_id uuid references private.hr_meetings (id) on delete cascade,
  add constraint hr_goals_plan_person check (plan_id is null or level = 'person');
create index hr_goals_plan_idx on private.hr_goals (plan_id);

alter table private.hr_meetings enable row level security;
alter table private.hr_meeting_notes enable row level security;
alter table private.hr_feedback enable row level security;
revoke all on private.hr_meetings, private.hr_meeting_notes, private.hr_feedback from public, anon, authenticated;
create trigger hr_meetings_kept before update or delete on private.hr_meetings
  for each row execute function private.tg_hr_words_kept('planned_at', 'held_on', 'ends_on', 'cancelled_at');
create trigger hr_meeting_notes_kept before update or delete on private.hr_meeting_notes for each row execute function private.tg_hr_words_kept();
create trigger hr_feedback_kept before update or delete on private.hr_feedback for each row execute function private.tg_hr_words_kept();

-- May the caller, on this side, read this meeting?
create function private.hr_meeting_seen(m private.hr_meetings, p_side text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if m.id is null or p_side is null then return false; end if;
  if p_side = 'self' then return true; end if;
  if m.kind <> 'improvement' then return p_side = 'manager' or private.hr_has_left(m.membership_id); end if;
  if p_side = 'hr' or m.by_user = (select auth.uid()) then return true; end if;
  return exists (select 1 from public.memberships me join public.memberships them on them.id = m.membership_id
                 where me.organisation_id = m.organisation_id and me.user_id = (select auth.uid()) and me.role_id <> them.role_id)
      or private.hr_can_person(m.membership_id, 'hr.view');
end;
$$;

-- The meeting for somebody who may add to it, locked; or the usual refusal.
create function private.require_hr_meeting(p_meeting uuid, p_managers_only boolean)
returns private.hr_meetings
language plpgsql security definer set search_path = '' as $$
declare m private.hr_meetings; v_side text;
begin
  select * into m from private.hr_meetings where id = p_meeting for update;
  v_side := private.require_growing(m.membership_id);
  if not private.hr_meeting_seen(m, v_side) or p_managers_only and v_side <> 'manager' then
    raise exception 'You cannot do this for this person.' using errcode = '42501';
  end if;
  return m;
end;
$$;

create or replace function private.require_growing_goal(g private.hr_goals)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_side text := private.require_growing(g.membership_id);
begin
  if g.plan_id is not null and not private.hr_meeting_seen((select m from private.hr_meetings m where m.id = g.plan_id), v_side) then
    raise exception 'You cannot do this for this person.' using errcode = '42501';
  end if;
  return v_side;
end;
$$;

create function private.hr_words(p_text text, p_most integer)
returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(coalesce(p_text, ''));
begin
  if char_length(v) not between 2 and p_most then
    raise exception 'Write 2 to % characters.', to_char(p_most, 'FM9,999') using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- A date and time for a one-to-one or review. Only managers plan; the person can add what they want to talk about.
create function public.hr_plan_meeting(p_membership uuid, p_kind text, p_at timestamptz)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_side text := private.require_growing(p_membership); v_org uuid := private.membership_org(p_membership); v_id uuid;
begin
  if v_side <> 'manager' then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('one_to_one', 'review') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_at is null or p_at < now() or p_at > now() + interval '1 year' then raise exception 'Choose a time in the next 12 months.' using errcode = 'P0001'; end if;
  perform 1 from public.memberships where id = p_membership for no key update;
  if (select count(*) from private.hr_meetings m where m.membership_id = p_membership and m.held_on is null and m.cancelled_at is null) >= 5 then
    raise exception 'Five talks are planned already. Write one up or cancel it first.' using errcode = 'P0001';
  end if;
  insert into private.hr_meetings (organisation_id, membership_id, kind, planned_at, by_user, by_name)
  values (v_org, p_membership, p_kind, p_at, (select auth.uid()), private.my_name()) returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'save_growing', null);
  perform private.hr_growing_tell(p_membership, 'manager', null);
  return v_id;
end;
$$;

-- Another time, or (p_at null) cancelled. What was added to it stays readable.
create function public.hr_move_meeting(p_meeting uuid, p_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare m private.hr_meetings := private.require_hr_meeting(p_meeting, true);
begin
  if m.held_on is not null or m.cancelled_at is not null then raise exception 'This talk isn''t planned any more. Load the page again.' using errcode = 'P0001'; end if;
  if p_at < now() or p_at > now() + interval '1 year' then raise exception 'Choose a time in the next 12 months.' using errcode = 'P0001'; end if;
  update private.hr_meetings set planned_at = coalesce(p_at, planned_at), cancelled_at = case when p_at is null then now() end where id = m.id;
  perform private.hr_log(m.organisation_id, m.membership_id, 'save_growing', null);
  perform private.hr_growing_tell(m.membership_id, 'manager', null);
end;
$$;

-- What was said and agreed. p_meeting: the planned one it belongs to, or null for one that wasn't planned.
create function public.hr_write_up(p_membership uuid, p_meeting uuid, p_kind text, p_held_on date, p_words text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_side text := private.require_growing(p_membership);
  v_org uuid := private.membership_org(p_membership);
  v_words text := private.hr_words(p_words, 4000);
  m private.hr_meetings;
begin
  if v_side <> 'manager' then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if p_held_on is null or p_held_on > private.org_today(v_org) or p_held_on < private.org_today(v_org) - 366 then
    raise exception 'Choose the day you talked: today or a day in the past year.' using errcode = 'P0001';
  end if;
  if p_meeting is not null then
    m := private.require_hr_meeting(p_meeting, true);
    if m.membership_id <> p_membership then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
    if m.held_on is not null or m.cancelled_at is not null then raise exception 'This talk isn''t planned any more. Load the page again.' using errcode = 'P0001'; end if;
    update private.hr_meetings set held_on = p_held_on where id = m.id;
  else
    if p_kind is null or p_kind not in ('one_to_one', 'review') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    insert into private.hr_meetings (organisation_id, membership_id, kind, held_on, by_user, by_name)
    values (v_org, p_membership, p_kind, p_held_on, (select auth.uid()), private.my_name()) returning * into m;
  end if;
  insert into private.hr_meeting_notes (meeting_id, from_person, by_user, by_name, body) values (m.id, false, (select auth.uid()), private.my_name(), v_words);
  perform private.hr_log(v_org, p_membership, 'save_growing', null);
  perform private.hr_growing_tell(p_membership, 'manager', null);
  return m.id;
end;
$$;

-- An improvement plan: what it is about, the goals, the help offered, and until when. The person hears of it like of anything else here.
create function public.hr_start_improvement(p_membership uuid, p_words text, p_goals text[], p_help text, p_ends_on date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_side text := private.require_growing(p_membership);
  v_org uuid := private.membership_org(p_membership);
  v_today date := private.org_today(v_org);
  v_words text := private.hr_words(p_words, 4000);
  v_help text := private.hr_words(p_help, 4000);
  v_goals text[] := array(select btrim(g) from unnest(p_goals) with ordinality x(g, i) where btrim(coalesce(g, '')) <> '' order by i);
  v_id uuid;
begin
  if v_side <> 'manager' then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if cardinality(v_goals) not between 1 and 10 or exists (select 1 from unnest(v_goals) g where char_length(g) not between 3 and 200) then
    raise exception 'Give 1 to 10 goals, 3 to 200 characters each.' using errcode = 'P0001';
  end if;
  if p_ends_on is null or p_ends_on <= v_today or p_ends_on > v_today + 366 then raise exception 'Choose an end date in the next 12 months.' using errcode = 'P0001'; end if;
  perform 1 from public.memberships where id = p_membership for no key update;
  if exists (select 1 from private.hr_meetings m where m.membership_id = p_membership and m.kind = 'improvement' and m.ends_on >= v_today
               and private.hr_meeting_seen(m, v_side)) then
    raise exception 'There is a plan running already. Add to that one.' using errcode = 'P0001';
  end if;
  insert into private.hr_meetings (organisation_id, membership_id, kind, held_on, help, ends_on, by_user, by_name)
  values (v_org, p_membership, 'improvement', v_today, v_help, p_ends_on, (select auth.uid()), private.my_name()) returning id into v_id;
  insert into private.hr_meeting_notes (meeting_id, from_person, by_user, by_name, body) values (v_id, false, (select auth.uid()), private.my_name(), v_words);
  insert into private.hr_goals (organisation_id, level, membership_id, title, due_on, plan_id, by_user, by_name)
  select v_org, 'person', p_membership, g, p_ends_on, v_id, (select auth.uid()), private.my_name() from unnest(v_goals) g;
  perform private.hr_log(v_org, p_membership, 'save_growing', null);
  perform private.hr_growing_tell(p_membership, 'manager', null);
  return v_id;
end;
$$;

-- Another last day (today ends it), always with a word about why, which both can read.
create function public.hr_change_improvement(p_meeting uuid, p_ends_on date, p_words text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m private.hr_meetings := private.require_hr_meeting(p_meeting, true);
  v_today date := private.org_today(m.organisation_id);
  v_words text := private.hr_words(p_words, 4000);
begin
  if m.kind <> 'improvement' or m.ends_on < v_today then raise exception 'This plan has ended.' using errcode = 'P0001'; end if;
  if p_ends_on is null or p_ends_on < v_today or p_ends_on > v_today + 366 then raise exception 'Choose an end date in the next 12 months.' using errcode = 'P0001'; end if;
  update private.hr_meetings set ends_on = p_ends_on where id = m.id;
  insert into private.hr_meeting_notes (meeting_id, from_person, by_user, by_name, body) values (m.id, false, (select auth.uid()), private.my_name(), v_words);
  perform private.hr_log(m.organisation_id, m.membership_id, 'save_growing', null);
  perform private.hr_growing_tell(m.membership_id, 'manager', null);
end;
$$;

-- Words added by either side: before a planned talk ("something to talk about") or after it.
create function public.hr_meeting_say(p_meeting uuid, p_words text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m private.hr_meetings := private.require_hr_meeting(p_meeting, false);
  v_self boolean := private.hr_growing_side(m.membership_id) = 'self';
  v_words text := private.hr_words(p_words, 4000);
begin
  if m.cancelled_at is not null then raise exception 'This talk was cancelled.' using errcode = 'P0001'; end if;
  if (select count(*) from private.hr_meeting_notes n where n.meeting_id = m.id) >= 100 then
    raise exception 'There is enough written here. Please talk to each other.' using errcode = 'P0001';
  end if;
  insert into private.hr_meeting_notes (meeting_id, from_person, by_user, by_name, body) values (m.id, v_self, (select auth.uid()), private.my_name(), v_words);
  if not v_self then perform private.hr_log(m.organisation_id, m.membership_id, 'save_growing', null); end if;
  perform private.hr_growing_tell(m.membership_id, case when v_self then 'self' else 'manager' end,
    coalesce((select n.by_user from private.hr_meeting_notes n where n.meeting_id = m.id and not n.from_person order by n.id desc limit 1), m.by_user));
end;
$$;

-- A few words at any time. The person can answer.
create function public.hr_say_feedback(p_membership uuid, p_words text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_side text := private.require_growing(p_membership);
  v_org uuid := private.membership_org(p_membership);
  v_words text := private.hr_words(p_words, 2000);
  v_last uuid;
begin
  select f.by_user into v_last from private.hr_feedback f where f.membership_id = p_membership and not f.from_person order by f.id desc limit 1;
  if v_side = 'self' and v_last is null then raise exception 'There is no feedback to answer yet.' using errcode = 'P0001'; end if;
  if (select count(*) from private.hr_feedback f where f.membership_id = p_membership and f.by_user = (select auth.uid()) and f.created_at > now() - interval '1 day') >= 20 then
    raise exception 'That is enough for today. Please talk to each other.' using errcode = 'P0001';
  end if;
  insert into private.hr_feedback (organisation_id, membership_id, from_person, by_user, by_name, body)
  values (v_org, p_membership, v_side = 'self', (select auth.uid()), private.my_name(), v_words);
  if v_side = 'manager' then perform private.hr_log(v_org, p_membership, 'save_growing', null); end if;
  perform private.hr_growing_tell(p_membership, v_side, v_last);
end;
$$;

-- Written by mistake (for the wrong person, say): the writer, within 24 hours, when nobody has added to it, and not while the
-- records of the person are being kept for a claim. The HR access log says that it happened.
create function public.hr_take_back(p_kind text, p_id text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  c_no constant text := 'This can''t be taken back any more. Add a few words instead.';
  v_uid constant uuid := (select auth.uid());
  v_member uuid; v_org uuid; v_level text := 'person'; v_plan uuid; v_ok boolean; v_meeting uuid;
  v_num bigint := case when p_id ~ '^[0-9]{1,18}$' then p_id::bigint end;
begin
  if p_kind = 'goal' then
    select g.membership_id, g.organisation_id, g.level, g.plan_id,
           g.by_user = v_uid and g.created_at > now() - interval '1 day' and not exists (select 1 from private.hr_goal_updates u where u.goal_id = g.id and u.by_user is distinct from v_uid)
      into v_member, v_org, v_level, v_plan, v_ok from private.hr_goals g where g.id = private.try_uuid(p_id) for update;
  elsif p_kind = 'meeting' then
    select m.membership_id, m.organisation_id,
           m.by_user = v_uid and m.created_at > now() - interval '1 day' and not exists (select 1 from private.hr_meeting_notes n where n.meeting_id = m.id and n.by_user is distinct from v_uid)
             and not exists (select 1 from private.hr_goals g join private.hr_goal_updates u on u.goal_id = g.id where g.plan_id = m.id and u.by_user is distinct from v_uid)
      into v_member, v_org, v_ok from private.hr_meetings m where m.id = private.try_uuid(p_id) for update;
  elsif p_kind = 'note' then
    select m.membership_id, m.organisation_id, m.id,
           n.by_user = v_uid and n.created_at > now() - interval '1 day' and not exists (select 1 from private.hr_meeting_notes x where x.meeting_id = m.id and x.id > n.id and x.by_user is distinct from v_uid)
             -- the first words of a written-up talk or a plan go with it: take the whole back
             and (m.held_on is null or exists (select 1 from private.hr_meeting_notes x where x.meeting_id = m.id and x.id < n.id))
      into v_member, v_org, v_meeting, v_ok from private.hr_meeting_notes n join private.hr_meetings m on m.id = n.meeting_id where n.id = v_num for update of n;
  elsif p_kind = 'feedback' then
    select f.membership_id, f.organisation_id,
           f.by_user = v_uid and f.created_at > now() - interval '1 day' and not exists (select 1 from private.hr_feedback x where x.membership_id = f.membership_id and x.id > f.id and x.by_user is distinct from v_uid)
      into v_member, v_org, v_ok from private.hr_feedback f where f.id = v_num for update;
  else
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if v_org is null or v_uid is null then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if v_level = 'person' then perform private.require_growing(v_member);
  elsif not private.hr_can(v_org, 'staff.reviews') then raise exception 'You cannot change this goal.' using errcode = '42501'; end if;
  if not coalesce(v_ok, false) or v_plan is not null
     or v_member is not null and exists (select 1 from private.hr_holds h where h.membership_id = v_member and h.kind is null and h.released_at is null) then
    raise exception '%', c_no using errcode = 'P0001';
  end if;
  perform set_config('taventra.hr_purge', 'on', true);
  if p_kind = 'goal' then delete from private.hr_goals where id = p_id::uuid;
  elsif p_kind = 'meeting' then delete from private.hr_meetings where id = p_id::uuid;
  elsif p_kind = 'note' then delete from private.hr_meeting_notes where id = v_num;
  else delete from private.hr_feedback where id = v_num; end if;
  perform set_config('taventra.hr_purge', '', true);
  perform private.hr_log(v_org, v_member, 'take_back_growing', null);
end;
$$;

-- The position somebody mainly works in.
create function private.hr_main_position(p_membership uuid)
returns uuid
language sql stable security definer set search_path = '' as $$
  select ea.job_position_id from public.employee_assignments ea
  where ea.membership_id = p_membership and ea.job_position_id is not null
  order by ea.added_from_elsewhere, ea.is_primary desc, ea.is_main_department desc, ea.created_at, ea.id limit 1;
$$;

-- One person: goals, talks, plans, feedback. The same answer for the person and for a manager; HR gets the improvement plans,
-- and everything of somebody who left. Opening another person's is in the HR access log, without what was there.
create function public.hr_growing(p_membership uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_side text := private.hr_growing_side(p_membership);
  v_org uuid := private.membership_org(p_membership);
  v_uid constant uuid := (select auth.uid());
  v_left boolean := private.hr_has_left(p_membership);
  v_all boolean;
  v_meetings uuid[];
  s private.hr_settings;
  v_six date;
begin
  if v_side is null then raise exception 'You cannot open this.' using errcode = '42501'; end if;
  v_all := v_side in ('self', 'manager') or v_left;
  if v_side <> 'self' then perform private.hr_log(v_org, p_membership, 'view_growing', null); end if;
  v_meetings := array(select m.id from private.hr_meetings m where m.membership_id = p_membership and private.hr_meeting_seen(m, v_side));
  s := private.hr_settings_of(v_org);
  return (
    select jsonb_build_object(
      'side', v_side, 'left', v_left, 'name', private.person_name(p.preferred_name, p.full_name), 'starts_on', mm.starts_on, 'ends_on', mm.ends_on,
      'position', (select j.name from public.job_positions j where j.id = private.hr_main_position(mm.id)),
      'place', (select nullif(concat_ws(', ', d.name, l.name), '') from public.employee_assignments ea join public.locations l on l.id = ea.location_id
                left join public.departments d on d.id = ea.department_id where ea.membership_id = mm.id
                order by ea.added_from_elsewhere, ea.is_primary desc, ea.is_main_department desc, ea.created_at, ea.id limit 1),
      'one_to_one_every_weeks', s.one_to_one_every_weeks,
      'keep_months', private.hr_keep_months(v_org, 'contracts'),
      'goals', (
        select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'level', g.level, 'title', g.title, 'due_on', g.due_on, 'state', g.state, 'plan_id', g.plan_id,
                 'helps', (select h.title from private.hr_goals h where h.id = g.supports_goal_id and private.hr_goal_for(h, p_membership)),
                 'can_change', g.level = 'person' and v_side in ('self', 'manager'))
               || case when g.level = 'person' then jsonb_build_object('from_person', g.from_person, 'by_name', g.by_name, 'at', g.created_at,
                    'mine', g.plan_id is null and g.by_user is not distinct from v_uid and g.created_at > now() - interval '1 day',
                    'updates', (select coalesce(jsonb_agg(jsonb_build_object('from_person', u.from_person, 'by_name', u.by_name, 'state', u.state, 'due_on', u.due_on,
                                  'body', u.body, 'at', u.created_at) order by u.id), '[]'::jsonb) from private.hr_goal_updates u where u.goal_id = g.id))
                  -- whose goal it is, never who wrote it
                  when g.level = 'team' then jsonb_build_object('team', coalesce((select d.name from public.departments d where d.id = g.department_id),
                    (select l.name from public.locations l where l.id = g.location_id))) else '{}'::jsonb end
               order by g.state in ('done', 'stopped'), g.level = 'business', g.level = 'team', g.due_on nulls last, g.created_at, g.id), '[]'::jsonb)
        from private.hr_goals g
        where g.organisation_id = v_org
          and (g.membership_id = p_membership and case when g.plan_id is null then v_all else g.plan_id = any (v_meetings) end
               or v_all and not v_left and g.level <> 'person' and private.hr_goal_for(g, p_membership)
                  and (g.state not in ('done', 'stopped') or g.due_on >= private.org_today(v_org) - 90))),
      'meetings', (
        select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'planned_at', m.planned_at, 'held_on', m.held_on, 'help', m.help, 'ends_on', m.ends_on,
                 'cancelled', m.cancelled_at is not null, 'by_name', m.by_name, 'at', m.created_at,
                 'mine', m.by_user is not distinct from v_uid and m.created_at > now() - interval '1 day',
                 'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'from_person', n.from_person, 'by_name', n.by_name, 'body', n.body, 'at', n.created_at,
                             'mine', n.by_user is not distinct from v_uid and n.created_at > now() - interval '1 day') order by n.id), '[]'::jsonb)
                           from private.hr_meeting_notes n where n.meeting_id = m.id))
               order by coalesce(m.held_on::timestamptz, m.planned_at) desc, m.created_at desc, m.id), '[]'::jsonb)
        from private.hr_meetings m where m.id = any (v_meetings)),
      'feedback', case when v_all then (
        select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'from_person', f.from_person, 'by_name', f.by_name, 'body', f.body, 'at', f.created_at,
                 'mine', f.by_user is not distinct from v_uid and f.created_at > now() - interval '1 day') order by f.id desc), '[]'::jsonb)
        from private.hr_feedback f where f.membership_id = p_membership) else '[]'::jsonb end)
    from public.memberships mm left join public.profiles p on p.id = mm.user_id where mm.id = p_membership);
end;
$$;

-- The page "Goals and reviews": the people the caller manages, the goals of teams and the business, and for HR the people who
-- left with something here. Improvement plans and their goals are not mentioned or counted, not even to those who may open them.
create function public.hr_growing_list(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_reviews boolean := private.hr_can(p_org, 'staff.reviews');
  v_hr boolean := private.hr_can(p_org, 'hr.view');
  v_all boolean := private.has_permission(p_org, 'locations.access_all');
  v_me uuid := private.my_membership(p_org);
  v_today date := private.org_today(p_org);
begin
  if p_org is null or not (v_reviews or v_hr) then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'reviews', v_reviews, 'hr', v_hr, 'can_business', v_reviews and v_all,
    'people', case when v_reviews then (
      select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name),
               'position', (select j.name from public.job_positions j where j.id = private.hr_main_position(m.id)),
               'goals', coalesce(g.n, 0), 'needs_help', coalesce(g.help, 0), 'last_on', t.last_on, 'next_at', t.next_at)
             order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
      from public.memberships m
      left join public.profiles p on p.id = m.user_id
      left join (select x.membership_id, count(*) as n, count(*) filter (where x.state = 'needs_help') as help from private.hr_goals x
                 where x.organisation_id = p_org and x.level = 'person' and x.plan_id is null and x.state not in ('done', 'stopped') group by 1) g on g.membership_id = m.id
      left join (select x.membership_id, max(x.held_on) as last_on, min(x.planned_at) filter (where x.held_on is null and x.cancelled_at is null) as next_at
                 from private.hr_meetings x where x.organisation_id = p_org and x.kind <> 'improvement' group by 1) t on t.membership_id = m.id
      where m.organisation_id = p_org and m.deleted_at is null and (m.ends_on is null or m.ends_on >= v_today) and m.id is distinct from v_me
        and m.id in (select private.rls_manageable_members('staff.reviews'))) else '[]'::jsonb end,
    'left', case when v_hr then (
      select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name), 'ends_on', m.ends_on)
             order by m.ends_on desc nulls last, m.id), '[]'::jsonb)
      from public.memberships m left join public.profiles p on p.id = m.user_id
      where m.organisation_id = p_org and private.hr_has_left(m.id) and m.id in (select private.rls_hr_people('hr.view'))
        and (exists (select 1 from private.hr_goals x where x.membership_id = m.id) or exists (select 1 from private.hr_meetings x where x.membership_id = m.id)
             or exists (select 1 from private.hr_feedback x where x.membership_id = m.id))) else '[]'::jsonb end,
    'goals', case when v_reviews then (
      select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'level', g.level, 'title', g.title, 'due_on', g.due_on, 'state', g.state,
               'team', coalesce(d.name || ', ' || l.name, l.name), 'location_id', g.location_id, 'department_id', g.department_id,
               'helps', (select h.title from private.hr_goals h where h.id = g.supports_goal_id),
               'can_change', g.level = 'team' or v_all, 'mine', g.by_user is not distinct from (select auth.uid()) and g.created_at > now() - interval '1 day')
             order by g.state in ('done', 'stopped'), g.level = 'team', l.name, d.name nulls first, g.due_on nulls last, g.id), '[]'::jsonb)
      from private.hr_goals g left join public.locations l on l.id = g.location_id left join public.departments d on d.id = g.department_id
      where g.organisation_id = p_org and (g.state not in ('done', 'stopped') or g.due_on >= v_today - 90)
        and (g.level = 'business' or g.level = 'team' and private.hr_can_team_goal(p_org, g.location_id, g.department_id))) else '[]'::jsonb end,
    'teams', case when v_reviews then (
      select coalesce(jsonb_agg(jsonb_build_object('location_id', x.loc, 'department_id', x.dep, 'name', x.name) order by x.place, x.dep is not null, x.name), '[]'::jsonb)
      from (select l.id as loc, null::uuid as dep, l.name as place, l.name as name from public.locations l where l.organisation_id = p_org and l.archived_at is null
            union all
            select l.id, d.id, l.name, d.name || ', ' || l.name from public.departments d
            join public.locations l on l.organisation_id = p_org and l.archived_at is null and (d.location_id is null or d.location_id = l.id)
            where d.organisation_id = p_org and d.archived_at is null) x
      where private.hr_can_team_goal(p_org, x.loc, x.dep)) else '[]'::jsonb end);
end;
$$;

-- Clean-up: goals, talks and feedback of somebody who left follow the "contracts" time and holds.
create function private.hr_purge_growing(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  perform set_config('taventra.hr_purge', 'on', true);
  for r in
    select m.id, m.organisation_id from public.memberships m
    where (m.ends_on is not null or m.deleted_at is not null)
      and coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) + make_interval(months => private.hr_keep_months(m.organisation_id, 'contracts')) < p_today
      and not private.hr_held(m.organisation_id, 'contracts', null, m.id)
      and private.hr_growing_any(m.id)
    order by m.id limit greatest(coalesce(p_limit, 500), 1)
  loop
    perform private.hr_growing_delete(r.id);
    insert into private.hr_access_log (organisation_id, actor_id, membership_id, action) values (r.organisation_id, null, r.id, 'purge_growing');
    n := n + 1;
  end loop;
  perform set_config('taventra.hr_purge', '', true);
  return n;
end;
$$;
-- The development plan (20270117030400) replaces these two with its own tables added.
create function private.hr_growing_any(p_membership uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_goals where membership_id = p_membership) or exists (select 1 from private.hr_meetings where membership_id = p_membership)
      or exists (select 1 from private.hr_feedback where membership_id = p_membership);
$$;
create function private.hr_growing_delete(p_membership uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.hr_goals where membership_id = p_membership;
  delete from private.hr_meetings where membership_id = p_membership;
  delete from private.hr_feedback where membership_id = p_membership;
$$;
create function private.hr_purge_papers_and_growing(p_today date, p_limit integer) returns integer
language sql security definer set search_path = '' as $$ select private.hr_purge_contracts(p_today, p_limit) + private.hr_purge_growing(p_today, p_limit); $$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_papers_and_growing' where kind = 'contracts';

revoke all on function private.hr_meeting_seen(private.hr_meetings, text), private.require_hr_meeting(uuid, boolean), private.hr_words(text, integer),
  private.hr_main_position(uuid), private.hr_purge_growing(date, integer), private.hr_growing_any(uuid), private.hr_growing_delete(uuid),
  private.hr_purge_papers_and_growing(date, integer), private.require_growing_goal(private.hr_goals) from public, anon, authenticated;
revoke all on function public.hr_plan_meeting(uuid, text, timestamptz), public.hr_move_meeting(uuid, timestamptz), public.hr_write_up(uuid, uuid, text, date, text),
  public.hr_start_improvement(uuid, text, text[], text, date), public.hr_change_improvement(uuid, date, text), public.hr_meeting_say(uuid, text),
  public.hr_say_feedback(uuid, text), public.hr_take_back(text, text), public.hr_growing(uuid), public.hr_growing_list(uuid) from public, anon;
grant execute on function public.hr_plan_meeting(uuid, text, timestamptz), public.hr_move_meeting(uuid, timestamptz), public.hr_write_up(uuid, uuid, text, date, text),
  public.hr_start_improvement(uuid, text, text[], text, date), public.hr_change_improvement(uuid, date, text), public.hr_meeting_say(uuid, text),
  public.hr_say_feedback(uuid, text), public.hr_take_back(text, text), public.hr_growing(uuid), public.hr_growing_list(uuid) to authenticated;
