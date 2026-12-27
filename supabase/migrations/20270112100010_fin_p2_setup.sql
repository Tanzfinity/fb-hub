-- Taventra Hub · Finance Part 2 (2/9): permissions and settings for payments, purchases and cash flow (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 1.
--
--  * finance.capex: ask for a purchase and follow it. finance.approve_capex: decide on somebody else's. finance.cash: the cash flow.
--    System roles get them as their templates say; a role that a business made itself is not changed.
--  * private.fin_cash_can(): cash flow needs finance.cash, the whole business AND pay access. A balance and a forecast hold wages, so a
--    page that only left the wages out would give them back by subtraction.
--  * payments_from: from this month a business records which bills are paid. assets_from: from this month Taventra works out the
--    depreciation of what the business owns. Empty: not used, and Finance works as before. Each stays where it is once something uses it
--    (private.fin_payments_started() and private.fin_assets_started(), completed in 3/9 and 5/9).
-- Tests: supabase/tests/fin_p2_setup_test.sql, and every earlier Finance suite.

insert into public.permissions (key, module_key, description) values
  ('finance.capex', 'finance', 'Ask for a big purchase and follow it, for their properties'),
  ('finance.approve_capex', 'finance', 'Approve or refuse a big purchase asked for by someone else'),
  ('finance.cash', 'finance', 'See and set up the cash flow (needs the whole business and access to pay)')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select k, p from unnest(array['owner', 'admin']) k cross join unnest(array['finance.capex', 'finance.approve_capex', 'finance.cash']) p
union select 'general_manager', 'finance.capex'
on conflict do nothing;

-- Existing businesses' system roles follow their templates.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('finance.capex', 'finance.approve_capex', 'finance.cash')
on conflict do nothing;

alter table private.fin_settings
  add column payments_from date check (extract(day from payments_from) = 1),
  add column assets_from date check (extract(day from assets_from) = 1);

create function private.fin_cash_can(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.fin_can(p_org, 'finance.cash') and private.fin_whole_business(p_org) and private.fin_sees_pay(p_org), false);
$$;

create function private.fin_payments_started(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$ select false; $$;

create function private.fin_assets_started(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$ select false; $$;

create or replace function public.fin_save_settings(p_org uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s private.fin_settings;
  v_keys constant text[] := array['accounts_in', 'data_in', 'year_start_month', 'day_ends_at', 'capex_min_pence', 'min_pay_group', 'pension_bp', 'set_up', 'step_done',
                                  'needs_you_from_pence', 'site_profit_leaves_out', 'first_views', 'payments_from', 'assets_from'];
  v_changed text[];
  v_limit integer;
  v_pension integer;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  if p ? 'first_views' then
    if jsonb_typeof(p -> 'first_views') is distinct from 'object' or exists (
         select 1 from jsonb_each(p -> 'first_views') v
         where jsonb_typeof(v.value) <> 'string' or v.value #>> '{}' <> all (array['month', 'week', 'business', 'work'])
            or not exists (select 1 from public.roles r where r.organisation_id = p_org and r.id::text = v.key)) then
      raise exception 'Those settings are not valid.' using errcode = '22023';
    end if;
  end if;
  if p ? 'site_profit_leaves_out' and jsonb_typeof(p -> 'site_profit_leaves_out') is distinct from 'array' then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  perform private.fin_check_day((p ->> k)::date) from unnest(array['payments_from', 'assets_from']) k;
  -- From a month that has not begun, every bill of today would count as settled.
  if (p ->> 'payments_from')::date > private.org_today(p_org) then
    raise exception 'Record payments from this month, or from an earlier one.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  perform private.fin_ensure_company(p_org);
  insert into private.fin_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.fin_settings x where x.organisation_id = p_org for update;
  if p ? 'payments_from' and (p ->> 'payments_from')::date is distinct from s.payments_from and private.fin_payments_started(p_org) then
    raise exception 'Payments are already recorded, so the month they start can''t change.' using errcode = '22023';
  end if;
  if p ? 'assets_from' and (p ->> 'assets_from')::date is distinct from s.assets_from and private.fin_assets_started(p_org) then
    raise exception 'Items are already recorded, so the month they start can''t change.' using errcode = '22023';
  end if;
  -- a closed month keeps the depreciation it was closed with, so the list can't answer for it as well
  if p ? 'assets_from' and (p ->> 'assets_from')::date is distinct from s.assets_from
     and exists (select 1 from private.fin_latest_months(p_org) m where m.status = 'locked' and m.month >= (p ->> 'assets_from')::date) then
    raise exception 'That month, or a later one, is closed. Choose a month after the last closed one.' using errcode = '22023';
  end if;
  select array_agg(k order by k) into v_changed from jsonb_object_keys(p) k;
  begin
    update private.fin_settings x set
      accounts_in = case when p ? 'accounts_in' then p ->> 'accounts_in' else x.accounts_in end,
      data_in = case when p ? 'data_in' then p ->> 'data_in' else x.data_in end,
      year_start_month = case when p ? 'year_start_month' then (p ->> 'year_start_month')::integer else x.year_start_month end,
      day_ends_at = case when p ? 'day_ends_at' then (p ->> 'day_ends_at')::time else x.day_ends_at end,
      capex_min_pence = case when p ? 'capex_min_pence' then (p ->> 'capex_min_pence')::bigint else x.capex_min_pence end,
      min_pay_group = case when p ? 'min_pay_group' then (p ->> 'min_pay_group')::integer else x.min_pay_group end,
      pension_bp = case when p ? 'pension_bp' then (p ->> 'pension_bp')::integer else x.pension_bp end,
      needs_you_from_pence = case when p ? 'needs_you_from_pence' then (p ->> 'needs_you_from_pence')::bigint else x.needs_you_from_pence end,
      site_profit_leaves_out = case when p ? 'site_profit_leaves_out' then array(select jsonb_array_elements_text(p -> 'site_profit_leaves_out')) else x.site_profit_leaves_out end,
      first_views = case when p ? 'first_views' then p -> 'first_views' else x.first_views end,
      payments_from = case when p ? 'payments_from' then (p ->> 'payments_from')::date else x.payments_from end,
      assets_from = case when p ? 'assets_from' then (p ->> 'assets_from')::date else x.assets_from end,
      set_up_at = case when coalesce((p ->> 'set_up')::boolean, false) then coalesce(x.set_up_at, now()) else x.set_up_at end,
      steps_done = case when p ? 'step_done' and p ->> 'step_done' <> all (x.steps_done) then x.steps_done || (p ->> 'step_done') else x.steps_done end,
      updated_by = (select auth.uid()), updated_at = now()
    where x.organisation_id = p_org returning x.min_pay_group, x.pension_bp into v_limit, v_pension;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
  -- A lower number shows more pay. Compared as saved, so that no way of writing the number gets round it.
  if v_limit < s.min_pay_group and private.fin_sees_pay(p_org) is not true then
    raise exception 'Only somebody who can see pay can lower this number. It is % now.', s.min_pay_group using errcode = '22023';
  end if;
  -- The percentage is in every wage total: two months at different ones, taken from one another, gave one person's pay.
  if v_pension <> s.pension_bp and private.fin_sees_pay(p_org) is not true then
    raise exception 'Only somebody who can see pay can change the pension percentage. It is % now.', (s.pension_bp / 100.0)::float8 || '%' using errcode = '22023';
  end if;
  if p ?| array['day_ends_at', 'pension_bp', 'assets_from'] then
    perform private.fin_mark_stale(p_org, true, null, null, null);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_settings', null, v_changed);
end;
$$;

revoke all on function private.fin_cash_can(uuid), private.fin_payments_started(uuid), private.fin_assets_started(uuid) from public, anon, authenticated;
