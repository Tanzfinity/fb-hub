-- Rollback of 20270205100030_holds_and_new_starters.sql: the earlier definitions. Cases of a person on hold can be deleted again.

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
    and (m.starts_on is null
         or m.starts_on + 90 + 365 < private.org_today(m.organisation_id)
         or (m.ends_on is not null and m.ends_on + 365 < private.org_today(m.organisation_id)));
  delete from public.ns_plans p
  using public.memberships m
  where m.id = p.membership_id
    and (m.starts_on is null
         or m.starts_on + 90 + 365 < private.org_today(m.organisation_id)
         or (m.ends_on is not null and m.ends_on + 365 < private.org_today(m.organisation_id)));
end;
$function$;
