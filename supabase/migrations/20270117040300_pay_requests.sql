-- Taventra Hub · Bonuses and pay changes that a second person decides (plan "HR: the 7 pillars", task 12; owner's decision 2).
--
--  * Asking: pay.manage for the people in reach, or staff.reviews for the people they manage (bonuses only). Never for oneself.
--  * Deciding: hr.approve, for somebody in reach, never about oneself and never by anybody who asked for it or changed it.
--    With nobody left who may decide, it waits, and the page names people who could be given the permission.
--  * A change of an agreed bonus asks again. A bonus that is in a payroll file is changed only after that file was taken back.
--  * An agreed rate goes the same way as public.pay_set_rate(): private.pay_put_rate(). With "Pay changes need a second person" on,
--    pay_set_rate() itself is refused. The minimum wage check comes along as a note; the payroll file is stopped by it, as today.
--  * Notices and the access log say that there is a request, never the amount or the reason.
-- Previous pay_set_rate and pay_rate_minimum: 20270115200090. Previous pay_extras_due, hr_purge_pay_runs: 20270117040100.
-- Test: supabase/tests/pay_requests_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay.sql.
insert into private.hr_log_actions (action) values ('ask_pay'), ('change_pay_request'), ('decide_pay_request'), ('withdraw_pay_request'), ('view_pay_requests') on conflict do nothing;

create table private.pay_requests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  kind text not null check (kind in ('bonus', 'rate')),
  pay_type text check (pay_type in ('hourly', 'salary')),
  pence integer not null check (pence between 1 and 100000000),
  from_on date not null,                                    -- a rate: from this day. A bonus: in the first payroll file that ends on or after this day
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  state text not null default 'waiting' check (state in ('waiting', 'sent_back', 'approved', 'refused', 'withdrawn')),
  version integer not null default 1,
  asked_by uuid references public.profiles (id) on delete set null,
  asked_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  client_id uuid,
  rate_id uuid references private.pay_rates (id) on delete set null,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  check ((kind = 'rate') = (pay_type is not null)),
  unique (organisation_id, client_id)
);
create index pay_requests_org_idx on private.pay_requests (organisation_id, state);
create index pay_requests_member_idx on private.pay_requests (membership_id, organisation_id);
create index pay_requests_asked_by_idx on private.pay_requests (asked_by);
create index pay_requests_decided_by_idx on private.pay_requests (decided_by);
create index pay_requests_rate_idx on private.pay_requests (rate_id);

-- Who did what. Everybody with a line "asked" or "changed" can't decide.
create table private.pay_request_steps (
  id bigint generated always as identity primary key,
  request_id uuid not null references private.pay_requests (id) on delete cascade,
  what text not null check (what in ('asked', 'changed', 'approved', 'sent_back', 'refused', 'withdrawn')),
  by_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  pence integer not null,
  note text check (char_length(note) <= 300)
);
create index pay_request_steps_request_idx on private.pay_request_steps (request_id);
create index pay_request_steps_by_idx on private.pay_request_steps (by_id);

alter table private.pay_requests enable row level security;
alter table private.pay_request_steps enable row level security;
revoke all on private.pay_requests, private.pay_request_steps from public, anon, authenticated;

-- The minimum wage check of a rate, for whoever may see this person's pay here. The answers are as before.
create function private.pay_minimum(p_membership uuid, p_amount_pence integer, p_from date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_dob date; w record;
begin
  select sp.date_of_birth into v_dob from private.staff_personal sp where sp.membership_id = p_membership;
  select x.* into w from (select 1) one
  left join public.staff_profiles pf on pf.membership_id = p_membership
  cross join lateral private.minimum_wage_on(v_dob, coalesce(pf.employment_type = 'apprentice', false), pf.apprenticeship_start,
                                             greatest(p_from, private.org_today(private.membership_org(p_membership)))) x;
  if w.min_pence is not null and p_amount_pence < w.min_pence then return jsonb_build_object('check', 'below_minimum', 'minimum_pence', w.min_pence);
  elsif v_dob is null and p_amount_pence < w.adult_pence then return jsonb_build_object('check', 'min_wage_no_dob', 'minimum_pence', w.adult_pence);
  elsif v_dob is not null and not w.certain and p_amount_pence < w.band_pence then return jsonb_build_object('check', 'apprentice_year', 'minimum_pence', w.band_pence);
  end if;
  return null;
end;
$$;

create or replace function public.pay_rate_minimum(p_membership uuid, p_amount_pence integer, p_effective_from date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership);
begin
  if v_org is null or not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return private.pay_minimum(p_membership, p_amount_pence, p_effective_from);
end;
$$;

create function private.pay_put_rate(p_membership uuid, p_pay_type text, p_amount_pence integer, p_effective_from date, p_note text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership); v_id uuid;
begin
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, note, created_by)
  values (v_org, p_membership, p_pay_type, p_amount_pence, p_effective_from, nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'set_pay', jsonb_build_object('pay_type', p_pay_type, 'effective_from', p_effective_from));
  return v_id;
end;
$$;

create or replace function public.pay_set_rate(p_membership uuid, p_pay_type text, p_amount_pence integer, p_effective_from date, p_note text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership);
begin
  if v_org is null or not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_membership(v_org) = p_membership then
    raise exception 'You cannot set your own pay. Ask another person with pay access.' using errcode = 'P0001';
  end if;
  if (private.hr_settings_of(v_org)).pay_second_person then
    raise exception 'In this business a second person agrees to every pay change. Ask for it instead.' using errcode = 'P0001';
  end if;
  return private.pay_put_rate(p_membership, p_pay_type, p_amount_pence, p_effective_from, p_note);
end;
$$;

-- private.covers_person() for any member: every property, or one of the other person's own properties.
create function private.pay_member_covers(p_member uuid, p_target uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships me join public.role_permissions a on a.role_id = me.role_id and a.permission_key = 'locations.access_all' where me.id = p_member)
    or exists (select 1 from public.employee_assignments mine join public.employee_assignments theirs on theirs.location_id = mine.location_id
               where mine.membership_id = p_member and theirs.membership_id = p_target
                 and (not theirs.added_from_elsewhere or not exists (select 1 from public.employee_assignments o where o.membership_id = p_target and not o.added_from_elsewhere)));
$$;

-- For the pay form on a profile: does a second person agree to a new rate here?
create function public.pay_second_person(p_org uuid)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  return (private.hr_settings_of(p_org)).pay_second_person;
end;
$$;

-- Whether a member of the business (not only the caller) may decide this one. Two-step sign-in is asked when they do.
create function private.pay_may_decide(p_member uuid, r private.pay_requests)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships me
    join public.role_permissions rp on rp.role_id = me.role_id and rp.permission_key = 'hr.approve'
    where me.id = p_member and me.organisation_id = r.organisation_id and me.status = 'active' and me.deleted_at is null and me.id <> r.membership_id
      and private.person_module_ok(r.organisation_id, me.user_id, 'hr_pay')
      and me.user_id is distinct from r.asked_by
      and not exists (select 1 from private.pay_request_steps s where s.request_id = r.id and s.what in ('asked', 'changed') and s.by_id = me.user_id)
      and private.pay_member_covers(me.id, r.membership_id));
$$;
-- May the caller see this request: pay or approval rights for the person, or it is their own asking.
create function private.pay_request_seen(r private.pay_requests)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_can_person(r.membership_id, 'pay.manage') or private.hr_can_person(r.membership_id, 'hr.approve')
    or r.asked_by = (select auth.uid()) and private.hr_can(r.organisation_id, 'staff.reviews'), false);
$$;
create function private.require_pay_request(p_id uuid)
returns private.pay_requests
language plpgsql security definer set search_path = '' as $$
declare r private.pay_requests;
begin
  select * into r from private.pay_requests where id = p_id;
  if r.id is null or not private.is_org_member(r.organisation_id) then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if not private.pay_request_seen(r) then raise exception 'You cannot open this request.' using errcode = '42501'; end if;
  perform private.pay_lock(r.organisation_id);              -- a payroll file being made waits, and so do we
  select * into r from private.pay_requests where id = p_id for update;
  return r;
end;
$$;

create function private.pay_request_check(p_org uuid, p_kind text, p_pay_type text, p_pence integer, p_from date, p_reason text)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_kind is null or p_kind not in ('bonus', 'rate') or (p_kind = 'rate') <> (p_pay_type is not null) or p_pay_type not in ('hourly', 'salary') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if p_pence is null or p_pence < 1 or p_pence > (case p_kind when 'bonus' then 10000000 else 100000000 end) then raise exception 'Enter an amount in pounds and pence.' using errcode = 'P0001'; end if;
  if p_from is null or p_from not between private.org_today(p_org) - 366 and private.org_today(p_org) + 366 then raise exception 'Choose a day within a year from today.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'Say what it is for, in 3 to 300 characters.' using errcode = 'P0001'; end if;
end;
$$;

create function private.pay_tell_deciders(r private.pay_requests)
returns void
language sql security definer set search_path = '' as $$
  select private.notify(r.organisation_id, m.user_id, 'hr.pay_request', 'A pay request needs a decision', 'Open Taventra Hub to read it.',
                        '/staff/pay/bands' || case r.kind when 'rate' then '?view=changes' else '' end)
  from public.memberships m where m.organisation_id = r.organisation_id and private.pay_may_decide(m.id, r);
$$;

-- p_client_id: made by the page, so pressing twice asks once.
create function public.pay_ask(p_membership uuid, p_kind text, p_pence integer, p_from date, p_reason text, p_pay_type text default null, p_client_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := private.membership_org(p_membership); r private.pay_requests;
begin
  if v_org is null or not private.is_org_member(v_org) then raise exception 'Person not found.' using errcode = 'P0002'; end if;
  if not (private.hr_can_person(p_membership, 'pay.manage')
          or p_kind = 'bonus' and private.hr_can(v_org, 'staff.reviews') and private.can_manage_member(p_membership, 'staff.reviews')) then
    raise exception 'You cannot ask for this for this person.' using errcode = '42501';
  end if;
  if private.my_membership(v_org) = p_membership then raise exception 'Somebody else has to ask for your own pay.' using errcode = 'P0001'; end if;
  perform private.pay_request_check(v_org, p_kind, p_pay_type, p_pence, p_from, p_reason);
  insert into private.pay_requests (organisation_id, membership_id, kind, pay_type, pence, from_on, reason, asked_by, client_id)
  values (v_org, p_membership, p_kind, p_pay_type, p_pence, p_from, btrim(p_reason), (select auth.uid()), p_client_id)
  on conflict (organisation_id, client_id) do nothing returning * into r;
  if r.id is null then
    select * into r from private.pay_requests where organisation_id = v_org and client_id = p_client_id and asked_by = (select auth.uid()) and membership_id = p_membership;
    if r.id is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    return r.id;
  end if;
  insert into private.pay_request_steps (request_id, what, by_id, pence) values (r.id, 'asked', (select auth.uid()), r.pence);
  perform private.hr_log(v_org, p_membership, 'ask_pay', jsonb_build_object('request_id', r.id, 'kind', p_kind));
  perform private.pay_tell_deciders(r);
  return r.id;
end;
$$;

-- By whoever asked, or somebody with pay access. Whatever was agreed before is asked again.
create function public.pay_change_request(p_id uuid, p_seen integer, p_pence integer, p_from date, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare r private.pay_requests := private.require_pay_request(p_id);
begin
  if private.my_membership(r.organisation_id) = r.membership_id or not (r.asked_by is not distinct from (select auth.uid()) or private.hr_can_person(r.membership_id, 'pay.manage')) then
    raise exception 'You cannot change this request.' using errcode = '42501';
  end if;
  if r.version is distinct from p_seen then raise exception 'Somebody else changed or decided this in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if r.state in ('refused', 'withdrawn') or r.kind = 'rate' and r.state = 'approved' then raise exception 'This request is closed. Ask again with a new one.' using errcode = 'P0001'; end if;
  if private.pay_in_file('bonus', r.id) then raise exception 'This bonus is in a payroll file. Take that file back first.' using errcode = 'P0001'; end if;
  perform private.pay_request_check(r.organisation_id, r.kind, r.pay_type, p_pence, p_from, p_reason);
  update private.pay_requests set pence = p_pence, from_on = p_from, reason = btrim(p_reason), state = 'waiting', version = version + 1, decided_by = null, decided_at = null
  where id = r.id returning * into r;
  insert into private.pay_request_steps (request_id, what, by_id, pence) values (r.id, 'changed', (select auth.uid()), r.pence);
  perform private.hr_log(r.organisation_id, r.membership_id, 'change_pay_request', jsonb_build_object('request_id', r.id));
  perform private.pay_tell_deciders(r);
end;
$$;

-- p_decision: approve, send_back or refuse; the last two with a note for whoever asked.
create function public.pay_decide(p_id uuid, p_seen integer, p_decision text, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare r private.pay_requests := private.require_pay_request(p_id); v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_state text; v_rate uuid;
begin
  if private.my_membership(r.organisation_id) = r.membership_id then raise exception 'Somebody else has to decide about your own pay.' using errcode = '42501'; end if;
  if not private.hr_can_person(r.membership_id, 'hr.approve') then raise exception 'You cannot decide this request.' using errcode = '42501'; end if;
  if not private.pay_may_decide(private.my_membership(r.organisation_id), r) then raise exception 'You asked for this, so somebody else decides.' using errcode = '42501'; end if;
  v_state := case p_decision when 'approve' then 'approved' when 'send_back' then 'sent_back' when 'refuse' then 'refused' end;
  if v_state is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if r.state = v_state and r.version = p_seen + 1 and r.decided_by = (select auth.uid()) then return; end if;   -- pressed twice
  if r.state <> 'waiting' or r.version is distinct from p_seen then raise exception 'Somebody else changed or decided this in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if v_state <> 'approved' and v_note is null or char_length(v_note) not between 3 and 300 then raise exception 'Write a short note, 3 to 300 characters.' using errcode = 'P0001'; end if;
  if v_state = 'approved' and r.kind = 'rate' then v_rate := private.pay_put_rate(r.membership_id, r.pay_type, r.pence, r.from_on, left(r.reason, 200)); end if;
  update private.pay_requests set state = v_state, version = version + 1, decided_by = (select auth.uid()), decided_at = now(), rate_id = v_rate where id = r.id;
  insert into private.pay_request_steps (request_id, what, by_id, pence, note) values (r.id, v_state, (select auth.uid()), r.pence, v_note);
  perform private.hr_log(r.organisation_id, r.membership_id, 'decide_pay_request', jsonb_build_object('request_id', r.id));
  perform private.notify(r.organisation_id, r.asked_by, 'hr.pay_request', 'A pay request has an answer', 'Open Taventra Hub to read it.',
                         '/staff/pay/bands' || case r.kind when 'rate' then '?view=changes' else '' end);
end;
$$;

create function public.pay_withdraw(p_id uuid, p_seen integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare r private.pay_requests := private.require_pay_request(p_id);
begin
  if private.my_membership(r.organisation_id) = r.membership_id or not (r.asked_by is not distinct from (select auth.uid()) or private.hr_can_person(r.membership_id, 'pay.manage')) then
    raise exception 'You cannot withdraw this request.' using errcode = '42501';
  end if;
  if r.state = 'withdrawn' then return; end if;
  if r.version is distinct from p_seen then raise exception 'Somebody else changed or decided this in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if r.state = 'refused' or r.kind = 'rate' and r.state = 'approved' then raise exception 'This request is closed.' using errcode = 'P0001'; end if;
  if private.pay_in_file('bonus', r.id) then raise exception 'This bonus is in a payroll file. Take that file back first.' using errcode = 'P0001'; end if;
  update private.pay_requests set state = 'withdrawn', version = version + 1 where id = r.id;
  insert into private.pay_request_steps (request_id, what, by_id, pence) values (r.id, 'withdrawn', (select auth.uid()), r.pence);
  perform private.hr_log(r.organisation_id, r.membership_id, 'withdraw_pay_request', jsonb_build_object('request_id', r.id));
end;
$$;

-- Everything the caller may see: all of the people in reach with pay or approval rights, otherwise only what they asked for.
create function public.pay_requests(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); v_uid uuid := (select auth.uid()); v_pay boolean; v_ok boolean; v_out jsonb;
begin
  v_pay := private.hr_can(p_org, 'pay.manage'); v_ok := private.hr_can(p_org, 'hr.approve');
  if p_org is null or not coalesce(v_pay or v_ok or private.hr_can(p_org, 'staff.reviews'), false) then raise exception 'You cannot see pay requests.' using errcode = '42501'; end if;
  with reach as materialized (select x from private.rls_hr_people('pay.manage') x where v_pay union select x from private.rls_hr_people('hr.approve') x where v_ok),
  mine as (
    select r.*, r.membership_id in (select x from reach) as full_view from private.pay_requests r
    where r.organisation_id = p_org and (r.membership_id in (select x from reach) or r.asked_by = v_uid)
    order by (r.state in ('waiting', 'sent_back')) desc, coalesce(r.decided_at, r.asked_at) desc limit 300
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'membership_id', r.membership_id, 'name', private.person_name(p.preferred_name, p.full_name), 'kind', r.kind, 'pay_type', r.pay_type,
      'pence', r.pence, 'from', r.from_on, 'reason', r.reason, 'state', r.state, 'version', r.version, 'asked_at', r.asked_at, 'decided_at', r.decided_at,
      'asked_by', private.person_name(a.preferred_name, a.full_name), 'decided_by', case when d.id is not null then private.person_name(d.preferred_name, d.full_name) end,
      'about_me', r.membership_id = v_me, 'asked_by_me', r.asked_by is not distinct from v_uid,
      'can_change', r.membership_id is distinct from v_me and (r.asked_by is not distinct from v_uid or r.full_view and v_pay),
      'can_decide', r.state = 'waiting' and v_ok and private.pay_may_decide(v_me, x.req),
      'note', (select s.note from private.pay_request_steps s where s.request_id = r.id and s.note is not null order by s.id desc limit 1),
      'in_file', r.kind = 'bonus' and private.pay_in_file('bonus', r.id),
      'file_to', (select f.to_on from private.pay_run_items i join private.pay_runs f on f.id = i.run_id where i.source = 'bonus' and i.source_id = r.id and i.live),
      -- pay as it is now, the band and the minimum: only for people with pay or approval rights
      'now', case when r.full_view and r.kind = 'rate' and r.state in ('waiting', 'sent_back') then (select jsonb_build_object('pence', c.amount_pence, 'pay_type', c.pay_type) from private.rate_on(r.membership_id, private.org_today(p_org)) c where c.id is not null) end,
      'band', case when r.full_view and r.kind = 'rate' then private.pay_band_place(r.membership_id, r.pay_type, r.pence, r.from_on) end,
      'minimum', case when r.full_view and r.pay_type = 'hourly' and r.state = 'waiting' then private.pay_minimum(r.membership_id, r.pence, r.from_on) end,
      -- nobody may decide: who could be given the permission
      'nobody', case when r.state = 'waiting' and not exists (select 1 from public.memberships m where m.organisation_id = p_org and private.pay_may_decide(m.id, x.req)) then (
          select coalesce(jsonb_agg(z.name), '[]') from (
            select private.person_name(q.preferred_name, q.full_name) as name from public.memberships m join public.profiles q on q.id = m.user_id
            where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null and m.id <> r.membership_id
              and not exists (select 1 from private.pay_request_steps s where s.request_id = r.id and s.what in ('asked', 'changed') and s.by_id = m.user_id)
              and private.pay_member_covers(m.id, r.membership_id)
              and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key in ('hr.view', 'pay.manage', 'people.manage', 'staff.reviews'))
            order by lower(q.full_name), m.id limit 5) z) end)
      order by (r.state in ('waiting', 'sent_back')) desc, coalesce(r.decided_at, r.asked_at) desc, r.id), '[]') into v_out
  from mine r join private.pay_requests x0 on x0.id = r.id cross join lateral (select x0::private.pay_requests as req) x
  join public.memberships m0 on m0.id = r.membership_id left join public.profiles p on p.id = m0.user_id
  left join public.profiles a on a.id = r.asked_by left join public.profiles d on d.id = r.decided_by;
  perform private.hr_log(p_org, null, 'view_pay_requests', null);
  return v_out;
end;
$$;

-- A person's own agreed bonuses, without two-step sign-in, like their own pay.
create function public.pay_my_bonuses(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mid uuid := private.my_membership(p_org);
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'pence', r.pence, 'reason', r.reason, 'from', r.from_on, 'in_file', private.pay_in_file('bonus', r.id)) order by r.from_on desc, r.id), '[]')
          from private.pay_requests r where r.membership_id = v_mid and r.kind = 'bonus' and r.state = 'approved');
end;
$$;

create or replace function private.pay_extras_due(p_org uuid, p_to date, p_location uuid)
returns table (source text, source_id uuid, membership_id uuid, pence bigint, due_on date)
language sql stable security definer set search_path = '' as $$
  select 'bonus', r.id, r.membership_id, r.pence::bigint, r.from_on from private.pay_requests r
  where r.organisation_id = p_org and r.kind = 'bonus' and r.state = 'approved' and r.from_on <= p_to
    and (p_location is null or private.member_at_location(r.membership_id, p_location)
         or exists (select 1 from public.employee_assignments a where a.membership_id = r.membership_id and a.location_id = p_location));
$$;

-- Requests go with the payroll files: closed ones after the same time. An agreed bonus that is in no file is never deleted.
create or replace function private.hr_purge_pay_runs(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; n2 integer;
begin
  perform set_config('taventra.hr_purge', 'on', true);
  with due as (
    select r.id from private.pay_runs r
    where r.to_on + make_interval(months => private.hr_keep_months(r.organisation_id, 'pay_runs')) < p_today
      and not private.hr_held(r.organisation_id, 'pay_runs', r.id, null)
      and not exists (select 1 from private.hr_holds h where h.organisation_id = r.organisation_id and h.released_at is null and h.membership_id = any (r.members))
    order by r.to_on, r.id limit greatest(coalesce(p_limit, 500), 1) for update of r skip locked
  ), gone as (delete from private.pay_runs r using due where r.id = due.id returning r.id)
  select count(*) into n from gone;
  with due as (
    select r.id from private.pay_requests r
    where greatest(r.from_on, (coalesce(r.decided_at, r.asked_at) at time zone 'Europe/London')::date) + make_interval(months => private.hr_keep_months(r.organisation_id, 'pay_runs')) < p_today
      and not private.hr_held(r.organisation_id, 'pay_runs', r.id, r.membership_id)
      and not (r.kind = 'bonus' and r.state = 'approved' and not exists (select 1 from private.pay_run_items i where i.source = 'bonus' and i.source_id = r.id and i.live and i.run_id is null))
    order by r.asked_at, r.id limit greatest(coalesce(p_limit, 500), 1) for update of r skip locked
  ), gone as (delete from private.pay_requests r using due where r.id = due.id returning r.id)
  select count(*) into n2 from gone;
  delete from private.pay_run_items i where i.run_id is null and (not i.live or i.source = 'bonus' and not exists (select 1 from private.pay_requests r where r.id = i.source_id));
  perform set_config('taventra.hr_purge', '', true);
  return n + n2;
end;
$$;

revoke all on function private.pay_minimum(uuid, integer, date), private.pay_put_rate(uuid, text, integer, date, text), private.pay_may_decide(uuid, private.pay_requests),
  private.pay_member_covers(uuid, uuid), private.pay_request_seen(private.pay_requests), private.require_pay_request(uuid),
  private.pay_request_check(uuid, text, text, integer, date, text), private.pay_tell_deciders(private.pay_requests) from public, anon, authenticated;
revoke all on function public.pay_ask(uuid, text, integer, date, text, text, uuid), public.pay_change_request(uuid, integer, integer, date, text), public.pay_decide(uuid, integer, text, text),
  public.pay_withdraw(uuid, integer), public.pay_requests(uuid), public.pay_my_bonuses(uuid), public.pay_second_person(uuid) from public, anon;
grant execute on function public.pay_ask(uuid, text, integer, date, text, text, uuid), public.pay_change_request(uuid, integer, integer, date, text), public.pay_decide(uuid, integer, text, text),
  public.pay_withdraw(uuid, integer), public.pay_requests(uuid), public.pay_my_bonuses(uuid), public.pay_second_person(uuid) to authenticated;
