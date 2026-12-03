-- Taventra Hub · Rota: a removal that a manager reverted before publishing was
-- never seen by the person, so it must not show on their "changes" list.
-- Adds shift_history.withdrawn_at, set by revert_rota_week, and hides withdrawn
-- removals from the person's own view of the history.

alter table public.shift_history add column withdrawn_at timestamptz;

do $patch$
declare
  def text := pg_get_functiondef('public.revert_rota_week(uuid, uuid, date)'::regprocedure);
  old_line text := 'update public.shift_history set announced_at = now() where id = r.id;
    v_restored := v_restored + 1;';
  new_line text := 'update public.shift_history set announced_at = now(), withdrawn_at = now() where id = r.id;
    v_restored := v_restored + 1;';
begin
  if position(old_line in def) = 0 then
    raise exception 'revert_rota_week: expected text not found';
  end if;
  execute replace(def, old_line, new_line);
end;
$patch$;

drop policy "Rota managers see the edit history at their properties; people see their announced removals"
  on public.shift_history;
create policy "Rota managers see the edit history at their properties; people see their announced removals"
  on public.shift_history for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (
      (coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
       and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
            or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)))
      or (action = 'cancelled' and was_published and announced_at is not null and withdrawn_at is null
          and coalesce((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a), false))
    )
  );
