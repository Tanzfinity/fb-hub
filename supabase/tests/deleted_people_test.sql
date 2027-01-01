-- Taventra Hub · delete a person, 10-year archive (04/12/2026).
-- Self-rolling-back. success → "DELETED PEOPLE TESTS PASSED". Development database only.
do $t$
declare
  runs int[];
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_z uuid; loc_a uuid; mg uuid; mt uuid; mx uuid; mo uuid; n int; ok boolean; passed int := 0;
  inv_token text := 'dp' || md5(random()::text) || md5(random()::text);
  c_o text := json_build_object('sub', uo, 'role', 'authenticated')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_z text := json_build_object('sub', uz, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'dp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ut, ux, uz]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('DP Org', 'dp-' || sfx, '{restaurant}', 'Site A');
  select id into loc_a from public.locations where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_z, true);
  select id into org_z from public.create_organisation('DP Other', 'dpz-' || sfx, '{restaurant}', 'Site Z');
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ug, 'general_manager'), (ut, 'team_member'), (ux, 'admin')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mx from public.memberships where organisation_id = org_a and user_id = ux;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mg, loc_a), (org_a, mt, loc_a), (org_a, mx, loc_a);

  -- D1 A General Manager can't delete a more senior person (admin)
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  ok := false;
  begin perform public.delete_member(mx, null); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D1 manager deleted an admin'; end if;
  passed := passed + 1;

  -- D2 ... nor themselves
  ok := false;
  begin perform public.delete_member(mg, null); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D2 deleted self'; end if;
  passed := passed + 1;

  -- D3 ... but can delete a team member; archive row kept for 10 years, access gone
  perform public.delete_member(mt, 'Left the business');
  reset role;
  select count(*) into n from public.deleted_members
  where membership_id = mt and reason = 'Left the business' and properties = array['Site A']
    and retain_until = ((now() at time zone 'Europe/London')::date + interval '10 years')::date;
  if n <> 1 then raise exception 'DELETED PEOPLE TEST FAILED: D3 archive row (%)', n; end if;
  if not exists (select 1 from public.memberships where id = mt and status = 'suspended' and deleted_at is not null) then
    raise exception 'DELETED PEOPLE TEST FAILED: D3 membership not marked deleted';
  end if;
  passed := passed + 1;

  -- D4 The archive is visible to people managers of that business only
  perform set_config('request.jwt.claims', c_z, true);
  set local role authenticated;
  select count(*) into n from public.deleted_members where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D4 other business sees archive'; end if;
  perform set_config('request.jwt.claims', c_t, true);
  select count(*) into n from public.deleted_members;
  if n <> 0 then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D4 deleted person sees archive'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  select count(*) into n from public.deleted_members where organisation_id = org_a;
  if n <> 1 then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D4 owner cannot see archive (%)', n; end if;
  passed := passed + 1;

  -- D5 Nobody can switch a deleted person back on, or edit the archive, through the API
  ok := false;
  begin update public.memberships set status = 'active' where id = mt; exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D5 deleted person reactivated'; end if;
  ok := false;
  begin update public.deleted_members set retain_until = current_date where membership_id = mt;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'DELETED PEOPLE TEST FAILED: D5 archive editable'; end if;
  passed := passed + 1;

  -- D6 Removing the account directly is refused while the membership exists (records protected)
  reset role;
  ok := false;
  begin delete from auth.users where id = ut; exception when foreign_key_violation then ok := true; end;
  if not ok then raise exception 'DELETED PEOPLE TEST FAILED: D6 account delete cascaded'; end if;
  passed := passed + 1;

  -- D7 Re-inviting restores the same membership and marks the archive row restored
  insert into public.invitations (organisation_id, email, role_id, token_hash, expires_at, invited_by)
  select org_a, u.email, r.id, encode(sha256(convert_to(inv_token, 'UTF8')), 'hex'), now() + interval '1 day', uo
  from auth.users u, public.roles r where u.id = ut and r.organisation_id = org_a and r.key = 'team_member';
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  perform public.accept_invitation(inv_token);
  reset role;
  if not exists (select 1 from public.memberships where id = mt and status = 'active' and deleted_at is null)
     or not exists (select 1 from public.deleted_members where membership_id = mt and restored_at is not null) then
    raise exception 'DELETED PEOPLE TEST FAILED: D7 re-invite did not restore';
  end if;
  passed := passed + 1;

  -- D8 After 10 years the purge removes the membership and archive; the account goes too
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.delete_member(mt, null);
  reset role;
  update public.deleted_members set retain_until = current_date - 1 where membership_id = mt;
  perform private.purge_deleted_members();
  if exists (select 1 from public.memberships where id = mt)
     or exists (select 1 from public.deleted_members where membership_id = mt)
     or exists (select 1 from auth.users where id = ut) then
    raise exception 'DELETED PEOPLE TEST FAILED: D8 purge incomplete';
  end if;
  passed := passed + 1;

  -- D9 The last owner cannot be deleted (by an admin)
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.delete_member(mo, null); exception when others then ok := true; end;
  reset role;
  if not ok then raise exception 'DELETED PEOPLE TEST FAILED: D9 owner deleted'; end if;
  passed := passed + 1;

  -- D10 One person who can't be erased is left for the next night and written down; everybody after them is still erased
  update public.memberships set status = 'suspended', deleted_at = now() where id in (mg, mx);
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, email, properties, retain_until)
  select org_a, m.id, m.user_id, 'DP person', 'dp@example.test', '{}'::text[], current_date - case m.id when mg then 2 else 1 end from public.memberships m where m.id in (mg, mx);
  create function pg_temp.dp_stop() returns trigger language plpgsql as $s$ begin if old.id = nullif(current_setting('dp.stuck', true), '')::uuid then raise exception 'kept'; end if; return old; end; $s$;
  create trigger dp_stop before delete on public.profiles for each row execute function pg_temp.dp_stop();
  perform set_config('dp.stuck', ug::text, true);
  n := private.purge_deleted_members();
  if n < 1 or exists (select 1 from auth.users where id = ux) or not exists (select 1 from public.memberships where id = mg)
     or not exists (select 1 from private.app_faults where route = 'Erasing deleted people' and on_day = (now() at time zone 'Europe/London')::date) then
    raise exception 'DELETED PEOPLE TEST FAILED: D10 one stopped the others (%)', n;
  end if;
  passed := passed + 1;

  -- D11 The nightly job takes one person per run. Who can't be erased is tried once a night and doesn't hold up the next one
  if not exists (select 1 from cron.job where jobname = 'purge-deleted-people' and command like '%purge_deleted_members(1)%') then raise exception 'DELETED PEOPLE TEST FAILED: D11 the job'; end if;
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dp-one-' || i || '-' || substr(org_a::text, 1, 8) || '@example.test', '{"full_name":"DP One"}', now(), now() from generate_series(1, 2) i;
  insert into public.memberships (organisation_id, user_id, role_id, status, deleted_at)
  select org_a, u.id, r.id, 'suspended', now() from auth.users u, public.roles r where u.email like 'dp-one-%-' || substr(org_a::text, 1, 8) || '@example.test' and r.organisation_id = org_a and r.key = 'team_member';
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, retain_until)
  select org_a, m.id, m.user_id, 'DP One', current_date - 1 from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = org_a and u.email like 'dp-one-%';
  update public.deleted_members set erase_tried_on = null where membership_id = mg;
  select array_agg(z.n order by z.i) into runs from (select i, private.purge_deleted_members(1) as n from generate_series(1, 4) i) z;
  if runs <> '{0,1,1,0}' or not exists (select 1 from public.deleted_members where membership_id = mg and erase_tried_on = (now() at time zone 'Europe/London')::date)
     or exists (select 1 from public.deleted_members where organisation_id = org_a and full_name = 'DP One') then
    raise exception 'DELETED PEOPLE TEST FAILED: D11 erased per run %', runs;
  end if;
  passed := passed + 1;

  -- D12 Erasing somebody that takes longer than the job may ("canceling statement", 57014) is a failure like any other: written down, and the next person is taken
  create or replace function pg_temp.dp_stop() returns trigger language plpgsql as $s$ begin if old.id = nullif(current_setting('dp.stuck', true), '')::uuid then raise exception 'too long' using errcode = '57014'; end if; return old; end; $s$;
  update public.deleted_members set erase_tried_on = null where membership_id = mg;
  begin n := private.purge_deleted_members(1); exception when query_canceled then n := -1; end;
  if n <> 0 or not exists (select 1 from public.deleted_members where membership_id = mg and erase_tried_on = (now() at time zone 'Europe/London')::date)
     or not exists (select 1 from private.app_faults where route = 'Erasing deleted people' and digest = '57014' and on_day = (now() at time zone 'Europe/London')::date) then
    raise exception 'DELETED PEOPLE TEST FAILED: D12 a cancelled erasure (%)', n;
  end if;
  passed := passed + 1;

  raise exception 'DELETED PEOPLE TESTS PASSED (%/12)', passed;
end;
$t$;
