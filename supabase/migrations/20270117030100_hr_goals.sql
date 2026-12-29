-- Taventra Hub · Goals (plan docs/superpowers/plans/2026-12-29-hr-seven-pillars.md, task 8; owner's approval 29/12/2026).
--
--  * private.hr_growing_side(person): the one question every function about a person's goals, one-to-ones, figures and
--    development asks. "self": the person, one-step sign-in. "manager": staff.reviews, two-step sign-in, the person is one of
--    those they manage today (private.can_manage_member, the rule behind rls_manageable_members) and has not left. "hr":
--    hr.view, two-step, a person at their properties. Anybody else gets null.
--  * private.require_known(business): another business's person or record gets the answer of one that doesn't exist (P0002).
--  * HR reads improvement plans of people at work, and everything of people who have left. HR never writes here as HR.
--  * What somebody wrote stays as it was. The other side adds; nobody changes another's words. The writer can take back a
--    mistake within 24 hours when nobody has answered it, and the HR access log says that something was taken back.
--  * Team and business goals carry no person's name.
-- Test: supabase/tests/hr_goals_test.sql. Rollback: docs/rollback/2027-01-17-hr-growing.sql.
insert into private.hr_log_actions (action) values ('view_growing'), ('save_growing'), ('take_back_growing'), ('purge_growing') on conflict do nothing;

create table private.hr_goals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  level text not null check (level in ('person', 'team', 'business')),
  membership_id uuid,
  location_id uuid,
  department_id uuid,
  title text not null check (title = btrim(title) and char_length(title) between 3 and 200),
  due_on date,
  state text not null default 'not_started' check (state in ('not_started', 'on_the_way', 'needs_help', 'done', 'stopped')),
  supports_goal_id uuid references private.hr_goals (id) on delete set null,
  from_person boolean not null default false,
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null check (char_length(by_name) between 1 and 200),
  created_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete cascade,
  check ((level = 'person') = (membership_id is not null)),
  check ((level = 'team') = (location_id is not null)),
  check (department_id is null or level = 'team'),
  check (level = 'person' or not from_person)
);
create index hr_goals_member_idx on private.hr_goals (membership_id, organisation_id);
create index hr_goals_org_level_idx on private.hr_goals (organisation_id, level);
create index hr_goals_location_idx on private.hr_goals (location_id, organisation_id);
create index hr_goals_department_idx on private.hr_goals (department_id, organisation_id);
create index hr_goals_supports_idx on private.hr_goals (supports_goal_id);
create index hr_goals_by_user_idx on private.hr_goals (by_user);

create table private.hr_goal_updates (
  id bigint generated always as identity primary key,
  goal_id uuid not null references private.hr_goals (id) on delete cascade,
  from_person boolean not null,
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null,
  state text check (state in ('not_started', 'on_the_way', 'needs_help', 'done', 'stopped')),
  due_on date,
  body text check (char_length(body) between 2 and 1000),
  created_at timestamptz not null default now(),
  check (num_nonnulls(state, due_on, body) > 0)
);
create index hr_goal_updates_goal_idx on private.hr_goal_updates (goal_id);
create index hr_goal_updates_by_user_idx on private.hr_goal_updates (by_user);

alter table private.hr_goals enable row level security;
alter table private.hr_goal_updates enable row level security;
revoke all on private.hr_goals, private.hr_goal_updates from public, anon, authenticated;

-- Words stay as written, whoever writes to the table. Arguments: the columns that may change.
-- The nightly clean-up and "take back" say so in a setting of their own transaction.
create function private.tg_hr_words_kept()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_catalog.pg_trigger_depth() = 1 and coalesce(current_setting('taventra.hr_purge', true), '') <> 'on' then
      raise exception 'What was written here is kept.' using errcode = 'P0001';
    end if;
    return old;
  end if;
  -- by_user is emptied when that account is deleted; the name stays.
  if to_jsonb(new) - coalesce(tg_argv, '{}') - 'by_user' is distinct from to_jsonb(old) - coalesce(tg_argv, '{}') - 'by_user' then
    raise exception 'What was written here does not change. Add to it instead.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger hr_goals_kept before update or delete on private.hr_goals
  for each row execute function private.tg_hr_words_kept('state', 'due_on', 'supports_goal_id');
create trigger hr_goal_updates_kept before update or delete on private.hr_goal_updates
  for each row execute function private.tg_hr_words_kept();

create function private.hr_has_left(p_membership uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select m.deleted_at is not null or coalesce(m.ends_on < private.org_today(m.organisation_id), false)
  from public.memberships m where m.id = p_membership;
$$;

create function private.hr_growing_side(p_membership uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership);
begin
  if v_org is null or (select auth.uid()) is null or not private.module_member(v_org, 'hr_pay') then return null; end if;
  if private.my_membership(v_org) = p_membership then return 'self'; end if;
  if private.hr_can(v_org, 'staff.reviews') and not private.hr_has_left(p_membership)
     and private.can_manage_member(p_membership, 'staff.reviews') then return 'manager'; end if;
  if private.hr_can_person(p_membership, 'hr.view') then return 'hr'; end if;
  return null;
end;
$$;

-- Another business's person or record: the same as none at all.
create function private.require_known(p_org uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.is_org_member(p_org) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
end;
$$;

-- For functions that write: the person or a manager.
create function private.require_growing(p_membership uuid)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_side text;
begin
  perform private.require_known(private.membership_org(p_membership));
  v_side := private.hr_growing_side(p_membership);
  if v_side is null or v_side = 'hr' then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  return v_side;
end;
$$;

create function private.my_name()
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(private.person_name(p.preferred_name, p.full_name), '—') from public.profiles p where p.id = (select auth.uid());
$$;

-- The other side hears that there is something new, never what. Everybody who manages the person could be many people,
-- so the person's words go to the one who wrote last (p_to), if they may still open them.
create function private.hr_growing_tell(p_membership uuid, p_side text, p_to uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_user uuid;
begin
  select m.organisation_id, m.user_id into v_org, v_user from public.memberships m where m.id = p_membership;
  if p_side = 'manager' then
    -- one unread notice is enough
    if not exists (select 1 from public.notifications n where n.organisation_id = v_org and n.recipient_id = v_user and n.kind = 'hr.growing' and n.read_at is null) then
      perform private.notify(v_org, v_user, 'hr.growing', 'There is something new for you', 'Open For me in Taventra Hub to read it.', '/me/for-me');
    end if;
  elsif p_to is not null and exists (
      select 1 from (select ea.location_id from public.employee_assignments ea where ea.membership_id = p_membership union select null::uuid
                     where not exists (select 1 from public.employee_assignments x where x.membership_id = p_membership)) l,
        lateral private.members_with_permission(v_org, 'staff.reviews', l.location_id) u where u = p_to) then
    perform private.notify(v_org, p_to, 'hr.growing', 'Somebody in your team added something', 'Open Goals and reviews to read it.', '/staff/goals');
  end if;
end;
$$;

-- May the caller set goals for this team? Their department and property, like the rest of the app.
create function private.hr_can_team_goal(p_org uuid, p_location uuid, p_department uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.hr_can(p_org, 'staff.reviews') and private.can_access_location(p_org, p_location)
     and private.can_manage_department(p_org, p_location, p_department);
$$;

-- p_level: person, team (a property, with or without a department) or business (staff.reviews and every property).
create function public.hr_add_goal(p_org uuid, p_level text, p_membership uuid, p_location uuid, p_department uuid, p_title text, p_due date, p_supports uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_side text; v_id uuid; s private.hr_goals;
begin
  if p_level = 'person' then
    v_side := private.require_growing(p_membership);
    if private.membership_org(p_membership) is distinct from p_org then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  elsif p_level = 'team' then
    if p_org is null or p_location is null or not private.hr_can_team_goal(p_org, p_location, p_department)
       or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org and l.archived_at is null)
       or p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.organisation_id = p_org
                                                   and d.archived_at is null and coalesce(d.location_id, p_location) = p_location) then
      raise exception 'You cannot set goals for this team.' using errcode = '42501';
    end if;
  elsif p_level = 'business' then
    if p_org is null or not private.hr_can(p_org, 'staff.reviews') or not private.has_permission(p_org, 'locations.access_all') then
      raise exception 'You cannot set goals for the business.' using errcode = '42501';
    end if;
  else
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if char_length(v_title) not between 3 and 200 then raise exception 'Write the goal in 3 to 200 characters.' using errcode = 'P0001'; end if;
  if p_due is not null and (p_due < private.org_today(p_org) or p_due > private.org_today(p_org) + 1830) then
    raise exception 'Choose a date from today, up to five years ahead.' using errcode = 'P0001';
  end if;
  if p_supports is not null then
    select * into s from private.hr_goals g where g.id = p_supports and g.organisation_id = p_org;
    if s.id is null or s.level = 'person' or s.level = p_level or p_level = 'business'
       or p_level = 'person' and not private.hr_goal_for(s, p_membership) then
      raise exception 'Choose a goal of the team or the business.' using errcode = 'P0001';
    end if;
  end if;
  perform 1 from public.organisations where id = p_org for share;
  if p_level = 'person' and (select count(*) from private.hr_goals g where g.membership_id = p_membership and g.state not in ('done', 'stopped')) >= 30
     or p_level <> 'person' and (select count(*) from private.hr_goals g where g.organisation_id = p_org and g.level = p_level and g.state not in ('done', 'stopped')
                                   and g.location_id is not distinct from case when p_level = 'team' then p_location end) >= 50 then
    raise exception 'There are enough open goals here. Finish or stop one first.' using errcode = 'P0001';
  end if;
  insert into private.hr_goals (organisation_id, level, membership_id, location_id, department_id, title, due_on, supports_goal_id, from_person, by_user, by_name)
  values (p_org, p_level, case when p_level = 'person' then p_membership end, case when p_level = 'team' then p_location end,
          case when p_level = 'team' then p_department end, v_title, p_due, p_supports, coalesce(v_side = 'self', false), (select auth.uid()), private.my_name())
  returning id into v_id;
  if p_level = 'person' then
    if v_side = 'manager' then perform private.hr_log(p_org, p_membership, 'save_growing', null); end if;
    perform private.hr_growing_tell(p_membership, v_side, null);
  end if;
  return v_id;
end;
$$;

-- Is this team or business goal one of this person's? A goal for the whole property is everybody's there; a department's goal
-- is for its people and for those of the property without a department.
create function private.hr_goal_for(g private.hr_goals, p_membership uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case g.level
    when 'person' then g.membership_id = p_membership
    when 'business' then exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = g.organisation_id)
    else exists (select 1 from public.employee_assignments ea where ea.membership_id = p_membership and ea.location_id = g.location_id
                 and (g.department_id is null or ea.department_id is null or ea.department_id = g.department_id)) end;
$$;

-- How it is going, a new date, a few words: any of the three. The person may do it for their own goals, a manager for the
-- people and teams they manage. p_due null leaves the date as it is.
create function public.hr_update_goal(p_goal uuid, p_state text, p_due date, p_words text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  g private.hr_goals;
  v_side text; v_words text := nullif(btrim(coalesce(p_words, '')), '');
  v_state text; v_due date; v_last uuid;
begin
  select * into g from private.hr_goals where id = p_goal for update;
  perform private.require_known(g.organisation_id);
  if g.level = 'person' then
    v_side := private.require_growing_goal(g);
  elsif not (g.level = 'team' and private.hr_can_team_goal(g.organisation_id, g.location_id, g.department_id)
          or g.level = 'business' and private.hr_can(g.organisation_id, 'staff.reviews') and private.has_permission(g.organisation_id, 'locations.access_all')) then
    raise exception 'You cannot change this goal.' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('not_started', 'on_the_way', 'needs_help', 'done', 'stopped') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if char_length(v_words) not between 2 and 1000 then raise exception 'Write 2 to 1,000 characters.' using errcode = 'P0001'; end if;
  v_state := case when p_state is distinct from g.state then p_state end;
  v_due := case when p_due is distinct from g.due_on then p_due end;
  if v_due is not null and (v_due < private.org_today(g.organisation_id) or v_due > private.org_today(g.organisation_id) + 1830) then
    raise exception 'Choose a date from today, up to five years ahead.' using errcode = 'P0001';
  end if;
  if num_nonnulls(v_state, v_due, v_words) = 0 then return; end if;
  if g.level <> 'person' and v_words is not null then
    -- a goal many people read is no place for words about one of them
    raise exception 'Words can be added to a person''s own goals only.' using errcode = 'P0001';
  end if;
  if (select count(*) from private.hr_goal_updates u where u.goal_id = g.id) >= 200 then
    raise exception 'This goal has enough updates. Start a new one.' using errcode = 'P0001';
  end if;
  select coalesce((select u.by_user from private.hr_goal_updates u where u.goal_id = g.id and not u.from_person order by u.id desc limit 1),
                  case when not g.from_person then g.by_user end) into v_last;
  insert into private.hr_goal_updates (goal_id, from_person, by_user, by_name, state, due_on, body)
  values (g.id, coalesce(v_side = 'self', false), (select auth.uid()), private.my_name(), v_state, v_due, v_words);
  update private.hr_goals set state = coalesce(v_state, state), due_on = coalesce(v_due, due_on) where id = g.id;
  if g.level = 'person' then
    if v_side = 'manager' then perform private.hr_log(g.organisation_id, g.membership_id, 'save_growing', null); end if;
    perform private.hr_growing_tell(g.membership_id, v_side, v_last);
  end if;
end;
$$;

-- Goals of an improvement plan follow the plan (next migration replaces this with that check).
create function private.require_growing_goal(g private.hr_goals)
returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return private.require_growing(g.membership_id);
end;
$$;

revoke all on function private.tg_hr_words_kept(), private.hr_has_left(uuid), private.hr_growing_side(uuid), private.require_known(uuid), private.require_growing(uuid), private.my_name(),
  private.hr_growing_tell(uuid, text, uuid), private.hr_can_team_goal(uuid, uuid, uuid), private.hr_goal_for(private.hr_goals, uuid),
  private.require_growing_goal(private.hr_goals) from public, anon, authenticated;
revoke all on function public.hr_add_goal(uuid, text, uuid, uuid, uuid, text, date, uuid), public.hr_update_goal(uuid, text, date, text) from public, anon;
grant execute on function public.hr_add_goal(uuid, text, uuid, uuid, uuid, text, date, uuid), public.hr_update_goal(uuid, text, date, text) to authenticated;
