-- Taventra Hub · Events: reader options give each person's department ids (06/12/2026).
--
-- The picker's department filter matched people by department name, so two departments with
-- the same name (one for the whole business, one for this property) could not be told apart.
-- Each person now also carries department_ids (same rows as the names), and the picker filters
-- by id. Started from the live definition (20261206100600); nothing else changes.

create or replace function public.ev_reader_options(p_organisation_id uuid, p_event_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_loc uuid;
  v_scoped boolean := coalesce((select md.department_scoped from public.modules md where md.key = 'events'), true);
begin
  select e.location_id into v_loc from public.ev_events e
  where e.id = p_event_id and e.organisation_id = p_organisation_id;
  if v_loc is null or not private.ev_can_write_sheet(p_organisation_id, v_loc) then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'name', d.name,
               'events_open', not v_scoped
                 or not exists (select 1 from public.department_modules dm where dm.department_id = d.id)
                 or exists (select 1 from public.department_modules dm
                            where dm.department_id = d.id and dm.module_key = 'events'))
             order by lower(d.name), d.id)
      from public.departments d
      where d.organisation_id = p_organisation_id and d.archived_at is null
        and (d.location_id is null or d.location_id = v_loc)), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'departments', x.departments,
                                          'department_ids', x.department_ids,
                                          'events_open', x.events_open)
             order by lower(x.name), x.id)
      from (
        select p.id, coalesce(nullif(btrim(p.preferred_name), ''), nullif(btrim(p.full_name), ''), 'Team member') as name,
               coalesce((
                 select jsonb_agg(distinct d.name order by d.name)
                 from public.employee_assignments ea
                 join public.departments d on d.id = ea.department_id and d.archived_at is null
                 where ea.membership_id = m.id and ea.location_id = v_loc), '[]'::jsonb) as departments,
               coalesce((
                 select jsonb_agg(distinct d.id)
                 from public.employee_assignments ea
                 join public.departments d on d.id = ea.department_id and d.archived_at is null
                 where ea.membership_id = m.id and ea.location_id = v_loc), '[]'::jsonb) as department_ids,
               coalesce(private.person_module_ok(p_organisation_id, m.user_id, 'events'), false) as events_open
        from public.memberships m
        join public.profiles p on p.id = m.user_id
        where m.organisation_id = p_organisation_id and m.status = 'active'
          and private.can_own_incident(p_organisation_id, v_loc, m.user_id)
      ) x), '[]'::jsonb));
end;
$function$;
