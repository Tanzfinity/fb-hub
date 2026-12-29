-- Taventra Hub · Modules by department: only for departments at a property the person works at (code audit M3).
-- set_department_modules checked that the department belonged to the business, not to the caller's property.
-- set_departments_modules calls it for every department sent, in one transaction, so one wrong one changes nothing.
-- A department that belongs to no property takes access to all properties (can_access_location of no property).
do $p$
declare
  v_def text := pg_get_functiondef('public.set_department_modules(uuid, uuid, text[])'::regprocedure);
  c_place constant text := '  if not exists (select 1 from public.departments where id = p_department and organisation_id = p_org) then';
begin
  if (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.set_department_modules has changed: the place for the check was not found once';
  end if;
  execute replace(v_def, c_place, '  if not exists (select 1 from public.departments d where d.id = p_department and d.organisation_id = p_org
                 and private.can_access_location(p_org, d.location_id)) then');
end;
$p$;
