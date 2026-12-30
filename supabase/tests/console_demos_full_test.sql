-- Taventra Hub · A demo with every module filled: the private copy of the example business, and "they bought it" with every table compared.
-- One copy is built by the job, used, handed on as a business's own workspace that is bought (undone again), and deleted at its end.
-- LOCAL HARNESS AND CI ONLY: it builds a whole business (about 40 s); never run it on live.
-- Self-rolling-back. success → "CONSOLE DEMOS FULL TESTS PASSED (13/13)".
do $t$
declare
  ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); u uuid; sfx text := substr(md5(random()::text), 1, 8);
  d uuid := gen_random_uuid(); d_next uuid := gen_random_uuid(); o uuid; o_eli uuid; m uuid; tok text; tok2 text; v text; v2 text; n int; n2 int; r record; j jsonb; people uuid[]; slug text; c uuid;
  today date := (now() at time zone 'Europe/London')::date; passed int := 0; fails text[] := '{}';
begin
  execute $f$create function pg_temp.r(p_user uuid, p_sql text, p_aal text default 'aal1') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', case when p_user is null then '{"role":"anon"}' else json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text end, true);
      perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      reset role;
      perform set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$ $f$;
  -- every row of every table of the app, as one number for each table
  execute $f$create function pg_temp.all_tables() returns table (t text, h numeric) language plpgsql as $b$
    begin
      for t in select q.oid::regclass::text from pg_class q join pg_namespace s on s.oid = q.relnamespace where s.nspname in ('public', 'private', 'storage') and q.relkind = 'r' order by 1 loop
        execute format('select count(*) + coalesce(sum(hashtextextended(x::text, 0)::numeric), 0) from %s x', t) into h;
        return next;
      end loop;
    end $b$ $f$;
  -- a step that is skipped with a warning is an error here
  for r in select p.oid from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ 'demo|build_oakmere' and p.proname not in ('demo_build_next') and p.prosrc ~* 'raise\s+warning' loop
    execute regexp_replace(pg_get_functiondef(r.oid), 'raise\s+warning', 'raise exception', 'gi');
  end loop;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x.u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.n || '-' || sfx || '@example.test', now(), now(), now() from (values (ua, 'ada'), (ue, 'eli')) x(u, n);
  insert into private.platform_admins (user_id) values (ua);
  insert into public.access_grants (email) values ('eli-' || sfx || '@example.test');
  o_eli := pg_temp.r(ue, format('select id from public.create_organisation(''CF Eli'', %L, ''{hotel}'', ''Site'')', 'cf-eli-' || sfx))::uuid;

  -- C1 the job builds one that waits and leaves the next for its next turn
  tok := pg_temp.r(ua, format('select public.admin_create_demo(%L, ''sample'', ''CF Gus Hotel'', ''Gus Fictional'', %L, (select array_agg(key) from public.modules where status = ''available''), %L)', d, 'gus-' || sfx || '@example.test', today + 5), 'aal2');
  update private.demos set created_at = now() - interval '1 minute' where id = d;
  perform pg_temp.r(ua, format('select public.admin_create_demo(%L, ''sample'', ''CF Hal Hotel'', ''Hal Fictional'', %L, ''{rota}'', %L)', d_next, 'hal-' || sfx || '@example.test', today + 5), 'aal2');
  perform private.demo_work();
  select x.organisation_id, x.login_user_id, x.build_state into o, u, v from private.demos x where x.id = d;
  if o is null then raise exception 'CONSOLE DEMOS FULL TESTS FAILED: the copy was not built (%); see the warning above', v; end if;
  select x.slug into slug from public.organisations x where x.id = o;
  if v = 'ready' and (select x.build_state from private.demos x where x.id = d_next) = 'waiting' and (select x.is_demo and x.demo_expires_at = private.uk_day_start(today + 5, true) and x.name not like '%Gus%' from public.organisations x where x.id = o) then passed := passed + 1; else fails := fails || ('C1 ' || v); end if;

  -- C13 the months of Finance are already worked out: the first visit doesn't have to do all of them within its time limit
  n := private.fin_ensure(o, null, date_trunc('year', today)::date, today, null);
  if n = 0 and exists (select 1 from private.fin_month_runs x where x.organisation_id = o) then passed := passed + 1; else fails := fails || format('C13 %s months left to work out', n); end if;

  -- C2 nothing in the business says whose demo it is; every module is there with records
  n := 0; v := '';
  for r in select q.oid::regclass::text t from pg_class q join pg_namespace s on s.oid = q.relnamespace where s.nspname in ('public', 'private') and q.relkind = 'r' and q.relname not in ('demos', 'platform_audit_log', 'access_requests') loop
    execute format('select count(*) from %s x where x::text like ''%%CF Gus%%'' or x::text like %L', r.t, '%gus-' || sfx || '%') into n2;
    if n2 > 0 then v := v || ' ' || r.t; end if;
  end loop;
  select count(*) into n from public.organisation_modules x where x.organisation_id = o and x.disabled_at is null;
  if v = '' and n = (select count(*) from public.modules where status = 'available') and (select count(*) from public.shifts x where x.organisation_id = o) > 100 and exists (select 1 from private.fin_days x where x.organisation_id = o) and exists (select 1 from private.pay_rates x where x.organisation_id = o) then passed := passed + 1;
  else fails := fails || format('C2 %s modules%s', n, v); end if;

  -- C3 the link signs in; a new one stops the old one, its password and the open sessions
  j := pg_temp.r(null, format('select public.demo_open_sample(%L)', tok))::jsonb;
  v := concat_ws(' ', j ->> 'slug' = slug, (select x.encrypted_password = extensions.crypt(j ->> 'password', x.encrypted_password) from auth.users x where x.id = u and x.email = j ->> 'email'));
  insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), u, now(), now());
  tok2 := pg_temp.r(ua, format('select public.admin_demo_new_link(%L)', d), 'aal2');
  v := concat_ws(' ', v, left(pg_temp.r(null, format('select public.demo_open_sample(%L)', tok)), 9), (select x.encrypted_password = extensions.crypt(j ->> 'password', x.encrypted_password) from auth.users x where x.id = u), (select count(*) from auth.sessions x where x.user_id = u),
    pg_temp.r(null, format('select public.demo_open_sample(%L) ->> ''slug''', tok2)) = slug);
  if v = 't t ERR P0002 f 0 t' then passed := passed + 1; else fails := fails || ('C3 ' || v); end if;

  -- C4 people records, pay and finance can be tried there, without a code; what leaves a demo stays refused
  select x.id into m from public.memberships x where x.organisation_id = o and x.user_id <> u and x.status = 'active' order by x.created_at, x.id limit 1;
  v := concat(pg_temp.r(u, format('select public.hr_save_personal(%L, ''{"address_line1": "1 Example Street"}'', null)', m)), pg_temp.r(u, format('select public.pay_set_rate(%L, ''hourly'', 1700, current_date, null)', m)));
  v2 := concat_ws(' ', pg_temp.r(u, format('select public.workspace_context(%L) ->> ''demo_kind''', slug)), pg_temp.r(u, format('select public.workspace_context(%L) ->> ''shared_demo''', slug)), pg_temp.r(u, 'select public.my_sign_in_is_shared()'),
    left(pg_temp.r(u, format('insert into public.invitations (organisation_id, email, role_id, token_hash) select %L, ''x@example.test'', ro.id, encode(extensions.digest(''x'', ''sha256''), ''hex'') from public.roles ro where ro.organisation_id = %1$L and ro.key = ''team_member'' returning 1', o)), 3));
  if v not like '%ERR%' and v2 = 'sample false true ERR' then passed := passed + 1; else fails := fails || format('C4 %s / %s', v, v2); end if;

  -- C5 a copy and other businesses see nothing of each other, and its sign-in joins none
  v := concat_ws(' ', pg_temp.r(u, 'select count(*) from public.organisations'), pg_temp.r(u, format('select count(*) from public.locations where organisation_id = %L', o_eli)), pg_temp.r(ue, format('select count(*) from public.shifts where organisation_id = %L', o)), pg_temp.r(u, 'select public.can_create_organisation()'));
  begin insert into public.memberships (organisation_id, user_id, role_id) select o_eli, u, ro.id from public.roles ro where ro.organisation_id = o_eli and ro.key = 'owner'; v := v || ' joined'; exception when raise_exception then null; end;
  if v = '1 0 0 false' then passed := passed + 1; else fails := fails || ('C5 ' || v); end if;

  -- C6 with fewer modules the others are gone from sight and their records stay
  select count(*) into n from private.fin_days x where x.organisation_id = o;
  v := pg_temp.r(ua, format('select public.admin_demo_set_modules(%L, ''{rota,tasks}'')', d), 'aal2');
  v := concat_ws(' ', v, private.module_enabled(o, 'rota'), private.module_enabled(o, 'finance'), private.module_enabled(o, 'spa'), (select count(*) from private.fin_days x where x.organisation_id = o) = n);
  perform pg_temp.r(ua, format('select public.admin_demo_set_modules(%L, (select array_agg(key) from public.modules where status = ''available''))', d), 'aal2');
  v := concat_ws(' ', v, (select count(*) from public.modules q where q.status = 'available' and not private.module_enabled(o, q.key)));
  if v = ' t f f t 0' then passed := passed + 1; else fails := fails || ('C6 ' || v); end if;

  -- C12 nothing public leads in or collects anybody's details, whatever is switched on there; inside it all works
  update public.spa_settings set online_enabled = true, online_slug = 'cf-spa-' || sfx where location_id = (select x.location_id from public.spa_settings x where x.organisation_id = o limit 1);
  update public.ev_online_settings set enabled = true, slug = 'cf-ev-' || sfx where location_id = (select x.location_id from public.ev_online_settings x where x.organisation_id = o limit 1);
  insert into private.app_settings (key, value) values ('jobs_public', 'on') on conflict (key) do update set value = 'on';
  insert into private.hr_job_names (slug, organisation_id) values ('cf-job-' || sfx, o);
  insert into private.hr_job_pages (organisation_id, slug, phone, privacy_url) values (o, 'cf-job-' || sfx, '01234 567890', 'https://www.example.test/privacy') on conflict (organisation_id) do nothing;
  update private.hr_settings set job_page = coalesce(job_page, '{}') || '{"on": true}' where organisation_id = o;
  v2 := (select x.slug from private.hr_job_pages x where x.organisation_id = o);
  insert into private.ev_document_links (document_id, token_hash) select x.id, encode(extensions.digest(repeat('b', 43), 'sha256'), 'hex') from public.ev_documents x where x.organisation_id = o order by x.issued_at desc limit 1
  on conflict (document_id) do update set token_hash = excluded.token_hash;
  v := concat_ws(' ', v2 is not null, (select count(*) from public.spa_settings x where x.online_slug = 'cf-spa-' || sfx and x.organisation_id = o), (select count(*) from public.ev_online_settings x where x.slug = 'cf-ev-' || sfx and x.organisation_id = o),
    (select count(*) from private.ev_document_links x where x.token_hash = encode(extensions.digest(repeat('b', 43), 'sha256'), 'hex')));
  v2 := concat(pg_temp.r(null, format('select public.job_public_page(%L)', v2)), pg_temp.r(null, format('select public.spa_public_menu(%L)', 'cf-spa-' || sfx)), pg_temp.r(null, format('select public.ev_public_form(%L)', 'cf-ev-' || sfx)), pg_temp.r(null, format('select public.ev_public_document(%L)', repeat('b', 43))));
  -- the same pages are there once the business is a real one, so it is this rule that closes them
  begin
    update public.organisations set is_demo = false where id = o;
    n := (pg_temp.r(null, format('select public.job_public_page(%L)', (select x.slug from private.hr_job_pages x where x.organisation_id = o))) <> '')::int + (pg_temp.r(null, format('select public.spa_public_menu(%L)', 'cf-spa-' || sfx)) <> '')::int
      + (pg_temp.r(null, format('select public.ev_public_form(%L)', 'cf-ev-' || sfx)) <> '')::int + (pg_temp.r(null, format('select public.ev_public_document(%L)', repeat('b', 43))) <> '')::int;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;
  if v = 't 1 1 1' and v2 = '' and n = 4 then passed := passed + 1; else fails := fails || format('C12 %s / %s / %s of 4 as a real business', v, left(v2, 300), n); end if;

  -- C7 to C9 every module of an own workspace filled, ended, and then bought: each table before and after
  begin
    update private.demos set kind = 'own', build_state = null where id = d;
    perform pg_temp.r(ua, format('select public.admin_demo_end(%L)', d), 'aal2');
    drop table if exists pg_temp.before_all; create temp table before_all as select * from pg_temp.all_tables();
    v := pg_temp.r(ua, format('select public.admin_demo_bought(%L)', d), 'aal2');
    select string_agg(a.t, ', ' order by a.t) into v2 from pg_temp.all_tables() a full join before_all b on b.t = a.t where a.h is distinct from b.h;
    select count(*) into n from before_all;
    if v = o::text and n > 300 and v2 = 'audit_logs, organisations, private.demos, private.platform_audit_log, subscription_entitlements' then passed := passed + 1; else fails := fails || format('C7 %s, of %s tables changed: %s', v, n, v2); end if;
    -- the same modules, and two-step from now on for whoever sees staff records, who is not locked out
    v := concat_ws(' ', (select count(*) from public.modules q where q.status = 'available' and not private.module_enabled(o, q.key)), left(pg_temp.r(u, format('select public.hr_setup(%L)', o)), 3), left(pg_temp.r(u, format('select public.hr_setup(%L)', o), 'aal2'), 1),
      pg_temp.r(u, format('select count(*) > 100 from public.shifts where organisation_id = %L', o)), pg_temp.r(u, format('select public.workspace_context(%L) ->> ''demo_kind''', slug)));
    if v = '0 ERR { true' || ' ' then passed := passed + 1; else fails := fails || ('C8 ' || v); end if;
    -- what a demo refuses works now: a key, an invitation, a public page that is no demonstration any more
    update private.integration_providers set enabled = true where key = 'rezlynx';
    c := pg_temp.r(u, format('select public.integration_save_connection(%L, null, ''rezlynx'', ''{}'')', o), 'aal2')::uuid;
    v := concat_ws(' ', pg_temp.r(u, format('select public.integration_set_credential(%L, ''secret'')', c), 'aal2'),
      pg_temp.r(u, format('insert into public.invitations (organisation_id, email, role_id, token_hash) select %L, ''x@example.test'', ro.id, encode(extensions.digest(''x'', ''sha256''), ''hex'') from public.roles ro where ro.organisation_id = %1$L and ro.key = ''team_member'' returning 1', o)));
    if v = ' 1' then passed := passed + 1; else fails := fails || ('C9 ' || v); end if;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;

  -- C10 at the end the copy closes and the job deletes it with its people and its trail; everybody else stays
  select array_agg(x.user_id) into people from public.memberships x where x.organisation_id = o;
  select count(*) into n from auth.users;
  update private.demos set ends_at = now() - interval '1 minute' where id = d; update public.organisations set demo_expires_at = now() - interval '1 minute' where id = o;
  v := pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', tok2)) || ' ' || left(pg_temp.r(null, format('select public.demo_open_sample(%L)', tok2)), 9);
  perform private.demo_pause_ended();
  v := concat_ws(' ', v, pg_temp.r(u, 'select count(*) from public.organisations'));
  perform private.cleanup_demos();
  select count(*) into n2 from auth.users;
  v := concat_ws(' ', v, (select count(*) from public.organisations x where x.id = o), (select count(*) from auth.users x where x.id = any (people)), (select count(*) from public.audit_logs x where x.organisation_id = o), n - n2 = cardinality(people),
    (select count(*) from public.organisations x where x.id = o_eli), pg_temp.r(null, format('select public.demo_link(%L) ->> ''state''', tok2)));
  if v = 'ended ERR P0002 0 0 0 0 t 1 ended' then passed := passed + 1; else fails := fails || ('C10 ' || v); end if;

  -- C11 a copy that can't be built is tried three times, then the Console can ask for it again
  execute replace(pg_get_functiondef('private.build_demo_copy(uuid,text)'::regprocedure), E'begin\n', E'begin\n  raise exception ''broken on purpose'';\n');
  perform private.demo_work(); perform private.demo_work();
  v := (select concat(x.build_state, x.build_tries) from private.demos x where x.id = d_next);
  perform private.demo_work();
  v := concat_ws(' ', v, (select concat(x.build_state, x.build_tries) from private.demos x where x.id = d_next), pg_temp.r(ua, format('select public.admin_demo_retry(%L)', d_next), 'aal2'));
  v := concat_ws(' ', v, (select concat(x.build_state, x.build_tries) from private.demos x where x.id = d_next));
  if v = 'waiting2 failed3  waiting0' then passed := passed + 1; else fails := fails || ('C11 ' || v); end if;

  if cardinality(fails) > 0 then raise exception E'CONSOLE DEMOS FULL TESTS FAILED (%/13):\n  %', passed, array_to_string(fails, E'\n  '); end if;
  raise exception 'CONSOLE DEMOS FULL TESTS PASSED (%/13)', passed;
end $t$;
