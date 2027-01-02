-- Rollback of 20270205100020_demo_start_of_month.sql: demos can't be built in the first days of a month again.
do $p$
declare
  d text := pg_get_functiondef('private.demo_hr(uuid,uuid)'::regprocedure);
  was constant text := $q$  from (select m.id, coalesce(nullif(t.minutes, 0), case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60) as minutes
        from public.memberships m left join private.tip_people(o, b, m0) t on t.membership_id = m.id left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and (t.membership_id is not null or m.status = 'active' and q.key <> 'general_manager'
          and exists (select 1 from public.employee_assignments e where e.membership_id = m.id and e.location_id = b))) x;$q$;
  now_ constant text := $q$  from (select m.id, case coalesce(s.employment_type, '') when 'full_time' then 9600 when 'part_time' then 5400 else 2700 end + (row_number() over (order by m.id))::int * 60 as minutes
        from public.memberships m join public.employee_assignments e on e.membership_id = m.id and e.location_id = b left join public.staff_profiles s on s.membership_id = m.id join public.roles q on q.id = m.role_id
        where m.organisation_id = o and m.status = 'active' and q.key <> 'general_manager' and m.id not in (select t.membership_id from private.tip_people(o, b, m0) t)) x;$q$;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.demo_hr has changed: read it again.'; end if;
  execute replace(d, was, now_);
end $p$;
