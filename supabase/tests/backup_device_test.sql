-- Taventra Hub · Who is asked to add a second authenticator (walk S11).
-- Self-rolling-back. success → "BACKUP DEVICE TESTS PASSED (4/4)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); org uuid; passed int := 0;
  q text; k constant text := 'BACKUP DEVICE TEST FAILED: ';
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
        return 'ERR:' || sqlstate;
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'bd-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, um, ux]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_role('authenticated', uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'BD', 'bd-' || sfx))::uuid;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, um, id from public.roles where organisation_id = org and key = 'team_member';
  q := format('select public.backup_device_missing(%L)', org);

  if pg_temp.as_role('authenticated', uo, q) <> 'false' then raise exception '%B1 an owner with no device', k; end if;
  passed := passed + 1;
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  select gen_random_uuid(), u, 'My phone', 'totp', 'verified', now(), now() from unnest(array[uo, um, ux]) u;
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
  values (gen_random_uuid(), uo, 'Half done', 'totp', 'unverified', now(), now());
  if pg_temp.as_role('authenticated', uo, q) <> 'true' then raise exception '%B2 an owner with one device', k; end if;
  passed := passed + 1;
  -- staff here, an owner elsewhere, nobody
  if pg_temp.as_role('authenticated', um, q) <> 'false' or pg_temp.as_role('authenticated', ux, q) <> 'false'
     or pg_temp.as_role('anon', null, q) not like 'ERR%' then raise exception '%B3', k; end if;
  passed := passed + 1;
  update auth.mfa_factors set status = 'verified' where user_id = uo;
  if pg_temp.as_role('authenticated', uo, q) <> 'false' then raise exception '%B4 an owner with two', k; end if;
  passed := passed + 1;
  raise exception 'BACKUP DEVICE TESTS PASSED (%/4)', passed;
end;
$t$;
