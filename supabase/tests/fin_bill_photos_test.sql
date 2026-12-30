-- Taventra Hub · Finance Part 4, 1/7: photos of bills.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 1.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL PHOTOS TESTS PASSED (10/10)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; locb uuid; sup uuid; supb uuid; v text; r text; p1 text; p2 text; p3 text; c uuid := gen_random_uuid(); ph uuid; ph2 uuid; b uuid; j jsonb;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2', p_role text default 'authenticated') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role, 'aal', p_aal)::text, true);
      begin
        perform set_config('role', p_role, true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
    -- a page as Storage writes it: the policies of storage.objects decide
    create function pg_temp.page(p_uid uuid, p_org uuid, p_folder uuid default null, p_ext text default 'jpg') returns text language plpgsql as $b$
    declare r text; v text := p_org || '/' || coalesce(p_folder, p_uid) || '/' || gen_random_uuid() || '.' || p_ext;
    begin
      r := pg_temp.as_user(p_uid, format('with x as (insert into storage.objects (bucket_id, name) values (''bill-files'', %L)) select null::text', v), 'aal1');
      return case when r like 'ERR:4%' then r when r <> '' then 'ERR:0:' || r else v end;
    end $b$;
    create function pg_temp.send(p_uid uuid, p_org uuid, p_loc uuid, p_client uuid, p jsonb, p_aal text default 'aal1') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_send_bill(%L, %L, %L, %L)', p_org, p_loc, p_client, p), p_aal) $b$;
    create function pg_temp.sees(p_uid uuid, p_path text, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select count(*) from storage.objects where bucket_id = ''bill-files'' and name = %L', p_path), p_aal) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bp-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uc, uh, ug, ut, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'bp-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org B', 'bp-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'bp-a-' || sfx;
  select id into org_b from public.organisations where slug = 'bp-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into locb from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.suppliers (organisation_id, name) values (org, 'Marlow Butchers') returning id into sup;
  insert into public.suppliers (organisation_id, name) values (org_b, 'Theirs') returning id into supb;
  -- a head chef and a supervisor at Site A, a general manager at Site Two only, a team member at Site A
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, u.u, r.id from (values (uc, 'head_chef'), (uh, 'supervisor'), (ug, 'general_manager'), (ut, 'team_member')) u(u, k) join public.roles r on r.organisation_id = org and r.key = u.k;
  delete from public.role_permissions rp using public.roles r where r.id = rp.role_id and r.organisation_id = org and r.key = 'general_manager' and rp.permission_key = 'locations.access_all';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, case when m.user_id = ug then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (uc, uh, ug, ut);

  -- P1 a chef sends for their own property without two-step sign-in, and not for another one; a team member can't
  v := '';
  p1 := pg_temp.page(uc, org); p2 := pg_temp.page(uc, org);
  r := pg_temp.send(uc, org, loc, c, jsonb_build_object('pages', jsonb_build_array(p1, p2), 'supplier_id', sup));
  if r like 'ERR%' then v := v || ' send ' || r; else ph := r::uuid; end if;
  r := pg_temp.send(uc, org, loc2, gen_random_uuid(), jsonb_build_object('pages', jsonb_build_array(pg_temp.page(uc, org)))); if r not like 'ERR:42501%' then v := v || ' other property ' || r; end if;
  if pg_temp.page(ut, org) not like 'ERR:42501%' then v := v || ' team member uploads'; end if;
  r := pg_temp.send(ut, org, loc, gen_random_uuid(), jsonb_build_object('pages', jsonb_build_array(p1))); if r not like 'ERR:42501%' then v := v || ' team member ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P1' || v); end if;

  -- P2 the same send twice makes one
  v := '';
  r := pg_temp.send(uc, org, loc, c, jsonb_build_object('pages', jsonb_build_array(p1, p2), 'supplier_id', sup)); if r <> ph::text then v := v || ' again ' || r; end if;
  if (select count(*) from private.fin_bill_photos x where x.organisation_id = org) <> 1 then v := v || ' two'; end if;
  -- the same page in a second one is refused: it is one photo
  r := pg_temp.send(uc, org, loc, gen_random_uuid(), jsonb_build_object('pages', jsonb_build_array(p1))); if r not like 'ERR:22023%' then v := v || ' page twice ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P2' || v); end if;

  -- P3 a sender sees only their own, and no amount or bill
  v := '';
  p3 := pg_temp.page(uh, org);
  r := pg_temp.send(uh, org, loc, gen_random_uuid(), jsonb_build_object('pages', jsonb_build_array(p3))); ph2 := r::uuid;
  j := pg_temp.as_user(uc, format('select public.fin_my_sent_bills(%L)', org), 'aal1')::jsonb;
  if jsonb_array_length(j) <> 1 or j #>> '{0,id}' <> ph::text or j #>> '{0,supplier}' <> 'Marlow Butchers' or j #>> '{0,status}' <> 'waiting' then v := v || ' mine ' || j::text; end if;
  if j::text ~ '(pence|bill_id|sent_by)' then v := v || ' says too much ' || j::text; end if;
  if pg_temp.sees(uc, p1, 'aal1') <> '1' or pg_temp.sees(uc, p3, 'aal1') <> '0' then v := v || ' files'; end if;
  r := pg_temp.as_user(uc, format('select public.fin_bill_photos(%L, null)', org)); if r not like 'ERR:42501%' then v := v || ' the list ' || left(r, 80); end if;
  r := pg_temp.as_user(uc, format('select count(*) from public.fin_bills(%L, null, null, null, ''owed'')', org)); if r not like 'ERR:42501%' then v := v || ' bills ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P3' || v); end if;

  -- P4 the office of Site Two sees no photo of Site A, by list or by file; the owner sees both, with two-step sign-in only
  v := '';
  j := pg_temp.as_user(ug, format('select public.fin_bill_photos(%L, null)', org))::jsonb; if jsonb_array_length(j) <> 0 then v := v || ' list ' || j::text; end if;
  r := pg_temp.as_user(ug, format('select public.fin_bill_photos(%L, %L)', org, loc)); if r not like 'ERR:42501%' then v := v || ' by property ' || r; end if;
  if pg_temp.sees(ug, p1) <> '0' then v := v || ' file'; end if;
  j := pg_temp.as_user(uo, format('select public.fin_bill_photos(%L, null)', org))::jsonb; if jsonb_array_length(j) <> 2 then v := v || ' owner ' || j::text; end if;
  if pg_temp.sees(uo, p1) <> '1' or pg_temp.sees(uo, p1, 'aal1') <> '0' then v := v || ' owner file'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_bill_photos(%L, null)', org), 'aal1'); if r not like 'ERR:42501%' then v := v || ' one step ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P4' || v); end if;

  -- P5 a page of somebody else, one that is not there, a made-up path, none and too many are refused
  v := '';
  foreach j in array array[jsonb_build_array(p3), jsonb_build_array(org || '/' || uc || '/' || gen_random_uuid() || '.jpg'), '["../x.jpg"]', '[]', 'null', '[1]', jsonb_build_array(p1, p1),
    (select jsonb_agg(org || '/' || uc || '/' || gen_random_uuid() || '.jpg') from generate_series(1, 21))]::jsonb[] loop
    r := pg_temp.send(uc, org, loc, gen_random_uuid(), jsonb_build_object('pages', j)); if r not like 'ERR:22023%' then v := v || ' ' || left(j::text, 60) || ' ' || r; end if;
  end loop;
  if pg_temp.page(uc, org, uh) not like 'ERR:42501%' then v := v || ' into the folder of somebody else'; end if;
  if pg_temp.page(uc, org_b) not like 'ERR:42501%' then v := v || ' into another business'; end if;
  if pg_temp.page(uc, org, null, 'exe') not like 'ERR:42501%' then v := v || ' exe'; end if;
  r := pg_temp.send(uc, org, loc, gen_random_uuid(), jsonb_build_object('pages', jsonb_build_array(pg_temp.page(uc, org)), 'supplier_id', supb)); if r not like 'ERR:22023%' then v := v || ' supplier of another business ' || r; end if;
  r := pg_temp.send(uc, org, loc, gen_random_uuid(), jsonb_build_object('pages', jsonb_build_array(pg_temp.page(uc, org)), 'net_pence', 5)); if r not like 'ERR:22023%' then v := v || ' amount ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P5' || v); end if;

  -- P6 "not a bill" needs a reason, tells the sender, and can be undone
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_set_photo_aside(%L, %L, %L)', org, ph2, ' ')); if r not like 'ERR:22023%' then v := v || ' no reason ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_photo_aside(%L, %L, %L)', org, ph2, 'A delivery note')); if r <> '' then v := v || ' aside ' || r; end if;
  j := pg_temp.as_user(uh, format('select public.fin_my_sent_bills(%L)', org), 'aal1')::jsonb; if j #>> '{0,status}' <> 'not_a_bill' or j #>> '{0,reason}' <> 'A delivery note' then v := v || ' ' || j::text; end if;
  r := pg_temp.as_user(ug, format('select public.fin_set_photo_aside(%L, %L, null)', org, ph2)); if r not like 'ERR:22023%' then v := v || ' by Site Two ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_photo_aside(%L, %L, null)', org, ph2)); if r <> '' then v := v || ' back ' || r; end if;
  if (select x.status || coalesce(x.reason, '') from private.fin_bill_photos x where x.id = ph2) <> 'waiting' then v := v || ' not back'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P6' || v); end if;

  -- P7 nothing for anonymous visitors, another business, or once the module is off
  v := '';
  if has_function_privilege('anon', 'public.fin_send_bill(uuid,uuid,uuid,jsonb)', 'execute') or has_function_privilege('anon', 'public.fin_bill_photos(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'public.fin_send_bill_choices(uuid)', 'execute') or has_function_privilege('anon', 'public.fin_my_sent_bills(uuid)', 'execute') then v := v || ' anon'; end if;
  if pg_temp.sees(ub, p1) <> '0' then v := v || ' file of another business'; end if;
  foreach r in array array['fin_my_sent_bills(%L)', 'fin_bill_photos(%L, null)', 'fin_send_bill_choices(%L)'] loop
    r := pg_temp.as_user(ub, format('select public.' || r, org)); if r not like 'ERR:42501%' then v := v || ' other business ' || r; end if;
  end loop;
  update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = 'finance';
  if pg_temp.page(uc, org) not like 'ERR:42501%' then v := v || ' upload when off'; end if;
  r := pg_temp.as_user(uc, format('select public.fin_my_sent_bills(%L)', org)); if r not like 'ERR:42501%' then v := v || ' off ' || r; end if;
  if pg_temp.sees(uo, p1) <> '0' or pg_temp.sees(uc, p1) <> '0' then v := v || ' file when off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = 'finance';
  if v = '' then passed := passed + 1; else fails := fails || ('P7' || v); end if;

  -- P8 nobody signed in can delete, change or list files
  v := '';
  foreach r in array array[uc, uo]::text[] loop
    perform pg_temp.as_user(r::uuid, format('with x as (delete from storage.objects where bucket_id = ''bill-files'' and name = %L) select null::text', p1));
    perform pg_temp.as_user(r::uuid, format('with x as (update storage.objects set name = name || ''x'' where bucket_id = ''bill-files'' and name = %L) select null::text', p1));
  end loop;
  if not exists (select 1 from storage.objects where bucket_id = 'bill-files' and name = p1) then v := v || ' gone'; end if;
  -- the queue that empties Storage never takes a page that a photo still has
  insert into private.storage_purge_queue (bucket_id, path) values ('bill-files', p1), ('bill-files', org || '/unused/page.jpg');
  if (select string_agg(q.path, ',') from public.storage_purge_due(1000) q where q.bucket_id = 'bill-files') is distinct from org || '/unused/page.jpg' then v := v || ' purge'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P8' || v); end if;

  -- P9 what a sender may choose from: their properties, suppliers by name, and no amounts
  v := '';
  j := pg_temp.as_user(uc, format('select public.fin_send_bill_choices(%L)', org), 'aal1')::jsonb;
  if jsonb_array_length(j -> 'places') <> 1 or j #>> '{places,0,id}' <> loc::text or j #>> '{suppliers,0,name}' <> 'Marlow Butchers' or j::text ~ 'pence|cost|phone|email' then v := v || ' ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P9' || v); end if;

  -- P10 an upload that was never sent goes after two days, a sent one stays
  v := '';
  r := pg_temp.page(uc, org); update storage.objects set created_at = now() - interval '3 days' where bucket_id = 'bill-files';
  perform private.fin_bill_files_sweep();
  if not exists (select 1 from private.storage_purge_queue q where q.path = r) then v := v || ' unsent stays'; end if;
  if exists (select 1 from private.storage_purge_queue q where q.path = p3) then v := v || ' sent goes'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P10' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE BILL PHOTOS TESTS FAILED (%/10): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE BILL PHOTOS TESTS PASSED (%/10)', passed;
end;
$t$;
