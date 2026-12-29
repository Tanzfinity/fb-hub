-- Taventra Hub · Development plans, career paths and successors (plan "HR: the 7 pillars", task 10).
--
--  * The skills a position asks for, and which position can follow it. Levels are the three of the Skills matrix; nothing here
--    changes a level there.
--  * A person's plan: what they would like to be (only they say so), and steps with a date that both sides agree.
--  * Successors: who could take over a position. HR only (hr.view, two-step), about the people they cover, never about the reader.
--    The notes go the night after the person leaves. No other function mentions them, and the HR access log, which more people
--    read, never says who was named.
-- Test: supabase/tests/hr_development_test.sql.
insert into private.hr_log_actions (action) values ('view_successors'), ('save_successors') on conflict do nothing;

create table private.hr_position_skills (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  job_position_id uuid not null,
  skill_id uuid not null references public.skills (id) on delete cascade,
  level text not null check (level in ('learning', 'competent', 'trainer')),
  primary key (job_position_id, skill_id),
  foreign key (job_position_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade
);
create index hr_position_skills_org_idx on private.hr_position_skills (organisation_id);
create index hr_position_skills_position_idx on private.hr_position_skills (job_position_id, organisation_id);
create index hr_position_skills_skill_idx on private.hr_position_skills (skill_id);

create table private.hr_position_paths (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  from_id uuid not null,
  to_id uuid not null,
  primary key (from_id, to_id),
  foreign key (from_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade,
  foreign key (to_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade,
  check (from_id <> to_id)
);
create index hr_position_paths_org_idx on private.hr_position_paths (organisation_id);
create index hr_position_paths_from_idx on private.hr_position_paths (from_id, organisation_id);
create index hr_position_paths_to_idx on private.hr_position_paths (to_id, organisation_id);

create table private.hr_development (
  membership_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  wants_position uuid references public.job_positions (id) on delete set null,
  wants_name text not null check (char_length(wants_name) between 1 and 80),  -- as it was called; the plan outlives the position
  updated_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_development_org_idx on private.hr_development (organisation_id);
create index hr_development_member_idx on private.hr_development (membership_id, organisation_id);
create index hr_development_wants_idx on private.hr_development (wants_position);

create table private.hr_development_steps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  title text not null check (title = btrim(title) and char_length(title) between 3 and 200),
  skill_id uuid references public.skills (id) on delete set null,
  by_on date,
  state text not null default 'planned' check (state in ('planned', 'done', 'stopped')),
  from_person boolean not null,
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null,
  agreed_at timestamptz,
  agreed_name text,
  created_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check ((agreed_at is null) = (agreed_name is null))
);
create index hr_development_steps_member_idx on private.hr_development_steps (membership_id, organisation_id);
create index hr_development_steps_org_idx on private.hr_development_steps (organisation_id);
create index hr_development_steps_skill_idx on private.hr_development_steps (skill_id);
create index hr_development_steps_by_user_idx on private.hr_development_steps (by_user);

create table private.hr_successors (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  position_id uuid references public.job_positions (id) on delete set null,
  position_name text not null check (char_length(position_name) between 1 and 80),
  location_id uuid not null,
  membership_id uuid not null,
  note text check (char_length(note) between 2 and 1000),
  by_user uuid references public.profiles (id) on delete set null,
  by_name text not null,
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  unique (position_id, location_id, membership_id)
);
create index hr_successors_org_idx on private.hr_successors (organisation_id);
create index hr_successors_location_idx on private.hr_successors (location_id, organisation_id);
create index hr_successors_member_idx on private.hr_successors (membership_id, organisation_id);
create index hr_successors_by_user_idx on private.hr_successors (by_user);

alter table private.hr_position_skills enable row level security;
alter table private.hr_position_paths enable row level security;
alter table private.hr_development enable row level security;
alter table private.hr_development_steps enable row level security;
alter table private.hr_successors enable row level security;
revoke all on private.hr_position_skills, private.hr_position_paths, private.hr_development, private.hr_development_steps, private.hr_successors from public, anon, authenticated;
create trigger hr_development_steps_kept before update or delete on private.hr_development_steps
  for each row execute function private.tg_hr_words_kept('state', 'skill_id', 'agreed_at', 'agreed_name');

-- Skills and next positions of every position. Read: managers with staff.reviews. Change: those of them with every property.
create function public.hr_paths(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'staff.reviews') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'can_edit', private.has_permission(p_org, 'locations.access_all'),
    'skills', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name), s.id), '[]'::jsonb) from public.skills s where s.organisation_id = p_org and s.archived_at is null),
    'positions', (
      select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name,
        'skills', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'level', x.level) order by lower(s.name), s.id), '[]'::jsonb)
                   from private.hr_position_skills x join public.skills s on s.id = x.skill_id and s.archived_at is null where x.job_position_id = j.id),
        'next', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name), t.id), '[]'::jsonb)
                 from private.hr_position_paths x join public.job_positions t on t.id = x.to_id and t.archived_at is null where x.from_id = j.id)) order by lower(j.name), j.id), '[]'::jsonb)
      from public.job_positions j where j.organisation_id = p_org and j.archived_at is null));
end;
$$;

-- One position: p_skills {"<skill>": "<level>"}, p_next the positions that can follow it. Both replace what was there.
create function public.hr_save_position(p_org uuid, p_position uuid, p_skills jsonb, p_next uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'staff.reviews') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change career paths.' using errcode = '42501';
  end if;
  -- one at a time, so that two saves together can't make a circle
  perform 1 from public.organisations where id = p_org for no key update;
  if not exists (select 1 from public.job_positions j where j.id = p_position and j.organisation_id = p_org and j.archived_at is null)
     or p_skills is null or jsonb_typeof(p_skills) <> 'object' or (select count(*) from jsonb_object_keys(p_skills)) > 50 or cardinality(p_next) > 20
     or exists (select 1 from jsonb_each_text(p_skills) e where e.value is null or e.value not in ('learning', 'competent', 'trainer')
                  or not exists (select 1 from public.skills s where s.id = private.try_uuid(e.key) and s.organisation_id = p_org))
     or exists (select 1 from unnest(p_next) n where not exists (select 1 from public.job_positions j where j.id = n and j.organisation_id = p_org)) then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  delete from private.hr_position_skills where job_position_id = p_position;
  insert into private.hr_position_skills (organisation_id, job_position_id, skill_id, level) select p_org, p_position, e.key::uuid, e.value from jsonb_each_text(p_skills) e;
  delete from private.hr_position_paths where from_id = p_position;
  if exists (with recursive onward(id) as (select unnest(p_next) union select x.to_id from onward o join private.hr_position_paths x on x.from_id = o.id)
             select 1 from onward where id = p_position) then
    raise exception 'That would go in a circle: one of these positions already leads back to this one.' using errcode = 'P0001';
  end if;
  insert into private.hr_position_paths (organisation_id, from_id, to_id) select distinct p_org, p_position, n from unnest(p_next) n;
end;
$$;

-- What somebody would like to be. Only they say so; null takes it away.
create function public.hr_save_wish(p_membership uuid, p_position uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership); v_name text;
begin
  if private.require_growing(p_membership) <> 'self' then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if p_position is null then delete from private.hr_development where membership_id = p_membership; return; end if;
  select j.name into v_name from public.job_positions j where j.id = p_position and j.organisation_id = v_org and j.archived_at is null;
  if v_name is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  insert into private.hr_development (membership_id, organisation_id, wants_position, wants_name) values (p_membership, v_org, p_position, v_name)
  on conflict (membership_id) do update set wants_position = excluded.wants_position, wants_name = excluded.wants_name, updated_at = now();
end;
$$;

create function public.hr_add_step(p_membership uuid, p_title text, p_by date, p_skill uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_side text := private.require_growing(p_membership);
  v_org uuid := private.membership_org(p_membership);
  v_title text := btrim(coalesce(p_title, ''));
  v_id uuid;
begin
  if char_length(v_title) not between 3 and 200 then raise exception 'Write the step in 3 to 200 characters.' using errcode = 'P0001'; end if;
  if p_by < private.org_today(v_org) or p_by > private.org_today(v_org) + 1830 then raise exception 'Choose a date from today, up to five years ahead.' using errcode = 'P0001'; end if;
  if p_skill is not null and not exists (select 1 from public.skills s where s.id = p_skill and s.organisation_id = v_org) then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  perform 1 from public.memberships where id = p_membership for no key update;
  if (select count(*) from private.hr_development_steps x where x.membership_id = p_membership and x.state = 'planned') >= 30 then
    raise exception 'There are enough planned steps. Finish or stop one first.' using errcode = 'P0001';
  end if;
  insert into private.hr_development_steps (organisation_id, membership_id, title, skill_id, by_on, from_person, by_user, by_name)
  values (v_org, p_membership, v_title, p_skill, p_by, v_side = 'self', (select auth.uid()), private.my_name()) returning id into v_id;
  if v_side = 'manager' then perform private.hr_log(v_org, p_membership, 'save_growing', null); end if;
  perform private.hr_growing_tell(p_membership, v_side, null);
  return v_id;
end;
$$;

-- p_what: agree (the side that didn't write it), done, stopped, planned.
create function public.hr_change_step(p_step uuid, p_what text)
returns void
language plpgsql security definer set search_path = '' as $$
declare x private.hr_development_steps; v_side text;
begin
  select * into x from private.hr_development_steps where id = p_step for update;
  v_side := private.require_growing(x.membership_id);
  if p_what = 'agree' then
    if x.agreed_at is not null then return; end if;
    if x.state <> 'planned' or x.from_person = (v_side = 'self') then raise exception 'The other one of you agrees to this step.' using errcode = 'P0001'; end if;
    update private.hr_development_steps set agreed_at = now(), agreed_name = private.my_name() where id = x.id;
  elsif p_what in ('done', 'stopped', 'planned') then
    update private.hr_development_steps set state = p_what where id = x.id;
  else
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if v_side = 'manager' then perform private.hr_log(x.organisation_id, x.membership_id, 'save_growing', null); end if;
  perform private.hr_growing_tell(x.membership_id, v_side, case when x.from_person then null else x.by_user end);
end;
$$;

-- The skills of the position somebody would like, or of their own when they haven't said, beside their level in the Skills matrix.
create function private.hr_development_of(p_membership uuid, p_side text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (
    select m.id, m.organisation_id, private.hr_main_position(m.id) as pos, d.wants_position, d.wants_name
    from public.memberships m left join private.hr_development d on d.membership_id = m.id where m.id = p_membership)
  select jsonb_build_object(
    'wants', me.wants_name, 'wants_id', me.wants_position,
    'skills', (select coalesce(jsonb_agg(jsonb_build_object('skill', s.name, 'now', ss.level, 'aim', x.level) order by lower(s.name), s.id), '[]'::jsonb)
               from private.hr_position_skills x join public.skills s on s.id = x.skill_id and s.archived_at is null
               left join public.staff_skills ss on ss.skill_id = s.id and ss.membership_id = me.id
               where x.job_position_id = case when me.wants_name is null then me.pos else me.wants_position end),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'by_on', x.by_on, 'state', x.state, 'from_person', x.from_person, 'by_name', x.by_name,
                'agreed_name', x.agreed_name, 'skill', (select s.name from public.skills s where s.id = x.skill_id)) order by x.state <> 'planned', x.by_on nulls last, x.created_at, x.id), '[]'::jsonb)
              from private.hr_development_steps x where x.membership_id = me.id),
    -- only the person chooses, those that follow their own position first
    'positions', case when p_side = 'self' then (
        select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name, 'next', n.to_id is not null) order by n.to_id is null, lower(j.name), j.id), '[]'::jsonb)
        from public.job_positions j left join private.hr_position_paths n on n.from_id = me.pos and n.to_id = j.id
        where j.organisation_id = me.organisation_id and j.archived_at is null and j.id is distinct from me.pos) else '[]'::jsonb end)
  from me;
$$;

do $mig$
declare
  d text := pg_get_functiondef('public.hr_growing(uuid)'::regprocedure);
  o constant text := $q$      'keep_months', private.hr_keep_months(v_org, 'contracts'),$q$;
begin
  if position(o in d) = 0 then raise exception 'hr_growing is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || $q$
      'development', case when v_all then private.hr_development_of(mm.id, v_side) end,$q$);
  -- HR finds leavers who have only a plan, too
  d := pg_get_functiondef('public.hr_growing_list(uuid)'::regprocedure);
  if d !~ 'and \(exists \(select 1 from private\.hr_goals x where[^;]*?hr_feedback x where x\.membership_id = m\.id\)\)\)' then raise exception 'hr_growing_list is not the expected version; nothing changed.'; end if;
  execute regexp_replace(d, 'and \(exists \(select 1 from private\.hr_goals x where[^;]*?hr_feedback x where x\.membership_id = m\.id\)\)\)', 'and private.hr_growing_any(m.id))');
end
$mig$;

create or replace function private.hr_growing_any(p_membership uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_goals where membership_id = p_membership) or exists (select 1 from private.hr_meetings where membership_id = p_membership)
      or exists (select 1 from private.hr_feedback where membership_id = p_membership) or exists (select 1 from private.hr_development where membership_id = p_membership)
      or exists (select 1 from private.hr_development_steps where membership_id = p_membership);
$$;
create or replace function private.hr_growing_delete(p_membership uuid) returns void
language sql security definer set search_path = '' as $$
  delete from private.hr_goals where membership_id = p_membership;
  delete from private.hr_meetings where membership_id = p_membership;
  delete from private.hr_feedback where membership_id = p_membership;
  delete from private.hr_development where membership_id = p_membership;
  delete from private.hr_development_steps where membership_id = p_membership;
$$;

-- Who may be named: people at work whom the caller covers, never the caller.
create function public.hr_successors(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); v_today date := private.org_today(p_org); v_out jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  with covered as (
    select m.id, private.person_name(p.preferred_name, p.full_name) as name from public.memberships m left join public.profiles p on p.id = m.user_id
    where m.organisation_id = p_org and m.deleted_at is null and (m.ends_on is null or m.ends_on >= v_today) and m.id is distinct from v_me
      and m.id in (select private.rls_hr_people('hr.view')))
  select jsonb_build_object(
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'position_id', x.position_id, 'position', x.position_name, 'location_id', x.location_id, 'location', l.name,
               'membership_id', c.id, 'name', c.name, 'note', x.note, 'by_name', x.by_name, 'at', x.updated_at) order by lower(x.position_name), l.name, lower(c.name), x.id), '[]'::jsonb)
             from private.hr_successors x join covered c on c.id = x.membership_id join public.locations l on l.id = x.location_id where x.organisation_id = p_org),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name), c.id), '[]'::jsonb) from covered c),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]'::jsonb) from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name, l.id), '[]'::jsonb) from public.locations l
                  where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id))) into v_out;
  perform private.hr_log(p_org, null, 'view_successors', null);
  return v_out;
end;
$$;

-- p_id null adds; otherwise the note of that row is replaced.
create function public.hr_save_successor(p_org uuid, p_id uuid, p_position uuid, p_location uuid, p_membership uuid, p_note text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_id uuid; v_name text;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot change this.' using errcode = '42501'; end if;
  if char_length(v_note) not between 2 and 1000 then raise exception 'Write 2 to 1,000 characters.' using errcode = 'P0001'; end if;
  if p_id is not null then
    update private.hr_successors x set note = v_note, by_user = (select auth.uid()), by_name = private.my_name(), updated_at = now()
    where x.id = p_id and x.organisation_id = p_org and private.hr_can_person(x.membership_id, 'hr.view') and x.membership_id is distinct from private.my_membership(p_org)
    returning x.id, x.membership_id into v_id, p_membership;
    if v_id is null then raise exception 'You cannot change this.' using errcode = '42501'; end if;
  else
    if p_membership = private.my_membership(p_org) then raise exception 'You cannot name yourself. Ask somebody else in HR.' using errcode = 'P0001'; end if;
    if private.membership_org(p_membership) is distinct from p_org or not private.hr_can_person(p_membership, 'hr.view') or private.hr_has_left(p_membership)
       or not coalesce(private.can_access_location(p_org, p_location), false) or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
      raise exception 'You cannot change this.' using errcode = '42501';
    end if;
    select j.name into v_name from public.job_positions j where j.id = p_position and j.organisation_id = p_org and j.archived_at is null;
    if v_name is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    insert into private.hr_successors (organisation_id, position_id, position_name, location_id, membership_id, note, by_user, by_name)
    values (p_org, p_position, v_name, p_location, p_membership, v_note, (select auth.uid()), private.my_name()) on conflict do nothing returning id into v_id;
    if v_id is null then raise exception 'This person is named for this position already.' using errcode = 'P0001'; end if;
  end if;
  perform private.hr_log(p_org, null, 'save_successors', null);
  return v_id;
end;
$$;

create function public.hr_remove_successor(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare x private.hr_successors;
begin
  select * into x from private.hr_successors where id = p_id for update;
  perform private.require_known(x.organisation_id);
  if not private.hr_can_person(x.membership_id, 'hr.view') or x.membership_id = private.my_membership(x.organisation_id) then
    raise exception 'You cannot change this.' using errcode = '42501';
  end if;
  if private.hr_held(x.organisation_id, 'contracts', null, x.membership_id) then raise exception 'This person''s records are being kept, so this can''t be removed now.' using errcode = 'P0001'; end if;
  delete from private.hr_successors where id = x.id;
  perform private.hr_log(x.organisation_id, null, 'save_successors', null);
end;
$$;

-- Nobody who has left is anybody's successor: gone the next night, unless their records are held.
create or replace function private.hr_purge_papers_and_growing(p_today date, p_limit integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from private.hr_successors x using public.memberships m
  where m.id = x.membership_id and (m.ends_on < p_today or m.deleted_at is not null) and not private.hr_held(x.organisation_id, 'contracts', null, x.membership_id);
  get diagnostics n = row_count;
  return n + private.hr_purge_contracts(p_today, p_limit) + private.hr_purge_growing(p_today, p_limit);
end;
$$;

revoke all on function private.hr_development_of(uuid, text), private.hr_growing_any(uuid), private.hr_growing_delete(uuid), private.hr_purge_papers_and_growing(date, integer) from public, anon, authenticated;
revoke all on function public.hr_paths(uuid), public.hr_save_position(uuid, uuid, jsonb, uuid[]), public.hr_save_wish(uuid, uuid), public.hr_add_step(uuid, text, date, uuid),
  public.hr_change_step(uuid, text), public.hr_successors(uuid), public.hr_save_successor(uuid, uuid, uuid, uuid, uuid, text), public.hr_remove_successor(uuid) from public, anon;
grant execute on function public.hr_paths(uuid), public.hr_save_position(uuid, uuid, jsonb, uuid[]), public.hr_save_wish(uuid, uuid), public.hr_add_step(uuid, text, date, uuid),
  public.hr_change_step(uuid, text), public.hr_successors(uuid), public.hr_save_successor(uuid, uuid, uuid, uuid, uuid, text), public.hr_remove_successor(uuid) to authenticated;
