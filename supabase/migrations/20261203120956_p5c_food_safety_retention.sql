-- F&B Hub · Phase 5c · How long food safety records are kept.
--
-- organisations.food_safety_retention_months: empty means keep everything (default);
-- otherwise 12 to 120 months, chosen by the business (no fixed legal period was found
-- for these records; see COMPLIANCE_CHECKLIST 4.4). Owners (org.manage) set it.
-- public.fs_purge_expired() deletes temperature readings, deliveries and cleaning
-- sign-offs older than that, and returns the photo paths so the app can delete the
-- files. With p_dry_run (default) it only counts. Each deletion is written to the
-- audit log with the numbers removed. Corrective actions and issues are kept.
-- Deletion is started by an owner in the app; there is no scheduled job yet.

alter table public.organisations
  add column food_safety_retention_months int
  check (food_safety_retention_months is null or food_safety_retention_months between 12 and 120);
grant update (food_safety_retention_months) on public.organisations to authenticated;

create or replace function public.fs_purge_expired(p_org uuid, p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_months int;
  v_cutoff timestamptz;
  v_temps int;
  v_deliveries int;
  v_signoffs int;
  v_photos text[];
begin
  if not private.has_permission(p_org, 'org.manage') or not private.module_member(p_org, 'food_safety') then
    raise exception 'Only an owner can delete food safety records.' using errcode = '42501';
  end if;
  select food_safety_retention_months into v_months from public.organisations where id = p_org;
  if v_months is null then
    raise exception 'Choose how long to keep food safety records first.' using errcode = 'P0001';
  end if;
  v_cutoff := now() - make_interval(months => v_months);

  if p_dry_run then
    select count(*) into v_temps from public.fs_temperature_logs where organisation_id = p_org and recorded_at < v_cutoff;
    select count(*) into v_deliveries from public.fs_deliveries where organisation_id = p_org and recorded_at < v_cutoff;
    select count(*) into v_signoffs from public.fs_cleaning_signoffs where organisation_id = p_org and signed_at < v_cutoff;
    return jsonb_build_object('cutoff', v_cutoff, 'temperatures', v_temps, 'deliveries', v_deliveries,
                              'signoffs', v_signoffs, 'photos', '[]'::jsonb);
  end if;

  with d as (delete from public.fs_temperature_logs where organisation_id = p_org and recorded_at < v_cutoff
             returning photo_path)
  select count(*), coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}') into v_temps, v_photos from d;
  with d as (delete from public.fs_deliveries where organisation_id = p_org and recorded_at < v_cutoff
             returning photo_path)
  select count(*), v_photos || coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}')
    into v_deliveries, v_photos from d;
  with d as (delete from public.fs_cleaning_signoffs where organisation_id = p_org and signed_at < v_cutoff
             returning photo_path)
  select count(*), v_photos || coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}')
    into v_signoffs, v_photos from d;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'food_safety_retention', p_org,
          jsonb_build_object('kept_months', v_months, 'cutoff', v_cutoff, 'temperatures', v_temps,
                             'deliveries', v_deliveries, 'signoffs', v_signoffs,
                             'photos', coalesce(array_length(v_photos, 1), 0)));

  return jsonb_build_object('cutoff', v_cutoff, 'temperatures', v_temps, 'deliveries', v_deliveries,
                            'signoffs', v_signoffs, 'photos', to_jsonb(v_photos));
end;
$$;
revoke all on function public.fs_purge_expired(uuid, boolean) from public, anon;
grant execute on function public.fs_purge_expired(uuid, boolean) to authenticated;
