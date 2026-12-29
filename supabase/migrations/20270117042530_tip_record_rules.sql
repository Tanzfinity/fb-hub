-- Taventra Hub · The tips record follows section 27J of the Employment Rights Act 1996 (review of HR pay, read on legislation.gov.uk 29/12/2026).
--
--  * s.27J(11): the answer is due in "four weeks beginning with the date of the request": the 28th day is 27 days later, not 28.
--  * s.27J(7): a request is for whole months that end before the request, so not for the month that is still running.
--  * s.27J(3), code para 64 and 66: somebody who worked at the place learns the total, also when their own share is nothing.
--  * Tips of the asked months that are not confirmed yet were left out without a word. Now they stop the answer.
-- Previous tip_record, tip_request_put, pay_answer_tip_request: 20270117040400.
-- Test: supabase/tests/pay_review_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay-review.sql.
alter table private.tip_requests drop column due_on;
alter table private.tip_requests add column due_on date not null generated always as (asked_on + 27) stored;

-- The tips of a place and month are this person's business: a share, or time worked there (the rota when the business has no time records).
create function private.tip_concerns(p_membership uuid, t private.tip_periods)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.tip_shares s where s.period_id = t.id and s.membership_id = p_membership)
    or exists (select 1 from public.time_entries te where te.membership_id = p_membership and te.location_id = t.location_id and te.clock_out_at is not null
               and te.clock_in_at >= (t.month::timestamp at time zone 'Europe/London') and te.clock_in_at < ((t.month + interval '1 month') at time zone 'Europe/London'))
    or not private.module_enabled(t.organisation_id, 'time_attendance') and exists (
         select 1 from public.shifts x where x.membership_id = p_membership and x.location_id = t.location_id and x.status = 'published'
         and x.starts_at >= (t.month::timestamp at time zone 'Europe/London') and x.starts_at < ((t.month + interval '1 month') at time zone 'Europe/London'));
$$;

-- What the record says for one worker: total and own amount, month by month and place by place. Nobody else's.
create or replace function private.tip_record(p_membership uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with p as materialized (select x from private.tip_periods x where x.state = 'confirmed' and x.month between p_from and p_to and x.organisation_id = private.membership_org(p_membership)),
  t as (select (p.x).* from p),
  mine as materialized (select distinct (p.x).month, (p.x).place, (p.x).location_id from p where private.tip_concerns(p_membership, p.x))
  select coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'place', x.place, 'total_pence', x.total, 'own_pence', x.own) order by x.month desc, x.place), '[]') from (
    select t.month, t.place, t.location_id, sum(t.pence) as total, sum(coalesce(s.pence, 0)) as own
    from t join mine m on m.month = t.month and m.place = t.place and m.location_id is not distinct from t.location_id
    left join private.tip_shares s on s.period_id = t.id and s.membership_id = p_membership
    group by 1, 2, 3) x;
$$;

do $mig$
declare
  d text; r record;
begin
  d := pg_get_functiondef('private.tip_request_put(uuid,date,date,date,uuid)'::regprocedure);
  for r in select * from (values
    ('v_to > private.org_today(m.organisation_id)', 'v_to >= date_trunc(''month'', p_asked_on)::date'),
    ('Choose months of the last three years.', 'Choose whole months that were over on the day it was asked, of the last three years.')) v(o, n)
  loop
    if length(d) - length(replace(d, r.o, '')) <> length(r.o) then raise exception 'tip_request_put is not the expected version; nothing changed.'; end if;
    d := replace(d, r.o, r.n);
  end loop;
  execute d;
  d := pg_get_functiondef('public.pay_answer_tip_request(uuid)'::regprocedure);
  for r in select * from (values ('  if r.answered_at is null then
', '  if r.answered_at is null then
    if exists (select 1 from private.tip_periods t where t.organisation_id = r.organisation_id and t.state = ''open'' and t.location_id is not null
               and t.month between r.from_month and r.to_month and private.tip_concerns(r.membership_id, t)) then
      raise exception ''Some tips of these months are not confirmed yet. Confirm them first, so that nothing is missing from the record.'' using errcode = ''P0001'';
    end if;
')) v(o, n)
  loop
    if length(d) - length(replace(d, r.o, '')) <> length(r.o) then raise exception 'pay_answer_tip_request is not the expected version; nothing changed.'; end if;
    d := replace(d, r.o, r.n);
  end loop;
  execute d;
end
$mig$;
revoke all on function private.tip_concerns(uuid, private.tip_periods) from public, anon, authenticated;
