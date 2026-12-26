-- Taventra Hub · A manager may add staff who work at another property of the business (owner, 26/12/2026).
-- Since 20270105100040 only somebody with access to all properties could, because sharing a place of
-- work is what puts a person within a manager's reach: role, access, dates, deleting, staff file, leave,
-- contract, clock-in PIN. Now the manager may, and the new place is marked:
--   employee_assignments.added_from_elsewhere: the place was added by somebody who did not manage the
--     person. It gives no reach over the person. Written by the database only.
--   The reach rules (can_manage_member, can_view_member, rls_manageable_members, and with it
--     rls_viewable_members; leave_request_managers) leave marked places out, for every permission. When
--     no other place of work is left, a marked one counts as any other, and the mark goes at the commit.
--   What the work at the property needs is allowed for that property only (rls_visiting_members,
--     can_manage_visitor): time and attendance there, swaps and claims of shifts there, the under-18 mark,
--     and the days somebody is away without the reason (rota_visitors_away). Shifts already go by property.
--   people_at_other_properties: names, job and properties of the people who can be added.
--   The person and the managers of the other property are told.
-- An invitation or import accepted by somebody who already works elsewhere follows the same rule.
-- Existing places are not marked: nothing changes for people already placed at two properties.
-- Tests: supabase/tests/other_property_staff_test.sql.
-- Functions that change in a few places are patched, after a check by md5 that they are the expected versions.
-- Gives up after three seconds instead of making everybody wait behind a long query; run it again then.
set local lock_timeout = '3s';

alter table public.employee_assignments add column added_from_elsewhere boolean not null default false;
comment on column public.employee_assignments.added_from_elsewhere is
  'Added by a manager who did not manage the person. Gives no reach over the person while another place of work exists. Set by the guard trigger and accept_invitation only.';

do $check$
declare x record;
begin
  for x in select * from (values
    ('private.can_view_member(uuid,text)', '7b8ca8b3e6077958631181fe4a2a0f72'),
    ('private.can_manage_member(uuid,text)', '6b5e0f3f42aa22875f99dcd1d36cbc02'),
    ('private.rls_manageable_members(text)', '4aff752dceadcbb0cca04637aa1692aa'),
    ('private.leave_request_managers(uuid,uuid)', 'ae53696e288a0a7a68c1ee91c4c05e20'),
    ('private.rota_team_members()', '14a9366511ba28e2a2ecfcc5a71920fd'),
    ('private.action_items_for(uuid,text[])', '932b6cb26742f6178ee3fa05642325e0'),
    ('private.shift_swap_before_write()', 'd4ec1324fa8d417606115c35f2ad4de6'),
    ('public.accept_invitation(text)', '44efc87121f816f343734cccc2217799'),
    ('public.add_time_entry(uuid,uuid,timestamptz,timestamptz,integer,text)', '019288452813088d535d87c6920b713c'),
    ('public.add_time_for_shift(uuid,text)', 'be7b8e87a34214c30942b5828e729575'),
    ('public.rota_timesheet_candidates(uuid,date)', 'fbbe3ab0102dc8457ac54c4de4b22e8a'),
    ('public.attendance_summary(uuid,date,date,integer)', '6d5250f1c787778803feed9e540e1e89'),
    ('public.overtime_summary(uuid,date,date)', 'a2dd44cfcd6c446e2dfee6aa9ac2f7ba')) v(f, h) loop
    if (select md5(prosrc) from pg_proc where oid = x.f::regprocedure) <> x.h then
      raise exception 'The function % is not the expected version; nothing changed.', x.f;
    end if;
  end loop;
end;
$check$;

-- Replaces text in a function, and stops when it is not there the expected number of times.
create function pg_temp.patch(p_fn text, p_old text, p_new text, p_times integer default 1) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn::regprocedure);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then
    raise exception 'Patch of % does not fit; nothing changed.', p_fn;
  end if;
  execute replace(d, p_old, p_new);
end $f$;

-- 1. Reach: a marked place gives none while the person has another place of work ----------------------
do $reach$
declare
  v_marked constant text := '(not theirs.added_from_elsewhere or not exists (
               select 1 from public.employee_assignments o
               where o.membership_id = theirs.membership_id and not o.added_from_elsewhere))';
begin
  perform pg_temp.patch('private.can_view_member(uuid,text)',
    E'              where theirs.membership_id = target.id\n',
    E'              where theirs.membership_id = target.id\n                and ' || v_marked || E'\n');
  perform pg_temp.patch('private.can_manage_member(uuid,text)',
    E'          where theirs.membership_id = target.id\n',
    E'          where theirs.membership_id = target.id\n            and ' || v_marked || E'\n');
  perform pg_temp.patch('private.rls_manageable_members(text)',
    E'  where me.user_id = (select auth.uid()) and me.status = ''active''\n',
    E'  where me.user_id = (select auth.uid()) and me.status = ''active''\n    and ' || v_marked || E'\n');
  perform pg_temp.patch('private.leave_request_managers(uuid,uuid)',
    E'          and theirs.membership_id = p_membership\n',
    E'          and theirs.membership_id = p_membership\n          and ' || v_marked || E'\n');
end;
$reach$;

-- 2. What the work at the second property needs -------------------------------------------------------
-- The people added from elsewhere at the places the caller runs, with the property: always use the pair.
create function private.rls_visiting_members(p_perm text)
returns table(membership_id uuid, location_id uuid)
language plpgsql stable security definer set search_path to '' as $$
#variable_conflict use_column
begin
  return query
  select distinct theirs.membership_id, theirs.location_id
  from public.memberships me
  join public.employee_assignments mine on mine.membership_id = me.id
  join public.employee_assignments theirs on theirs.location_id = mine.location_id and theirs.added_from_elsewhere
  where me.user_id = (select auth.uid()) and me.status = 'active'
    and theirs.membership_id <> me.id
    and me.organisation_id in (select private.rls_permission_orgs(p_perm))
    and (mine.department_id is null
         or theirs.department_id = mine.department_id
         or me.organisation_id in (select private.rls_permission_orgs('departments.access_all')))
    and theirs.membership_id not in (select private.rls_manageable_members(p_perm));
end;
$$;

create function private.can_manage_visitor(p_membership uuid, p_perm text, p_location uuid)
returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from private.rls_visiting_members(p_perm) v
                 where v.membership_id = p_membership and v.location_id = p_location);
$$;

create function private.rls_visitor_swaps()
returns setof uuid
language sql stable security definer set search_path to '' as $$
  select sw.id
  from private.rls_visiting_members('rota.manage') v
  join public.shift_swaps sw on sw.from_membership_id = v.membership_id
  join public.shifts s on s.id = sw.shift_id and s.location_id = v.location_id;
$$;

-- Days people added from elsewhere cannot work, for the rota of the caller's property: approved leave,
-- days off and times they are not available. Never the kind of leave, the reason or a note.
create function public.rota_visitors_away(p_org uuid, p_from date, p_to date)
returns table(membership_id uuid, kind text, starts_on date, ends_on date, weekday smallint, start_time time, end_time time)
language plpgsql stable security definer set search_path to '' as $$
#variable_conflict use_column
begin
  if not (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Choose a range of up to 400 days.' using errcode = '22023';
  end if;
  return query
  with v as (select distinct x.membership_id as mid from private.rls_visiting_members('rota.manage') x)
  select l.membership_id, 'leave'::text, l.starts_on, l.ends_on, null::smallint, null::time, null::time
  from public.leave_requests l join v on v.mid = l.membership_id
  where l.organisation_id = p_org and l.status = 'approved' and l.starts_on <= p_to and l.ends_on >= p_from
  union all
  select d.membership_id, 'day_off', d.day, d.day, null, null, null
  from public.rota_days_off d join v on v.mid = d.membership_id
  where d.organisation_id = p_org and d.day between p_from and p_to
  union all
  select a.membership_id, 'unavailable', a.starts_on, a.ends_on, a.weekday::smallint, a.start_time, a.end_time
  from public.availability a join v on v.mid = a.membership_id
  where a.organisation_id = p_org and a.status = 'approved'
    and (a.starts_on is null or a.starts_on <= p_to) and (a.ends_on is null or a.ends_on >= p_from);
end;
$$;

do $work$
declare
  x record;
  v_old text;
begin
  -- The under-18 mark (an age band, never a date of birth).
  perform pg_temp.patch('private.rota_team_members()',
    E'  select private.rls_manageable_members(''rota.manage'')\n',
    E'  select private.rls_manageable_members(''rota.manage'')\n  union\n  select v.membership_id from private.rls_visiting_members(''rota.manage'') v\n');

  -- Time at this property.
  perform pg_temp.patch('public.add_time_entry(uuid,uuid,timestamptz,timestamptz,integer,text)',
    'if not private.can_manage_member(p_membership, ''time.manage'')',
    E'if not (private.can_manage_member(p_membership, ''time.manage'')\n          or private.can_manage_visitor(p_membership, ''time.manage'', p_location))');
  perform pg_temp.patch('public.add_time_for_shift(uuid,text)',
    'if not private.can_manage_member(v_shift.membership_id, ''time.manage'') then',
    E'if not (private.can_manage_member(v_shift.membership_id, ''time.manage'')\n          or private.can_manage_visitor(v_shift.membership_id, ''time.manage'', v_shift.location_id)) then');
  perform pg_temp.patch('public.rota_timesheet_candidates(uuid,date)',
    'and private.can_manage_member(s.membership_id, ''time.manage'')',
    'and (private.can_manage_member(s.membership_id, ''time.manage'') or private.can_manage_visitor(s.membership_id, ''time.manage'', p_location))');
  perform pg_temp.patch('public.attendance_summary(uuid,date,date,integer)',
    'and private.can_view_member(sh.membership_id, ''time.manage'')',
    'and (private.can_view_member(sh.membership_id, ''time.manage'') or private.can_manage_visitor(sh.membership_id, ''time.manage'', p_location))');
  -- Absences and contracted hours belong to the person, not to this property: left empty.
  perform pg_temp.patch('public.attendance_summary(uuid,date,date,integer)',
    E'    (select count(*) from public.leave_requests lr join',
    E'    (select case when private.can_view_member(agg.membership_id, ''time.manage'') then count(*) end from public.leave_requests lr join');
  perform pg_temp.patch('public.overtime_summary(uuid,date,date)',
    'and private.can_view_member(te.membership_id, ''time.manage'')',
    'and (private.can_view_member(te.membership_id, ''time.manage'') or private.can_manage_visitor(te.membership_id, ''time.manage'', p_location))');
  perform pg_temp.patch('public.overtime_summary(uuid,date,date)',
    'left join public.rota_people rp on rp.membership_id = e.membership_id',
    E'left join public.rota_people rp on rp.membership_id = e.membership_id\n    and private.can_view_member(e.membership_id, ''time.manage'')');

  -- Swaps: the property is that of the shift offered.
  perform pg_temp.patch('private.shift_swap_before_write()',
    'or not private.can_manage_member(old.from_membership_id, ''rota.manage'')',
    E'or not (private.can_manage_member(old.from_membership_id, ''rota.manage'')\n               or private.can_manage_visitor(old.from_membership_id, ''rota.manage'', v_shift.location_id))');
  perform pg_temp.patch('private.shift_swap_before_write()',
    'or not private.can_manage_member(old.taker_membership_id, ''rota.manage'')',
    E'or not (private.can_manage_member(old.taker_membership_id, ''rota.manage'')\n               or private.can_manage_visitor(old.taker_membership_id, ''rota.manage'', v_shift.location_id))');

  -- Approving also moves the shift given back: at another property that takes reach over both people.
  perform pg_temp.patch('private.shift_swap_before_write()',
    E'      raise exception ''You cannot decide this request.'' using errcode = ''P0001'';\n    end if;\n',
E'      raise exception ''You cannot decide this request.'' using errcode = ''P0001'';
    end if;
    if new.status = ''approved'' and old.return_shift_id is not null
       and (select s.location_id from public.shifts s where s.id = old.return_shift_id) is distinct from v_shift.location_id
       and not (private.can_manage_member(old.from_membership_id, ''rota.manage'')
                and private.can_manage_member(old.taker_membership_id, ''rota.manage'')) then
      raise exception ''The shift given in return is at another property, so you cannot approve this swap. You can decline it, or ask somebody who manages both people.'' using errcode = ''P0001'';
    end if;
');

  -- The same people in the list of things to do.
  perform pg_temp.patch('private.action_items_for(uuid,text[])',
    'and s.membership_id in (select private.rls_viewable_members(''time.manage''))',
    E'and (s.membership_id in (select private.rls_viewable_members(''time.manage''))\n           or (s.membership_id, s.location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''time.manage'') v))');
  perform pg_temp.patch('private.action_items_for(uuid,text[])',
    'and te.membership_id in (select private.rls_viewable_members(''time.manage''))',
    E'and (te.membership_id in (select private.rls_viewable_members(''time.manage''))\n           or (te.membership_id, te.location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''time.manage'') v))');
  perform pg_temp.patch('private.action_items_for(uuid,text[])',
    'and c.membership_id in (select private.rls_manageable_members(''rota.manage''))',
    E'and (c.membership_id in (select private.rls_manageable_members(''rota.manage''))\n           or (c.membership_id, s.location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''rota.manage'') v))');
  perform pg_temp.patch('private.action_items_for(uuid,text[])',
    'and sw.from_membership_id in (select private.rls_manageable_members(''rota.manage''))',
    E'and (sw.from_membership_id in (select private.rls_manageable_members(''rota.manage''))\n           or (sw.from_membership_id, s.location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''rota.manage'') v))');

  -- Access rules of the tables: time (and its photos) by property, swaps by the property of the shift.
  for x in
    select p.tablename, p.policyname, p.qual, r.old, r.also
    from (values
      ('time_entries', 'SELECT', 'COALESCE((membership_id IN ( SELECT private.rls_viewable_members(''time.manage''::text) AS rls_viewable_members)), false)',
        '(membership_id, location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''time.manage'') v)'),
      ('time_entries', 'UPDATE', 'COALESCE((membership_id IN ( SELECT private.rls_manageable_members(''time.manage''::text) AS rls_manageable_members)), false)',
        '(membership_id, location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''time.manage'') v)'),
      ('clock_photos', 'SELECT', '(membership_id IN ( SELECT private.rls_manageable_members(''time.manage''::text) AS rls_manageable_members))',
        '(membership_id, location_id) in (select v.membership_id, v.location_id from private.rls_visiting_members(''time.manage'') v)'),
      ('shift_swaps', 'SELECT', 'COALESCE((from_membership_id IN ( SELECT private.rls_viewable_members(''rota.manage''::text) AS rls_viewable_members)), false)',
        'id in (select private.rls_visitor_swaps())'),
      ('shift_swaps', 'UPDATE', 'COALESCE((from_membership_id IN ( SELECT private.rls_manageable_members(''rota.manage''::text) AS rls_manageable_members)), false)',
        'id in (select private.rls_visitor_swaps())')) r(tb, cmd, old, also)
    left join pg_policies p on p.schemaname = 'public' and p.tablename = r.tb and p.cmd = r.cmd
  loop
    if x.qual is null or (length(x.qual) - length(replace(x.qual, x.old, ''))) / length(x.old) <> 1 then
      raise exception 'The access rule on % does not fit; nothing changed.', x.tablename;
    end if;
    execute format('alter policy %I on public.%I using (%s)', x.policyname, x.tablename,
                   replace(x.qual, x.old, '(' || x.old || ' or coalesce(' || x.also || ', false))'));
  end loop;
end;
$work$;

-- 3. Adding somebody ----------------------------------------------------------------------------------
-- Works at another property of the business, active and not leaving today or before, and without access
-- to all properties. The caller's rights at the place, and a role no higher than they may grant, are
-- checked by private.can_change_assignment.
create function private.can_add_from_elsewhere(p_membership uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.memberships m
    where m.id = p_membership and m.status = 'active' and m.deleted_at is null
      and (m.ends_on is null or m.ends_on >= private.org_today(m.organisation_id))
      and private.has_permission(m.organisation_id, 'people.manage')
      and not exists (select 1 from public.role_permissions rp
                      where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
      and exists (select 1 from public.employee_assignments ea
                  where ea.membership_id = m.id and ea.location_id <> p_location and not ea.added_from_elsewhere));
$$;

-- Somebody who is only a visitor at this property: every place they have there is marked.
create function private.is_visitor_at(p_membership uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce(bool_and(ea.added_from_elsewhere), false)
  from public.employee_assignments ea
  where ea.membership_id = p_membership and ea.location_id = p_location;
$$;

create or replace function private.employee_assignment_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE')
     and not private.can_change_assignment(old.organisation_id, old.membership_id, old.location_id, old.department_id) then
    raise exception 'You can''t change this person''s access here.' using errcode = '42501';
  end if;
  if tg_op in ('INSERT', 'UPDATE')
     and not private.can_change_assignment(new.organisation_id, new.membership_id, new.location_id, new.department_id) then
    raise exception 'You can''t give access to that property or department.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    -- A visitor moved to another department here is still a visitor, whoever moves them. Only taking
    -- them out of the property and adding them again puts its manager in charge.
    new.added_from_elsewhere := not private.can_manage_member(new.membership_id, 'people.manage');
    if not new.added_from_elsewhere then
      new.added_from_elsewhere := private.is_visitor_at(new.membership_id, new.location_id);
    elsif not private.can_add_from_elsewhere(new.membership_id, new.location_id) then
      raise exception 'This person cannot be added here. Ask someone with access to all properties to add them.'
        using errcode = '42501', hint = 'person_out_of_reach';
    end if;
  end if;
  -- The home workplace says where somebody belongs: never the place added by another property's manager.
  if tg_op = 'INSERT' and new.added_from_elsewhere then
    new.is_primary := false;
  elsif tg_op = 'UPDATE' and new.is_primary and not old.is_primary
        and not private.can_manage_member(new.membership_id, 'people.manage') then
    new.is_primary := false;
  end if;
  return coalesce(new, old);
end;
$function$;

-- As before, but a marked place becomes the home only when there is no other.
create or replace function private.ensure_home_row(p_membership uuid, p_location uuid)
returns void
language sql
security definer
set search_path to ''
as $function$
  update public.employee_assignments ea set is_primary = true
  where ea.id = (select x.id from public.employee_assignments x
                 where x.membership_id = p_membership
                 order by x.added_from_elsewhere, (x.location_id = p_location) desc, x.is_main_department desc, x.created_at, x.id
                 limit 1)
    and private.has_permission(ea.organisation_id, 'people.manage')
    and not exists (select 1 from public.employee_assignments y
                    where y.membership_id = p_membership and y.is_primary);
$function$;

-- A job position belongs to a place of work: whoever may change that place sets it. Before, anybody who
-- shared one place with the person could change the position at every other.
create or replace function public.assignment_set_job_position(p_assignment uuid, p_position uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.employee_assignments;
begin
  select * into a from public.employee_assignments where id = p_assignment;
  if a.id is null or (select auth.uid()) is null
     or not coalesce(private.can_change_assignment(a.organisation_id, a.membership_id, a.location_id, a.department_id), false) then
    raise exception 'You do not have permission to change this person''s position.' using errcode = '42501';
  end if;
  if p_position is not null and p_position is distinct from a.job_position_id and not exists (
       select 1 from public.job_positions p
       where p.id = p_position and p.organisation_id = a.organisation_id and p.archived_at is null) then
    raise exception 'That job position is not available.' using errcode = 'P0001';
  end if;
  update public.employee_assignments set job_position_id = p_position where id = a.id;
end;
$function$;

-- Somebody who already works elsewhere and accepts an invitation: the same mark, unless the invitation
-- came from somebody with access to all properties.
do $accept$
begin
  -- Hired again after being deleted, by a property that was not their own: they start there like anybody
  -- new. The places from before stay in the audit log and on the Deleted people page only.
  perform pg_temp.patch('public.accept_invitation(text)',
    E'      where membership_id = v_existing.id and restored_at is null;\n',
E'      where membership_id = v_existing.id and restored_at is null;
      if v_inv.location_id is not null and not exists (
           select 1 from public.employee_assignments ea
           where ea.membership_id = v_existing.id and ea.location_id = v_inv.location_id and not ea.added_from_elsewhere) then
        delete from public.employee_assignments ea where ea.membership_id = v_existing.id;
      end if;
');
  perform pg_temp.patch('public.accept_invitation(text)', E'  v_slug text;\nbegin', E'  v_slug text;\n  v_elsewhere boolean;\nbegin');
  perform pg_temp.patch('public.accept_invitation(text)', E'  if v_inv.location_id is not null then\n',
E'  if v_inv.location_id is not null then
    v_elsewhere := exists (select 1 from public.employee_assignments ea
                           where ea.membership_id = v_membership and ea.location_id <> v_inv.location_id and not ea.added_from_elsewhere)
      and not exists (select 1 from public.employee_assignments ea
                      where ea.membership_id = v_membership and ea.location_id = v_inv.location_id and not ea.added_from_elsewhere)
      and not exists (select 1 from public.memberships i
                      join public.role_permissions rp on rp.role_id = i.role_id and rp.permission_key = ''locations.access_all''
                      where i.organisation_id = v_inv.organisation_id and i.user_id = v_inv.invited_by and i.status = ''active'');
');
  perform pg_temp.patch('public.accept_invitation(text)',
    'job_position_id, is_primary, is_main_department)', 'job_position_id, is_primary, is_main_department, added_from_elsewhere)');
  perform pg_temp.patch('public.accept_invitation(text)',
    E'            not exists (select 1 from public.employee_assignments ea\n                        where ea.membership_id = v_membership and ea.is_primary),',
    E'            not v_elsewhere and not exists (select 1 from public.employee_assignments ea\n                        where ea.membership_id = v_membership and ea.is_primary),');
  perform pg_temp.patch('public.accept_invitation(text)',
    E'                and ea.is_main_department))\n', E'                and ea.is_main_department), v_elsewhere)\n');
  perform pg_temp.patch('public.accept_invitation(text)', 'job_position_id, is_primary)', 'job_position_id, is_primary, added_from_elsewhere)');
  perform pg_temp.patch('public.accept_invitation(text)', 'v_inv.job_position_id, false', 'v_inv.job_position_id, false, v_elsewhere');
end;
$accept$;

-- When the last place of their own goes, the marked places left become their own, for good: otherwise a
-- third property's unmarked place would later take the person away from the manager they have now.
-- Checked at the commit, so that taking a place out and putting it back in one request changes nothing.
-- The person's membership is locked while a place is added or removed: two managers acting at the same
-- moment wait for one another, and each sees what the other did. (Archiving a property or department
-- removes no place, and so ends nothing.)
create function private.assignment_lock_person()
returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform 1 from public.memberships m where m.id = coalesce(new.membership_id, old.membership_id) for no key update;
  return coalesce(new, old);
end;
$$;
revoke all on function private.assignment_lock_person() from public, anon, authenticated;
-- The name puts it before the guard, which reads the person's other places.
create trigger employee_assignments_a_lock before insert or delete on public.employee_assignments
  for each row execute function private.assignment_lock_person();

create function private.assignment_becomes_own()
returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  update public.employee_assignments ea set added_from_elsewhere = false
  where ea.membership_id = old.membership_id and ea.added_from_elsewhere
    and (not exists (select 1 from public.employee_assignments o
                     where o.membership_id = old.membership_id and not o.added_from_elsewhere)
         -- Their own place at one property goes and a marked one there stays: still that property's own.
         or (ea.location_id = old.location_id
             and not exists (select 1 from public.employee_assignments o
                             where o.membership_id = old.membership_id and o.location_id = old.location_id
                               and not o.added_from_elsewhere)));
  return null;
end;
$$;
revoke all on function private.assignment_becomes_own() from public, anon, authenticated;
create constraint trigger employee_assignments_becomes_own after delete on public.employee_assignments
  deferrable initially deferred
  for each row when (not old.added_from_elsewhere) execute function private.assignment_becomes_own();

-- 4. Telling people -----------------------------------------------------------------------------------
-- Once for each person and property, however many departments, and not when they already worked there.
create function private.second_property_notify()
returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  a record;
  v_person uuid;
  v_name text;
  v_place text;
  v_to uuid;
begin
  for a in
    select distinct n.organisation_id, n.membership_id, n.location_id from added n
    where n.added_from_elsewhere
      and not exists (select 1 from public.employee_assignments ea
                      where ea.membership_id = n.membership_id and ea.location_id = n.location_id
                        and ea.id not in (select x.id from added x))
  loop
    select m.user_id, private.person_name(p.preferred_name, p.full_name) into v_person, v_name
    from public.memberships m left join public.profiles p on p.id = m.user_id where m.id = a.membership_id;
    select l.name into v_place from public.locations l where l.id = a.location_id;
    perform private.notify(a.organisation_id, v_person, 'people.second_property',
      'You now also work at ' || v_place, 'Your other workplace stays as it was.', '/me');
    for v_to in
      with managers as (
        select m.id, m.user_id,
               exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all') as everywhere,
               exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all') as every_department
        from public.memberships m
        where m.organisation_id = a.organisation_id and m.status = 'active' and m.id <> a.membership_id
          and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'people.manage')
      ), there as (
        select distinct g.user_id
        from managers g
        join public.employee_assignments mine on mine.membership_id = g.id
        join public.employee_assignments theirs on theirs.location_id = mine.location_id
         and theirs.membership_id = a.membership_id and not theirs.added_from_elsewhere
        where not g.everywhere
          and (mine.department_id is null or g.every_department or mine.department_id = theirs.department_id)
      )
      select t.user_id from there t
      union
      -- Nobody manages the other property: whoever manages every property is told instead.
      select g.user_id from managers g where g.everywhere and not exists (select 1 from there)
    loop
      perform private.notify(a.organisation_id, v_to, 'people.second_property',
        coalesce(v_name, 'A colleague') || ' now also works at ' || v_place,
        'The manager there plans their work at that property only. You still manage the person.',
        '/settings/people/' || a.membership_id);
    end loop;
  end loop;
  return null;
end;
$$;
revoke all on function private.second_property_notify() from public, anon, authenticated;
create trigger employee_assignments_second_property after insert on public.employee_assignments
  referencing new table as added for each statement execute function private.second_property_notify();

-- 5. Finding somebody ---------------------------------------------------------------------------------
-- Names, job and properties only: never an email address or anything else about the person.
create function public.people_at_other_properties(p_org uuid, p_location uuid, p_search text default null)
returns table(membership_id uuid, full_name text, job text, properties text[])
language plpgsql stable security definer set search_path to '' as $$
#variable_conflict use_column
declare
  -- Accents don't matter: "zoe" finds "Zoë".
  v_words text[] := regexp_split_to_array(regexp_replace(normalize(lower(btrim(left(coalesce(p_search, ''), 80))), nfd), '[\u0300-\u036f]', 'g'), '\s+');
begin
  if (select auth.uid()) is null or not private.has_permission(p_org, 'people.manage')
     or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org)
     or not private.can_access_location(p_org, p_location) then
    raise exception 'You can''t add people there.' using errcode = '42501';
  end if;
  return query
  with grantable as materialized (
    select r.id, r.name from public.roles r
    where r.organisation_id = p_org and private.holds_all_role_permissions(r.id)
      and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'locations.access_all')
  ), found as (
    select m.id, private.person_name(p.preferred_name, p.full_name) as name, g.name as role_name
    from public.memberships m
    join grantable g on g.id = m.role_id
    left join public.profiles p on p.id = m.user_id
    where m.organisation_id = p_org and m.user_id <> (select auth.uid())
      and private.can_add_from_elsewhere(m.id, p_location)
      and not exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id and ea.location_id = p_location)
  )
  select f.id, f.name,
         coalesce((select j.name from public.employee_assignments ea join public.job_positions j on j.id = ea.job_position_id
                   where ea.membership_id = f.id order by ea.is_primary desc, ea.is_main_department desc, ea.created_at, ea.id limit 1),
                  f.role_name),
         array(select distinct l.name from public.employee_assignments ea join public.locations l on l.id = ea.location_id
               where ea.membership_id = f.id order by 1)
  from found f
  where not exists (select 1 from unnest(v_words) w where position(w in regexp_replace(normalize(lower(coalesce(f.name, '')), nfd), '[\u0300-\u036f]', 'g')) = 0)
  order by lower(f.name), f.id
  limit 51; -- the page shows 50 and says that there are more
end;
$$;

revoke all on function private.rls_visiting_members(text) from public, anon;
revoke all on function private.can_manage_visitor(uuid, text, uuid) from public, anon;
revoke all on function private.rls_visitor_swaps() from public, anon;
revoke all on function private.can_add_from_elsewhere(uuid, uuid) from public, anon;
revoke all on function private.is_visitor_at(uuid, uuid) from public, anon;
revoke all on function public.rota_visitors_away(uuid, date, date) from public, anon;
revoke all on function public.people_at_other_properties(uuid, uuid, text) from public, anon;
grant execute on function private.rls_visiting_members(text) to authenticated;
grant execute on function private.can_manage_visitor(uuid, text, uuid) to authenticated;
grant execute on function private.rls_visitor_swaps() to authenticated;
grant execute on function private.can_add_from_elsewhere(uuid, uuid) to authenticated;
grant execute on function private.is_visitor_at(uuid, uuid) to authenticated;
grant execute on function public.rota_visitors_away(uuid, date, date) to authenticated, service_role;
grant execute on function public.people_at_other_properties(uuid, uuid, text) to authenticated, service_role;
