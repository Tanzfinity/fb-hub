-- Taventra Hub · The refusals log is read by the bar and the restaurant (22/12/2026).
-- Before: every manager with fnb.refusals_view read and reviewed every refusal at their property.
-- Now that permission counts for whole-property and all-access people and the property's bar and
-- restaurant (foh) departments (private.rls_refusal_locations). Anyone who may record a refusal
-- still records, and still reads and adds notes to their own.
-- Previous definitions: 20261213002400_fnb_refusals.
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql.

create function private.fnb_sees_refusals(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.fnb_can(p_org, p_location, 'fnb.refusals_view')
     and exists (select 1 from private.rls_refusal_locations() k
                 where k.organisation_id = p_org and k.location_id = p_location);
$$;
revoke all on function private.fnb_sees_refusals(uuid, uuid) from public, anon, authenticated;

alter policy "Managers see refusals at their properties; staff see their own" on public.fnb_refusals using (
  coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
  and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
       or coalesce((organisation_id, location_id) in
            (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  and ((coalesce(organisation_id in (select private.rls_permission_orgs('fnb.refusals_view')), false)
        and coalesce((organisation_id, location_id) in
              (select k.organisation_id, k.location_id from private.rls_refusal_locations() k), false))
       or (recorded_by = (select auth.uid())
           -- Someone who may record refusals, with either permission, always reads their own.
           and (coalesce(organisation_id in (select private.rls_permission_orgs('fnb.refusals_record')), false)
                or coalesce(organisation_id in (select private.rls_permission_orgs('fnb.refusals_view')), false)))));

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('public.fnb_review_refusal(uuid, uuid)',
     'private.fnb_can(p_org, v.location_id, ''fnb.refusals_view'')', 'private.fnb_sees_refusals(p_org, v.location_id)'),
    ('public.fnb_add_refusal_note(uuid, uuid, text)',
     'private.fnb_can(p_org, v.location_id, ''fnb.refusals_view'')', 'private.fnb_sees_refusals(p_org, v.location_id)')
  ) v(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
