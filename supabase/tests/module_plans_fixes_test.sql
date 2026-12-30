-- Taventra Hub · Module plans review fixes: a plan change with a future start keeps the
-- current plan until then; a plan change cannot strand a module without what it depends on;
-- a module whose dependency lapses stops counting as granted; a business can switch off a
-- module whose only dependant is no longer granted; extending a demo extends its trial
-- grants; a demo without a list of its own starts with the hotel's recommended modules.
-- Self-rolling-back. success → "MODULE PLANS FIXES TESTS PASSED (6/6)". Development database only.
do $t$
declare
  uadm uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); uanon uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_d uuid; g uuid; ok boolean; npass int := 0; ts timestamptz;
  c_adm text := json_build_object('sub', uadm, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mpf-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uadm, uo]) as x;
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  values (uanon, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, now(), now());
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into private.platform_admins (user_id) values (uadm);
  insert into public.plans (key, name, module_keys) values
    ('mpf_stock_' || sfx, 'With stock', '{stock,staff}'),
    ('mpf_lite_' || sfx, 'Lite', '{stock}');

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('MPF Org', 'mpf-a-' || sfx, '{restaurant}', 'Site');
  reset role;
  delete from public.organisation_modules where organisation_id = org_a;
  delete from public.subscription_entitlements where organisation_id = org_a;

  -- F1 A plan change starting tomorrow keeps the current plan until then
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_grant_plan(org_a, 'mpf_stock_' || sfx, null, null, null);
  perform public.admin_grant_plan(org_a, 'mpf_lite_' || sfx, (now() at time zone 'Europe/London')::date + 1, null, null);
  reset role;
  if not private.module_enabled(org_a, 'staff') then
    raise exception 'MODULE PLANS FIXES TEST FAILED: F1 staff lost before the new plan starts';
  end if;
  npass := npass + 1;

  -- F2 A plan change that would leave HR & Pay without Staff is refused
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_grant_module(org_a, 'hr_pay', null, null, null);
  ok := false;
  begin
    perform public.admin_grant_plan(org_a, 'mpf_lite_' || sfx, null, null, null);
  exception when others then ok := sqlerrm like 'End the % grant first%';
  end;
  reset role;
  if not ok then raise exception 'MODULE PLANS FIXES TEST FAILED: F2 plan change stranded HR & Pay'; end if;
  npass := npass + 1;

  -- F3 When Staff's grant lapses, HR & Pay stops counting as granted too
  update public.subscription_entitlements set valid_to = now()
  where organisation_id = org_a and kind = 'package' and valid_from <= now();
  if 'hr_pay' in (select private.org_granted_modules(org_a)) then
    raise exception 'MODULE PLANS FIXES TEST FAILED: F3 hr_pay granted without staff';
  end if;
  npass := npass + 1;

  -- F4 Staff can be switched off when its only dependant (HR & Pay) is no longer granted
  ok := true;
  begin
    update public.organisation_modules set disabled_at = now()
    where organisation_id = org_a and module_key = 'staff';
  exception when others then ok := false;
  end;
  if not ok then raise exception 'MODULE PLANS FIXES TEST FAILED: F4 staff stuck on under an ungranted HR & Pay'; end if;
  npass := npass + 1;

  -- F5/F6 A demo without a list of its own (a visitor's from before) starts with the hotel's modules; extending it extends its grants
  insert into public.organisations (name, slug, business_types) values ('Demo', 'demo-' || sfx, '{hotel}') returning id into org_d;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '24 hours' where id = org_d;
  insert into public.roles (organisation_id, key, name, is_system) values (org_d, 'owner', 'Owner', true);
  insert into public.memberships (organisation_id, user_id, role_id) select org_d, uanon, r.id from public.roles r where r.organisation_id = org_d;
  if not (private.module_enabled(org_d, 'rota') and private.module_enabled(org_d, 'food_safety')) then
    raise exception 'MODULE PLANS FIXES TEST FAILED: F5 new demo lacks rota or food safety';
  end if;
  npass := npass + 1;

  update public.organisations set demo_expires_at = demo_expires_at + interval '7 days' where id = org_d;
  select min(valid_to) into ts from public.subscription_entitlements where organisation_id = org_d and source = 'trial';
  if ts is distinct from (select demo_expires_at from public.organisations where id = org_d) then
    raise exception 'MODULE PLANS FIXES TEST FAILED: F6 trial grants end % but the demo ends later', ts;
  end if;
  npass := npass + 1;

  raise exception 'MODULE PLANS FIXES TESTS PASSED (%/6)', npass;
end;
$t$;
