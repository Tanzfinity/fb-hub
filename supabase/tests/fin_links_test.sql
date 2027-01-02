-- Taventra Hub · Finance Part 5, 1/5: a company's accounting software is connected, kept and disconnected (20270211100010).
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, tasks 1 and 3; faults of the first build: 2027-01-01-finance-part-5-rebuild-notes.md.
-- LOCAL HARNESS AND CI ONLY: it moves the mark of the shared demo and turns the switches on (rolled back); never run it on live.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE LINKS TESTS PASSED (28/28)".
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  -- Olive owns A; Pia looks after one property; Nora manages Finance and connections but sees no pay; Vic manages Finance, not connections;
  -- Ian has connections, not Finance; Bo owns B; Dee and Eve have a demo each; Sue is the shared sign-in
  uo uuid := gen_random_uuid(); up uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ui uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  a uuid; b uuid; d uuid; e uuid; s uuid; a1 uuid; a2 uuid; a3 uuid; b1 uuid; d1 uuid; e1 uuid; s1 uuid; loc uuid;
  la uuid; la2 uuid; ld uuid; le uuid; st text; st2 text; sid uuid; r text; v text; q text; u uuid; j jsonb; n int; c uuid; x record;
  passed int := 0; fails text[] := '{}';
  nope constant text := 'ERR 42501%';
  orgs constant jsonb := '[{"id": "x-1", "name": "Alpha Hotels", "currency": "GBP"}, {"id": "x-2", "name": "Alpha Lakeside", "currency": "GBP"}, {"id": "x-3", "name": "Alpha Dublin", "currency": "EUR"}]';
begin
  if exists (select 1 from private.showcase_demo q1 join auth.users x1 on x1.id = q1.login_user_id where x1.email not like '%.test') then
    raise exception 'FINANCE LINKS TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
  end if;
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal2', p_role text default 'authenticated') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role, 'aal', p_aal)::text, true), set_config('role', p_role, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    create function pg_temp.svc(p_sql text) returns text language sql as $b$ select pg_temp.r(null, p_sql, 'aal1', 'service_role') $b$;
    -- a whole sign-in, as the web app and the Edge Function do it: the start's id, or what was refused
    create function pg_temp.signed_in(p_user uuid, p_org uuid, p_company uuid, p_provider text, p_key text, p_orgs jsonb) returns text language plpgsql as $b$
    declare st text; j text; sid text;
    begin
      st := pg_temp.r(p_user, format('select public.fin_link_start(%L, %L, %L)', p_org, p_company, p_provider));
      if st like 'ERR%' then return st; end if;
      j := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, p_user));
      if j = '' or j like 'ERR%' then return 'exchange: ' || j; end if;
      sid := j::jsonb ->> 'start';
      j := pg_temp.svc(format('select public.fin_link_keep_start(%L, %L, %L, %L, %L)', sid, p_key, case when p_key is not null then now() + interval '30 minutes' end, '{accounting.settings.read}', p_orgs));
      return case when j = 'true' then sid else 'keep: ' || j end;
    end $b$;
    create function pg_temp.hint(p_user uuid, p_sql text) returns text language plpgsql as $b$
    declare o text := 'none';
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true), set_config('role', 'authenticated', true);
      begin execute p_sql; exception when others then get stacked diagnostics o = pg_exception_hint; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return o;
    end $b$;
    create function pg_temp.keys(p_part text) returns int language sql as $b$ select count(*)::int from vault.secrets where secret like '%' || p_part || '%' $b$;
    -- every place of ours that a key could have ended up in, the Vault left out
    create function pg_temp.elsewhere(p_part text) returns text language plpgsql as $b$
    declare t record; n int; o text := '';
    begin
      for t in select c.oid::regclass as n from pg_class c where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) loop
        execute format('select count(*) from %s z where z::text like %L', t.n, '%' || p_part || '%') into n;
        if n > 0 then o := o || ' ' || t.n; end if;
      end loop;
      return o;
    end $b$;
    create function pg_temp.taken(p_link uuid, p_worker text, p_rejected boolean default false) returns text language sql as $b$
      select pg_temp.svc(format('select concat_ws(''|'', x.state, x.key, x.must_renew) from public.fin_link_take_key(%L, %L, %L) x', p_link, p_worker, p_rejected)) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fl-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, up, un, uv, ui, ub, ud, ue, us, ux]) y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  a := pg_temp.r(uo, format('select id from public.create_organisation(''FL A'', %L, ''{hotel}'', ''A hotel'')', 'fl-a-' || sfx))::uuid;
  b := pg_temp.r(ub, format('select id from public.create_organisation(''FL B'', %L, ''{hotel}'', ''B hotel'')', 'fl-b-' || sfx))::uuid;
  d := pg_temp.r(ud, format('select id from public.create_organisation(''FL D'', %L, ''{hotel}'', ''D hotel'')', 'fl-d-' || sfx))::uuid;
  e := pg_temp.r(ue, format('select id from public.create_organisation(''FL E'', %L, ''{hotel}'', ''E hotel'')', 'fl-e-' || sfx))::uuid;
  s := pg_temp.r(us, format('select id from public.create_organisation(''FL S'', %L, ''{hotel}'', ''S hotel'')', 'fl-s-' || sfx))::uuid;
  update public.organisations set is_demo = true where id in (d, e, s);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', 'finance', 'manual' from unnest(array[a, b, d, e, s]) o;
  insert into public.organisation_modules (organisation_id, module_key) select o, 'finance' from unnest(array[a, b, d, e, s]) o on conflict do nothing;
  insert into private.fin_companies (organisation_id, name) values (a, 'Alpha Ltd') returning id into a1;
  insert into private.fin_companies (organisation_id, name) values (a, 'Lakeside Ltd') returning id into a2;
  insert into private.fin_companies (organisation_id, name, archived_at) values (a, 'Old Ltd', now()) returning id into a3;
  insert into private.fin_companies (organisation_id, name) values (b, 'Beta Ltd') returning id into b1;
  insert into private.fin_companies (organisation_id, name) values (d, 'Demo Ltd') returning id into d1;
  insert into private.fin_companies (organisation_id, name) values (e, 'Echo Ltd') returning id into e1;
  insert into private.fin_companies (organisation_id, name) values (s, 'Shared Ltd') returning id into s1;
  select id into loc from public.locations where organisation_id = a limit 1;
  insert into public.locations (organisation_id, name) values (a, 'A two');
  for x in select * from (values (up, 'one_property', '{finance.view,finance.manage,integrations.manage,pay.manage}'::text[], true),
      (un, 'no_pay', '{finance.view,finance.manage,integrations.manage,locations.access_all,departments.access_all}', false),
      (uv, 'no_links', '{finance.view,finance.manage,pay.manage,locations.access_all,departments.access_all}', false),
      (ui, 'no_finance', '{integrations.manage,locations.access_all,departments.access_all}', false)) y(who, k, perms, one) loop
    insert into public.roles (organisation_id, key, name) values (a, x.k, x.k) returning id into c;
    insert into public.role_permissions (organisation_id, role_id, permission_key) select a, c, p from unnest(x.perms) p;
    insert into public.memberships (organisation_id, user_id, role_id) values (a, x.who, c) returning id into c;
    if x.one then insert into public.employee_assignments (organisation_id, membership_id, location_id) values (a, c, loc); end if;
  end loop;
  insert into private.showcase_demo (login_user_id, organisation_id) values (us, s) on conflict (singleton) do update set login_user_id = excluded.login_user_id, organisation_id = excluded.organisation_id;

  -- 1 everything is off as it is delivered
  v := '';
  select string_agg(p.key || ' ' || p.enabled || ' ' || p.is_mock || ' ' || p.kind, ',' order by p.key) into r from private.integration_providers p where p.key in ('xero', 'mock_xero');
  if r is distinct from 'mock_xero false true accounting,xero false false accounting' then v := v || ' providers: ' || coalesce(r, 'none'); end if;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on';
  r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1)); if r not like 'ERR 22023 %not available yet%' then v := v || ' xero starts: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('1' || v); end if;
  update private.integration_providers set enabled = true where key in ('xero', 'mock_xero');

  -- 2 who may connect: L1. No amount is involved, so somebody without pay access may
  v := '';
  foreach u in array array[up, uv, ui, ub] loop
    r := pg_temp.r(u, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1)); if r not like nope then v := v || ' start ' || (array_position(array[up, uv, ui, ub], u)) || ': ' || r; end if;
  end loop;
  r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1), 'aal1'); if r not like nope then v := v || ' no two-step: ' || r; end if;
  foreach u in array array[uo, un] loop
    r := pg_temp.r(u, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1)); if r !~ '^[0-9a-f]{64}$' then v := v || ' refused: ' || r; end if;
  end loop;
  r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, b1)); if r not like 'ERR 22023%' then v := v || ' other company: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a3)); if r not like 'ERR 22023%' then v := v || ' archived: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('2' || v); end if;

  -- 3 a start works once, for its person, for 10 minutes, and only its hash is kept: L2
  v := '';
  st := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1));
  if exists (select 1 from private.fin_link_starts z where z::text like '%' || st || '%') or not exists (select 1 from private.fin_link_starts z where z.state_hash = encode(extensions.digest(st, 'sha256'), 'hex')) then v := v || ' state kept'; end if;
  if pg_temp.elsewhere(st) <> '' then v := v || ' state in' || pg_temp.elsewhere(st); end if;
  select z.expires_at - z.created_at = interval '10 minutes' into r from private.fin_link_starts z where z.state_hash = encode(extensions.digest(st, 'sha256'), 'hex'); if r <> 'true' then v := v || ' not 10 minutes'; end if;
  r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', repeat('0', 64), uo)); if r <> '' then v := v || ' wrong: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, un)); if r <> '' then v := v || ' another person: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_exchange(%L, null)', st)); if r <> '' then v := v || ' nobody: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, uo)); j := case when r like '{%' then r::jsonb end;
  if j ->> 'start' is null or j ->> 'slug' is distinct from 'fl-a-' || sfx or j ->> 'provider' is distinct from 'xero' or j ->> 'why' is not null or j -> 'options' is distinct from 'null' then v := v || ' first: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, uo)); if (case when r like '{%' then r::jsonb end) ->> 'why' is distinct from 'over' or r like '%start%' then v := v || ' second: ' || r; end if;
  st := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1)); update private.fin_link_starts set expires_at = now() - interval '1 second' where used_at is null;
  r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, uo)); if (case when r like '{%' then r::jsonb end) ->> 'why' is distinct from 'over' then v := v || ' old: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('3' || v); end if;

  -- 4 what Xero answered is kept once and only for a start that came back
  v := '';
  st := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1)); select z.id into sid from private.fin_link_starts z where z.state_hash = encode(extensions.digest(st, 'sha256'), 'hex');
  r := pg_temp.svc(format('select public.fin_link_keep_start(%L, ''K0secret'', now(), ''{}'', %L)', sid, orgs)); if r <> 'false' then v := v || ' before it came back: ' || r; end if;
  perform pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, uo));
  r := pg_temp.svc(format('select public.fin_link_keep_start(%L, null, null, ''{}'', %L)', sid, orgs)); if r not like 'ERR%' then v := v || ' no key: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_keep_start(%L, ''K1secret'', now() + interval ''30 minutes'', ''{accounting.settings.read}'', %L)', sid, orgs)); if r <> 'true' then v := v || ' kept: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_keep_start(%L, ''K2secret'', now(), ''{}'', %L)', sid, orgs)); if r <> 'false' then v := v || ' twice: ' || r; end if;
  if pg_temp.keys('K1secret') <> 1 or pg_temp.keys('K0secret') + pg_temp.keys('K2secret') <> 0 then v := v || ' keys'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('4' || v); end if;

  -- 5 choosing: only from the list, only pounds, only the person who signed in
  v := '';
  r := pg_temp.r(uo, format('select public.fin_link_found(%L, %L)', a, sid)); j := case when r like '{%' then r::jsonb end;
  if j ->> 'company' is distinct from 'Alpha Ltd' or jsonb_array_length(j -> 'organisations') is distinct from 3 or r like '%secret%' then v := v || ' found: ' || r; end if;
  foreach u in array array[un, ub] loop
    r := pg_temp.r(u, format('select public.fin_link_found(%L, %L)', a, sid)); if r not like 'ERR%' then v := v || ' found by another: ' || r; end if;
    r := pg_temp.r(u, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, sid)); if r not like 'ERR%' then v := v || ' chosen by another: ' || r; end if;
  end loop;
  r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, sid), 'aal1'); if r not like nope then v := v || ' no two-step: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-9'')', a, sid)); if r not like 'ERR 22023%' then v := v || ' not in the list: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-3'')', a, sid)); if r not like 'ERR 22023 %EUR%pounds%' then v := v || ' euros: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, sid)); if r like 'ERR%' then v := v || ' chosen: ' || r; else la := r::uuid; end if;
  r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, sid)); if r not like 'ERR 22023%' then v := v || ' again: ' || r; end if;
  select concat_ws('|', l.status, l.external_id, l.external_name, l.can_send, l.reads_bank, l.bills_in, l.use_figures, l.company_id = a1, cn.provider, cn.status, cn.location_id is null, cn.credential_secret_id is null) into r
  from private.fin_links l join public.integration_connections cn on cn.id = l.connection_id where l.id = la;
  if r is distinct from 'connected|x-1|Alpha Hotels|f|f|taventra|ask|t|xero|active|t|t' then v := v || ' link: ' || coalesce(r, 'none'); end if;
  if pg_temp.keys('K1secret') <> 1 then v := v || ' key gone'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('5' || v); end if;
  if la is null then raise exception E'FINANCE LINKS TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;

  -- 6 an organisation that is joined already is refused, here and in another business, in the same words: L3
  v := '';
  r := pg_temp.signed_in(uo, a, a2, 'xero', 'K3secret', orgs); st := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, r));
  r := pg_temp.signed_in(ub, b, b1, 'xero', 'K4secret', orgs); st2 := pg_temp.r(ub, format('select public.fin_link_choose(%L, %L, ''x-1'')', b, r));
  if st not like 'ERR 22023%' or st <> st2 or st ~* 'alpha|FL A|lakeside' then v := v || ' ' || st || ' / ' || st2; end if;
  -- and the company that has one can't get a second
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K5secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, r)); if r not like 'ERR 22023 %Alpha Hotels%Disconnect%' then v := v || ' second: ' || r; end if;
  if (select count(*) from private.fin_links where organisation_id in (a, b)) <> 1 then v := v || ' rows'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('6' || v); end if;

  -- 7 signing in again to the same one replaces the key and nothing else
  v := '';
  update private.fin_links set status = 'sign_in_again' where id = la;
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K6secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, r)); if r <> la::text then v := v || ' ' || r; end if;
  if pg_temp.keys('K1secret') <> 0 or pg_temp.keys('K6secret') <> 1 or (select status from private.fin_links where id = la) <> 'connected' then v := v || ' old key stays'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('7' || v); end if;

  -- 8 two workers, one renewal: L4
  v := '';
  r := pg_temp.taken(la, 'w1'); if r <> 'ready|K6secret|f' then v := v || ' ready: ' || r; end if;
  update private.fin_links set key_expires_at = now() + interval '20 seconds' where id = la;
  r := pg_temp.taken(la, 'w1'); if r <> 'renew|K6secret|t' then v := v || ' first: ' || r; end if;
  r := pg_temp.taken(la, 'w2'); if r <> 'wait|f' then v := v || ' second: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_keep_key(%L, ''w2'', ''K7secret'', now() + interval ''30 minutes'')', la)); if r <> 'false' then v := v || ' w2 keeps: ' || r; end if;
  -- the first one never came back: after a minute the other may
  update private.fin_links set renewing_until = now() - interval '1 second' where id = la;
  r := pg_temp.taken(la, 'w2'); if r <> 'renew|K6secret|t' then v := v || ' after a minute: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_keep_key(%L, ''w1'', ''K8secret'', now() + interval ''30 minutes'')', la)); if r <> 'false' then v := v || ' w1 late: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_keep_key(%L, ''w2'', ''K9secret'', now() + interval ''30 minutes'')', la)); if r <> 'true' then v := v || ' kept: ' || r; end if;
  r := pg_temp.taken(la, 'w1'); if r <> 'ready|K9secret|f' then v := v || ' after: ' || r; end if;
  -- Xero refused a key that looked good
  r := pg_temp.taken(la, 'w1', true); if r <> 'renew|K9secret|t' then v := v || ' refused key: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_keep_key(%L, ''w1'', ''K10secret'', now() + interval ''30 minutes'')', la)); if r <> 'true' then v := v || ' kept 2: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('8' || v); end if;

  -- 9 one key, in the Vault, and no trace of any key anywhere else: L5, L8
  v := pg_temp.elsewhere('secret"');
  for q in select 'K' || g || 'secret' from generate_series(0, 10) g loop v := v || pg_temp.elsewhere(q); end loop;
  select count(*) into n from vault.secrets z where z.id in (select l.key_secret_id from private.fin_links l where l.id = la); if n <> 1 or pg_temp.keys('K10secret') <> 1 or pg_temp.keys('K9secret') + pg_temp.keys('K6secret') <> 0 then v := v || ' vault'; end if;
  select count(*) into n from public.audit_logs g where g.entity_type = 'fin_links' and g.entity_id = la and g.actor_id = uo; if n < 1 then v := v || ' no audit'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('9' || v); end if;

  -- 10 what is read: L1 again, and nothing of the key
  v := '';
  foreach u in array array[up, ui, ub] loop r := pg_temp.r(u, format('select public.fin_links(%L)', a)); if r not like nope then v := v || ' reads: ' || left(r, 80); end if; end loop;
  r := pg_temp.r(uo, format('select public.fin_links(%L)', a), 'aal1'); if r not like nope then v := v || ' no two-step: ' || left(r, 80); end if;
  foreach u in array array[uo, un, uv] loop
    r := pg_temp.r(u, format('select public.fin_links(%L)', a)); j := case when r like '{%' then r::jsonb end;
    if j ->> 'may_manage' is distinct from (u <> uv)::text or j -> 'companies' -> 0 -> 'link' ->> 'external_name' is distinct from 'Alpha Hotels' or jsonb_array_length(j -> 'companies') is distinct from 2 or j ->> 'off' is not null or r ~* 'secret|key' then v := v || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('10' || v); end if;

  -- 11 every switch stops a start, a key and a check, and says which one it was; off means no key for anybody
  v := '';
  for x in select * from (values
      ('platform', 'update private.app_settings set value = ''off'' where key = ''integrations_enabled''', 'update private.app_settings set value = ''on'' where key = ''integrations_enabled''', '%switched off for Taventra Hub%'),
      ('provider', 'update private.integration_providers set enabled = false where key = ''xero''', 'update private.integration_providers set enabled = true where key = ''xero''', '%not available yet%'),
      ('module', format('update public.organisation_modules set disabled_at = now() where organisation_id = %L and module_key = ''finance''', a), format('update public.organisation_modules set disabled_at = null where organisation_id = %L and module_key = ''finance''', a), '%'),
      ('business', format('update public.integration_connections set status = ''disabled'' where organisation_id = %L and provider = ''xero''', a), format('update public.integration_connections set status = ''active'' where organisation_id = %L and provider = ''xero''', a), '%switched off for your business%')) y(k, off, on_, says) loop
    execute x.off;
    r := pg_temp.taken(la, 'w1'); if r <> 'off|f' then v := v || ' ' || x.k || ' key: ' || r; end if;
    r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a2)); if r not like 'ERR%' or r not like x.says then v := v || ' ' || x.k || ' start: ' || r; end if;
    r := pg_temp.r(uo, format('select public.fin_link_check(%L, %L)', a, la)); if r not like 'ERR%' or r not like x.says or r like '%20 times%' then v := v || ' ' || x.k || ' check: ' || r; end if;
    execute x.on_;
    -- a sign-in that was under way when it was switched off
    st := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a2)); execute x.off;
    r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L)', st, uo)); if (case when r like '{%' then r::jsonb end) ->> 'why' is distinct from x.k or r like '%start%' then v := v || ' ' || x.k || ' exchange: ' || r; end if;
    execute x.on_;
  end loop;
  if (select checks from private.fin_links where id = la) <> 0 then v := v || ' refused checks were counted'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('11' || v); end if;

  -- 12 practice only in a demo, the real one never: L7
  v := '';
  r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''mock_xero'')', a, a2)); if r not like 'ERR 22023%' then v := v || ' practice in a business: ' || r; end if;
  r := pg_temp.r(ud, format('select public.fin_link_start(%L, %L, ''xero'')', d, d1)); if r not like 'ERR 22023%practice%' then v := v || ' real in a demo: ' || r; end if;
  foreach q in array array['mock_pms', 'nothing', ''] loop r := pg_temp.r(ud, format('select public.fin_link_start(%L, %L, %L)', d, d1, q)); if r not like 'ERR 22023%' then v := v || ' ' || q || ': ' || r; end if; end loop;
  foreach c in array array[a, d] loop
    begin
      insert into private.fin_links (organisation_id, company_id, provider, external_id, external_name, status, connection_id)
      select c, case c when a then a2 else d1 end, case c when a then 'mock_xero' else 'xero' end, 'y', 'y', 'connected', (select id from public.integration_connections where organisation_id = a limit 1);
      v := v || ' the table takes it';
    exception when others then if sqlstate <> 'P0001' then v := v || ' ' || sqlerrm; end if; end;
  end loop;
  -- the same practice in two demos at once, without a key
  r := pg_temp.signed_in(ud, d, d1, 'mock_xero', null, orgs); r := pg_temp.r(ud, format('select public.fin_link_choose(%L, %L, ''x-1'')', d, r), 'aal1'); if r like 'ERR%' then v := v || ' D: ' || r; else ld := r::uuid; end if;
  r := pg_temp.signed_in(ue, e, e1, 'mock_xero', null, orgs); r := pg_temp.r(ue, format('select public.fin_link_choose(%L, %L, ''x-1'')', e, r), 'aal1'); if r like 'ERR%' then v := v || ' E: ' || r; else le := r::uuid; end if;
  r := pg_temp.signed_in(ud, d, d1, 'mock_xero', 'K11secret', orgs); if r not like 'keep: ERR%' or pg_temp.keys('K11secret') <> 0 then v := v || ' a practice key: ' || r; end if;
  r := pg_temp.taken(ld, 'w1'); if r <> 'ready|f' then v := v || ' practice key: ' || r; end if;
  update private.app_settings set value = 'off' where key = 'integrations_allow_mocks';
  r := pg_temp.taken(ld, 'w1'); if r <> 'off|f' then v := v || ' practice off: ' || r; end if;
  r := pg_temp.r(ud, format('select public.fin_link_start(%L, %L, ''mock_xero'')', d, d1)); if r not like 'ERR 22023%' then v := v || ' practice off starts: ' || r; end if;
  r := pg_temp.taken(la, 'w1'); if r not like 'ready|%' then v := v || ' the real one stopped too: ' || r; end if;
  update private.app_settings set value = 'on' where key = 'integrations_allow_mocks';
  if v = '' then passed := passed + 1; else fails := fails || ('12' || v); end if;

  -- 13 the example that visitors share: they see it, and change nothing in it, whichever way
  v := '';
  insert into public.integration_connections (organisation_id, provider, kind, status) values (s, 'mock_xero', 'accounting', 'active') returning id into c;
  insert into private.fin_links (organisation_id, company_id, connection_id, provider, external_id, external_name, status) values (s, s1, c, 'mock_xero', 'x-1', 'Alpha Hotels', 'connected') returning id into u;
  foreach q in array array[format('public.fin_link_start(%L, %L, ''mock_xero'')', s, s1), format('public.fin_links_switch(%L, false)', s), format('public.fin_links_switch(%L, true)', s), format('public.fin_link_end(%L, %L)', s, u), format('public.fin_link_may_end(%L, %L)', s, u), format('public.fin_link_check(%L, %L)', s, u),
      format('public.fin_link_options(%L, %L, null, ''{"can_send": true}'')', s, u), format('public.integration_delete_connection(%L)', c), format('public.integration_set_status(%L, ''disabled'')', c)] loop
    r := pg_temp.r(us, 'select ' || q); if r not like 'ERR P0001 This example business is shared%' then v := v || ' ' || left(q, 40) || ': ' || r; end if;
  end loop;
  r := pg_temp.r(us, format('select public.fin_links(%L)', s)); if r not like '%Alpha Hotels%' then v := v || ' not seen: ' || r; end if;
  select count(*) into n from pg_trigger t where t.tgname = 'aa_shared_demo' and t.tgrelid in ('private.fin_links'::regclass, 'private.fin_link_starts'::regclass); if n <> 2 then v := v || ' triggers ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('13' || v); end if;

  -- 14 twenty checks a day, and the refusal says so; tomorrow they start again
  v := '';
  foreach u in array array[up, uv, ui, ub] loop r := pg_temp.r(u, format('select public.fin_link_check(%L, %L)', a, la)); if r not like nope then v := v || ' by another: ' || r; end if; end loop;
  for n in 1..20 loop r := pg_temp.r(uo, format('select public.fin_link_check(%L, %L)', a, la)); if r <> (20 - n)::text then v := v || ' ' || n || ': ' || r; end if; end loop;
  r := pg_temp.r(uo, format('select public.fin_link_check(%L, %L)', a, la)); if r not like 'ERR 22023 %20 times today%tomorrow%' then v := v || ' 21: ' || r; end if;
  r := pg_temp.r(uo, format('select (public.fin_links(%L) -> ''companies'' -> 0 -> ''link'' ->> ''checks_left'')', a)); if r <> '0' then v := v || ' left: ' || r; end if;
  update private.fin_links set checks_on = checks_on - 1 where id = la;
  r := pg_temp.r(uo, format('select public.fin_link_check(%L, %L)', a, la)); if r <> '19' then v := v || ' tomorrow: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('14' || v); end if;

  -- 15 Xero says the connection is gone: "sign in again", the key goes, and one item in My work of those who can do it
  v := '';
  r := pg_temp.svc(format('select public.fin_link_lost(%L, ''an older key'')', la)); if r <> 'false' or (select status from private.fin_links where id = la) <> 'connected' then v := v || ' an older key ends it: ' || r; end if;
  r := pg_temp.svc(format('select public.fin_link_lost(%L, ''K10secret'')', la)); if r <> 'true' or (select status from private.fin_links where id = la) <> 'sign_in_again' or pg_temp.keys('K10secret') <> 0 then v := v || ' lost: ' || r; end if;
  r := pg_temp.taken(la, 'w1'); if r <> 'sign_in_again|f' then v := v || ' key: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_check(%L, %L)', a, la)); if r not like 'ERR 22023 %ign in%' then v := v || ' check: ' || r; end if;
  foreach u in array array[uo, un, uv, ui, up] loop
    r := pg_temp.r(u, format('select string_agg(concat_ws(''|'', f.kind, f.title, f.link, f.ref_id), '';'') from public.action_centre(%L) f where f.kind = ''accounts_sign_in''', a));
    if r <> (case when u in (uo, un) then 'accounts_sign_in|Sign in to Xero again for Alpha Ltd|/finance/setup/accounts|' || la else '' end) then v := v || ' work: ' || r; end if;
  end loop;
  update private.integration_providers set enabled = false where key = 'xero';
  r := pg_temp.r(uo, format('select count(*) from public.action_centre(%L) f where f.kind = ''accounts_sign_in''', a)); if r <> '0' then v := v || ' work while it can''t be done: ' || r; end if;
  update private.integration_providers set enabled = true where key = 'xero';
  if not exists (select 1 from private.action_kind_departments() k where k.kind = 'accounts_sign_in') then v := v || ' no department'; end if;
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K12secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, r)); if r <> la::text then v := v || ' again: ' || r; end if;
  r := pg_temp.r(uo, format('select count(*) from public.action_centre(%L) f where f.kind = ''accounts_sign_in''', a)); if r <> '0' then v := v || ' work stays: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('15' || v); end if;

  -- 16 the choices: as last seen, known ones, by who may
  v := '';
  st := pg_temp.r(uo, format('select (public.fin_links(%L) -> ''companies'' -> 0 -> ''link'' ->> ''seen'')', a));
  foreach u in array array[up, uv, ui, ub] loop r := pg_temp.r(u, format('select public.fin_link_options(%L, %L, %L, ''{"can_send": true}'')', a, la, st)); if r not like nope then v := v || ' by another: ' || r; end if; end loop;
  foreach q in array array['{"can_send": 1}', '{"bills_in": "both"}', '{"status": "connected"}', '{"use_figures": null}', '[]', '{}'] loop
    r := pg_temp.r(uo, format('select public.fin_link_options(%L, %L, %L, %L)', a, la, st, q)); if r not like 'ERR 22023%' then v := v || ' ' || q || ': ' || r; end if;
  end loop;
  r := pg_temp.r(uo, format('select public.fin_link_options(%L, %L, %L, ''{"reads_bank": true, "use_figures": "open_months"}'')', a, la, st)); if r like 'ERR%' or r = st then v := v || ' saved: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_options(%L, %L, %L, ''{"can_send": true}'')', a, la, st)); if r not like 'ERR 22023 %changed%' then v := v || ' old page: ' || r; end if;
  select concat_ws('|', can_send, reads_bank, bills_in, use_figures) into r from private.fin_links where id = la; if r <> 'f|t|taventra|open_months' then v := v || ' ' || r; end if;
  -- signing in again asks for what they need
  r := pg_temp.r(uo, format('select public.fin_link_start(%L, %L, ''xero'')', a, a1)); r := pg_temp.svc(format('select public.fin_link_exchange(%L, %L) -> ''options''', r, uo));
  if r::jsonb is distinct from '{"can_send": false, "reads_bank": true, "bills_in": "taventra"}' then v := v || ' options: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('16' || v); end if;

  -- 17 the business's own switch
  v := '';
  foreach u in array array[up, uv, ui, ub] loop r := pg_temp.r(u, format('select public.fin_links_switch(%L, false)', a)); if r not like nope then v := v || ' by another: ' || r; end if; end loop;
  r := pg_temp.r(uo, format('select public.fin_links_switch(%L, false)', a)) || '|' || pg_temp.taken(la, 'w1') || '|' || pg_temp.r(uo, format('select public.fin_links(%L) ->> ''off''', a)); if r <> '|off|f|business' then v := v || ' off: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_links_switch(%L, true)', a)) || '|' || pg_temp.taken(la, 'w1'); if r <> '|ready|K12secret|f' then v := v || ' on: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('17' || v); end if;

  -- 18 ending: the key goes, the line stays, and a renewal that was under way brings nothing back: L6
  v := '';
  update private.fin_links set key_expires_at = now() where id = la; r := pg_temp.taken(la, 'w1'); if r not like 'renew|%' then v := v || ' renew: ' || r; end if;
  foreach u in array array[up, uv, ui, ub] loop
    r := pg_temp.r(u, format('select public.fin_link_end(%L, %L)', a, la)); if r not like nope then v := v || ' by another: ' || r; end if;
    r := pg_temp.r(u, format('select public.fin_link_may_end(%L, %L)', a, la)); if r not like nope then v := v || ' asked by another: ' || r; end if;
  end loop;
  r := pg_temp.r(ub, format('select public.fin_link_end(%L, %L)', b, la)); if r not like 'ERR 22023%' then v := v || ' through another business: ' || r; end if;
  -- with Finance switched off, and the platform too
  update public.organisation_modules set disabled_at = now() where organisation_id = a and module_key = 'finance'; update private.app_settings set value = 'off' where key = 'integrations_enabled';
  r := pg_temp.r(uo, format('select public.fin_links(%L)', a)); if r not like '%Alpha Hotels%' then v := v || ' not listed: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_may_end(%L, %L)', a, la)); if r <> 'true' then v := v || ' may: ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_end(%L, %L)', a, la)); if r <> '' then v := v || ' end: ' || r; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = a and module_key = 'finance'; update private.app_settings set value = 'on' where key = 'integrations_enabled';
  r := pg_temp.svc(format('select public.fin_link_keep_key(%L, ''w1'', ''K13secret'', now() + interval ''30 minutes'')', la)); if r <> 'false' then v := v || ' brought back: ' || r; end if;
  if pg_temp.keys('K12secret') + pg_temp.keys('K13secret') <> 0 then v := v || ' key stays'; end if;
  select concat_ws('|', status, key_secret_id is null, ended_by = uo, ended_at is not null, external_name) into r from private.fin_links where id = la; if r <> 'disconnected|t|t|t|Alpha Hotels' then v := v || ' ' || r; end if;
  r := pg_temp.r(uo, format('select public.fin_link_end(%L, %L)', a, la)); if r <> '' then v := v || ' twice: ' || r; end if;
  r := pg_temp.taken(la, 'w1'); if r <> 'off|f' then v := v || ' key after: ' || r; end if;
  r := pg_temp.r(uo, format('select (public.fin_links(%L) -> ''companies'' -> 0 ->> ''link'')', a)); if r <> '' then v := v || ' still shown: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('18' || v); end if;

  -- 19 once it is free, another company may join it, and a new link is a new line
  v := '';
  r := pg_temp.signed_in(ub, b, b1, 'xero', 'K14secret', orgs); r := pg_temp.r(ub, format('select public.fin_link_choose(%L, %L, ''x-1'')', b, r)); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K15secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, r)); if r like 'ERR%' or r = la::text then v := v || ' ' || r; else la2 := r::uuid; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('19' || v); end if;

  -- 20 the line of the connection goes, whatever removes it: its links end and their keys go
  v := '';
  select connection_id into c from private.fin_links where id = la2;
  delete from public.integration_connections where id = c;
  select concat_ws('|', status, connection_id is null, key_secret_id is null, ended_at is not null) into r from private.fin_links where id = la2; if r is distinct from 'disconnected|t|t|t' then v := v || ' ' || coalesce(r, 'no line'); end if;
  if pg_temp.keys('K15secret') <> 0 then v := v || ' key stays'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('20' || v); end if;

  -- 21 a person is deleted: their open sign-in and its key, and the key they signed in with. The business signs in again
  v := '';
  r := pg_temp.signed_in(un, a, a1, 'xero', 'K16secret', orgs); r := pg_temp.r(un, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, r)); if r like 'ERR%' then v := v || ' ' || r; else la2 := r::uuid; end if;
  r := pg_temp.signed_in(un, a, a2, 'xero', 'K17secret', orgs); if r !~ '^[0-9a-f-]{36}$' then v := v || ' ' || r; end if;
  if pg_temp.keys('K16secret') + pg_temp.keys('K17secret') <> 2 then v := v || ' not there before'; end if;
  r := pg_temp.r(uo, format('select public.delete_member(%L)', (select id from public.memberships where organisation_id = a and user_id = un))); if r <> '' then v := v || ' ' || r; end if;
  if exists (select 1 from private.fin_link_starts where user_id = un) or pg_temp.keys('K17secret') <> 0 then v := v || ' the open one stays'; end if;
  select concat_ws('|', status, key_secret_id is null) into r from private.fin_links where id = la2; if r is distinct from 'sign_in_again|t' or pg_temp.keys('K16secret') <> 0 then v := v || ' the link: ' || coalesce(r, 'none'); end if;
  -- and when nothing but the account is left to erase
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K20secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, r)); if r <> la2::text then v := v || ' again: ' || r; end if;
  update private.fin_links set connected_by = ux where id = la2; delete from auth.users where id = ux;
  select concat_ws('|', status, connected_by is null, key_secret_id is null) into r from private.fin_links where id = la2; if r is distinct from 'sign_in_again|t|t' or pg_temp.keys('K20secret') <> 0 then v := v || ' the account: ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('21' || v); end if;

  -- 22 what nobody finished is cleared away with its key, and nothing else
  v := '';
  r := pg_temp.signed_in(uo, a, a2, 'xero', 'K18secret', orgs); sid := r::uuid;
  perform private.fin_link_tidy(); if pg_temp.keys('K18secret') <> 1 then v := v || ' too early'; end if;
  update private.fin_link_starts set used_at = now() - interval '31 minutes' where id = sid;
  r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-1'')', a, sid)); if r not like 'ERR 22023%' then v := v || ' chosen too late: ' || r; end if;
  perform private.fin_link_tidy(); if pg_temp.keys('K18secret') <> 0 or exists (select 1 from private.fin_link_starts where id = sid) then v := v || ' stays'; end if;
  if pg_temp.keys('K14secret') <> 1 then v := v || ' the live key went'; end if;
  if (select count(*) from cron.job where command like '%fin_link_tidy%') <> 1 then v := v || ' no job'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('22' || v); end if;

  -- 23 a business is deleted: its keys go, its links too, and the others stay
  v := '';
  r := pg_temp.signed_in(ub, b, b1, 'xero', 'K19secret', orgs);
  delete from public.organisations where id = b;
  if pg_temp.keys('K14secret') + pg_temp.keys('K19secret') <> 0 or exists (select 1 from private.fin_links where organisation_id = b) then v := v || ' stays'; end if;
  if not exists (select 1 from private.fin_links where id = ld) then v := v || ' another went'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('23' || v); end if;

  -- 24 nobody reaches the tables; anon reaches nothing; the function's part is for the service role alone
  v := '';
  foreach q in array array['private.fin_links', 'private.fin_link_starts'] loop
    foreach st in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(st, q, 'select,insert,update,delete,truncate,references,trigger') then v := v || ' ' || st || ' ' || q; end if;
      r := pg_temp.r(case st when 'authenticated' then uo end, 'select count(*) from ' || q, 'aal2', st); if r not like 'ERR 42501%' then v := v || ' ' || st || ' reads ' || q; end if;
    end loop;
    if not (select relrowsecurity from pg_class where oid = q::regclass) then v := v || ' no RLS ' || q; end if;
  end loop;
  for x in select f.oid, f.oid::regprocedure::text as n, f.pronamespace::regnamespace::text as sch, f.proname ~ '^fin_link_(exchange|keep_start|take_key|keep_key|lost|checked|claim|save_read|save_bank|save_bills|save_sent|practice_sent|practice_books|read_done)$' as server from pg_proc f where f.proname ~ '^(tg_|require_)?fin_link' and f.proname <> 'fin_link_bill' loop
    if has_function_privilege('anon', x.oid, 'execute') then v := v || ' anon ' || x.n; end if;
    if has_function_privilege('authenticated', x.oid, 'execute') is distinct from (x.sch = 'public' and not x.server) then v := v || ' authenticated ' || x.n; end if;
    if x.server and not has_function_privilege('service_role', x.oid, 'execute') then v := v || ' service ' || x.n; end if;
  end loop;
  -- an older function with a name like these is as it was
  if not has_function_privilege('service_role', 'public.fin_link_bill(uuid, uuid, uuid, uuid)', 'execute') then v := v || ' fin_link_bill'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('24' || v); end if;

  -- 25 the general functions for connections leave this one to Finance, also for somebody who may use them: they ask neither Finance, nor the whole business, nor two-step
  v := '';
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K21secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, r)); if r like 'ERR%' then v := v || ' ' || r; else la2 := r::uuid; end if;
  select connection_id into c from private.fin_links where id = la2;
  r := pg_temp.r(uo, format('select public.fin_links_switch(%L, false)', a)); if r <> '' then v := v || ' off: ' || r; end if;
  foreach q in array array[format('integration_set_status(%L, ''active'')', c), format('integration_set_status(%L, ''disabled'')', c), format('integration_set_credential(%L, ''x'')', c), format('integration_delete_connection(%L)', c),
      format('integration_request_sync(%L)', c), format('integration_rotate_webhook_secret(%L)', c), format('integration_save_connection(%L, null, ''xero'', ''{"reference": "x"}'')', a), format('integration_save_connection(%L, %L, ''xero'', ''{}'')', a, loc),
      format('integration_save_connection(%L, null, ''mock_xero'', ''{}'')', a)] loop
    foreach u in array array[uo, up, ui] loop r := pg_temp.r(u, 'select public.' || q); if r not like 'ERR P0001 %Finance%' then v := v || ' ' || left(q, 30) || ' ' || array_position(array[uo, up, ui], u) || ': ' || r; end if; end loop;
    r := pg_temp.r(ub, 'select public.' || q); if r not like nope then v := v || ' another business, ' || left(q, 30) || ': ' || r; end if;
  end loop;
  select concat_ws('|', l.status, cn.status, cn.config, pg_temp.taken(l.id, 'w1'), (select count(*) from public.integration_connections z where z.organisation_id = a and z.provider like '%xero')) into r
  from private.fin_links l join public.integration_connections cn on cn.id = l.connection_id where l.id = la2; if r is distinct from 'connected|disabled|{}|off|f|1' then v := v || ' after: ' || coalesce(r, 'none'); end if;
  -- the other connections work as before
  r := pg_temp.r(ui, format('select public.integration_save_connection(%L, null, ''rezlynx'', ''{}'')', a)); if r like 'ERR%' then v := v || ' another system: ' || r;
  else r := pg_temp.r(ui, format('select public.integration_set_status(%L, ''disabled'')', r)) || pg_temp.r(ui, format('select public.integration_delete_connection(%L)', r)); if r <> '' then v := v || ' another system: ' || r; end if; end if;
  r := pg_temp.r(uo, format('select public.fin_links_switch(%L, true)', a)) || pg_temp.taken(la2, 'w1'); if r <> 'ready|K21secret|f' then v := v || ' on: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('25' || v); end if;

  -- 26 a start that led to a connection says so, and one that is over says that; a colleague may sign in again while it is still connected
  v := '';
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K22secret', orgs); sid := r::uuid; r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, sid)); if r <> la2::text then v := v || ' again: ' || r; end if;
  if pg_temp.keys('K21secret') <> 0 or pg_temp.keys('K22secret') <> 1 or (select status from private.fin_links where id = la2) <> 'connected' then v := v || ' keys'; end if;
  r := pg_temp.hint(uo, format('select public.fin_link_found(%L, %L)', a, sid)); if r <> 'fin_link_chosen' then v := v || ' chosen: ' || r; end if;
  r := pg_temp.hint(ub, format('select public.fin_link_found(%L, %L)', a, sid)); if r <> '' then v := v || ' chosen, to another: ' || r; end if;
  r := pg_temp.hint(uo, format('select public.fin_link_found(%L, %L)', a, gen_random_uuid())); if r <> 'fin_link_over' then v := v || ' over: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('26' || v); end if;

  -- 27 a demo is bought: the practice goes, with a sign-in that was under way, and the real one can be joined
  v := '';
  insert into private.platform_admins (user_id) values (us);
  insert into private.demos (id, organisation_id, kind, business_name, contact_name, contact_email, modules, ends_at, token_hash, created_by)
  values (gen_random_uuid(), d, 'own', 'FL D', 'Dee', 'dee-' || sfx || '@example.test', '{finance}', now() + interval '5 days', null, us) returning id into u;
  st := pg_temp.r(ud, format('select public.fin_link_start(%L, %L, ''mock_xero'')', d, d1)); if st like 'ERR%' or (select status from private.fin_links where id = ld) is distinct from 'connected' then v := v || ' before: ' || st; end if;
  r := pg_temp.r(us, format('select public.admin_demo_bought(%L)', u)); if r <> d::text then v := v || ' bought: ' || r; end if;
  select concat_ws('|', status, connection_id is null, ended_at is not null) into r from private.fin_links where id = ld; if r is distinct from 'disconnected|t|t' then v := v || ' link: ' || coalesce(r, 'none'); end if;
  if exists (select 1 from private.fin_link_starts where organisation_id = d) or exists (select 1 from public.integration_connections where organisation_id = d) then v := v || ' something stays'; end if;
  if (select status from private.fin_links where id = le) <> 'connected' then v := v || ' another demo''s went'; end if;
  r := pg_temp.signed_in(ud, d, d1, 'xero', 'K23secret', orgs); r := pg_temp.r(ud, format('select public.fin_link_choose(%L, %L, ''x-1'')', d, r)); if r like 'ERR%' then v := v || ' real: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('27' || v); end if;

  -- 28 a business is archived: its keys go, those of open sign-ins too, and if it comes back it signs in again. One that is suspended keeps them, and nobody can use them
  v := '';
  update public.organisations set suspended_at = now() where id = a; r := pg_temp.taken(la2, 'w1') || '|' || pg_temp.keys('K22secret'); if r <> 'off|f|1' then v := v || ' suspended: ' || r; end if;
  update public.organisations set suspended_at = null where id = a; r := pg_temp.taken(la2, 'w1'); if r <> 'ready|K22secret|f' then v := v || ' back: ' || r; end if;
  r := pg_temp.signed_in(uo, a, a2, 'xero', 'K24secret', orgs); if r !~ '^[0-9a-f-]{36}$' then v := v || ' ' || r; end if;
  update public.organisations set archived_at = now() where id = a;
  select concat_ws('|', status, key_secret_id is null, lost_at is not null, pg_temp.keys('K22secret'), pg_temp.keys('K24secret')) into r from private.fin_links where id = la2; if r is distinct from 'sign_in_again|t|t|0|0' then v := v || ' archived: ' || coalesce(r, 'none'); end if;
  if pg_temp.keys('K23secret') <> 1 then v := v || ' another business''s key went'; end if;
  update public.organisations set archived_at = null where id = a;
  r := pg_temp.signed_in(uo, a, a1, 'xero', 'K25secret', orgs); r := pg_temp.r(uo, format('select public.fin_link_choose(%L, %L, ''x-2'')', a, r)); if r <> la2::text then v := v || ' again: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('28' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'FINANCE LINKS TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE LINKS TESTS PASSED (%/28)', passed;
end $t$;
