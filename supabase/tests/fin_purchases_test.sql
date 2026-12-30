-- Taventra Hub · Finance Part 2, 4/9: big purchases (CAPEX), from the request to the last bill.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 3.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE PURCHASES TESTS PASSED (18/20)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; j jsonb; m date; today date; b uuid; c uuid; x uuid; w uuid; p uuid; o1 uuid; o2 uuid; bud uuid; item uuid;
  v text; r text; k text; n bigint; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
  $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, uc, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, r.id from public.roles r where r.organisation_id = org and r.key = 'general_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, x.id, loc from public.memberships x where x.organisation_id = org and x.user_id = ug;
  execute $f$
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb) returns uuid language plpgsql as $b$
    declare r text;
    begin
      r := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, '{"supplier_name": "Acme", "area": "shared", "line": "marketing", "net_pence": 100000, "vat_pence": 20000, "same_ok": true}'::jsonb || p));
      if r like 'ERR:%' then raise exception 'bill: %', r; end if;
      return r::uuid;
    end $b$;
    create function pg_temp.one(p_uid uuid, p_org uuid, p_id uuid) returns jsonb language sql as $b$
      select coalesce(pg_temp.as_user(p_uid, format('select to_jsonb(b) from public.fin_bills(%L, null, ''2000-01-01'', ''2030-01-01'') b where b.id = %L', p_org, p_id)), '')::text::jsonb $b$;
    create function pg_temp.item(p_uid uuid, p_org uuid, p_id uuid, p_pence bigint) returns jsonb language sql as $b$
      select jsonb_build_object('bill_id', p_id, 'amount_pence', p_pence, 'seen', (select u.updated_at::text from private.fin_bills u where u.id = p_id)) $b$;
    create function pg_temp.pay(p_uid uuid, p_org uuid, p_on date, p_items jsonb, p_method text default 'bank', p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_pay_bills(%L, %L, %L, %L, %L)', p_org, p_on, p_method, 'BACS 1', p_items), p_aal) $b$;
  $f$;
  execute $f$
    create function pg_temp.seen(p_id uuid) returns text language sql as $b$ select u.updated_at::text from private.fin_bills u where u.id = p_id $b$;
    create function pg_temp.use(p_uid uuid, p_org uuid, p_credit uuid, p_bill uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_use_credit(%L, %L, %L, %L, %L, %L)', p_org, p_credit, p_bill, p_pence, pg_temp.seen(p_credit), pg_temp.seen(p_bill))) $b$;
    create function pg_temp.dues(p_id text) returns text language sql as $b$
      select string_agg(to_char(d.due, 'DD/MM') || ' ' || d.pence, ', ' order by d.due) from private.fin_regular_costs q cross join lateral private.fin_regular_due(q, '2026-01-01', '2026-12-31') d where q.id::text = p_id $b$;
  $f$;
  today := private.org_today(org);
  m := (date_trunc('month', today) - interval '2 months')::date;
  insert into private.fin_settings (organisation_id, payments_from) values (org, m), (org_b, m) on conflict (organisation_id) do update set payments_from = m;
  -- uc: a second person who can approve, everywhere. ug: general manager of Site A, asks and does not approve.
  insert into public.memberships (organisation_id, user_id, role_id) select org, uc, r.id from public.roles r where r.organisation_id = org and r.key = 'admin';
  execute $f$
    create function pg_temp.want(p_uid uuid, p_org uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_purchase(%L, %L)', p_org,
        jsonb_build_object('name', 'New oven', 'area', 'food_drink', 'kind', 'saving', 'reason', 'The old one wastes gas', 'planned_month', date_trunc('month', now())::date,
          'cost_pence', 1200000, 'repair_answers', '{"whole": true}'::jsonb, 'repair_choice_reason', 'The whole oven is replaced') || p)) $b$;
    create function pg_temp.rev(p_id uuid) returns bigint language sql as $b$ select q.revision from private.fin_purchases q where q.id = p_id $b$;
    create function pg_temp.move(p_uid uuid, p_org uuid, p_id uuid, p_to text, p_reason text default null, p_confirm boolean default false) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_move_purchase(%L, %L, %L, %L, %L, %L)', p_org, p_id, p_to, p_reason, pg_temp.rev(p_id), p_confirm)) $b$;
    create function pg_temp.ord(p_uid uuid, p_org uuid, p_id uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_order(%L, %L, %L)', p_org, p_id,
        jsonb_build_object('supplier_name', 'Acme', 'net_pence', p_pence, 'vat_pence', p_pence / 5, 'ordered_on', private.org_today(p_org), 'seen', pg_temp.rev(p_id)))) $b$;
    create function pg_temp.link(p_uid uuid, p_org uuid, p_bill uuid, p_purchase uuid, p_order uuid default null) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_link_bill(%L, %L, %L, %L)', p_org, p_bill, p_purchase, p_order)) $b$;
    create function pg_temp.look(p_uid uuid, p_org uuid, p_id uuid) returns jsonb language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_purchase(%L, %L)', p_org, p_id));
    begin return case when r = '' or r like 'ERR:%' then jsonb_build_object('error', r) else r::jsonb end; end $b$;
    -- a purchase that is approved by somebody else
    create function pg_temp.okd(p_asker uuid, p_approver uuid, p_org uuid, p jsonb) returns uuid language plpgsql as $b$
    declare i uuid := pg_temp.want(p_asker, p_org, p)::uuid; r text;
    begin
      r := pg_temp.move(p_asker, p_org, i, 'asked') || pg_temp.move(p_approver, p_org, i, 'approved');
      if r <> '' then raise exception 'okd: %', r; end if;
      return i;
    end $b$;
  $f$;

  -- C1 nobody approves their own; the only person who could does, after confirming, and the record says so
  v := '';
  p := pg_temp.want(uo, org, jsonb_build_object('location_id', loc))::uuid;
  r := pg_temp.move(uo, org, p, 'asked'); if r <> '' then v := v || ' ask ' || r; end if;
  r := pg_temp.move(uo, org, p, 'approved'); if r not like 'ERR:22023%' then v := v || ' own ' || r; end if;
  r := pg_temp.move(uo, org, p, 'approved', null, true); if r not like 'ERR:22023%' then v := v || ' own, confirmed ' || r; end if;
  r := pg_temp.move(uc, org, p, 'approved'); if r <> '' then v := v || ' other ' || r; end if;
  select to_jsonb(q) into j from private.fin_purchases q where q.id = p;
  if j ->> 'stage' <> 'approved' or (j ->> 'approved_pence')::bigint <> 1200000 or (j ->> 'approved_by')::uuid <> uc or (j ->> 'approved_alone')::boolean then v := v || ' record ' || j::text; end if;
  -- somebody who changed it has a share in it too
  x := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid;
  r := pg_temp.want(uc, org, jsonb_build_object('id', x, 'seen', pg_temp.rev(x), 'location_id', loc, 'cost_pence', 1300000)); if r <> x::text then v := v || ' change ' || r; end if;
  perform pg_temp.move(ug, org, x, 'asked');
  r := pg_temp.move(uc, org, x, 'approved'); if r not like 'ERR:22023%' then v := v || ' changed it ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C1' || v); end if;

  -- C2 the only possible approver
  v := '';
  x := pg_temp.want(ub, org_b, '{}')::uuid;
  perform pg_temp.move(ub, org_b, x, 'asked');
  r := pg_temp.move(ub, org_b, x, 'approved'); if r not like 'ERR:22023%' then v := v || ' unconfirmed ' || r; end if;
  r := pg_temp.move(ub, org_b, x, 'approved', null, true); if r <> '' then v := v || ' confirmed ' || r; end if;
  if (select q.approved_alone from private.fin_purchases q where q.id = x) is not true then v := v || ' not said'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C2' || v); end if;

  -- C3 the general manager of Site A: nothing of Site Two, nothing of the whole business, and no approving
  v := '';
  b := pg_temp.want(uo, org, jsonb_build_object('location_id', loc2))::uuid; c := pg_temp.want(uo, org, '{}')::uuid;
  foreach w in array array[b, c] loop
    j := pg_temp.look(ug, org, w); if j ->> 'error' not like 'ERR:22023%' then v := v || ' saw ' || j::text; end if;
    r := pg_temp.move(ug, org, w, 'asked'); if r not like 'ERR:%' then v := v || ' moved ' || r; end if;
    r := pg_temp.want(ug, org, jsonb_build_object('id', w, 'seen', pg_temp.rev(w), 'location_id', loc)); if r not like 'ERR:%' then v := v || ' took ' || r; end if;
  end loop;
  r := pg_temp.want(ug, org, '{}'); if r not like 'ERR:42501%' then v := v || ' whole ' || r; end if;
  r := pg_temp.want(ug, org, jsonb_build_object('location_id', loc2)); if r not like 'ERR:42501%' then v := v || ' two ' || r; end if;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_purchases(%L, null, %L) q where q.location_id is distinct from %L', org, date_trunc('year', today)::date, loc)); if r <> '0' then v := v || ' list ' || r; end if;
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_purchases(%L, null, %L)', org, date_trunc('year', today)::date)); if r <> '4' then v := v || ' owner list ' || r; end if;
  perform pg_temp.move(uo, org, b, 'asked');
  x := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid; perform pg_temp.move(ug, org, x, 'asked');
  r := pg_temp.move(ug, org, x, 'approved', null, true); if r not like 'ERR:42501%' then v := v || ' approved ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_purchase(%L, %L)', org, x), 'aal1'); if r not like 'ERR:42501%' then v := v || ' one step ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C3' || v); end if;

  -- C4 only the listed moves, and an old page saves nothing
  v := '';
  select string_agg(f.fr || '>' || f.t, ' ' order by f.fr, f.t) into r
  from (select fr, t from unnest(array['draft', 'asked', 'approved', 'refused', 'ordered', 'in_use', 'closed', 'cancelled']) fr cross join unnest(array['draft', 'asked', 'approved', 'refused', 'ordered', 'in_use', 'closed', 'cancelled']) t) f
  where private.fin_purchase_may(f.fr, f.t);
  if r <> 'approved>cancelled approved>in_use asked>approved asked>cancelled asked>draft asked>refused closed>in_use draft>asked draft>cancelled in_use>closed ordered>cancelled ordered>in_use refused>cancelled refused>draft' then v := v || ' moves ' || r; end if;
  x := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid;
  r := pg_temp.move(uo, org, x, 'approved'); if r not like 'ERR:22023%' then v := v || ' not asked ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_move_purchase(%L, %L, %L, null, %L)', org, x, 'asked', pg_temp.rev(x) - 1)); if r not like 'ERR:22023%' then v := v || ' old move ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_move_purchase(%L, %L, %L, null, null)', org, x, 'asked')); if r not like 'ERR:22023%' then v := v || ' no version ' || r; end if;
  r := pg_temp.want(ug, org, jsonb_build_object('id', x, 'seen', pg_temp.rev(x) - 1, 'location_id', loc, 'name', 'Other')); if r not like 'ERR:22023%' then v := v || ' old save ' || r; end if;
  perform pg_temp.move(ug, org, x, 'asked');
  r := pg_temp.want(ug, org, jsonb_build_object('id', x, 'seen', pg_temp.rev(x), 'location_id', loc, 'cost_pence', 9900000)); if r not like 'ERR:22023%' then v := v || ' changed while asked ' || r; end if;
  r := pg_temp.move(uo, org, x, 'refused'); if r not like 'ERR:22023%' then v := v || ' refused without a reason ' || r; end if;
  r := pg_temp.move(uo, org, x, 'refused', 'Too dear this year'); if r <> '' then v := v || ' refuse ' || r; end if;
  r := pg_temp.move(ug, org, x, 'draft'); if r <> '' then v := v || ' back ' || r; end if;
  -- it says why before it is sent: the need, and CAPEX or a repair
  w := pg_temp.want(ug, org, jsonb_build_object('location_id', loc, 'repair_answers', null))::uuid; r := pg_temp.move(ug, org, w, 'asked'); if r not like 'ERR:22023%' then v := v || ' repair not answered ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C4' || v); end if;

  -- C5 £120,000: bills £70,000, on order £35,000, still needed £15,000. Somebody types £22,000: £127,000, £7,000 over
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 12000000, 'contingency_pence', 1000000));
  o1 := pg_temp.ord(ug, org, p, 8000000)::uuid; o2 := pg_temp.ord(ug, org, p, 2500000)::uuid;
  if (select q.stage from private.fin_purchases q where q.id = p) <> 'ordered' then v := v || ' not ordered'; end if;
  b := pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'bill_date', today, 'due_date', today, 'net_pence', 7000000, 'vat_pence', 1400000, 'is_capital', true));
  r := pg_temp.link(ug, org, b, p, o1); if r <> '' then v := v || ' link ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost';
  if (j ->> 'billed')::bigint is distinct from 7000000 or (j ->> 'on_order')::bigint is distinct from 3500000 or (j ->> 'still_needed')::bigint is distinct from 1500000
     or (j ->> 'expected')::bigint is distinct from 12000000 or (j ->> 'paid')::bigint is distinct from 0 then v := v || ' cost ' || j::text; end if;
  r := pg_temp.as_user(ug, format('select public.fin_set_still_needed(%L, %L, 2200000, %L)', org, p, pg_temp.rev(p))); if r <> '' then v := v || ' type ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost';
  if (j ->> 'still_needed')::bigint is distinct from 2200000 or (j ->> 'expected')::bigint is distinct from 12700000 then v := v || ' typed ' || j::text; end if;
  -- what is ordered next comes out of what was still needed, so the total stays
  r := pg_temp.ord(ug, org, p, 1000000); if r like 'ERR%' then v := v || ' third ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost';
  if (j ->> 'still_needed')::bigint is distinct from 1200000 or (j ->> 'expected')::bigint is distinct from 12700000 then v := v || ' after order ' || j::text; end if;
  -- half of the bill is paid, with its VAT: half of the £70,000
  r := pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 4200000))); if r <> '1' then v := v || ' pay ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost'; if (j ->> 'paid')::bigint is distinct from 3500000 then v := v || ' paid ' || j::text; end if;
  -- the last bill of an order is smaller than the order: finished, nothing more is on order
  r := pg_temp.as_user(ug, format('select public.fin_end_order(%L, %L, %L)', org, o1, 'finished')); if r <> '' then v := v || ' finish ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost'; if (j ->> 'on_order')::bigint is distinct from 3500000 then v := v || ' finished ' || j::text; end if;
  r := pg_temp.move(ug, org, p, 'in_use'); if r <> '' then v := v || ' in use ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost'; if (j ->> 'still_needed')::bigint is distinct from 0 then v := v || ' in use ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C5' || v); end if;

  -- C6 over the approved amount: refused, until more is approved by somebody else
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000, 'contingency_pence', 100000));
  r := pg_temp.ord(ug, org, p, 1100001); if r not like 'ERR:22023%' then v := v || ' over ' || r; end if;
  r := pg_temp.ord(ug, org, p, 1100000); if r like 'ERR%' then v := v || ' at the limit ' || r; end if;
  r := pg_temp.ord(ug, org, p, 1); if r not like 'ERR:22023%' then v := v || ' a penny ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_ask_more(%L, %L, 50000, %L, %L)', org, p, 'Pipework', pg_temp.rev(p))); if r <> '' then v := v || ' ask more ' || r; end if;
  r := pg_temp.ord(ug, org, p, 50000); if r not like 'ERR:22023%' then v := v || ' before the yes ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_decide_more(%L, %L, true, null, %L)', org, p, pg_temp.rev(p))); if r not like 'ERR:42501%' then v := v || ' own yes ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_decide_more(%L, %L, false, null, %L)', org, p, pg_temp.rev(p))); if r not like 'ERR:22023%' then v := v || ' no without a reason ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_decide_more(%L, %L, true, null, %L)', org, p, pg_temp.rev(p))); if r <> '' then v := v || ' yes ' || r; end if;
  r := pg_temp.ord(ug, org, p, 50000); if r like 'ERR%' then v := v || ' after the yes ' || r; end if;
  select to_jsonb(q) into j from private.fin_purchases q where q.id = p; if (j ->> 'approved_pence')::bigint <> 1150000 or (j ->> 'cost_pence')::bigint <> 1050000 or j ->> 'more_pence' is not null then v := v || ' record ' || j::text; end if;
  -- an approver who asks for more does not decide on it
  r := pg_temp.as_user(uo, format('select public.fin_ask_more(%L, %L, 1000, %L, %L)', org, p, 'Paint', pg_temp.rev(p)));
  r := pg_temp.as_user(uo, format('select public.fin_decide_more(%L, %L, true, null, %L, true)', org, p, pg_temp.rev(p))); if r not like 'ERR:22023%' then v := v || ' own more ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C6' || v); end if;

  -- C7 a linked bill is never in the profit, and a closed month does not change
  v := '';
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', m + 3, 'net_pence', 30000, 'line', 'marketing'));
  select coalesce(sum(q.pence), 0) into n from private.fin_cost_rows(org, loc, m) q where q.line = 'marketing';
  if n <> 30000 then v := v || ' before ' || n; end if;
  r := pg_temp.link(ug, org, b, p); if r <> '' then v := v || ' link ' || r; end if;
  select coalesce(sum(q.pence), 0) into n from private.fin_cost_rows(org, loc, m) q where q.line = 'marketing'; if n <> 0 then v := v || ' still a cost ' || n; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('id', b, 'seen', pg_temp.seen(b), 'location_id', loc, 'supplier_name', 'Acme', 'area', 'shared', 'line', 'marketing', 'net_pence', 30000, 'vat_pence', 20000, 'bill_date', m + 3, 'is_capital', false)));
  if r not like 'ERR:22023%' then v := v || ' made a cost while linked ' || r; end if;
  r := pg_temp.link(ug, org, b, null); if r <> '' then v := v || ' unlink ' || r; end if;
  if (select q.is_capital from private.fin_bills q where q.id = b) is not true then v := v || ' unlinking made it a cost'; end if;
  c := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', m + 4, 'net_pence', 40000));
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc, m, 1, 'locked', '[]', '{}', uo, 'Done');
  r := pg_temp.link(ug, org, c, p); if r not like 'ERR:22023%' then v := v || ' closed month, linked ' || r; end if;
  r := pg_temp.link(ug, org, b, p); if r <> '' then v := v || ' already CAPEX ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org;
  -- another property's bill, and wages, are not this purchase's
  c := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'bill_date', today)); r := pg_temp.link(uo, org, c, p); if r not like 'ERR:22023%' then v := v || ' other property ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C7' || v); end if;

  -- C8 cancelled after a £2,000 deposit was paid: the £2,000 stays, and it asks for a reason
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000));
  o1 := pg_temp.ord(ug, org, p, 1000000)::uuid;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', today, 'due_date', today, 'net_pence', 200000, 'vat_pence', 0, 'is_capital', true));
  perform pg_temp.link(ug, org, b, p, o1); perform pg_temp.pay(uo, org, today, jsonb_build_array(pg_temp.item(uo, org, b, 200000)));
  r := pg_temp.move(ug, org, p, 'cancelled', 'Changed our minds'); if r not like 'ERR:22023%' then v := v || ' with an open order ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_end_order(%L, %L, %L)', org, o1, 'cancelled')); if r <> '' then v := v || ' end ' || r; end if;
  r := pg_temp.move(ug, org, p, 'cancelled'); if r not like 'ERR:22023%' then v := v || ' no reason ' || r; end if;
  r := pg_temp.move(ug, org, p, 'cancelled', 'Changed our minds'); if r <> '' then v := v || ' cancel ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost'; if (j ->> 'expected')::bigint is distinct from 200000 or (j ->> 'paid')::bigint is distinct from 200000 then v := v || ' kept ' || j::text; end if;
  r := pg_temp.ord(ug, org, p, 1); if r not like 'ERR:22023%' then v := v || ' ordered after ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C8' || v); end if;

  -- C9 the history is never changed, and it does not stop a business from being deleted
  v := '';
  if (select count(*) from private.fin_purchase_steps s where s.purchase_id = p) < 5 then v := v || ' too short'; end if;
  begin update private.fin_purchase_steps s set step = 'draft' where s.purchase_id = p; v := v || ' changed'; exception when others then if sqlstate <> '22023' then v := v || ' ' || sqlerrm; end if; end;
  begin delete from private.fin_purchase_steps s where s.purchase_id = p; v := v || ' deleted'; exception when others then if sqlstate <> '22023' then v := v || ' ' || sqlerrm; end if; end;
  if v = '' then passed := passed + 1; else fails := fails || ('C9' || v); end if;

  -- C10 the budget: what was planned, by property, and which of it is bought
  v := '';
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at)
  values (org, loc, date_trunc('year', today)::date, 'Year', 1, 'approved', 'empty', now()) returning id into bud;
  insert into private.fin_budget_capital (budget_id, name, month, area, amount_pence) values (bud, 'Beds', date_trunc('month', today)::date, 'rooms', 1080000) returning id into item;
  insert into private.fin_budget_capital (budget_id, name, month, area, amount_pence) values (bud, 'Lift', date_trunc('month', today)::date, 'shared', 500000);
  r := pg_temp.want(uo, org, jsonb_build_object('location_id', loc2, 'budget_item_id', item)); if r not like 'ERR:22023%' then v := v || ' other property''s budget ' || r; end if;
  x := pg_temp.want(ug, org, jsonb_build_object('location_id', loc, 'budget_item_id', item, 'name', 'New beds'))::uuid;
  j := pg_temp.as_user(ug, format('select public.fin_purchase_budget(%L, null, %L)', org, date_trunc('year', today)::date))::jsonb;
  if (j ->> 'total')::bigint is distinct from 1580000 or jsonb_array_length(j -> 'items') <> 2 or not exists (select 1 from jsonb_array_elements(j -> 'items') q where q ->> 'name' = 'Beds' and (q ->> 'purchase_id')::uuid = x) then v := v || ' plan ' || j::text; end if;
  -- somebody who only asks for purchases reads the same: the line is asked for already
  delete from public.role_permissions q using public.roles z where z.id = q.role_id and z.organisation_id = org and z.key = 'general_manager' and q.permission_key = 'finance.view';
  j := pg_temp.as_user(ug, format('select public.fin_purchase_budget(%L, %L, null)', org, loc))::jsonb;
  if not exists (select 1 from jsonb_array_elements(j -> 'items') q where q ->> 'name' = 'Beds' and (q ->> 'purchase_id')::uuid = x) then v := v || ' only asks ' || j::text; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, z.id, 'finance.view' from public.roles z where z.organisation_id = org and z.key = 'general_manager';
  -- the same line at another property is its own
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at)
  values (org, loc2, date_trunc('year', today)::date, 'Two', 1, 'approved', 'empty', now()) returning id into w;
  insert into private.fin_budget_capital (budget_id, name, month, area, amount_pence) values (w, 'Beds', date_trunc('month', today)::date, 'rooms', 900000);
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, %L, null)', org, loc2))::jsonb;
  if j -> 'items' -> 0 ->> 'purchase_id' is not null then v := v || ' the other property''s purchase ' || j::text; end if;
  if (j ->> 'without')::int <> 0 or (j ->> 'whole_budget')::boolean then v := v || ' has its own budget ' || j::text; end if;
  delete from private.fin_budgets q where q.id = w;
  -- one of the two properties has no budget; and which properties the person covers
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, null, null)', org))::jsonb;
  if (j ->> 'without')::int is distinct from 1 or jsonb_array_length(j -> 'locations') <> 2 then v := v || ' without ' || j::text; end if;
  j := pg_temp.as_user(ug, format('select public.fin_purchase_budget(%L, null, null)', org))::jsonb;
  if j -> 'locations' is distinct from jsonb_build_array(loc) then v := v || ' covers ' || j::text; end if;
  if pg_temp.look(ug, org, x) ->> 'budget_pence' is distinct from '1080000' then v := v || ' item amount'; end if;
  -- a budget of the whole business that plans no purchases does not hide those that the properties planned; one that plans some does
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at)
  values (org, null, date_trunc('year', today)::date, 'All', 1, 'approved', 'properties', now()) returning id into w;
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, null, null)', org))::jsonb; if (j ->> 'total')::bigint is distinct from 1580000 then v := v || ' whole budget without purchases ' || (j ->> 'total'); end if;
  insert into private.fin_budget_capital (budget_id, name, month, area, amount_pence) values (w, 'Everything', date_trunc('month', today)::date, 'shared', 700000);
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, null, null)', org))::jsonb; if (j ->> 'total')::bigint is distinct from 700000 or (j ->> 'without')::int <> 0 then v := v || ' whole budget ' || (j ->> 'total'); end if;
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, %L, null)', org, loc2))::jsonb; if j ->> 'total' is not null or not (j ->> 'whole_budget')::boolean then v := v || ' says that the budget is for the whole business ' || j::text; end if;
  delete from private.fin_budgets q where q.id = w;
  -- the year is the business's own: any day finds it, and none is today's
  update private.fin_settings set year_start_month = 4 where organisation_id = org;
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, null, %L)', org, '2027-03-31'))::jsonb; if j ->> 'year' <> '2026-04-01' then v := v || ' year of March ' || (j ->> 'year'); end if;
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, null, %L)', org, '2027-04-01'))::jsonb; if j ->> 'year' <> '2027-04-01' then v := v || ' year of April ' || (j ->> 'year'); end if;
  update private.fin_settings set year_start_month = 1 where organisation_id = org;
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, null, null)', org))::jsonb; if (j ->> 'year')::date <> date_trunc('year', today)::date then v := v || ' this year ' || (j ->> 'year'); end if;
  j := pg_temp.as_user(uo, format('select public.fin_purchase_budget(%L, %L, %L)', org, loc2, date_trunc('year', today)::date))::jsonb; if j ->> 'total' is not null then v := v || ' no budget is not £0 ' || j::text; end if;
  -- from an earlier year and not finished: a draft, and more money that somebody waits for
  update private.fin_purchases q set planned_month = date_trunc('year', today)::date - 31 where q.id = x;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_purchases(%L, null, %L) q where q.id = %L and q.earlier', org, date_trunc('year', today)::date, x)); if r <> '1' then v := v || ' old draft ' || r; end if;
  update private.fin_purchases q set stage = 'in_use', more_pence = 5, more_reason = 'Bigger', approved_pence = 5 where q.id = x;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_purchases(%L, null, %L) q where q.id = %L and q.earlier', org, date_trunc('year', today)::date, x)); if r <> '1' then v := v || ' old one that needs more ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C10' || v); end if;

  -- C11 another business sees and changes nothing; no amounts in the audit or in the messages
  v := '';
  j := pg_temp.look(ub, org, p); if j ->> 'error' not like 'ERR:42501%' then v := v || ' read ' || j::text; end if;
  j := pg_temp.look(ub, org_b, p); if j ->> 'error' not like 'ERR:22023%' then v := v || ' read as own ' || j::text; end if;
  r := pg_temp.link(ub, org_b, b, null); if r not like 'ERR:22023%' then v := v || ' unlink ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_end_order(%L, %L, %L)', org_b, o1, 'finished')); if r not like 'ERR:22023%' then v := v || ' end ' || r; end if;
  r := pg_temp.want(ub, org_b, jsonb_build_object('location_id', loc)); if r not like 'ERR:%' then v := v || ' place ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type like 'fin\_purchase%' and a.changes::text ~ '[0-9]{4,}') then v := v || ' amount in the audit'; end if;
  if not exists (select 1 from public.notifications q where q.organisation_id = org and q.kind = 'finance.purchase_asked') then v := v || ' nobody was told'; end if;
  if exists (select 1 from public.notifications q where q.organisation_id = org and q.kind like 'finance.purchase%' and (q.title || coalesce(q.body, '')) ~ '£|[0-9]{4,}') then v := v || ' amount in a message'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C11' || v); end if;

  -- C12 looking back after 6 and 12 months: only when it is in use, once each
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'yearly_benefit_pence', 300000));
  r := pg_temp.as_user(ug, format('select public.fin_save_review(%L, %L, 6, 140000, %L)', org, p, 'Less gas')); if r not like 'ERR:22023%' then v := v || ' not in use ' || r; end if;
  perform pg_temp.move(ug, org, p, 'in_use');
  -- in use before the first order or bill: what it will cost is still what was expected, never £0
  j := pg_temp.look(ug, org, p); if (j -> 'cost' ->> 'expected')::bigint is distinct from (j ->> 'cost_pence')::bigint then v := v || ' in use, nothing billed ' || (j ->> 'cost'); end if;
  r := pg_temp.as_user(ug, format('select public.fin_save_review(%L, %L, 6, 140000, %L)', org, p, 'Less gas')); if r <> '' then v := v || ' save ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_save_review(%L, %L, 6, 150000, %L)', org, p, 'Again')); if r not like 'ERR:22023%' then v := v || ' twice ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_save_review(%L, %L, 7, 150000, %L)', org, p, 'Seven')); if r not like 'ERR:22023%' then v := v || ' seven ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C12' || v); end if;

  -- C14 a bill on a purchase stays a cost that anybody who sees the purchase may see; and money added by somebody else is still the author's purchase
  v := '';
  p := pg_temp.okd(uo, uc, org, jsonb_build_object('location_id', loc));
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 20000, 'bill_date', today));
  r := pg_temp.link(uo, org, b, p); if r <> '' then v := v || ' link ' || r; end if;
  foreach k in array array['wages', 'interest_paid', 'tax'] loop
    begin
      update private.fin_bills q set line = k, area = 'shared', people = case when k = 'wages' then 1 end where q.id = b; v := v || ' became ' || k;
      if pg_temp.look(ug, org, p) -> 'bills' <> '[]' then v := v || ' and was shown'; end if;
    exception when others then if sqlstate <> '22023' then v := v || format(' %s %s', k, sqlerrm); end if; end;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_ask_more(%L, %L, 9900000, %L, %L)', org, p, 'Bigger', pg_temp.rev(p))); if r <> '' then v := v || ' ask more ' || r; end if;
  if pg_temp.look(uo, org, p) ->> 'can_approve_more' <> 'own' then v := v || ' offered to the author'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_decide_more(%L, %L, true, null, %L, true)', org, p, pg_temp.rev(p))); if r not like 'ERR:22023%' then v := v || ' the author approved more ' || r; end if;
  r := pg_temp.as_user(uc, format('select public.fin_decide_more(%L, %L, true, null, %L)', org, p, pg_temp.rev(p))); if r <> '' then v := v || ' approve more ' || r; end if;
  -- more than any purchase can cost is refused when it is asked for, not when it is approved
  r := pg_temp.as_user(ug, format('select public.fin_ask_more(%L, %L, 100000000000, %L, %L)', org, p, 'Bigger', pg_temp.rev(p))); if r not like 'ERR:22023%' then v := v || ' too much ' || r; end if;
  -- a credit note after the bill puts nothing back on order
  o1 := pg_temp.ord(uo, org, p, 100000)::uuid;
  perform pg_temp.link(uo, org, pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 100000, 'bill_date', today)), p, o1);
  r := pg_temp.link(uo, org, pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 20000, 'is_credit', true, 'bill_date', today)), p, o1); if r <> '' then v := v || ' credit ' || r; end if;
  j := pg_temp.look(uo, org, p) -> 'cost'; if (j ->> 'on_order')::bigint <> 0 or (j ->> 'billed')::bigint <> 100000 then v := v || ' credited order ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C14' || v); end if;

  -- C15 an approval is spent once: an order that was finished before all of it was billed still counts, and an order that was cancelled is told to who approved it
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000));
  o1 := pg_temp.ord(ug, org, p, 1000000)::uuid; r := pg_temp.as_user(ug, format('select public.fin_end_order(%L, %L, %L)', org, o1, 'finished'));
  r := pg_temp.ord(ug, org, p, 1000000); if r not like 'ERR:22023%' then v := v || ' twice ' || r; end if;
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000));
  o1 := pg_temp.ord(ug, org, p, 1000000)::uuid; delete from public.notifications q where q.organisation_id = org;
  r := pg_temp.as_user(ug, format('select public.fin_end_order(%L, %L, %L)', org, o1, 'cancelled'));
  if not exists (select 1 from public.notifications q where q.organisation_id = org and q.recipient_id = uo and q.title = 'An order for a purchase was cancelled') then v := v || ' nobody was told'; end if;
  r := pg_temp.ord(ug, org, p, 1000000); if r like 'ERR%' then v := v || ' after it was cancelled ' || r; end if;
  -- VAT is never more than 20% of the amount
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 100000));
  r := pg_temp.as_user(ug, format('select public.fin_save_order(%L, %L, %L)', org, p, jsonb_build_object('supplier_name', 'Acme', 'net_pence', 100, 'vat_pence', 90000000, 'ordered_on', today, 'seen', pg_temp.rev(p)))); if r not like 'ERR:22023%VAT%' then v := v || ' VAT of an order ' || r; end if;
  r := pg_temp.want(ug, org, jsonb_build_object('location_id', loc, 'vat_pence', 90000000)); if r not like 'ERR:22023%VAT%' then v := v || ' VAT of a purchase ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C15' || v); end if;

  -- C19 the approved amount can't be passed with a bill that is on no order
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000));
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', today - 30, 'net_pence', 400000, 'vat_pence', 0, 'is_capital', true)); r := pg_temp.link(ug, org, b, p); if r <> '' then v := v || ' link ' || r; end if;
  r := pg_temp.ord(ug, org, p, 600000); if r like 'ERR%' then v := v || ' the rest ' || r; end if;
  r := pg_temp.ord(ug, org, p, 400000); if r not like 'ERR:22023%' then v := v || ' £14,000 of £10,000 ' || r; end if;
  j := pg_temp.look(ug, org, p) -> 'cost'; if (j ->> 'on_order')::bigint is distinct from 600000 or (j ->> 'expected')::bigint is distinct from 1000000 then v := v || ' an older bill is not the order''s ' || j::text; end if;
  -- a bill of the same supplier from after the order: probably the order's, so it isn't counted twice, but nothing more is ordered until somebody says so
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000));
  o1 := pg_temp.ord(ug, org, p, 600000)::uuid;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', today, 'net_pence', 600000, 'vat_pence', 0, 'is_capital', true)); r := pg_temp.link(ug, org, b, p);
  j := pg_temp.look(ug, org, p) -> 'cost'; if (j ->> 'on_order')::bigint is distinct from 0 then v := v || ' twice ' || j::text; end if;
  r := pg_temp.ord(ug, org, p, 400000); if r not like 'ERR:22023%Link its bills%' then v := v || ' before it is linked ' || r; end if;
  r := pg_temp.link(ug, org, b, p, o1); r := pg_temp.ord(ug, org, p, 400000); if r like 'ERR%' then v := v || ' after it is linked ' || r; end if;
  -- two orders of one supplier: an older bill is only the older order's
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000));
  insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on) values (p, 'Acme', 100000, 0, today - 60), (p, 'Acme', 500000, 0, today - 10);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', today - 30, 'net_pence', 300000, 'vat_pence', 0, 'is_capital', true)); r := pg_temp.link(ug, org, b, p);
  if (select string_agg(q.net::text, ',' order by q.net) from private.fin_order_left(p) q) is distinct from '0,500000' then v := v || ' two orders ' || (select string_agg(q.net::text, ',' order by q.net) from private.fin_order_left(p) q); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C19' || v); end if;

  -- C20 a purchase with an open order isn't closed: its cost would leave the cash flow
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc, 'cost_pence', 1000000)); o1 := pg_temp.ord(ug, org, p, 1000000)::uuid;
  r := pg_temp.move(ug, org, p, 'in_use'); if r <> '' then v := v || ' in use ' || r; end if;
  r := pg_temp.move(ug, org, p, 'closed', 'Done'); if r not like 'ERR:22023%open order%' then v := v || ' closed ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_end_order(%L, %L, %L)', org, o1, 'finished')); r := pg_temp.move(ug, org, p, 'closed', 'Done'); if r <> '' then v := v || ' after it ended ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C20' || v); end if;

  -- C16 finance.capex alone opens no running costs, and takes none out of the profit
  v := '';
  p := pg_temp.okd(ug, uo, org, jsonb_build_object('location_id', loc)); c := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Solicitor', 'bill_date', today));
  perform pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Oven maker', 'bill_date', today, 'is_capital', true));
  r := pg_temp.as_user(ug, format('select coalesce(string_agg(q.supplier_name, '','' order by q.supplier_name), '''') from public.fin_purchase_bills(%L, %L) q', org, p)); if r !~ 'Solicitor' or r !~ 'Oven maker' then v := v || ' with bills ' || r; end if;
  r := pg_temp.as_user(ug, format('select count(*)::text from public.fin_purchase_bills(%L, %L) q', org, c)); if r <> '0' then v := v || ' a draft ' || r; end if;
  delete from public.role_permissions q using public.memberships x where x.organisation_id = org and x.user_id = ug and q.role_id = x.role_id and q.permission_key = 'finance.bills';
  r := pg_temp.as_user(ug, format('select coalesce(string_agg(q.supplier_name, '','' order by q.supplier_name), '''') from public.fin_purchase_bills(%L, %L) q', org, p)); if r ~ 'Solicitor' or r !~ 'Oven maker' then v := v || ' without bills ' || r; end if;
  r := pg_temp.link(ug, org, b, p); if r not like 'ERR:42501%' then v := v || ' linked a cost ' || r; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, x.role_id, 'finance.bills' from public.memberships x where x.organisation_id = org and x.user_id = ug on conflict do nothing;
  if v = '' then passed := passed + 1; else fails := fails || ('C16' || v); end if;

  -- C17 whoever sent it is one of its people, also after it was taken back; and its company is that of its property
  v := '';
  p := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid;
  r := pg_temp.move(uo, org, p, 'asked') || pg_temp.move(uo, org, p, 'draft') || pg_temp.move(ug, org, p, 'asked'); if r <> '' then v := v || ' ' || r; end if;
  r := pg_temp.move(uo, org, p, 'approved'); if r not like 'ERR:22023%' then v := v || ' approved what they sent ' || r; end if;
  insert into private.fin_companies (organisation_id, name) values (org, 'Other Ltd') returning id into c;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) select loc, org, q.id from private.fin_companies q where q.organisation_id = org and q.id <> c on conflict (location_id) do update set company_id = excluded.company_id;
  r := pg_temp.want(ug, org, jsonb_build_object('location_id', loc, 'company_id', c)); if r not like 'ERR:22023%' then v := v || ' another company ' || r; end if;
  delete from private.fin_location_companies q where q.organisation_id = org; update private.fin_companies q set archived_at = now() where q.id = c;
  if v = '' then passed := passed + 1; else fails := fails || ('C17' || v); end if;

  -- C18 only people who may still open it are told
  v := '';
  p := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid; perform pg_temp.move(ug, org, p, 'asked'); delete from public.notifications q where q.organisation_id = org;
  update public.employee_assignments q set location_id = loc2 where q.organisation_id = org; r := pg_temp.move(uo, org, p, 'approved');
  if exists (select 1 from public.notifications q where q.organisation_id = org and q.recipient_id = ug) then v := v || ' moved to another property'; end if;
  update public.employee_assignments q set location_id = loc where q.organisation_id = org;
  r := pg_temp.as_user(ug, format('select public.fin_ask_more(%L, %L, 50000, %L, %L)', org, p, 'Pipework', pg_temp.rev(p))); delete from public.notifications q where q.organisation_id = org;
  update public.memberships q set status = 'suspended' where q.organisation_id = org and q.user_id = ug;
  r := pg_temp.as_user(uo, format('select public.fin_decide_more(%L, %L, true, null, %L)', org, p, pg_temp.rev(p)));
  if r <> '' or exists (select 1 from public.notifications q where q.organisation_id = org and q.recipient_id = ug) then v := v || ' left ' || r; end if;
  update public.memberships q set status = 'active' where q.organisation_id = org and q.user_id = ug;
  p := pg_temp.want(ug, org, jsonb_build_object('location_id', loc))::uuid; perform pg_temp.move(ug, org, p, 'asked'); r := pg_temp.move(uo, org, p, 'approved');
  if not exists (select 1 from public.notifications q where q.organisation_id = org and q.recipient_id = ug) then v := v || ' the author was not told ' || r; end if;
  -- a cost below EBITDA is for the whole business, on the list of monthly costs as on the bills
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Loan interest', 'line', 'interest_paid', 'area', 'shared', 'net_pence', 77700, 'from_month', m))); if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.as_user(ug, format('select count(*)::text from public.fin_regular_costs(%L, null) q where q.name = %L', org, 'Loan interest')) || pg_temp.as_user(uo, format('select count(*)::text from public.fin_regular_costs(%L, null) q where q.name = %L', org, 'Loan interest')); if r <> '01' then v := v || ' interest ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C18' || v); end if;

  -- C13 a business with purchases, orders and linked bills can still be deleted
  v := '';
  begin delete from public.organisations q where q.id = org; exception when others then v := v || ' ' || sqlerrm; end;
  if exists (select 1 from private.fin_purchase_steps s join private.fin_purchases y on y.id = s.purchase_id where y.organisation_id = org) then v := v || ' steps left'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C13' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'FINANCE PURCHASES TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE PURCHASES TESTS PASSED (%/20)', passed;
end $t$;
