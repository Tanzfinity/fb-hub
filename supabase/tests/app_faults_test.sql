-- Taventra Hub · Faults the server reports, and who may see them (code audit M7).
-- Self-rolling-back. success → "APP FAULTS TESTS PASSED (10/10)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  ua uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); org uuid; n int; v text; r record; passed int := 0;
  k constant text := 'APP FAULTS TEST FAILED: ';
begin
  execute $f$
    create function pg_temp.as_role(p_role text, p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role, 'aal', 'aal2')::text, true);
      begin
        perform set_config('role', p_role, true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;
  delete from private.app_faults;
  delete from private.app_settings where key = 'fault_report_sha256';
  delete from private.platform_admins;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'af-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[ua, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_role('authenticated', ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'AF', 'af-' || sfx))::uuid;
  insert into private.platform_admins (user_id) values (ua);

  -- F1 A visitor's request can report; the same fault again is one row with a count
  v := pg_temp.as_role('anon', null, 'select public.record_app_fault(''page'', ''/app/[orgSlug]/rota'', ''123456'', ''abc1234'')');
  perform pg_temp.as_role('authenticated', ux, 'select public.record_app_fault(''page'', ''/app/[orgSlug]/rota'', ''123456'', ''def5678'', 4)');
  select count(*) c, sum(seen) s, max(release) rel into r from private.app_faults;
  if v <> '' or r.c <> 1 or r.s <> 5 or r.rel <> 'def5678' then raise exception '%F1 % %', k, v, r; end if;
  passed := passed + 1;
  -- F2 One notice for it, to the platform admin only
  select count(*), min(body) into n, v from public.notifications where kind = 'platform.fault' and recipient_id = ua;
  if n <> 1 or v not like '%/app/[orgSlug]/rota%' or exists (select 1 from public.notifications where kind = 'platform.fault' and recipient_id = ux) then
    raise exception '%F2 % %', k, n, v; end if;
  passed := passed + 1;
  -- F3 Nothing that could be a person's: ids, addresses, typed words
  foreach v in array array['/app/hotel/staff/7d1c8a52-3f0e-4c1b-9a77-0123456789ab', '/x?name=Priya', 'Priya''s phone 07700900123', 'a@b.com, "x"', repeat('a', 300), ''] loop
    perform public.record_app_fault('page', v, 'Error: ' || v || ' failed', 'v ' || v);
  end loop;
  select count(*) into n from private.app_faults where digest <> '123456' and (route <> 'unknown' or digest <> 'unknown' or release <> 'unknown');
  if n <> 0 or not exists (select 1 from private.app_faults where route = 'unknown' and seen = 6) then raise exception '%F3 % rows keep what was sent', k, n; end if;
  passed := passed + 1;
  -- F4 An invented kind or count does no harm
  perform public.record_app_fault('nonsense', 'part x', '57014', 'r', -5);
  perform public.record_app_fault(null, 'part x', '57014', null, 2000000000);
  select kind || seen || release into v from private.app_faults where route = 'part x';
  if v <> 'part1001unknown' then raise exception '%F4 %', k, v; end if;
  passed := passed + 1;
  -- F5 A storm of different faults: few rows, few notices, nothing refused
  for i in 1..60 loop perform public.record_app_fault('page', '/one', 'd' || i, 'r'); end loop;
  if (select count(*) from private.app_faults where route = '/one') <> 21 then raise exception '%F5 one route: % rows', k, (select count(*) from private.app_faults where route = '/one'); end if;
  for i in 1..400 loop perform public.record_app_fault('page', '/p' || i, 'd', 'r'); end loop;
  select count(*) into n from private.app_faults;
  if n not between 100 and 102 or not exists (select 1 from private.app_faults where route = 'others' and seen > 300) then raise exception '%F5 % rows', k, n; end if;
  select count(*) into n from public.notifications where kind = 'platform.fault' and recipient_id = ua;
  if n <> 5 then raise exception '%F5 % notices', k, n; end if;
  passed := passed + 1;
  -- F6 Only a platform admin reads them, and nobody the table
  if pg_temp.as_role('authenticated', ua, 'select count(*) from public.admin_faults()')::int < 90
     or pg_temp.as_role('authenticated', ux, 'select count(*) from public.admin_faults()') not like 'ERR:42501%'
     or pg_temp.as_role('anon', null, 'select count(*) from public.admin_faults()') not like 'ERR:42501%'
     or pg_temp.as_role('authenticated', ua, 'select count(*) from private.app_faults') not like 'ERR:42501%' then raise exception '%F6', k; end if;
  passed := passed + 1;
  -- F7 Deleted after 30 days, not before
  delete from private.app_faults;
  insert into private.app_faults (on_day, kind, route, digest, release, seen, last_at)
  values (current_date - 31, 'page', '/old', 'd', 'r', 1, now() - interval '31 days'), (current_date - 29, 'page', '/kept', 'd', 'r', 1, now() - interval '29 days');
  perform private.purge_app_faults();
  select string_agg(route, ',') into v from private.app_faults;
  if v <> '/kept' or not exists (select 1 from cron.job where jobname = 'purge-app-faults') then raise exception '%F7 %', k, v; end if;
  passed := passed + 1;
  -- F8 The same fault the next day is told again
  update private.app_faults set noticed = true;
  delete from public.notifications where kind = 'platform.fault';
  perform public.record_app_fault('page', '/kept', 'd', 'r');
  if (select count(*) from public.notifications where kind = 'platform.fault') <> 1 then raise exception '%F8', k; end if;
  passed := passed + 1;
  -- F9 Closed to the server alone once the owner has stored the proof
  insert into private.app_settings (key, value) values ('fault_report_sha256', encode(sha256('right'), 'hex'));
  perform public.record_app_fault('page', '/closed', 'd', 'r');
  perform public.record_app_fault('page', '/closed', 'd', 'r', 1, 'wrong');
  if exists (select 1 from private.app_faults where route = '/closed') then raise exception '%F9 written without the proof', k; end if;
  perform public.record_app_fault('page', '/closed', 'd', 'r', 1, 'right');
  if not exists (select 1 from private.app_faults where route = '/closed') then raise exception '%F9 refused with the proof', k; end if;
  passed := passed + 1;
  -- F10 The health question
  if pg_temp.as_role('anon', null, 'select public.health()') <> 'true' then raise exception '%F10', k; end if;
  passed := passed + 1;
  raise exception 'APP FAULTS TESTS PASSED (%/10)', passed;
end;
$t$;
