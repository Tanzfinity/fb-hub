-- Taventra Hub · The example business can be built at the start of a month again.
-- Its tips are last month's, shared among people who did not clock in that month, with hours typed by hand. In the first days of a month the example's recent
-- clock-ins fall in last month, so nobody was left, the list was empty and the whole HR step stopped: no demo copy could be built (seen 01/01/2027).
-- Now everybody at the property shares: with their own clocked hours where there are some, otherwise with example hours.
-- Only the demo builder changes. Roll back: docs/rollback/2027-02-05-demo-start-of-month.sql
do $p$
declare
  d text := pg_get_functiondef('private.demo_hr(uuid,uuid)'::regprocedure);
  was constant text := $q$  from (select m.id, case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60 as minutes
        from public.memberships m join public.employee_assignments e on e.membership_id = m.id and e.location_id = b left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and m.status = 'active' and q.key <> 'general_manager' and m.id not in (select t.membership_id from private.tip_people(o, b, m0) t)) x;$q$;
  now_ constant text := $q$  from (select m.id, coalesce(nullif(t.minutes, 0), case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60) as minutes
        from public.memberships m left join private.tip_people(o, b, m0) t on t.membership_id = m.id left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and (t.membership_id is not null or m.status = 'active' and q.key <> 'general_manager'
          and exists (select 1 from public.employee_assignments e where e.membership_id = m.id and e.location_id = b))) x;$q$;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.demo_hr has changed: read it again.'; end if;
  execute replace(d, was, now_);
end $p$;
