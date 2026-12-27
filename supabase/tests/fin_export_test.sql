-- Taventra Hub · Finance 8/8: downloads of the profit and loss are recorded, and only for somebody who may see it.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 8.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE EXPORT TESTS PASSED (8/8)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; v text; r text; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.log_as(p_uid uuid, p_org uuid, p_detail jsonb, p_kind text default 'profit_loss', p_aal text default 'aal2') returns text language plpgsql as $b$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        perform public.log_export(p_org, p_kind, p_detail);
        perform set_config('role', 'none', true);
        return 'ok';
      exception when others then
        perform set_config('role', 'none', true);
        return sqlstate;
      end;
    end $b$;
    create function pg_temp.logged(p_org uuid) returns text language sql as $b$
      select changes::text from public.audit_logs where organisation_id = p_org and entity_type = 'export' order by id desc limit 1;
    $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ug, us, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  foreach r in array array[uo::text, ub::text] loop
    perform set_config('request.jwt.claims', json_build_object('sub', r, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform set_config('role', 'authenticated', true);
    perform public.create_organisation('Fin Org', 'fin-' || left(r, 8) || '-' || sfx, '{hotel}', 'Site A');
    perform set_config('role', 'none', true);
  end loop;
  select id into org from public.organisations where slug = 'fin-' || left(uo::text, 8) || '-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-' || left(ub::text, 8) || '-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  -- ug: Finance at Site A only, without pay access. us: a team member.
  insert into public.roles (organisation_id, name, key) values (org, 'Fin reader', 'fin_reader_' || sfx);
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, x.id, 'finance.view' from public.roles x where x.organisation_id = org and x.key = 'fin_reader_' || sfx;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, q.id from (values (ug, 'fin_reader_' || sfx), (us, 'team_member')) x(u, k) join public.roles q on q.organisation_id = org and q.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (ug, us);

  -- X1 not while Finance is off
  if pg_temp.log_as(uo, org, '{}') = '42501' then passed := passed + 1; else fails := fails || 'X1 recorded while Finance is off'::text; end if;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x, 'manual' from unnest(array[org, org_b]) o, unnest(array['staff', 'finance']) x on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) select o, x from unnest(array[org, org_b]) o, unnest(array['staff', 'finance']) x on conflict do nothing;

  -- X2 what is kept: the months, the property, the format and the rows; never an amount
  r := pg_temp.log_as(uo, org, jsonb_build_object('from', '2026-11-01', 'to', '2026-11-30', 'format', 'xlsx', 'rows', 31, 'location_id', loc, 'ebitda', 4242));
  if r = 'ok' and pg_temp.logged(org)::jsonb = jsonb_build_object('kind', 'profit_loss', 'from', '2026-11-01', 'to', '2026-11-30', 'format', 'xlsx', 'rows', 31, 'location_id', loc)
  then passed := passed + 1; else fails := fails || ('X2 ' || r || ' ' || coalesce(pg_temp.logged(org), 'nothing')); end if;

  -- X3 somebody at one property: that one, not the other
  v := pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc)) || ' ' || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc2)) || ' ' || pg_temp.log_as(ug, org, '{}');
  if v = 'ok 42501 ok' then passed := passed + 1; else fails := fails || ('X3 ' || v); end if;

  -- X4 never without two-step sign-in, without the permission, or for another business
  v := pg_temp.log_as(uo, org, '{}', 'profit_loss', 'aal1') || ' ' || pg_temp.log_as(us, org, '{}') || ' ' || pg_temp.log_as(ub, org, '{}') || ' ' || pg_temp.log_as(ub, org_b, '{}');
  if v = '42501 42501 42501 ok' then passed := passed + 1; else fails := fails || ('X4 ' || v); end if;

  -- X5 the other kinds are as they were
  v := pg_temp.log_as(uo, org, '{}', 'contacts') || ' ' || pg_temp.log_as(uo, org, '{}', 'competency');
  if v = '42501 ok' then passed := passed + 1; else fails := fails || ('X5 ' || v); end if;

  -- X6 a budget: only of a place that the person covers, never without two-step sign-in or the permission
  v := pg_temp.log_as(uo, org, '{}', 'finance_budget') || ' ' || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc), 'finance_budget') || ' '
    || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc2), 'finance_budget') || ' ' || pg_temp.log_as(ug, org, '{}', 'finance_budget') || ' '
    || pg_temp.log_as(uo, org, '{}', 'finance_budget', 'aal1') || ' ' || pg_temp.log_as(us, org, '{}', 'finance_budget') || ' ' || pg_temp.log_as(ub, org, '{}', 'finance_budget');
  if v = 'ok ok 42501 42501 42501 42501 42501' then passed := passed + 1; else fails := fails || ('X6 ' || v); end if;

  -- X7 key figures and the gross profit: the same, and never the whole business for somebody at one property
  foreach k in array array['key_figures', 'gross_profit', 'money_held'] loop
    v := pg_temp.log_as(uo, org, '{}', k) || ' ' || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc), k) || ' '
      || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc2), k) || ' ' || pg_temp.log_as(ug, org, '{}', k) || ' '
      || pg_temp.log_as(uo, org, '{}', k, 'aal1') || ' ' || pg_temp.log_as(us, org, '{}', k) || ' ' || pg_temp.log_as(ub, org, '{}', k);
    if v <> 'ok ok 42501 42501 42501 42501 42501' then fails := fails || ('X7 ' || k || ' ' || v); end if;
  end loop;
  if not exists (select 1 from unnest(fails) f where f like 'X7%') then passed := passed + 1; end if;

  -- X8 purchases and what the business owns: also for somebody who only asks for or approves them, for a place they cover
  update public.role_permissions set permission_key = 'finance.approve_capex' where organisation_id = org and permission_key = 'finance.view' and role_id = (select x.id from public.roles x where x.key = 'fin_reader_' || sfx);
  foreach k in array array['purchases', 'owned_items'] loop
    v := pg_temp.log_as(uo, org, '{}', k) || ' ' || pg_temp.log_as(ug, org, '{}', k) || ' ' || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc), k) || ' '
      || pg_temp.log_as(ug, org, jsonb_build_object('location_id', loc2), k) || ' ' || pg_temp.log_as(ug, org, '{}', 'profit_loss') || ' '
      || pg_temp.log_as(uo, org, '{}', k, 'aal1') || ' ' || pg_temp.log_as(us, org, '{}', k) || ' ' || pg_temp.log_as(ub, org, '{}', k);
    if v <> 'ok ok ok 42501 42501 42501 42501 42501' then fails := fails || ('X8 ' || k || ' ' || v); end if;
  end loop;
  -- the cash flow: only with everything that it needs
  v := pg_temp.log_as(uo, org, '{}', 'cash_flow') || ' ' || pg_temp.log_as(ug, org, '{}', 'cash_flow') || ' ' || pg_temp.log_as(uo, org, '{}', 'cash_flow', 'aal1') || ' ' || pg_temp.log_as(ub, org, '{}', 'cash_flow');
  if v <> 'ok 42501 42501 42501' then fails := fails || ('X8 cash_flow ' || v); end if;
  if not exists (select 1 from unnest(fails) f where f like 'X8%') then passed := passed + 1; end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE EXPORT TESTS FAILED (%/8): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE EXPORT TESTS PASSED (8/8)';
end;
$t$;
