-- Taventra Hub · local test database · minimal seed. LOCAL TEST ONLY.
--
-- A live or development database always holds at least one business, and a few SQL
-- suites rely on that (push_test.sql picks "any organisation" for its notification
-- fixtures). An empty local database has none, so test.sh runs this once: one owner
-- and one business, created through the same function the app uses. Idempotent.
--
-- It also sets `functions_base_url`, which each Supabase project sets by hand after
-- deploying its Edge Functions (push_test.sql expects pushes to be queued). The
-- address is a reserved .invalid name; the pg_net stand-in never sends anything.
insert into private.app_settings (key, value)
values ('functions_base_url', 'https://functions.local.invalid/functions/v1')
on conflict (key) do nothing;

do $seed$
declare
  v_user constant uuid := '00000000-0000-4000-8000-00000000a001';
begin
  if exists (select 1 from public.organisations where slug = 'local-seed') then
    return;
  end if;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  values (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'local-seed-owner@example.test', now(), '{"full_name":"Local Seed Owner"}', now(), now())
  on conflict (id) do nothing;
  insert into public.access_grants (email) values ('local-seed-owner@example.test') on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.create_organisation('Local Seed Business', 'local-seed', '{restaurant}', 'Seed Site');
  reset role;
  perform set_config('request.jwt.claims', '', true);
end
$seed$;
