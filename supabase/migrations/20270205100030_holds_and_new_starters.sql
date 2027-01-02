-- Taventra Hub · Two clean-ups deleted more than the screen says (found in the review of stage 1 of the data safety plan, 01/01/2027).
-- 1. "Kept for longer" in HR set-up says that records of these people are not deleted. Closed cases and plans for changes that name them were:
--    both looked only for a hold on the case or plan itself. Now a hold on anybody named in one keeps it.
-- 2. A new starter's plan and check-ins were deleted the same night when no start date was entered. Now the day they joined counts instead.
-- Nothing is deleted sooner than before. Roll back: docs/rollback/2027-02-05-holds-and-new-starters.sql

CREATE OR REPLACE FUNCTION private.hr_purge_cases(p_today date, p_limit integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
  with due as (
    select c.id from private.hr_cases c
    where c.state = 'closed' and c.closed_on + make_interval(months => greatest(private.hr_keep_months(c.organisation_id, 'cases'), coalesce(c.keep_months, 0))) < p_today
      and not private.hr_held(c.organisation_id, 'cases', c.id, null)
      and not exists (select 1 from private.hr_case_people p join public.memberships m on m.user_id = p.user_id and m.organisation_id = c.organisation_id
                      join private.hr_holds h on h.membership_id = m.id and h.released_at is null where p.case_id = c.id)
    order by c.closed_on, c.id limit greatest(coalesce(p_limit, 500), 1) for update of c skip locked
  ), gone as (delete from private.hr_cases c using due where c.id = due.id returning c.id)
  select count(*) into n from gone;
  insert into private.storage_purge_queue (bucket_id, path)
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id = 'hr-case-files' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from private.hr_case_files f where f.path = o.name)
  on conflict (bucket_id, path) where done_at is null do nothing;
  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION private.hr_purge_changes(p_today date, p_limit integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
  -- Everybody who could open it has left: closed today, so that its keeping time can end.
  update private.hr_changes c set state = 'closed', closed_on = p_today
  where c.state = 'open' and not exists (select 1 from private.hr_changes_handlers h where h.change_id = c.id and h.removed_on is null);
  with due as (
    select c.id from private.hr_changes c
    where c.state = 'closed' and c.closed_on + make_interval(months => greatest(private.hr_keep_months(c.organisation_id, 'changes'), coalesce(c.keep_months, 0))) < p_today
      and not private.hr_held(c.organisation_id, 'changes', c.id, null)
      and not exists (select 1 from private.hr_changes_people p join public.memberships m on m.user_id = p.user_id and m.organisation_id = c.organisation_id
                      join private.hr_holds h on h.membership_id = m.id and h.released_at is null where p.change_id = c.id)
    order by c.closed_on, c.id limit greatest(coalesce(p_limit, 500), 1) for update of c skip locked
  ), gone as (delete from private.hr_changes c using due where c.id = due.id returning c.id)
  select count(*) into n from gone;
  return n;
end;
$function$;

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
