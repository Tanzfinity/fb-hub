-- A new hourly pay rate below the minimum wage for the person's age gets a warning when it is saved (functional test,
-- 25/12/2026). Before, £1.00 an hour was accepted in silence until payroll blocked it. The same rates and rules as
-- payroll_checks. Only people who may set this person's pay, after two-step sign-in; no date of birth is returned.
-- Returns null when there is nothing to say, else {check, minimum_pence}, with payroll_checks' names.

create function public.pay_rate_minimum(p_membership uuid, p_amount_pence integer, p_effective_from date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.membership_org(p_membership);
  v_day date;
  v_dob date;
  w record;
begin
  if v_org is null or not private.hr_can(v_org, 'pay.manage') then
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
$$;
revoke all on function public.pay_rate_minimum(uuid, integer, date) from public, anon;
grant execute on function public.pay_rate_minimum(uuid, integer, date) to authenticated;
