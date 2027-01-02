-- Taventra Hub · Finance Part 5: nothing that was read from a company's accounting software, or sent there, reaches an AI feature, a briefing or the search. Xero's terms
-- don't allow its data to be used for AI.
-- The list of functions is every one that the AI features call; src/core/ai/accounts-quiet.test.ts fails when one of them is not in it.
-- LOCAL HARNESS AND CI ONLY: it turns the switches on (rolled back). Self-rolling-back. success → "FINANCE LINK QUIET TESTS PASSED (5/5)".
do $t$
declare
  -- what the AI features, the briefings and the search call
  asked constant text[] := array['action_centre', 'action_items', 'ai_begin_request', 'ai_core_status', 'ai_finish_request', 'ai_live_proof_ok', 'ai_run_begin', 'ai_run_finish', 'ai_run_tool_call', 'ai_save_settings', 'approvals_count', 'assistant_search_sops',
    'briefing_reply', 'briefing_replies', 'fs_haccp_ccp_monitoring', 'hk_board', 'report_food_safety', 'report_labour', 'search_workspace', 'todays_checklists',
    'am_platform_admin', 'reg_admin_ai_status', 'reg_admin_analysis_queue', 'reg_admin_candidate_add', 'reg_admin_candidate_decide', 'reg_admin_item_facts', 'reg_admin_record_analysis', 'reg_admin_record_analysis_failure', 'reg_admin_source_enable', 'reg_admin_test_source', 'reg_admin_verify'];
  -- and the one way in that there is: the Action Centre asks Finance, and the app leaves these kinds out before any AI feature sees them (NOT_FOR_AI_KINDS)
  secret constant text := '(7777[0-9]{3}|77[, ]?77[0-9]\.[0-9]{2}|Quietly)';
  sfx text := substr(md5(random()::text), 1, 8); uo uuid := gen_random_uuid(); o uuid; house uuid; co uuid; k uuid; l uuid; b uuid; r text; v text; x record; passed int := 0; fails text[] := '{}';
begin
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role, 'aal', 'aal2')::text, true), set_config('role', p_role, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
  $f$;

  -- 1 every function of the list is there
  select string_agg(a, ', ') into v from unnest(asked) a where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = a);
  if v is null then passed := passed + 1; else fails := fails || ('1 not there: ' || v); end if;

  -- 2 followed through everything that they call, none of them comes to what was read or sent, but through private.finance_attention()
  for i in 1..2 loop
    with recursive f as materialized (
      select n.nspname || '.' || p.proname as name, p.proname::text as short, n.nspname, p.prosrc ~ '\mfin_(links?_\w+|links|imports|import_rows|account_map|bank_balances|bank_accounts)\M' as hits, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')),
    e as materialized (select distinct f.name as a, m[1] || '.' || m[2] as b from f cross join lateral regexp_matches(f.prosrc, '\m(private|public)\.(\w+)\s*\(', 'g') m),
    w as (select f.name from f where f.nspname = 'public' and f.short = any (asked) union select e.b from w join e on e.a = w.name where i = 2 or e.b <> 'private.finance_attention')
    select string_agg(distinct f.name, ', ') into r from w join f on f.name = w.name where f.hits;
    if i = 1 then v := r; elsif r !~ 'private.finance_attention' then v := concat_ws(', ', v, 'the way is not followed'); end if;
  end loop;
  if v is null then passed := passed + 1; else fails := fails || ('2 they reach: ' || v); end if;

  -- a business with a connection in which every name and amount can be recognised
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values (uo, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fq-' || sfx || '@example.test', now(), now(), now());
  insert into public.access_grants (email) values ('fq-' || sfx || '@example.test') on conflict do nothing;
  o := pg_temp.r(uo, format('select id from public.create_organisation(''FQ'', %L, ''{hotel}'', ''House'')', 'fq-' || sfx))::uuid; select id into house from public.locations where organisation_id = o;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', m.key, 'manual' from public.modules m where m.status = 'available' on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) select o, m.key from public.modules m where m.status = 'available' on conflict do nothing;
  insert into private.fin_companies (organisation_id, name) values (o, 'Quiet Ltd') returning id into co;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on') on conflict (key) do update set value = 'on'; update private.integration_providers set enabled = true where key = 'xero';
  insert into public.integration_connections (organisation_id, provider, kind, status, created_by) values (o, 'xero', 'accounting', 'active', uo) returning id into k;
  insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, connected_by, status, lost_at) values (o, co, k, 'xero', 'Quietly-' || sfx, 'Quietly There', uo, 'sign_in_again', now()) returning id into l;
  insert into private.fin_link_reads (link_id, organisation_id, month, rows, stamp, own_pence, read_at) values (l, o, '2026-11-01', jsonb_build_array(jsonb_build_object('place', null, 'key', 'q', 'name', 'Quietly sales', 'section', 'income', 'pence', 7777001)), 's', 7777001, now());
  insert into private.fin_imports (organisation_id, month, file_name, source, link_id) values (o, '2026-11-01', 'Quietly', 'link', l) returning id into b; insert into private.fin_import_rows (import_id, account_key, name, amount_pence) values (b, 'q', 'Quietly sales', 7777002);
  insert into private.fin_bills (organisation_id, location_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, vat_pence) values (o, house, co, 'Marlow', '2026-11-02', '2026-11-01', '2026-11-01', 'stock_food', 'food_drink', 100, 0) returning id into b;
  insert into private.fin_link_sends (link_id, organisation_id, bill_id, state, reason, detail) values (l, o, b, 'needs_you', 'same', '{"candidates": [{"id": "q2", "supplier": "Quietly Fish", "total": 7777004}]}');

  -- 3 the Action Centre speaks of it to a person, in the two kinds that are left out for AI and nowhere else, and without an amount
  v := '';
  for x in select * from (values (1, 'accounts_sign_in', 'sign_in_again'), (2, 'bill_in_accounts', 'connected')) y(n, kind, st) cross join (values ('action_centre'), ('action_items')) z(f) order by n loop
    update private.fin_links set status = x.st, lost_at = case when x.st <> 'connected' then now() end, can_send = true, send_from = '2026-12-01', scopes = array['accounting.invoices', 'accounting.contacts', 'accounting.attachments', 'accounting.settings.read', 'accounting.reports.profitandloss.read'] where id = l;
    r := pg_temp.r(uo, format('select string_agg(q.kind || '': '' || q.title, '' | '' order by q.kind) from public.%I(%L) q where q.title || coalesce(q.detail, '''') || q.kind ~* ''xero|accounts|quiet''', x.f, o));
    if r !~ ('^' || x.kind || ': [^|]+$') or r ~ secret then v := v || format(' %s %s: %s', x.f, x.kind, r); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 what the others answer
  v := '';
  for x in select * from (values ('ai_core_status', format('select string_agg(x::text, '' '') from public.ai_core_status(%L) x', o)), ('approvals_count', format('select string_agg(x::text, '' '') from public.approvals_count(%L) x', o)), ('assistant_search_sops', format('select string_agg(x::text, '' '') from public.assistant_search_sops(%L, ''Quietly sales'', 10) x', o)),
      ('hk_board', format('select string_agg(x::text, '' '') from public.hk_board(%L, %L) x', o, house)), ('report_food_safety', format('select string_agg(x::text, '' '') from public.report_food_safety(%L, ''2026-11-01'', ''2026-11-30'', null) x', o)), ('report_labour', format('select string_agg(x::text, '' '') from public.report_labour(%L, ''2026-11-01'', ''2026-11-30'', null) x', o)),
      ('search_workspace', format('select string_agg(x::text, '' '') from public.search_workspace(%L, ''Quietly'') x', o)), ('search_workspace by amount', format('select string_agg(x::text, '' '') from public.search_workspace(%L, ''77770'') x', o)), ('todays_checklists', format('select string_agg(x::text, '' '') from public.todays_checklists(%L) x', o))) y(f, q) loop
    r := pg_temp.r(uo, x.q); if r like 'ERR%' or r ~ secret then v := v || ' ' || x.f || ': ' || left(r, 200); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 and nobody reads the tables themselves
  select string_agg(c.relname || ' ' || a.who, ', ') into v from pg_class c cross join unnest(array['anon', 'authenticated', 'service_role']) a(who) where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'v', 'm') and (c.relname ~ '^fin_link' or c.relname in ('fin_imports', 'fin_import_rows')) and has_table_privilege(a.who, c.oid, 'select');
  if v is null then passed := passed + 1; else fails := fails || ('5 read by ' || v); end if;

  if fails = '{}' then raise exception 'FINANCE LINK QUIET TESTS PASSED (%/5)', passed; end if;
  raise exception 'FINANCE LINK QUIET TESTS FAILED (% of 5 passed): %', passed, array_to_string(fails, ' | ');
end $t$;
