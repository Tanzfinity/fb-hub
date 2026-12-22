-- Taventra Hub · Clocking is set up by people who run the whole property (22/12/2026).
-- Before: anyone with time.manage at the property, so one department's manager, could make a new kiosk
-- link (which stops the one in use), a new QR code, or change how everybody clocks in.
-- Now the kiosk link, the QR code and the clocking settings are changed only by people who cover the
-- whole property. Reading them, clocking in and approving time entries do not change.
-- Previous definitions: 20261202175210_time_attendance (private.require_time_manager, called only by
-- create_kiosk_link and rotate_clock_qr, and the clock_settings policies).
-- Rollback: docs/rollback/2026-12-22-department-home-security-fixes.sql.

create or replace function private.require_time_manager(p_location uuid)
returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  select organisation_id into v_org from public.locations where id = p_location;
  if v_org is null or not coalesce(private.module_member(v_org, 'time_attendance')
       and private.has_permission(v_org, 'time.manage')
       and private.can_access_location(v_org, p_location)
       and exists (select 1 from private.rls_whole_property_locations() w
                   where w.organisation_id = v_org and w.location_id = p_location), false) then
    raise exception 'You cannot set up clocking for this property.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

do $p$
declare
  r record;
  c_whole constant text := 'coalesce((organisation_id, location_id) in (select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)';
  v_n int := 0;
begin
  for r in select p.polname, pg_get_expr(p.polqual, p.polrelid) as u, pg_get_expr(p.polwithcheck, p.polrelid) as w
           from pg_catalog.pg_policy p
           where p.polrelid = 'public.clock_settings'::regclass
             and p.polname in ('Time managers change clocking for their properties', 'Time managers set up clocking for their properties')
  loop
    -- The update's check was "true": a row could be moved to another property. It now keeps the rule.
    execute format('alter policy %I on public.clock_settings%s with check ((%s) and %s)', r.polname,
      case when r.u is not null then format(' using ((%s) and %s)', r.u, c_whole) else '' end,
      coalesce(r.u, r.w), c_whole);
    v_n := v_n + 1;
  end loop;
  if v_n <> 2 then
    raise exception 'Expected 2 clock_settings policies, found %', v_n;
  end if;
end;
$p$;
