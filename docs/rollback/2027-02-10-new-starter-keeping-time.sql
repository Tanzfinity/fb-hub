-- Rollback of 20270210100020_new_starter_keeping_time.sql: the plan and check-ins of a new starter go 365 days after the first 90 days, or after leaving, for every business.
-- THE TIMES THAT BUSINESSES CHOSE ARE LOST, AND A HOLD NO LONGER KEEPS CHECK-INS: the next night deletes what a longer time or a hold kept. Look first:
--   select r.organisation_id, r.months from private.hr_retention r where r.kind = 'new_starters';
--   select c.membership_id from public.ns_checkins c join private.hr_holds h on h.membership_id = c.membership_id and h.released_at is null;
-- To keep them, stop the job as well: select cron.unschedule('ns-purge');
-- Put the app back first: it asks for ns_keep_months().
CREATE OR REPLACE FUNCTION private.ns_purge()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.ns_checkins c
  using public.memberships m
  where m.id = c.membership_id
    and (coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date, (m.created_at at time zone 'Europe/London')::date) + 90 + 365 < private.org_today(m.organisation_id)
         or (m.ends_on is not null and m.ends_on + 365 < private.org_today(m.organisation_id)));
  delete from public.ns_plans p
  using public.memberships m
  where m.id = p.membership_id
    and (coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date, (m.created_at at time zone 'Europe/London')::date) + 90 + 365 < private.org_today(m.organisation_id)
         or (m.ends_on is not null and m.ends_on + 365 < private.org_today(m.organisation_id)));
end;
$function$;
drop function private.ns_over();
drop function public.ns_keep_months(uuid);
drop function public.ns_set_keep_months(uuid, integer, integer);
delete from private.hr_retention where kind = 'new_starters';
delete from private.hr_retention_kinds where kind = 'new_starters';
