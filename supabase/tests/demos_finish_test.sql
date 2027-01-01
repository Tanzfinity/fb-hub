-- Taventra Hub · Five example demos at once, own workspaces deleted 90 days after their last day, and their own colours (20270121020010 to …060).
-- Two at once are in scripts/db-local/races.sh. LOCAL HARNESS AND CI ONLY. Self-rolling-back. success → "DEMOS FINISH TESTS PASSED (12/12)".
do $t$
declare
  -- Ada runs the Console; Cleo, Dev, Gil and Hana each have an own workspace, Sam works for Cleo and for Eli, who has a business of their own
  ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uh uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8); today date := (now() at time zone 'Europe/London')::date;
  dc uuid := gen_random_uuid(); dd uuid := gen_random_uuid(); dg uuid := gen_random_uuid(); dh uuid := gen_random_uuid(); dn uuid := gen_random_uuid(); ds uuid;
  oc uuid; od uuid; og uuid; oh uuid; oe uuid; t text; tc text; v text; v2 text; n int; i int; k record; ts timestamptz;
  passed int := 0; fails text[] := '{}';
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
  -- the demo and its business end at the end of a day this many days ago; it was made long before that
  execute $f$create function pg_temp.over(p_demo uuid, p_days int) returns void language sql as $b$
    update private.demos set created_at = now() - interval '300 days', ends_at = private.uk_day_start((now() at time zone 'Europe/London')::date - p_days, true) where id = p_demo;
    update public.organisations o set created_at = now() - interval '299 days', demo_expires_at = d.ends_at, suspended_at = now(), suspended_reason = 'The demo has ended.' from private.demos d where d.id = p_demo and o.id = d.organisation_id;
    update private.demos set paused_at = now() where id = p_demo $b$ $f$;
  execute $f$create function pg_temp.about(p_user uuid, p_demo uuid, p_key text) returns text language sql as $b$
    select x ->> p_key from jsonb_array_elements(pg_temp.r(p_user, 'select public.admin_demos()', 'aal2')::jsonb -> 'demos') x where x ->> 'id' = p_demo::text $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x.u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.n || '-' || sfx || '@example.test', now(), now(), now()
  from (values (ua, 'ada'), (uc, 'cleo'), (ud, 'dev'), (ue, 'eli'), (us, 'sam'), (ug, 'gil'), (uh, 'hana')) x(u, n);
  insert into private.platform_admins (user_id) values (ua);
  insert into public.access_grants (email) values ('eli-' || sfx || '@example.test');
  oe := pg_temp.r(ue, format('select id from public.create_organisation(''DF Eli'', %L, ''{hotel}'', ''Site'')', 'df-eli-' || sfx))::uuid;
  for k in select * from (values (dc, uc, 'cleo'), (dd, ud, 'dev'), (dg, ug, 'gil'), (dh, uh, 'hana'), (dn, null, 'nia')) x(d, u, name) loop
    t := pg_temp.r(ua, format('select public.admin_create_demo(%L, ''own'', %L, ''Contact Person'', %L, ''{tasks}'', %L)', k.d, 'DF ' || k.name, k.name || '-' || sfx || '@example.test', today + 5), 'aal2');
    if k.name = 'cleo' then tc := t; end if;
    continue when k.u is null;
    perform pg_temp.r(k.u, format('select public.demo_claim(%L)', t));
    perform pg_temp.r(k.u, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site'')', 'DF ' || k.name, 'df-' || k.name || '-' || sfx));
  end loop;
  select organisation_id into oc from private.demos where id = dc; select organisation_id into od from private.demos where id = dd;
  select organisation_id into og from private.demos where id = dg; select organisation_id into oh from private.demos where id = dh;
  insert into public.memberships (organisation_id, user_id, role_id) select ro.organisation_id, us, ro.id from public.roles ro where ro.organisation_id in (oc, oe) and ro.key = 'team_member';
  insert into storage.objects (bucket_id, name) values ('evidence', oc || '/x/file.jpg');

  -- F1 five examples at once; the sixth is refused with what to do. The number can still be changed in one row
  delete from private.app_settings where key = 'demo_copies_max';
  delete from private.demos where kind = 'sample';
  for i in 1..6 loop
    ds := gen_random_uuid();
    v := pg_temp.r(ua, format('select public.admin_create_demo(%L, ''sample'', %L, ''Contact Person'', %L, ''{rota}'', %L)', ds, 'DF Example ' || i, 'x' || i || '-' || sfx || '@example.test', today + 5), 'aal2');
    if i = 5 then v2 := v; end if;
  end loop;
  if length(v2) = 43 and v = 'ERR P0001 There are already 5 example demos open, the most at once. End one you no longer need, wait 15 minutes and try again.'
    and private.demo_copies_max() = 5 and private.demo_copies_now() = 5 then passed := passed + 1; else fails := fails || format('F1 %s / %s', v2, v); end if;
  select id into ds from private.demos where kind = 'sample' limit 1;

  -- F2 until day 75 nothing is announced; the business and the Console read the last day that everything is kept
  v := concat_ws(' ', pg_temp.about(ua, dc, 'kept_until')); -- not over: no date
  perform pg_temp.over(dc, 75);
  perform private.demo_run_out();
  ts := private.uk_day_start(today + 15, true);
  if v = '' and pg_temp.about(ua, dc, 'delete_warning') = 'false' and pg_temp.about(ua, dc, 'kept_until')::timestamptz = ts and pg_temp.r(ua, 'select public.admin_overview() ->> ''demos_to_delete''') = '0'
    and (pg_temp.r(uc, 'select public.my_ended_demo() ->> ''kept_until'''))::timestamptz = ts and (pg_temp.r(null, format('select public.demo_link(%L) ->> ''kept_until''', tc)))::timestamptz = ts
    then passed := passed + 1; else fails := fails || format('F2 %s / %s / %s', v, pg_temp.about(ua, dc, 'kept_until'), pg_temp.r(uc, 'select public.my_ended_demo()')); end if;

  -- F3 from day 76 the Console warns, and the date stays the one that was said
  perform pg_temp.over(dc, 76);
  perform private.demo_run_out();
  if pg_temp.about(ua, dc, 'delete_warning') = 'true' and pg_temp.about(ua, dc, 'kept_until')::timestamptz = private.uk_day_start(today + 14, true) and pg_temp.r(ua, 'select public.admin_overview() ->> ''demos_to_delete''') = '1'
    and pg_temp.about(ua, dd, 'delete_warning') = 'false' and pg_temp.r(ua, 'select public.admin_overview()') !~ 'example.test' then passed := passed + 1; else fails := fails || ('F3 ' || pg_temp.about(ua, dc, 'kept_until')); end if;

  -- F4 a job that starts late counts 14 full days from its warning, never from the end of the demo
  perform pg_temp.over(dd, 200); perform pg_temp.over(dn, 200);
  perform private.demo_run_out(); perform private.demo_run_out(); perform private.cleanup_demos();
  v := concat_ws(' ', (select count(*) from public.organisations where id = od), (pg_temp.about(ua, dd, 'kept_until')::timestamptz = private.uk_day_start(today + 14, true))::text);
  update private.demos set delete_warned_at = now() - interval '14 days' + interval '1 minute' where id in (dd, dn);
  perform private.demo_run_out(); perform private.demo_run_out();
  v := concat_ws(' ', v, (select count(*) from private.demos where id in (dd, dn)));
  if v = '1 true 2' then passed := passed + 1; else fails := fails || ('F4 ' || v); end if;

  -- F5 "Keep 90 more days" counts from the date that was announced and takes the warning away; the second click adds nothing
  v := pg_temp.r(ua, format('select public.admin_demo_keep(%L)', dc), 'aal2') || pg_temp.r(ua, format('select public.admin_demo_keep(%L)', dc), 'aal2');
  perform private.demo_run_out();
  v := concat_ws(' ', v, pg_temp.about(ua, dc, 'delete_warning'), (pg_temp.about(ua, dc, 'kept_until')::timestamptz = private.uk_day_start(today + 104, true))::text, pg_temp.r(ua, 'select public.admin_overview() ->> ''demos_to_delete'''),
    (select count(*) from private.platform_audit_log where action = 'demo.kept' and organisation_id = oc));
  -- and it warns again 14 days before the new date
  update private.demos set keep_until = private.uk_day_start(today + 14, true) where id = dc;
  perform private.demo_run_out();
  v := concat_ws(' ', v, pg_temp.about(ua, dc, 'delete_warning'), (pg_temp.about(ua, dc, 'kept_until')::timestamptz = private.uk_day_start(today + 14, true))::text);
  if v = ' false true 2 1 true true' then passed := passed + 1; else fails := fails || ('F5 ' || v); end if;

  -- F6 only an administrator with two-step keeps one, and only an own workspace that is over; nobody reaches the inner functions
  v := concat_ws(' | ', left(pg_temp.r(null, format('select public.admin_demo_keep(%L)', dc)), 9), left(pg_temp.r(uc, format('select public.admin_demo_keep(%L)', dc), 'aal2'), 9), left(pg_temp.r(ua, format('select public.admin_demo_keep(%L)', dc)), 9),
    left(pg_temp.r(ua, format('select public.admin_demo_keep(%L)', dg), 'aal2'), 14), left(pg_temp.r(ua, format('select public.admin_demo_keep(%L)', ds), 'aal2'), 14));
  select count(*) into n from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'private'::regnamespace
    and p.proname in ('demo_run_out', 'demo_delete_due', 'uk_last_day', 'demo_end_moved', 'demo_keeps_colours', 'demo_delete_business') and has_function_privilege(r, p.oid, 'execute');
  if v = 'ERR 42501 | ERR 42501 | ERR 42501 | ERR P0001 Only | ERR P0001 Only' and n = 0 then passed := passed + 1; else fails := fails || format('F6 %s, %s', v, n); end if;

  -- F7 extending starts again from the new last day
  update private.demos set delete_warned_at = now() - interval '20 days', keep_until = now() - interval '1 day' where id = dc;
  v := pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', dc, today + 3), 'aal2');
  perform private.demo_run_out();
  v := concat_ws(' ', v, (select concat_ws(',', d.delete_warned_at, d.keep_until, d.delete_tried_at) from private.demos d where d.id = dc), pg_temp.r(uc, format('select count(*) from public.locations where organisation_id = %L', oc)), pg_temp.r(ua, 'select public.admin_overview() ->> ''demos_to_delete'''));
  if v = '  1 2' then passed := passed + 1; else fails := fails || ('F7 ' || v); end if;

  -- F8 bought in the last minute: never deleted, whatever is still written about it
  perform pg_temp.over(dg, 120);
  update private.demos set delete_warned_at = now() - interval '20 days' where id = dg;
  perform pg_temp.r(ua, format('select public.admin_demo_bought(%L)', dg), 'aal2');
  v := (select concat_ws(',', d.delete_warned_at, d.keep_until) from private.demos d where d.id = dg);
  update private.demos set delete_warned_at = now() - interval '20 days' where id = dg;
  perform private.demo_run_out(); perform private.cleanup_demos();
  begin perform private.demo_delete_business(dg); v2 := 'deleted'; exception when raise_exception then v2 := ''; end;
  if v = '' and v2 = '' and exists (select 1 from public.organisations where id = og and not is_demo) then passed := passed + 1; else fails := fails || format('F8 %s / %s', v, v2); end if;
  update private.demos set delete_warned_at = null where id = dg;

  -- F9 the guard refuses every business that is not exactly this ended demo, however wrong the data is
  perform pg_temp.over(dh, 120);
  v := '';
  for k in select * from (values
      ('not warned', format('update private.demos set delete_warned_at = null where id = %L', dh)),
      ('warned too late', format('update private.demos set delete_warned_at = now() - interval ''13 days 23 hours'' where id = %L', dh)),
      ('kept', format('update private.demos set keep_until = now() + interval ''1 day'' where id = %L', dh)),
      ('a real business', format('update public.organisations set is_demo = false, demo_expires_at = null where id = %L', oh)),
      ('still open', format('update public.organisations set demo_expires_at = now() + interval ''1 day'' where id = %L', oh)),
      ('no end', format('update public.organisations set demo_expires_at = null where id = %L', oh)),
      ('older than the demo', format('update public.organisations set created_at = now() - interval ''400 days'' where id = %L', oh)),
      ('somebody else''s', format('update private.demos set organisation_id = %L where id = %L', oe, dh)),
      ('the shared example', format('insert into private.showcase_demo (login_user_id, organisation_id) values (%L, %L) on conflict (singleton) do update set organisation_id = excluded.organisation_id', ue, oh)),
      ('bought before', format('insert into private.platform_audit_log (action, organisation_id) values (''demo.bought'', %L)', oh)),
      ('as it should be', 'select 1')) x(what, change) loop
    begin
      update private.demos set delete_warned_at = now() - interval '20 days' where id = dh;
      execute k.change;
      begin perform private.demo_delete_business(dh); v2 := 'deleted'; exception when raise_exception then v2 := case when sqlerrm = 'This demo is not to be deleted.' then 'refused' else sqlerrm end; end;
      raise exception 'undo' using errcode = 'P0099';
    exception when sqlstate 'P0099' then
      if v2 <> (case k.what when 'as it should be' then 'deleted' else 'refused' end) then v := concat_ws(', ', nullif(v, ''), k.what || ': ' || v2); end if;
    end;
  end loop;
  if v = '' and exists (select 1 from public.organisations where id = oh) then passed := passed + 1; else fails := fails || ('F9 ' || v); end if;

  -- F10 one that can't be deleted is tried again and doesn't keep the others waiting; the Console says that it didn't work
  perform pg_temp.over(dc, 130); perform pg_temp.over(dh, 100); delete from private.demos where id = dn;
  update private.demos set delete_warned_at = now() - interval '20 days' where id in (dc, dh);
  update private.demos set delete_warned_at = null, ends_at = now() + interval '1 day' where id = dd;
  execute format('create function pg_temp.stuck() returns trigger language plpgsql as $b$ begin if old.id = %L then raise exception ''stuck'' using errcode = ''57014''; end if; return old; end $b$', oc);
  create trigger zz_stuck before delete on public.organisations for each row execute function pg_temp.stuck();
  perform private.demo_run_out();
  v := concat_ws(' ', pg_temp.about(ua, dc, 'delete_failed'), (select count(*) from public.organisations where id in (oc, oh)));
  perform private.demo_run_out();
  v := concat_ws(' ', v, (select string_agg((o.id = oc)::text, ',') from public.organisations o where o.id in (oc, oh)));
  drop trigger zz_stuck on public.organisations;
  perform private.demo_run_out();
  if v = 'true 2 true' then passed := passed + 1; else fails := fails || ('F10 ' || v); end if;

  -- F11 then all of it is gone with its files and the accounts that belong nowhere else, others stay, and the record names nobody; one whose link was never opened goes too
  v := concat_ws(' ', (select count(*) from public.organisations where id in (oc, oh)), (select count(*) from private.demos where id in (dc, dh)), (select count(*) from public.audit_logs where organisation_id = oc), (select count(*) from auth.users where id in (uc, uh)),
    (select count(*) from auth.users where id in (ua, us, ue)), (select count(*) from public.organisations where id in (oe, og, od)), (select count(*) from private.storage_purge_queue q where q.path like oc || '/%'),
    (select count(*) from private.platform_audit_log l where l.action = 'demo.run_out' and l.organisation_id in (oc, oh) and l.admin_user_id is null and l.detail in ('{"business": "DF cleo"}', '{"business": "DF hana"}')),
    pg_temp.r(ua, 'select count(*) from public.admin_activity(50) a where a.action = ''demo.run_out'' and a.detail->>''business'' in (''DF cleo'', ''DF hana'')', 'aal2'));
  t := pg_temp.r(ua, format('select public.admin_create_demo(%L, ''own'', ''DF nia'', ''Contact Person'', %L, ''{tasks}'', %L)', dn, 'nia-' || sfx || '@example.test', today + 5), 'aal2');
  perform pg_temp.over(dn, 100);
  v2 := pg_temp.r(null, format('select public.demo_link(%L)', t));
  update private.demos set delete_warned_at = now() - interval '20 days' where id = dn;
  perform private.demo_run_out();
  if v = '0 0 0 0 3 3 1 2 2' and v2::jsonb ->> 'kept_until' is null and not exists (select 1 from private.demos where id = dn)
    and exists (select 1 from cron.job where jobname = 'demo-run-out' and active and schedule = '35 1-5 * * *') then passed := passed + 1; else fails := fails || format('F11 %s / %s', v, v2); end if;

  -- F12 an own demo has its own colours and keeps them when it is bought; the examples have none
  perform pg_temp.r(ua, format('select public.admin_demo_set_end(%L, %L)', dd, today + 3), 'aal2');
  v := concat_ws(' ', pg_temp.r(ud, format('with x as (update public.organisations set app_colours = ''{"palette":"bordo"}'' where id = %L returning 1) select count(*) from x', od)),
    left(pg_temp.r(us, format('with x as (update public.organisations set app_colours = ''{"palette":"bordo"}'' where id = %L returning 1) select count(*) from x', od)), 3));
  insert into public.organisations (name, slug) values ('DF Example', 'df-example-' || sfx) returning id into oc;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '1 day' where id = oc;
  for i in 0..2 loop
    if i = 1 then update private.demos set organisation_id = oc where id = ds; end if;
    if i = 2 then update private.demos set organisation_id = null where id = ds; insert into private.showcase_demo (login_user_id, organisation_id) values (ue, oc) on conflict (singleton) do update set organisation_id = excluded.organisation_id; end if;
    begin update public.organisations set app_colours = '{"palette":"bordo"}' where id = oc; v := v || ' coloured'; exception when check_violation then v := v || ' refused'; end;
  end loop;
  begin update public.organisations set app_colours = '{"palette":"bordo"}' where id = oe; update public.organisations set is_demo = true where id = oe; v := v || ' turned'; exception when check_violation then v := v || ' refused'; end;
  perform pg_temp.r(ua, format('select public.admin_demo_bought(%L)', dd), 'aal2');
  v := concat_ws(' ', v, (select concat_ws(',', o.is_demo, o.app_colours) from public.organisations o where o.id = od));
  if v = '1 0 refused refused refused refused f,{"palette": "bordo"}' then passed := passed + 1; else fails := fails || ('F12 ' || v); end if;

  if cardinality(fails) > 0 then raise exception E'DEMOS FINISH TESTS FAILED (%/12):\n  %', passed, array_to_string(fails, E'\n  '); end if;
  raise exception 'DEMOS FINISH TESTS PASSED (%/12)', passed;
end $t$;
