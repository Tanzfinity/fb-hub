-- Taventra Hub · Two payroll files of two properties can hold one salary twice (review of the owner's decisions of 30/12/2026).
-- Files of different properties never asked "is nobody paid twice?", because somebody with hours at both is in both on purpose. Salary, holiday and
-- sick pay belong to one property only, the person's own. Somebody who moves after the first file was made was in both with the whole amount, and since
-- salaries need no hours this happens without a trace. Now the second file asks.
-- Test: supabase/tests/pay_salaries_test.sql (F11). Roll back: docs/rollback/2027-01-18-owner-decisions-review.sql

create or replace function private.pay_same_days(p_org uuid, p_from date, p_to date, p_scope text, p_members uuid[], p_not uuid)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (select 1 from private.pay_runs o where o.organisation_id = p_org and o.state = 'made' and o.id is distinct from p_not
                 and o.from_on <= p_to and o.to_on >= p_from and o.members && p_members
                 and (not (o.scope like 'loc:%' and p_scope like 'loc:%' and o.scope <> p_scope)
                      -- paid by the other property as their own, and this property's own now
                      or exists (select 1 from jsonb_array_elements(o.rows) x
                                 where (x ->> 'membership_id')::uuid = any (p_members)
                                   and coalesce((x ->> 'salary_period_pence')::bigint, 0) + coalesce((x ->> 'leave_pence')::bigint, 0)
                                     + coalesce((x ->> 'holiday_pence')::bigint, 0) + coalesce((x ->> 'ssp_estimate_pence')::bigint, 0) > 0
                                   and 'loc:' || private.pay_home((x ->> 'membership_id')::uuid) = p_scope)));
$function$;
