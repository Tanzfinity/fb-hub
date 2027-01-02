-- Rollback of 20270205100010_business_stays.sql. Nothing is lost by it: the triggers hold no data.
drop trigger if exists real_stays_real on public.organisations;
drop trigger if exists a_never_emptied on public.organisations;
drop trigger if exists a_never_emptied on public.locations;
drop trigger if exists a_never_emptied on public.memberships;
drop trigger if exists a_same_business on public.organisations;
drop trigger if exists a_same_business on public.locations;
drop trigger if exists a_same_business on public.departments;
drop trigger if exists a_same_business on public.memberships;
drop trigger if exists a_department_stays on public.departments;
drop trigger if exists a_never_emptied on public.departments;
drop trigger if exists a_business_stays on public.organisations;
drop trigger if exists a_property_stays on public.locations;
drop trigger if exists a_person_stays on public.memberships;
drop function if exists private.same_business();
drop function if exists private.real_stays_real();
drop function if exists private.never_emptied();
drop function if exists private.property_or_person_stays();
drop function if exists private.business_stays();

-- This brings back the deletion of hotel figures after 400 days. Leave it out to keep them.
create or replace function private.pms_purge() returns void
language sql security definer set search_path = '' as $$
  delete from private.pms_sync_log where ran_at < now() - interval '30 days';
  delete from public.pms_daily_figures where day < (now() at time zone 'Europe/London')::date - 400;
  delete from private.pms_sync_jobs where queued_at < now() - interval '2 days';
$$;
