-- Taventra Hub · Before somebody is deleted, their manager is told when they have approved hours or paid leave without a pay rate (end-to-end check, 01/01/2027).
-- Payroll stops when approved hours or paid leave have no rate (public.payroll_checks), also for somebody who left. The rate can be added afterwards on Pay & payroll, by pay.manage with two-step
-- sign-in as before; this function only answers whether it is missing: the first day and the number of days, never an amount.
-- Who may ask is who may delete the person (public.delete_member). The last 62 days, the longest period of a payroll file, and for leave
-- that is approved already the next 62 too.
-- Roll back: docs/rollback/2027-02-09-hours-without-rate.sql
create function public.hours_without_rate(p_membership uuid) returns table (days integer, first_day date)
language plpgsql stable security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership and deleted_at is null;
  if not found or not private.is_org_member(m.organisation_id) then raise exception 'Person not found.' using errcode = 'P0002'; end if;
  if not private.has_permission(m.organisation_id, 'people.manage') or not private.can_manage_member(m.id, 'people.manage') then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  -- Without pay in Taventra Hub nobody has a rate, and nothing is missing.
  if not private.module_enabled(m.organisation_id, 'hr_pay') or not private.module_enabled(m.organisation_id, 'time_attendance') then return; end if;
  return query
    select count(distinct x.d)::int, min(x.d)
    from (select (t.clock_in_at at time zone 'Europe/London')::date as d from public.time_entries t
          where t.membership_id = m.id and t.status = 'approved' and t.clock_in_at > now() - interval '63 days'
          union all
          select l.leave_date from private.paid_leave_days_of(m.organisation_id, array[m.id], private.org_today(m.organisation_id) - 62, private.org_today(m.organisation_id) + 62) l) x
    where x.d >= private.org_today(m.organisation_id) - 62
      and not exists (select 1 from private.pay_rates r where r.membership_id = m.id and r.effective_from <= x.d)
    having count(*) > 0;
end $$;
revoke all on function public.hours_without_rate(uuid) from public, anon;
grant execute on function public.hours_without_rate(uuid) to authenticated;
