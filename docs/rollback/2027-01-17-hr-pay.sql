-- Taventra Hub · Roll back of HR Stage D "Pay" (20270117040100 to 20270117040500).
-- Put the app back to its earlier version first: the new screens call these functions.
-- Run from the top: the last migration comes off first.
-- What is lost: payroll files that were kept, bands, bonuses and requests, tips with their three-year record, benefits. EXPORT THEM FIRST:
-- the tips record has to be kept for three years. Pay rates stay.

-- 20270117040500_hr_benefits
do $rb$
declare d text := pg_get_functiondef('private.hr_purge_contracts(date,integer)'::regprocedure); o constant text := ' + private.hr_purge_benefits(p_today, p_limit)';
begin
  if position(o in d) = 0 then raise exception 'hr_purge_contracts is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '');
end
$rb$;
drop function public.hr_benefits(uuid), public.hr_save_benefit(uuid, uuid, timestamptz, jsonb), public.hr_set_benefit_member(uuid, uuid, jsonb), public.hr_my_benefits(uuid), private.hr_purge_benefits(date, integer);
drop table private.hr_benefit_members, private.hr_benefits;

-- 20270117040400_pay_tips
select cron.unschedule('tips-reminders');
update private.hr_retention_kinds set purge_fn = null where kind = 'tips';
drop function public.pay_tips_start(uuid, uuid, date, bigint), public.pay_tips_period(uuid), public.pay_tips_save(uuid, integer, jsonb, boolean), public.pay_tips_reopen(uuid, integer, text), public.pay_tips_drop(uuid),
  public.pay_tips_paid(uuid, date), public.pay_save_tip_points(uuid, jsonb), public.pay_save_tip_policy(uuid, text, uuid, date, date, text, date, date), public.pay_ask_tip_record(uuid, date, date),
  public.pay_write_tip_request(uuid, date, date, date), public.pay_answer_tip_request(uuid), public.pay_tips(uuid), public.pay_my_tips(uuid),
  private.pay_tips_remind(date), private.hr_purge_tips(date, integer), private.tip_request_put(uuid, date, date, date, uuid), private.tip_record(uuid, date, date), private.tip_policy_json(uuid),
  private.tip_can_share(private.tip_periods), private.tip_basis(private.tip_periods), private.tip_other_pence(private.tip_periods), private.tip_in_file(uuid), private.require_tips(uuid), private.tips_at(uuid, uuid),
  private.tip_people(uuid, uuid, date), private.tip_split(bigint, bigint[]), private.tip_pay_by(date);
drop function private.pay_extras_due(uuid, date, uuid);
drop table private.tip_requests, private.tip_policies, private.tip_steps, private.tip_shares, private.tip_periods, private.tip_points;

-- 20270117040300_pay_requests
drop function public.pay_ask(uuid, text, integer, date, text, text, uuid), public.pay_change_request(uuid, integer, integer, date, text), public.pay_decide(uuid, integer, text, text),
  public.pay_withdraw(uuid, integer), public.pay_requests(uuid), public.pay_my_bonuses(uuid), public.pay_second_person(uuid);
CREATE OR REPLACE FUNCTION public.pay_set_rate(p_membership uuid, p_pay_type text, p_amount_pence integer, p_effective_from date, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_id uuid;
begin
  if v_org is null or not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if private.my_membership(v_org) = p_membership then
    raise exception 'You cannot set your own pay. Ask another person with pay access.' using errcode = 'P0001';
  end if;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, note, created_by)
  values (v_org, p_membership, p_pay_type, p_amount_pence, p_effective_from,
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'set_pay',
    jsonb_build_object('pay_type', p_pay_type, 'effective_from', p_effective_from));
  return v_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.pay_rate_minimum(p_membership uuid, p_amount_pence integer, p_effective_from date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.membership_org(p_membership);
  v_day date;
  v_dob date;
  w record;
begin
  if v_org is null or not private.hr_can_person(p_membership, 'pay.manage') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_day := greatest(p_effective_from, private.org_today(v_org));
  select sp.date_of_birth into v_dob from private.staff_personal sp where sp.membership_id = p_membership;
  select x.* into w from (select 1) one
  left join public.staff_profiles pf on pf.membership_id = p_membership
  cross join lateral private.minimum_wage_on(v_dob, coalesce(pf.employment_type = 'apprentice', false),
                                             pf.apprenticeship_start, v_day) x;
  if w.min_pence is not null and p_amount_pence < w.min_pence then
    return jsonb_build_object('check', 'below_minimum', 'minimum_pence', w.min_pence);
  elsif v_dob is null and p_amount_pence < w.adult_pence then
    return jsonb_build_object('check', 'min_wage_no_dob', 'minimum_pence', w.adult_pence);
  elsif v_dob is not null and not w.certain and p_amount_pence < w.band_pence then
    return jsonb_build_object('check', 'apprentice_year', 'minimum_pence', w.band_pence);
  end if;
  return null;
end;
$function$
;
drop function private.pay_tell_deciders(private.pay_requests), private.pay_request_check(uuid, text, text, integer, date, text), private.require_pay_request(uuid), private.pay_request_seen(private.pay_requests),
  private.pay_may_decide(uuid, private.pay_requests), private.pay_member_covers(uuid, uuid), private.pay_put_rate(uuid, text, integer, date, text), private.pay_minimum(uuid, integer, date);
drop table private.pay_request_steps, private.pay_requests;

-- 20270117040200_pay_bands
drop function public.pay_bands(uuid), public.pay_save_band(uuid, uuid, uuid, text, integer, integer, date), public.pay_remove_band(uuid), public.pay_save_market(uuid, uuid, text, integer, text, date),
  private.require_pay_band(uuid, uuid, uuid), private.pay_band_place(uuid, text, integer, date), private.pay_band_on(uuid, uuid, text, date), private.pay_position(uuid);
drop table private.pay_market, private.pay_bands;

-- 20270117040100_pay_runs
update private.hr_retention_kinds set purge_fn = null where kind = 'pay_runs';
drop function public.pay_make_run(uuid, date, date, uuid, uuid), public.pay_runs(uuid), public.pay_run(uuid), public.pay_run_file(uuid), public.pay_take_back_run(uuid, boolean), public.pay_extras_waiting(uuid, date, uuid),
  public.pay_file_layout(uuid), public.pay_save_file_layout(uuid, timestamptz, jsonb), private.hr_purge_pay_runs(date, integer), private.pay_row_empty(jsonb), private.pay_row_money(jsonb),
  private.require_pay_run(uuid), private.pay_scope(uuid, uuid), private.pay_run_reach(private.pay_runs), private.pay_in_file(text, uuid), private.pay_lock(uuid);
drop table private.pay_file_layouts, private.pay_run_items, private.pay_runs;
drop function private.tg_pay_run_kept();
-- The lines of the access log stay, so its list of actions stays too.
