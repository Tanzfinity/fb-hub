-- Taventra Hub · Personal Overview header backgrounds (part 2).
-- One row per person per organisation, written only through set_header_background().
-- Only the person can see their choice and their photo; photos live in the private
-- bucket header-photos under {organisation_id}/{user_id}/; demo sessions may pick a
-- drawn background but not upload; deleting a person clears their row and lets a
-- manager remove the photo.
-- Self-rolling-back. success → "HEADER BACKGROUND TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner of A; us: team member of A; ub: owner of B; ua: demo (anonymous)
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  ua uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; mem_s uuid;
  p1 text; p2 text; p_other text; prev text;
  n int; ok boolean; npass int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1', 'is_anonymous', true)::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hb-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, ub]) as x;
  insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at)
  values (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, true, now(), now());
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Header Org A', 'hb-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Header Org B', 'hb-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into mem_s;
  -- The demo person is a member of A (as the demo sandbox would make them).
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ua, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';

  p1 := org_a || '/' || us || '/' || gen_random_uuid() || '.jpg';
  p2 := org_a || '/' || us || '/' || gen_random_uuid() || '.jpg';
  p_other := org_a || '/' || uo || '/' || gen_random_uuid() || '.jpg';

  -- H1 A person saves a drawn background and reads it back; a second save replaces it
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  prev := public.set_header_background(org_a, 'tide');
  prev := public.set_header_background(org_a, 'skyline');
  select count(*) into n from public.header_backgrounds
  where organisation_id = org_a and user_id = us and background = 'skyline' and photo_path is null;
  if n <> 1 or prev is not null then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H1 (n=%, prev=%)', n, prev; end if;
  npass := npass + 1;

  -- H2 Unknown backgrounds, a photo without a path and a path without "photo" are refused
  ok := false;
  begin perform public.set_header_background(org_a, 'sunset'); exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H2 unknown background saved'; end if;
  ok := false;
  begin perform public.set_header_background(org_a, 'photo'); exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H2 photo without a path saved'; end if;
  ok := false;
  begin perform public.set_header_background(org_a, 'tide', p1); exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H2 path with a drawn background saved'; end if;
  npass := npass + 1;

  -- H3 Uploads go only into your own folder of an organisation you belong to
  insert into storage.objects (bucket_id, name, owner_id) values ('header-photos', p1, us::text);
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner_id) values ('header-photos', p_other, us::text);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H3 upload into someone else''s folder'; end if;
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner_id)
    values ('header-photos', org_b || '/' || us || '/' || gen_random_uuid() || '.jpg', us::text);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H3 upload into another organisation'; end if;
  npass := npass + 1;

  -- H4 A photo must be your own uploaded file; saving one returns nothing to remove,
  --    replacing it returns the old path, and going back to a drawn background returns it too
  ok := false;
  begin perform public.set_header_background(org_a, 'photo', p2); exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H4 photo that was never uploaded saved'; end if;
  ok := false;
  begin perform public.set_header_background(org_a, 'photo', p_other); exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H4 someone else''s path saved'; end if;
  prev := public.set_header_background(org_a, 'photo', p1);
  if prev is not null then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H4 first photo returned %', prev; end if;
  insert into storage.objects (bucket_id, name, owner_id) values ('header-photos', p2, us::text);
  prev := public.set_header_background(org_a, 'photo', p2);
  if prev is distinct from p1 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H4 replacing returned %', prev; end if;
  select count(*) into n from public.header_backgrounds where user_id = us and background = 'photo' and photo_path = p2;
  if n <> 1 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H4 photo not saved'; end if;
  npass := npass + 1;

  -- H5 You can see and delete your own photos
  select count(*) into n from storage.objects where bucket_id = 'header-photos' and name in (p1, p2);
  if n <> 2 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H5 own photos not visible (%)', n; end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'header-photos' and name = p1;
  get diagnostics n = row_count;
  if n <> 1 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H5 own old photo not removable'; end if;
  npass := npass + 1;

  -- H6 Someone else in the same business sees neither the choice nor the photo, and cannot delete it
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.header_backgrounds where user_id = us;
  if n <> 0 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H6 owner sees a team member''s choice'; end if;
  select count(*) into n from storage.objects where bucket_id = 'header-photos' and name = p2;
  if n <> 0 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H6 owner sees a team member''s photo'; end if;
  delete from storage.objects where bucket_id = 'header-photos' and name = p2;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H6 owner deleted an active member''s photo'; end if;
  npass := npass + 1;

  -- H7 Another organisation sees nothing and cannot save into A
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.header_backgrounds where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H7 other organisation sees A''s rows'; end if;
  select count(*) into n from storage.objects where bucket_id = 'header-photos' and name like org_a || '/%';
  if n <> 0 then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H7 other organisation sees A''s photos'; end if;
  ok := false;
  begin perform public.set_header_background(org_a, 'tide'); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H7 non-member saved into A'; end if;
  npass := npass + 1;

  -- H8 No direct writes to the table
  ok := false;
  begin insert into public.header_backgrounds (organisation_id, user_id, background) values (org_b, ub, 'tide');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H8 direct insert allowed'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin update public.header_backgrounds set background = 'tide' where user_id = us;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H8 direct update allowed'; end if;
  ok := false;
  begin delete from public.header_backgrounds where user_id = us;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H8 direct delete allowed'; end if;
  npass := npass + 1;

  -- H9 A demo session may pick a drawn background but cannot upload or use a photo
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.set_header_background(org_a, 'coast');
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner_id)
    values ('header-photos', org_a || '/' || ua || '/' || gen_random_uuid() || '.jpg', ua::text);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H9 demo session uploaded a photo'; end if;
  ok := false;
  begin perform public.set_header_background(org_a, 'photo', p2); exception when sqlstate '22023' or insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HEADER BACKGROUND TEST FAILED: H9 demo session saved a photo'; end if;
  npass := npass + 1;

  -- H10 Deleting a person clears their choice; a manager can then remove their photo
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.delete_member(mem_s, null);
  delete from storage.objects where bucket_id = 'header-photos' and name = p2;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'HEADER BACKGROUND TEST FAILED: H10 manager could not remove a deleted person''s photo'; end if;
  if exists (select 1 from public.header_backgrounds where organisation_id = org_a and user_id = us) then
    raise exception 'HEADER BACKGROUND TEST FAILED: H10 deleted person''s choice kept';
  end if;
  npass := npass + 1;

  -- H11 The deleted person can no longer save into the business
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_header_background(org_a, 'tide'); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HEADER BACKGROUND TEST FAILED: H11 deleted person saved'; end if;
  npass := npass + 1;

  -- H12 anon has nothing; the bucket is private
  if has_table_privilege('anon', 'public.header_backgrounds', 'select')
     or has_function_privilege('anon', 'public.set_header_background(uuid, text, text)', 'execute') then
    raise exception 'HEADER BACKGROUND TEST FAILED: H12 anon has access';
  end if;
  if not exists (select 1 from storage.buckets where id = 'header-photos' and public = false
                 and file_size_limit = 5242880
                 and allowed_mime_types @> array['image/jpeg', 'image/png', 'image/webp']) then
    raise exception 'HEADER BACKGROUND TEST FAILED: H12 bucket missing or public';
  end if;
  npass := npass + 1;

  raise exception 'HEADER BACKGROUND TESTS PASSED (%/12)', npass;
end
$t$;
