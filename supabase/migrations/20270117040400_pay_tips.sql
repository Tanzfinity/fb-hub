-- Taventra Hub · Tips: every worker's share, the record, the policy and requests (plan "HR: the 7 pillars", task 13).
-- Rules from the revised code of practice on fair and transparent distribution of tips, in effect from 01/01/2027 [V, read 29/12/2026];
-- "para" below is its paragraph number.
--
--  * private.tip_periods: the tips of one property in one month (tips found later are a second part of the same month), to be paid by the end of
--    the next month (para 51). private.tip_shares: who gets how much. Confirming needs every penny shared.
--  * "We share": private.tip_split() works out a share by hours, equally, or by points of the position times hours. Pennies that are left go one
--    each to those who lost most by rounding down, then in the fixed order of the list, so the same figures always give the same shares. A person can
--    correct a share with a reason. A position with 0 points does not share (para 27, 30).
--  * Independent tronc: the operator's results are written down. No hours, no share and no suggestion is worked out here (para 47-48).
--  * Everybody who worked there counts the same way: casual, zero hours, part time, lent from another property, agency (para 18-20). An agency worker's
--    share is paid to the agency (para 23), so it never goes into our payroll file.
--  * Tips are about the property where they were left: whoever has pay.manage at that property sees its shares, also of somebody lent to it.
--    Payroll files keep their own rule (private.rls_hr_people).
--  * A worker sees the total and their own share, nobody else's (para 66), and can ask for the record once in three months; the answer is due in
--    four weeks (para 64). The record is kept three years at least (para 63).
--  * private.tip_policies: the written policy, when workers were consulted, the summary without names (para 40), and a review within three years (para 34).
-- Tips never enter the minimum wage check: payroll_checks() reads pay rates only.
-- Previous pay_extras_due: 20270117040300.
-- Test: supabase/tests/pay_tips_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay.sql.
insert into private.hr_log_actions (action) values ('view_tips'), ('save_tips'), ('confirm_tips'), ('reopen_tips'), ('save_tip_rules'), ('answer_tip_request') on conflict do nothing;

create table private.tip_points (
  position_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  points integer not null check (points between 0 and 100),
  foreign key (position_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade
);
create index tip_points_position_idx on private.tip_points (position_id, organisation_id);
create index tip_points_org_idx on private.tip_points (organisation_id);

create table private.tip_periods (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  place text not null,                                      -- the property's name, for the record
  month date not null check (extract(day from month) = 1),
  part integer not null default 1 check (part between 1 and 20),
  pence bigint not null check (pence between 1 and 10000000000),
  shared_by text not null check (shared_by in ('we', 'tronc')),
  operator text check (char_length(btrim(operator)) between 2 and 120),
  way text check (way in ('hours', 'equal', 'points')),
  paid_how text not null default 'payroll' check (paid_how in ('payroll', 'other')),
  state text not null default 'open' check (state in ('open', 'confirmed')),
  version integer not null default 1,
  reason text check (char_length(btrim(reason)) between 3 and 300),
  other_paid_on date,                                       -- shares that are not in our payroll file: agencies, or paid by the operator
  confirmed_by uuid references public.profiles (id) on delete set null,
  confirmed_at timestamptz,
  reminded_on date,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id),
  unique (location_id, month, part),
  check ((shared_by = 'we') = (way is not null)),
  check ((state = 'confirmed') = (confirmed_at is not null))
);
create index tip_periods_org_idx on private.tip_periods (organisation_id, month desc);
create index tip_periods_location_idx on private.tip_periods (location_id, organisation_id);
create index tip_periods_confirmed_by_idx on private.tip_periods (confirmed_by);

create table private.tip_shares (
  id uuid primary key default gen_random_uuid(),
  period_id uuid not null references private.tip_periods (id) on delete cascade,
  sort integer not null,
  membership_id uuid references public.memberships (id) on delete set null,
  person text not null check (char_length(btrim(person)) between 1 and 120),
  agency boolean not null default false,
  position_id uuid references public.job_positions (id) on delete set null,
  minutes integer check (minutes between 0 and 60000),
  typed boolean not null default false,                     -- the hours were typed, not taken from the time records
  proposed_pence bigint check (proposed_pence >= 0),
  pence bigint not null check (pence >= 0)
);
create unique index tip_shares_person_idx on private.tip_shares (period_id, membership_id);
create index tip_shares_membership_idx on private.tip_shares (membership_id);
create index tip_shares_position_idx on private.tip_shares (position_id);

-- What was confirmed and opened again, with the reason.
create table private.tip_steps (
  id bigint generated always as identity primary key,
  period_id uuid not null references private.tip_periods (id) on delete cascade,
  what text not null check (what in ('started', 'confirmed', 'reopened')),
  by_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  reason text,
  shares jsonb
);
create index tip_steps_period_idx on private.tip_steps (period_id);
create index tip_steps_by_idx on private.tip_steps (by_id);

create table private.tip_policies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  sop_document_id uuid references public.sop_documents (id) on delete set null,
  sop_version_id uuid references public.sop_versions (id) on delete set null,
  consulted_from date not null,
  consulted_to date not null,
  summary text not null check (char_length(btrim(summary)) between 10 and 3000),
  starts_on date not null,
  review_by date not null,
  saved_by uuid references public.profiles (id) on delete set null,
  saved_at timestamptz not null default clock_timestamp(),
  reminded_on date,
  check (consulted_to >= consulted_from),
  check (review_by > starts_on and review_by <= (starts_on + interval '3 years')::date)
);
create index tip_policies_org_idx on private.tip_policies (organisation_id, saved_at desc);
create index tip_policies_document_idx on private.tip_policies (sop_document_id);
create index tip_policies_version_idx on private.tip_policies (sop_version_id);
create index tip_policies_saved_by_idx on private.tip_policies (saved_by);

create table private.tip_requests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  from_month date not null check (extract(day from from_month) = 1),
  to_month date not null check (extract(day from to_month) = 1),
  asked_on date not null,
  due_on date not null generated always as (asked_on + 28) stored,
  written_by uuid references public.profiles (id) on delete set null,       -- somebody else wrote down a request on paper
  answered_at timestamptz,
  answered_by uuid references public.profiles (id) on delete set null,
  record jsonb,
  reminded_on date,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check (to_month >= from_month),
  check ((answered_at is null) = (record is null))
);
create index tip_requests_org_idx on private.tip_requests (organisation_id, asked_on desc);
create index tip_requests_member_idx on private.tip_requests (membership_id, organisation_id);
create index tip_requests_written_by_idx on private.tip_requests (written_by);
create index tip_requests_answered_by_idx on private.tip_requests (answered_by);

alter table private.tip_points enable row level security;
alter table private.tip_periods enable row level security;
alter table private.tip_shares enable row level security;
alter table private.tip_steps enable row level security;
alter table private.tip_policies enable row level security;
alter table private.tip_requests enable row level security;
revoke all on private.tip_points, private.tip_periods, private.tip_shares, private.tip_steps, private.tip_policies, private.tip_requests from public, anon, authenticated;

-- Tips of June are paid by 31 July.
create function private.tip_pay_by(p_month date)
returns date
language sql immutable set search_path = '' as $$ select (p_month + interval '2 months' - interval '1 day')::date; $$;

-- Whole pennies for each weight, in the order given; adds up to the total. Nobody has a weight: null.
create function private.tip_split(p_total bigint, p_weights bigint[])
returns bigint[]
language sql immutable set search_path = '' as $$
  with w as (select i, coalesce(x, 0)::numeric as x, sum(coalesce(x, 0)) over () as total from unnest(p_weights) with ordinality u(x, i)),
  s as (select i, floor(p_total * x / nullif(total, 0)) as whole, mod(p_total * x, nullif(total, 0)) as rest, x from w),
  o as (select i, whole, row_number() over (order by rest desc, i) as n, p_total - sum(whole) over () as pennies from s)
  select case when bool_or(o.whole is null) then null else array_agg((o.whole + case when o.n <= o.pennies then 1 else 0 end)::bigint order by o.i) end from o;
$$;

-- Who worked at a property in a month, from the time records (the rota when the business has no time records), and how much of it waits for approval.
create function private.tip_people(p_org uuid, p_location uuid, p_month date)
returns table (membership_id uuid, person text, agency boolean, position_id uuid, minutes integer, waiting integer)
language sql stable security definer set search_path = '' as $$
  with timed as (
    select te.membership_id as mid,
      coalesce(sum(greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override, (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
                                               from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null)))) filter (where te.status = 'approved'), 0)::int as mins,
      (count(*) filter (where te.status <> 'approved'))::int as waiting
    from public.time_entries te
    where (select private.module_enabled(p_org, 'time_attendance')) and te.organisation_id = p_org and te.location_id = p_location
      and te.clock_in_at >= (p_month::timestamp at time zone 'Europe/London') and te.clock_in_at < ((p_month + interval '1 month') at time zone 'Europe/London')
    group by 1
  ), planned as (
    select s.membership_id as mid, sum(greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60)::int - s.break_minutes))::int as mins, 0 as waiting
    from public.shifts s
    where not (select private.module_enabled(p_org, 'time_attendance')) and s.organisation_id = p_org and s.location_id = p_location and s.status = 'published' and s.membership_id is not null
      and s.starts_at >= (p_month::timestamp at time zone 'Europe/London') and s.starts_at < ((p_month + interval '1 month') at time zone 'Europe/London')
    group by 1
  )
  select m.id, private.person_name(p.preferred_name, p.full_name), coalesce(sp.employment_type = 'agency', false),
    (select a.job_position_id from public.employee_assignments a where a.membership_id = m.id and a.job_position_id is not null
     order by a.location_id = p_location desc, a.added_from_elsewhere, a.is_primary desc, a.is_main_department desc, a.created_at, a.id limit 1), x.mins, x.waiting
  from (select * from timed union all select * from planned) x
  join public.memberships m on m.id = x.mid and m.organisation_id = p_org
  left join public.profiles p on p.id = m.user_id
  left join public.staff_profiles sp on sp.membership_id = m.id
  where x.mins > 0 or x.waiting > 0;
$$;

-- pay.manage at that property. A property that was deleted: every property.
create function private.tips_at(p_org uuid, p_location uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_can(p_org, 'pay.manage') and case when p_location is null then private.has_permission(p_org, 'locations.access_all')
                                                               else private.can_access_location(p_org, p_location) end, false);
$$;
create function private.require_tips(p_id uuid)
returns private.tip_periods
language plpgsql stable security definer set search_path = '' as $$
declare t private.tip_periods;
begin
  select * into t from private.tip_periods where id = p_id;
  if t.id is null or not private.is_org_member(t.organisation_id) then raise exception 'Tips not found.' using errcode = 'P0002'; end if;
  if not private.tips_at(t.organisation_id, t.location_id) then raise exception 'You cannot open these tips.' using errcode = '42501'; end if;
  return t;
end;
$$;

create function private.tip_in_file(p_period uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.tip_shares s join private.pay_run_items i on i.source = 'tips' and i.source_id = s.id and i.live where s.period_id = p_period);
$$;

-- Shares that our payroll file doesn't pay: to the agency, by the operator, or in another way.
create function private.tip_other_pence(t private.tip_periods)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(s.pence), 0)::bigint from private.tip_shares s where s.period_id = t.id and (t.paid_how = 'other' or s.agency or s.membership_id is null);
$$;

create function public.pay_tips_start(p_org uuid, p_location uuid, p_month date, p_pence bigint)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare s private.hr_settings; v_id uuid; v_month date := date_trunc('month', p_month)::date;
begin
  if p_org is null or p_location is null or not private.tips_at(p_org, p_location) then raise exception 'You cannot record tips for this property.' using errcode = '42501'; end if;
  s := private.hr_settings_of(p_org);
  if s.tips_by is null or s.tips_by = 'we' and s.tips_way is null then raise exception 'Choose first who shares the tips, and how.' using errcode = 'P0001'; end if;
  if v_month is null or v_month > private.org_today(p_org) or v_month < private.org_today(p_org) - 1130 then raise exception 'Choose a month of the last three years.' using errcode = 'P0001'; end if;
  if p_pence is null or p_pence not between 1 and 10000000000 then raise exception 'Enter an amount in pounds and pence.' using errcode = 'P0001'; end if;
  perform private.pay_lock(p_org);
  if exists (select 1 from private.tip_periods t where t.location_id = p_location and t.month = v_month and t.state = 'open') then
    raise exception 'The tips of this month are open already. Change the total there.' using errcode = 'P0001';
  end if;
  insert into private.tip_periods (organisation_id, location_id, place, month, part, pence, shared_by, way)
  select p_org, l.id, l.name, v_month, 1 + coalesce((select max(t.part) from private.tip_periods t where t.location_id = l.id and t.month = v_month), 0), p_pence, s.tips_by, case s.tips_by when 'we' then s.tips_way end
  from public.locations l where l.id = p_location returning id into v_id;
  insert into private.tip_steps (period_id, what, by_id) values (v_id, 'started', (select auth.uid()));
  perform private.hr_log(p_org, null, 'save_tips', jsonb_build_object('period_id', v_id));
  return v_id;
end;
$$;

-- What the shares on a page were worked out from: saving needs the same.
create function private.tip_basis(t private.tip_periods)
returns text
language sql stable security definer set search_path = '' as $$
  select md5(coalesce(string_agg(x.membership_id || ':' || x.minutes || ':' || x.waiting || ':' || coalesce(g.points, 1) || ':' || x.agency, ',' order by x.membership_id), '') || t.way)
  from private.tip_people(t.organisation_id, t.location_id, t.month) x left join private.tip_points g on g.position_id = x.position_id;
$$;

-- One month of a property. While it is open and we share: everybody who worked there with hours and points. With an independent tronc: names only.
create function public.pay_tips_period(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t private.tip_periods := private.require_tips(p_id); v_out jsonb;
begin
  v_out := jsonb_build_object('id', t.id, 'location_id', t.location_id, 'place', t.place, 'month', t.month, 'part', t.part, 'pence', t.pence, 'shared_by', t.shared_by, 'operator', t.operator, 'way', t.way,
    'paid_how', t.paid_how, 'state', t.state, 'version', t.version, 'reason', t.reason, 'pay_by', private.tip_pay_by(t.month), 'other_paid_on', t.other_paid_on, 'other_pence', private.tip_other_pence(t),
    'confirmed_at', t.confirmed_at, 'confirmed_by', (select private.person_name(p.preferred_name, p.full_name) from public.profiles p where p.id = t.confirmed_by),
    'over', (t.month + interval '1 month')::date <= private.org_today(t.organisation_id), 'in_file', private.tip_in_file(t.id),
    -- a timesheet was corrected, opened again or approved after the shares were confirmed
    'hours_changed', t.shared_by = 'we' and t.state = 'confirmed' and t.location_id is not null and exists (
      select 1 from (select z.membership_id, z.minutes from private.tip_shares z where z.period_id = t.id and z.membership_id is not null and not z.typed) o
      full join private.tip_people(t.organisation_id, t.location_id, t.month) n on n.membership_id = o.membership_id where o.minutes is distinct from n.minutes),
    'earlier_reason', (select x.reason from private.tip_steps x where x.period_id = t.id and x.what = 'reopened' order by x.id desc limit 1),
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'membership_id', s.membership_id, 'person', s.person, 'agency', s.agency, 'position_id', s.position_id, 'minutes', s.minutes, 'typed', s.typed,
                 'proposed_pence', s.proposed_pence, 'pence', s.pence) order by s.sort), '[]') from private.tip_shares s where s.period_id = t.id));
  if t.state = 'open' and t.location_id is not null then
    if t.shared_by = 'we' then
      v_out := v_out || jsonb_build_object('basis', private.tip_basis(t),
        'worked', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', x.membership_id, 'person', x.person, 'agency', x.agency, 'position', j.name, 'minutes', x.minutes, 'points', coalesce(g.points, 1), 'waiting', x.waiting)
                     order by x.membership_id), '[]')
                   from private.tip_people(t.organisation_id, t.location_id, t.month) x left join public.job_positions j on j.id = x.position_id left join private.tip_points g on g.position_id = x.position_id));
    end if;
    -- people who can be added by hand: they belong to the property
    v_out := v_out || jsonb_build_object('others', (
      select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'person', private.person_name(p.preferred_name, p.full_name), 'agency', coalesce(sp.employment_type = 'agency', false),
               'payroll_id', pe.payroll_id, 'points', case when t.shared_by = 'we' then coalesce((select g.points from private.pay_position(m.id) z join private.tip_points g on g.position_id = z.position_id), 1) end) order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]')
      from public.memberships m left join public.profiles p on p.id = m.user_id left join public.staff_profiles sp on sp.membership_id = m.id left join private.staff_personal pe on pe.membership_id = m.id
      where m.id in (select private.tip_can_share(t))));
  end if;
  perform private.hr_log(t.organisation_id, null, 'view_tips', jsonb_build_object('period_id', t.id));
  return v_out;
end;
$$;

-- Members who may have a share: worked there in that month, or belong to the property and hadn't left before it.
create function private.tip_can_share(t private.tip_periods)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select x.membership_id from private.tip_people(t.organisation_id, t.location_id, t.month) x
  union
  select a.membership_id from public.employee_assignments a join public.memberships m on m.id = a.membership_id
  where a.organisation_id = t.organisation_id and a.location_id = t.location_id and (m.ends_on is null or m.ends_on >= t.month)
    and (m.deleted_at is null or m.deleted_at >= t.month);
$$;

-- Saves the total and the shares, and confirms them when asked. p_payload: {pence, paid_how, operator, reason, basis,
--   shares: [{membership_id, pence, minutes (only for somebody without time records)} or {person, agency: true, position_id, minutes, pence}]}
create function public.pay_tips_save(p_id uuid, p_seen integer, p_payload jsonb, p_confirm boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_check constant text := 'Please check the details and try again.';
  t private.tip_periods := private.require_tips(p_id);
  v_total bigint; v_reason text; v_rows jsonb; v_split bigint[]; v_me uuid; v_left bigint; v_needs boolean; v_basis text;
begin
  perform private.pay_lock(t.organisation_id);
  select * into t from private.tip_periods where id = p_id for update;
  if t.id is null then raise exception 'Tips not found.' using errcode = 'P0002'; end if;
  if t.state = 'confirmed' then
    if p_confirm and t.version = p_seen + 1 and t.confirmed_by = (select auth.uid()) then return jsonb_build_object('version', t.version, 'left', 0); end if;   -- pressed twice
    raise exception 'These tips are confirmed. Open them again to change them.' using errcode = 'P0001';
  end if;
  if t.version is distinct from p_seen then raise exception 'Somebody else changed these tips in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if t.location_id is null then raise exception 'This property was deleted, so its tips can''t change any more.' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or jsonb_typeof(p_payload -> 'shares') is distinct from 'array' or jsonb_array_length(p_payload -> 'shares') > 1000
     or coalesce(p_payload ->> 'pence', '') !~ '^[0-9]{1,11}$' or coalesce(p_payload ->> 'paid_how', 'payroll') not in ('payroll', 'other')
     or exists (select 1 from jsonb_array_elements(p_payload -> 'shares') x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'pence', '') !~ '^[0-9]{1,11}$' or coalesce(x ->> 'minutes', '0') !~ '^[0-9]{1,5}$'
                  or coalesce(x ->> 'membership_id', '') = '' and char_length(btrim(coalesce(x ->> 'person', ''))) not between 2 and 120) then
    raise exception '%', c_check using errcode = 'P0001';
  end if;
  v_total := (p_payload ->> 'pence')::bigint;
  if v_total not between 1 and 10000000000 then raise exception 'Enter an amount in pounds and pence.' using errcode = 'P0001'; end if;
  v_reason := nullif(btrim(coalesce(p_payload ->> 'reason', '')), '');
  if char_length(v_reason) not between 3 and 300 then raise exception 'Say why, in 3 to 300 characters.' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(p_payload -> 'shares') x where coalesce(x ->> 'membership_id', '') <> '' group by x ->> 'membership_id' having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(p_payload -> 'shares') x where coalesce(x ->> 'membership_id', '') <> '' and private.try_uuid(x ->> 'membership_id') not in (select private.tip_can_share(t)))
     or exists (select 1 from jsonb_array_elements(p_payload -> 'shares') x where coalesce(x ->> 'membership_id', '') <> '' and private.try_uuid(x ->> 'membership_id') is null)
     or exists (select 1 from jsonb_array_elements(p_payload -> 'shares') x where coalesce(x ->> 'position_id', '') <> ''
                  and not exists (select 1 from public.job_positions j where j.id = private.try_uuid(x ->> 'position_id') and j.organisation_id = t.organisation_id)) then
    raise exception '%', c_check using errcode = 'P0001';
  end if;
  v_basis := case when t.shared_by = 'we' then private.tip_basis(t) end;
  if t.shared_by = 'we' and v_basis is distinct from p_payload ->> 'basis' then
    raise exception 'Hours or points changed after you opened this page. Load it again.' using errcode = 'P0001';
  end if;

  -- the order is fixed: people of the business by their number, then named agency workers as they were typed
  with given as (select x, i from jsonb_array_elements(p_payload -> 'shares') with ordinality a(x, i)),
  worked as (select * from private.tip_people(t.organisation_id, t.location_id, t.month) where t.shared_by = 'we'),
  members as (
    select coalesce(w.membership_id, (g.x ->> 'membership_id')::uuid) as mid, w.minutes as real, coalesce(w.waiting, 0) as waiting, w.membership_id is null as typed, (g.x ->> 'minutes')::integer as given_minutes,
      coalesce((g.x ->> 'pence')::bigint, 0) as pence, w.position_id
    from (select * from given where coalesce(x ->> 'membership_id', '') <> '') g full join worked w on w.membership_id = (g.x ->> 'membership_id')::uuid
  ), rows as (
    select m.mid, private.person_name(p.preferred_name, p.full_name) as person, coalesce(sp.employment_type = 'agency', false) as agency,
      coalesce(m.position_id, (select z.position_id from private.pay_position(m.mid) z)) as position_id, case when t.shared_by = 'we' then case when m.typed then coalesce(m.given_minutes, 0) else m.real end end as minutes,
      t.shared_by = 'we' and m.typed as typed, m.pence, m.waiting, 0::bigint as n
    from members m join public.memberships me on me.id = m.mid left join public.profiles p on p.id = me.user_id left join public.staff_profiles sp on sp.membership_id = m.mid
    union all
    select null, btrim(g.x ->> 'person'), true, private.try_uuid(g.x ->> 'position_id'), case when t.shared_by = 'we' then coalesce((g.x ->> 'minutes')::integer, 0) end, t.shared_by = 'we', (g.x ->> 'pence')::bigint, 0, g.i
    from given g where coalesce(g.x ->> 'membership_id', '') = ''
  ), o as (select r.*, row_number() over (order by r.n, r.mid) as sort, coalesce(g.points, 1) as points from rows r left join private.tip_points g on g.position_id = r.position_id)
  select coalesce(jsonb_agg(to_jsonb(o) || jsonb_build_object('weight', case when o.minutes is null then null when coalesce(o.minutes, 0) = 0 or o.points = 0 then 0
           when t.way = 'equal' then 1 when t.way = 'points' then o.minutes::bigint * o.points else o.minutes end) order by o.sort), '[]') into v_rows from o;
  if t.shared_by = 'we' then
    select private.tip_split(v_total, array_agg((x ->> 'weight')::bigint order by i)) into v_split from jsonb_array_elements(v_rows) with ordinality a(x, i);
  end if;
  v_left := v_total - (select coalesce(sum((x ->> 'pence')::bigint), 0) from jsonb_array_elements(v_rows) x);

  if p_confirm then
    if v_left <> 0 then raise exception 'The shares don''t add up to the total. Every penny needs an owner.' using errcode = 'P0001'; end if;
    if (t.month + interval '1 month')::date > private.org_today(t.organisation_id) then raise exception 'This month isn''t over yet.' using errcode = 'P0001'; end if;
    if t.shared_by = 'tronc' and char_length(btrim(coalesce(p_payload ->> 'operator', ''))) not between 2 and 120 then raise exception 'Write who the independent tronc operator is.' using errcode = 'P0001'; end if;
    if t.shared_by = 'we' then
      -- a share that isn't the one worked out, hours typed for one of our own people, or time that nobody approved yet
      select bool_or((x ->> 'pence')::bigint is distinct from v_split[i::int] or (x ->> 'typed')::boolean and x ->> 'mid' is not null or (x ->> 'waiting')::int > 0) into v_needs from jsonb_array_elements(v_rows) with ordinality a(x, i);
      if v_needs and v_reason is null then raise exception 'Say why the shares are not the ones worked out from the approved hours.' using errcode = 'P0001'; end if;
      v_me := private.my_membership(t.organisation_id);
      if exists (select 1 from jsonb_array_elements(v_rows) with ordinality a(x, i) where x ->> 'mid' = v_me::text and ((x ->> 'pence')::bigint > coalesce(v_split[i::int], 0) or (x ->> 'typed')::boolean and (x ->> 'pence')::bigint > 0)) then
        raise exception 'Somebody else has to raise your own share.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  delete from private.tip_shares where period_id = t.id;
  insert into private.tip_shares (period_id, sort, membership_id, person, agency, position_id, minutes, typed, proposed_pence, pence)
  select t.id, i, (x ->> 'mid')::uuid, x ->> 'person', (x ->> 'agency')::boolean, (x ->> 'position_id')::uuid, (x ->> 'minutes')::integer, (x ->> 'typed')::boolean, v_split[i::int], (x ->> 'pence')::bigint
  from jsonb_array_elements(v_rows) with ordinality a(x, i);
  update private.tip_periods set pence = v_total, paid_how = coalesce(p_payload ->> 'paid_how', 'payroll'), operator = case when shared_by = 'tronc' then nullif(btrim(coalesce(p_payload ->> 'operator', '')), '') end,
    reason = v_reason, version = version + 1, state = case when p_confirm then 'confirmed' else 'open' end,
    confirmed_by = case when p_confirm then (select auth.uid()) end, confirmed_at = case when p_confirm then now() end
  where id = t.id returning * into t;
  if p_confirm then
    insert into private.tip_steps (period_id, what, by_id, reason, shares)
    values (t.id, 'confirmed', (select auth.uid()), v_reason, (select jsonb_agg(jsonb_build_object('person', s.person, 'membership_id', s.membership_id, 'pence', s.pence) order by s.sort) from private.tip_shares s where s.period_id = t.id));
    perform private.notify(t.organisation_id, m.user_id, 'hr.tips', 'Your tips of a month are ready to see', 'Open Me, My tips.', '/me/tips')
    from private.tip_shares s join public.memberships m on m.id = s.membership_id and m.status = 'active' where s.period_id = t.id and s.pence > 0;
  end if;
  perform private.hr_log(t.organisation_id, null, case when p_confirm then 'confirm_tips' else 'save_tips' end, jsonb_build_object('period_id', t.id));
  return jsonb_build_object('version', t.version, 'left', v_left);
end;
$$;

create function public.pay_tips_reopen(p_id uuid, p_seen integer, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare t private.tip_periods := private.require_tips(p_id);
begin
  perform private.pay_lock(t.organisation_id);
  select * into t from private.tip_periods where id = p_id for update;
  if t.state <> 'confirmed' or t.version is distinct from p_seen then raise exception 'Somebody else changed these tips in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if private.tip_in_file(t.id) then raise exception 'These tips are in a payroll file. Take that file back first.' using errcode = 'P0001'; end if;
  if t.other_paid_on is not null then raise exception 'These tips were paid already. Tips found later are a new part of the month.' using errcode = 'P0001'; end if;
  if exists (select 1 from private.tip_periods n where n.location_id = t.location_id and n.month = t.month and n.state = 'open') then
    raise exception 'Another part of this month is open. Finish that one first.' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'Say why, in 3 to 300 characters.' using errcode = 'P0001'; end if;
  update private.tip_periods set state = 'open', version = version + 1, confirmed_at = null, confirmed_by = null where id = t.id;
  insert into private.tip_steps (period_id, what, by_id, reason) values (t.id, 'reopened', (select auth.uid()), btrim(p_reason));
  perform private.hr_log(t.organisation_id, null, 'reopen_tips', jsonb_build_object('period_id', t.id));
end;
$$;

-- A month that was started by mistake and never confirmed.
create function public.pay_tips_drop(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare t private.tip_periods := private.require_tips(p_id);
begin
  perform private.pay_lock(t.organisation_id);
  if exists (select 1 from private.tip_steps s where s.period_id = t.id and s.what = 'confirmed') then raise exception 'Tips that were confirmed once are kept as a record.' using errcode = 'P0001'; end if;
  delete from private.tip_periods where id = t.id;
  perform private.hr_log(t.organisation_id, null, 'save_tips', jsonb_build_object('period_id', t.id, 'removed', true));
end;
$$;

-- The day the shares outside our payroll file were paid: to the agency, by the operator, or in another way.
create function public.pay_tips_paid(p_id uuid, p_on date)
returns void
language plpgsql security definer set search_path = '' as $$
declare t private.tip_periods := private.require_tips(p_id);
begin
  select * into t from private.tip_periods where id = p_id for update;
  if t.state <> 'confirmed' or private.tip_other_pence(t) = 0 then raise exception 'There is nothing to mark as paid here.' using errcode = 'P0001'; end if;
  if p_on is null or p_on < t.month or p_on > private.org_today(t.organisation_id) then raise exception 'Choose the day it was paid, not in the future.' using errcode = 'P0001'; end if;
  update private.tip_periods set other_paid_on = p_on, version = version + 1 where id = t.id;
  perform private.hr_log(t.organisation_id, null, 'save_tips', jsonb_build_object('period_id', t.id));
end;
$$;

-- p_points: {position: points}. Not sent: 1.
create function public.pay_save_tip_points(p_org uuid, p_points jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.has_permission(p_org, 'locations.access_all') then raise exception 'You cannot change how tips are shared.' using errcode = '42501'; end if;
  if (private.hr_settings_of(p_org)).tips_by is distinct from 'we' then raise exception 'An independent tronc operator decides how tips are shared.' using errcode = 'P0001'; end if;
  if p_points is null or jsonb_typeof(p_points) <> 'object' or exists (select 1 from jsonb_each_text(p_points) e where e.value !~ '^[0-9]{1,3}$' or e.value::int > 100
       or not exists (select 1 from public.job_positions j where j.id = private.try_uuid(e.key) and j.organisation_id = p_org)) then
    raise exception 'Give each position 0 to 100 points.' using errcode = 'P0001';
  end if;
  perform private.pay_lock(p_org);
  insert into private.tip_points (position_id, organisation_id, points) select e.key::uuid, p_org, e.value::int from jsonb_each_text(p_points) e
  on conflict (position_id) do update set points = excluded.points;
  perform private.hr_log(p_org, null, 'save_tip_rules', null);
end;
$$;

-- A new row each time: what applied before stays on record. The document is one of the business's published SOPs.
create function public.pay_save_tip_policy(p_org uuid, p_title text, p_document uuid, p_consulted_from date, p_consulted_to date, p_summary text, p_starts_on date, p_review_by date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_version uuid;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.has_permission(p_org, 'locations.access_all') then raise exception 'You cannot change the tips policy.' using errcode = '42501'; end if;
  if p_document is not null then
    select d.current_version_id into v_version from public.sop_documents d where d.id = p_document and d.organisation_id = p_org and d.archived_at is null;
    if v_version is null then raise exception 'Choose a policy that is published in SOPs.' using errcode = 'P0001'; end if;
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 2 and 160 then raise exception 'Give the policy a name.' using errcode = 'P0001'; end if;
  if p_consulted_from is null or p_consulted_to is null or p_consulted_to < p_consulted_from or p_consulted_to > private.org_today(p_org) then raise exception 'Write when you asked the workers for their views.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_summary, ''))) not between 10 and 3000 then raise exception 'Write a short summary of what people said, without names (10 to 3,000 characters).' using errcode = 'P0001'; end if;
  if p_starts_on is null or p_review_by is null or p_review_by <= p_starts_on or p_review_by > (p_starts_on + interval '3 years')::date then raise exception 'A tips policy is reviewed within three years.' using errcode = 'P0001'; end if;
  insert into private.tip_policies (organisation_id, title, sop_document_id, sop_version_id, consulted_from, consulted_to, summary, starts_on, review_by, saved_by)
  values (p_org, btrim(p_title), p_document, v_version, p_consulted_from, p_consulted_to, btrim(p_summary), p_starts_on, p_review_by, (select auth.uid())) returning id into v_id;
  perform private.hr_log(p_org, null, 'save_tip_rules', jsonb_build_object('policy_id', v_id));
  return v_id;
end;
$$;

create function private.tip_policy_json(p_org uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'title', x.title, 'document_id', x.sop_document_id, 'consulted_from', x.consulted_from, 'consulted_to', x.consulted_to, 'summary', x.summary, 'starts_on', x.starts_on, 'review_by', x.review_by)
  from private.tip_policies x where x.organisation_id = p_org order by x.saved_at desc, x.id limit 1;
$$;

-- What the record says for one worker: total and own amount, month by month, where they had a share. Nobody else's.
create function private.tip_record(p_membership uuid, p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'place', x.place, 'total_pence', x.total, 'own_pence', x.own) order by x.month desc, x.place), '[]') from (
    select t.month, t.place, t.location_id, sum(t.pence) as total, sum(coalesce(s.pence, 0)) as own
    from private.tip_periods t left join private.tip_shares s on s.period_id = t.id and s.membership_id = p_membership
    where t.state = 'confirmed' and t.month between p_from and p_to and t.organisation_id = private.membership_org(p_membership)
      and exists (select 1 from private.tip_periods n join private.tip_shares z on z.period_id = n.id and z.membership_id = p_membership
                  where n.state = 'confirmed' and n.organisation_id = t.organisation_id and n.month = t.month and n.place = t.place and n.location_id is not distinct from t.location_id)
    group by 1, 2, 3) x;
$$;

create function private.tip_request_put(p_membership uuid, p_from date, p_to date, p_asked_on date, p_written_by uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare m public.memberships; v_id uuid; v_from date := date_trunc('month', p_from)::date; v_to date := date_trunc('month', p_to)::date; v_last date;
begin
  select * into m from public.memberships where id = p_membership for update;
  if v_from is null or v_to is null or v_to < v_from or v_to > private.org_today(m.organisation_id) or v_from < date_trunc('month', p_asked_on - interval '3 years')::date then
    raise exception 'Choose months of the last three years.' using errcode = 'P0001';
  end if;
  if m.starts_on is not null and v_from < date_trunc('month', m.starts_on)::date then raise exception 'The months can''t start before the first month of work here.' using errcode = 'P0001'; end if;
  select max(r.asked_on) into v_last from private.tip_requests r where r.membership_id = m.id;
  if v_last is not null and p_asked_on < (v_last + interval '3 months')::date then raise exception 'The record can be asked for once in three months.' using errcode = 'P0001'; end if;
  insert into private.tip_requests (organisation_id, membership_id, from_month, to_month, asked_on, written_by) values (m.organisation_id, m.id, v_from, v_to, p_asked_on, p_written_by) returning id into v_id;
  return v_id;
end;
$$;

create function public.pay_ask_tip_record(p_org uuid, p_from date, p_to date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_mid uuid := private.my_membership(p_org); v_id uuid;
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then raise exception 'You cannot ask for this.' using errcode = '42501'; end if;
  v_id := private.tip_request_put(v_mid, p_from, p_to, private.org_today(p_org), null);
  perform private.notify(p_org, u, 'hr.tips', 'Somebody asked for the tips record', 'Open Taventra Hub to answer within four weeks.', '/staff/tips')
  from private.members_with_permission(p_org, 'pay.manage') u join public.memberships m on m.organisation_id = p_org and m.user_id = u where private.pay_member_covers(m.id, v_mid);
  return v_id;
end;
$$;

-- A request on paper, for a leaver for example.
create function public.pay_write_tip_request(p_membership uuid, p_from date, p_to date, p_asked_on date)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership);
begin
  if v_org is null or not private.is_org_member(v_org) then raise exception 'Person not found.' using errcode = 'P0002'; end if;
  if not private.hr_can_person(p_membership, 'pay.manage') then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if p_asked_on is null or p_asked_on > private.org_today(v_org) or p_asked_on < private.org_today(v_org) - 366 then raise exception 'Choose the day it was asked, not in the future.' using errcode = 'P0001'; end if;
  perform private.hr_log(v_org, p_membership, 'save_tips', jsonb_build_object('request', true));
  return private.tip_request_put(p_membership, p_from, p_to, p_asked_on, (select auth.uid()));
end;
$$;

-- Gives the record: the person sees it under My tips, and it can be printed for somebody who has left.
create function public.pay_answer_tip_request(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.tip_requests;
begin
  select * into r from private.tip_requests where id = p_id for update;
  if r.id is null or not private.is_org_member(r.organisation_id) then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if not private.hr_can_person(r.membership_id, 'pay.manage') then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if r.answered_at is null then
    update private.tip_requests set answered_at = now(), answered_by = (select auth.uid()), record = private.tip_record(r.membership_id, r.from_month, r.to_month) where id = r.id returning * into r;
    perform private.hr_log(r.organisation_id, r.membership_id, 'answer_tip_request', jsonb_build_object('request_id', r.id));
    perform private.notify(r.organisation_id, m.user_id, 'hr.tips', 'The tips record you asked for is ready', 'Open Me, My tips.', '/me/tips') from public.memberships m where m.id = r.membership_id and m.status = 'active';
  end if;
  return r.record;
end;
$$;

-- The tips page: months of the properties in reach, what is late, the rules, the policy and requests.
create function public.pay_tips(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s private.hr_settings; v_today date; v_fin boolean; v_all boolean; v_out jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see tips.' using errcode = '42501'; end if;
  s := private.hr_settings_of(p_org); v_today := private.org_today(p_org); v_fin := private.module_enabled(p_org, 'finance'); v_all := private.has_permission(p_org, 'locations.access_all');
  select jsonb_build_object('tips_by', s.tips_by, 'tips_way', s.tips_way, 'can_edit_rules', v_all,
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by lower(l.name), l.id), '[]') from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id)),
    'periods', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'location_id', t.location_id, 'place', t.place, 'month', t.month, 'part', t.part, 'pence', t.pence, 'state', t.state, 'shared_by', t.shared_by, 'way', t.way,
          'pay_by', private.tip_pay_by(t.month), 'people', (select count(*) from private.tip_shares x where x.period_id = t.id and x.pence > 0), 'other_pence', private.tip_other_pence(t), 'other_paid_on', t.other_paid_on,
          'payroll_left_pence', case when t.state = 'confirmed' and t.paid_how = 'payroll' then (select coalesce(sum(x.pence), 0) from private.tip_shares x where x.period_id = t.id and x.membership_id is not null and not x.agency
                                       and x.pence > 0 and not private.pay_in_file('tips', x.id)) else 0 end) order by t.month desc, lower(t.place), t.part), '[]')
        from (select * from private.tip_periods z where z.organisation_id = p_org and (v_all or z.location_id is not null and private.can_access_location(p_org, z.location_id)) order by z.month desc, z.place limit 200) t),
    -- the tips of the daily close, month by month, to start from or to compare with
    'closes', case when v_fin then (select coalesce(jsonb_agg(jsonb_build_object('location_id', y.location_id, 'month', y.month, 'pence', y.pence)), '[]') from (
          select o.location_id, date_trunc('month', o.day)::date as month, sum(o.pence) as pence from private.fin_day_other o
          where o.organisation_id = p_org and o.kind = 'tips' and o.day >= v_today - 400 and private.can_access_location(p_org, o.location_id) group by 1, 2) y) else '[]'::jsonb end,
    'positions', case when s.tips_by = 'we' then (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name, 'points', coalesce(g.points, 1)) order by lower(j.name), j.id), '[]')
          from public.job_positions j left join private.tip_points g on g.position_id = j.id where j.organisation_id = p_org and j.archived_at is null) else '[]'::jsonb end,
    -- whoever ever had a share, people who left too: they can ask for the record on paper
    'sharers', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'name', private.person_name(p.preferred_name, p.full_name)) order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]')
        from public.memberships m left join public.profiles p on p.id = m.user_id
        where m.id in (select x.membership_id from private.tip_shares x join private.tip_periods t on t.id = x.period_id where t.organisation_id = p_org and t.state = 'confirmed')
          and m.id in (select private.rls_hr_people('pay.manage'))),
    'policy', private.tip_policy_json(p_org),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'membership_id', r.membership_id, 'name', private.person_name(p.preferred_name, p.full_name), 'from', r.from_month, 'to', r.to_month, 'asked_on', r.asked_on,
          'due_on', r.due_on, 'answered_at', r.answered_at) order by r.answered_at is not null, r.due_on, r.id), '[]')
        from (select * from private.tip_requests z where z.organisation_id = p_org and (z.answered_at is null or z.answered_at > now() - interval '400 days')) r join public.memberships m on m.id = r.membership_id left join public.profiles p on p.id = m.user_id
        where r.membership_id in (select private.rls_hr_people('pay.manage')))
  ) into v_out;
  perform private.hr_log(p_org, null, 'view_tips', null);
  return v_out;
end;
$$;

-- A worker's own tips, without two-step sign-in, like their own pay: total, own share, when it is paid. Agency workers with a login too.
create function public.pay_my_tips(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mid uuid := private.my_membership(p_org); v_last date;
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  select max(r.asked_on) into v_last from private.tip_requests r where r.membership_id = v_mid;
  return jsonb_build_object(
    'on', (private.hr_settings_of(p_org)).tips_by is not null,
    'months', (select coalesce(jsonb_agg(jsonb_build_object('month', t.month, 'part', t.part, 'place', t.place, 'total_pence', t.pence, 'own_pence', s.pence, 'minutes', case when t.way in ('hours', 'points') then s.minutes end,
          'shared_by', t.shared_by, 'way', t.way, 'pay_by', private.tip_pay_by(t.month), 'to_agency', s.agency, 'paid_on', case when s.agency or t.paid_how = 'other' then t.other_paid_on end,
          'in_file', private.pay_in_file('tips', s.id)) order by t.month desc, t.place, t.part), '[]')
        from private.tip_shares s join private.tip_periods t on t.id = s.period_id where s.membership_id = v_mid and t.organisation_id = p_org and t.state = 'confirmed'),
    'policy', private.tip_policy_json(p_org),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'from', r.from_month, 'to', r.to_month, 'asked_on', r.asked_on, 'due_on', r.due_on, 'answered_at', r.answered_at, 'record', r.record) order by r.asked_on desc, r.id), '[]')
        from private.tip_requests r where r.membership_id = v_mid),
    'ask_from', case when v_last is not null and (v_last + interval '3 months')::date > private.org_today(p_org) then (v_last + interval '3 months')::date end,
    'first_month', greatest(date_trunc('month', private.org_today(p_org) - interval '3 years')::date, (select date_trunc('month', m.starts_on)::date from public.memberships m where m.id = v_mid)));
end;
$$;

create or replace function private.pay_extras_due(p_org uuid, p_to date, p_location uuid)
returns table (source text, source_id uuid, membership_id uuid, pence bigint, due_on date)
language sql stable security definer set search_path = '' as $$
  select 'bonus', r.id, r.membership_id, r.pence::bigint, r.from_on from private.pay_requests r
  where r.organisation_id = p_org and r.kind = 'bonus' and r.state = 'approved' and r.from_on <= p_to
    and (p_location is null or private.member_at_location(r.membership_id, p_location)
         or exists (select 1 from public.employee_assignments a where a.membership_id = r.membership_id and a.location_id = p_location))
  union all
  -- the shares of a month, in the first file that ends on or after its last day; an agency worker's goes to the agency
  select 'tips', s.id, s.membership_id, s.pence, private.tip_pay_by(t.month) from private.tip_periods t join private.tip_shares s on s.period_id = t.id
  where t.organisation_id = p_org and t.state = 'confirmed' and t.paid_how = 'payroll' and s.membership_id is not null and not s.agency and s.pence > 0
    and (t.month + interval '1 month')::date - 1 <= p_to and (p_location is null or t.location_id = p_location);
$$;

-- Three years at least, counted from the end of the month or the day it was paid, whichever is later. Tips not paid yet are never deleted.
create function private.hr_purge_tips(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; n2 integer;
begin
  with due as (
    select t.id from private.tip_periods t
    where greatest((t.month + interval '1 month')::date, t.other_paid_on, (select max(coalesce(f.to_on, t.month)) from private.tip_shares s join private.pay_run_items i on i.source = 'tips' and i.source_id = s.id and i.live
                                                                            left join private.pay_runs f on f.id = i.run_id where s.period_id = t.id))
            + make_interval(months => private.hr_keep_months(t.organisation_id, 'tips')) < p_today
      and t.state = 'confirmed' and (private.tip_other_pence(t) = 0 or t.other_paid_on is not null)
      and not exists (select 1 from private.tip_shares s where s.period_id = t.id and t.paid_how = 'payroll' and s.membership_id is not null and not s.agency and s.pence > 0 and not private.pay_in_file('tips', s.id))
      and not private.hr_held(t.organisation_id, 'tips', t.id, null)
      and not exists (select 1 from private.tip_shares s join private.hr_holds h on h.membership_id = s.membership_id and h.released_at is null where s.period_id = t.id)
    order by t.month, t.id limit greatest(coalesce(p_limit, 500), 1) for update of t skip locked
  ), gone as (delete from private.tip_periods t using due where t.id = due.id returning t.id)
  select count(*) into n from gone;
  with gone as (
    delete from private.tip_requests r where coalesce((r.answered_at at time zone 'Europe/London')::date, r.due_on) + make_interval(months => private.hr_keep_months(r.organisation_id, 'tips')) < p_today
      and not private.hr_held(r.organisation_id, 'tips', r.id, r.membership_id) returning 1)
  select count(*) into n2 from gone;
  -- a policy stays while it is the newest one
  delete from private.tip_policies x where (x.review_by + make_interval(months => private.hr_keep_months(x.organisation_id, 'tips'))) < p_today
    and exists (select 1 from private.tip_policies y where y.organisation_id = x.organisation_id and y.saved_at > x.saved_at);
  delete from private.pay_run_items i where i.run_id is null and i.source = 'tips' and not exists (select 1 from private.tip_shares s where s.id = i.source_id);
  return n + n2;
end;
$$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_tips' where kind = 'tips';

-- Once each: tips to pay within 7 days, a request due within 7 days, a policy to review within 60 days.
create function private.pay_tips_remind(p_today date default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_today date := coalesce(p_today, (now() at time zone 'Europe/London')::date); r record; n integer := 0;
begin
  for r in
    select 'period' as what, t.id, t.organisation_id as org, t.location_id as loc, null::uuid as mid, 'Tips have to be paid soon' as title from private.tip_periods t
    where t.reminded_on is null and private.tip_pay_by(t.month) between v_today and v_today + 7
      and (t.state = 'open' or private.tip_other_pence(t) > 0 and t.other_paid_on is null
           or exists (select 1 from private.tip_shares s where s.period_id = t.id and t.paid_how = 'payroll' and s.membership_id is not null and not s.agency and s.pence > 0 and not private.pay_in_file('tips', s.id)))
    union all
    select 'request', q.id, q.organisation_id, null, q.membership_id, 'An answer about tips is due soon' from private.tip_requests q where q.reminded_on is null and q.answered_at is null and q.due_on <= v_today + 7
    union all
    select 'policy', x.id, x.organisation_id, null, null, 'The tips policy needs a review' from private.tip_policies x
    where x.reminded_on is null and x.review_by <= v_today + 60 and not exists (select 1 from private.tip_policies y where y.organisation_id = x.organisation_id and y.saved_at > x.saved_at)
  loop
    perform private.notify(r.org, u, 'hr.tips', r.title, 'Open Taventra Hub, Tips.', '/staff/tips', true)
    from private.members_with_permission(r.org, 'pay.manage', r.loc) u join public.memberships m on m.organisation_id = r.org and m.user_id = u
    where r.mid is null or private.pay_member_covers(m.id, r.mid);
    if r.what = 'period' then update private.tip_periods set reminded_on = v_today where id = r.id;
    elsif r.what = 'request' then update private.tip_requests set reminded_on = v_today where id = r.id;
    else update private.tip_policies set reminded_on = v_today where id = r.id; end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;
-- 07:35, on its own minute (cron_spread_test).
select cron.schedule('tips-reminders', '35 7 * * *', 'select private.pay_tips_remind()');

revoke all on function private.tip_pay_by(date), private.tip_split(bigint, bigint[]), private.tip_people(uuid, uuid, date), private.tips_at(uuid, uuid), private.require_tips(uuid), private.tip_in_file(uuid),
  private.tip_other_pence(private.tip_periods), private.tip_basis(private.tip_periods), private.tip_can_share(private.tip_periods), private.tip_policy_json(uuid), private.tip_record(uuid, date, date),
  private.tip_request_put(uuid, date, date, date, uuid), private.hr_purge_tips(date, integer), private.pay_tips_remind(date) from public, anon, authenticated;
revoke all on function public.pay_tips_start(uuid, uuid, date, bigint), public.pay_tips_period(uuid), public.pay_tips_save(uuid, integer, jsonb, boolean), public.pay_tips_reopen(uuid, integer, text), public.pay_tips_drop(uuid),
  public.pay_tips_paid(uuid, date), public.pay_save_tip_points(uuid, jsonb), public.pay_save_tip_policy(uuid, text, uuid, date, date, text, date, date), public.pay_ask_tip_record(uuid, date, date),
  public.pay_write_tip_request(uuid, date, date, date), public.pay_answer_tip_request(uuid), public.pay_tips(uuid), public.pay_my_tips(uuid) from public, anon;
grant execute on function public.pay_tips_start(uuid, uuid, date, bigint), public.pay_tips_period(uuid), public.pay_tips_save(uuid, integer, jsonb, boolean), public.pay_tips_reopen(uuid, integer, text), public.pay_tips_drop(uuid),
  public.pay_tips_paid(uuid, date), public.pay_save_tip_points(uuid, jsonb), public.pay_save_tip_policy(uuid, text, uuid, date, date, text, date, date), public.pay_ask_tip_record(uuid, date, date),
  public.pay_write_tip_request(uuid, date, date, date), public.pay_answer_tip_request(uuid), public.pay_tips(uuid), public.pay_my_tips(uuid) to authenticated;
