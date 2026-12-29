-- Taventra Hub · Business colours (organisations.app_colours, 29/12/2026).
-- Only people with org.manage change them, only for their own business; the shape is checked; the change is audited; it comes with workspace_context(); a demo has none.
-- Self-rolling-back. success → "BUSINESS COLOURS TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner of A; us: team member of A; um: manager of A without org.manage; ub: owner of B
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; n int; ok boolean; v jsonb; j jsonb; before_logs int; npass int := 0;
  own jsonb := '{"main": "#0f5c6e", "support": "#f3c9a5"}';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, um, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Colours A', 'bc-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Colours B', 'bc-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (um, 'manager')) x(u, k) join public.roles r on r.organisation_id = org_a and r.key = x.k;
  get diagnostics n = row_count;
  if n <> 2 then raise exception 'BUSINESS COLOURS TEST FAILED: set-up, % members', n; end if;

  -- C1 A new business has no choice: Sunrise
  select count(*) into n from public.organisations where id in (org_a, org_b) and app_colours is null;
  if n <> 2 then raise exception 'BUSINESS COLOURS TEST FAILED: C1 (%)', n; end if;
  npass := npass + 1;

  -- C2 The owner chooses a palette, then own colours with and without a page tint; other businesses keep theirs
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach v in array array['{"palette": "mulled-wine"}'::jsonb, own, own || '{"page": "#fefefe"}'] loop
    update public.organisations set app_colours = v where id = org_a;
    get diagnostics n = row_count;
    if n <> 1 or (select o.app_colours from public.organisations o where o.id = org_a) is distinct from v then reset role; raise exception 'BUSINESS COLOURS TEST FAILED: C2 % (%)', v, n; end if;
  end loop;
  reset role;
  if (select app_colours from public.organisations where id = org_b) is not null then raise exception 'BUSINESS COLOURS TEST FAILED: C2 business B changed'; end if;
  npass := npass + 1;

  -- C3 Every palette of the list is accepted
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  for v in select jsonb_build_object('palette', p) from unnest(array['wine-peach', 'pearl-winter', 'mulled-wine', 'ocean-breeze', 'pearl-mauve', 'eucalyptus-glow', 'dreamy-periwinkle', 'mint-lagoon',
    'elite-blue', 'bordo', 'dutch-white', 'deep-green', 'mushroom-brown', 'dark-merlot', 'smoky-grey', 'cocoa-brown', 'golden-amber']) p loop
    update public.organisations set app_colours = v where id = org_a;
  end loop;
  npass := npass + 1;

  -- C4 Anything else is refused: unknown names, other shapes, short colours, capitals, code
  foreach v in array array[
    '"mulled-wine"', '[]', '{}', 'null', '1', '{"palette": "sunrise"}', '{"palette": null}', '{"palette": ["bordo"]}', '{"palette": "bordo", "main": "#000000"}', '{"main": "#0f5c6e"}',
    '{"main": "#0f5c6e", "support": "red"}', '{"main": "#0f5c6e", "support": "#fff"}', '{"main": "#0F5C6E", "support": "#f3c9a5"}', '{"main": "#0f5c6e", "support": "#f3c9a5", "page": null}',
    '{"main": "#0f5c6e", "support": "#f3c9a5", "page": ""}', '{"main": "#0f5c6e", "support": "#f3c9a5", "css": "x"}', '{"main": "#0f5c6e", "support": "#f3c9a5;}</style>"}',
    '{"main": "#0f5c6e", "support": "#f3c9a5\n"}', '{"main": 123456, "support": "#f3c9a5"}']::jsonb[] loop
    ok := false;
    begin update public.organisations set app_colours = v where id = org_a; exception when check_violation then ok := true; end;
    if not ok then reset role; raise exception 'BUSINESS COLOURS TEST FAILED: C4 % saved', v; end if;
  end loop;
  npass := npass + 1;

  -- C5 It comes with the page's one call, for everyone in the business
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  j := public.workspace_context('bc-a-' || sfx);
  if j -> 'organisation' -> 'app_colours' is distinct from '{"palette": "golden-amber"}'::jsonb then reset role; raise exception 'BUSINESS COLOURS TEST FAILED: C5 (%)', j -> 'organisation' -> 'app_colours'; end if;
  npass := npass + 1;

  -- C6 Without org.manage nobody changes them: a team member and a manager
  update public.organisations set app_colours = null where id = org_a;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'BUSINESS COLOURS TEST FAILED: C6 a team member changed the colours'; end if;
  if exists (select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id where m.user_id = um and rp.permission_key = 'org.manage') then raise exception 'BUSINESS COLOURS TEST FAILED: C6 the manager role has org.manage'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.organisations set app_colours = null where id = org_a;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 or (select app_colours from public.organisations where id = org_a) is null then raise exception 'BUSINESS COLOURS TEST FAILED: C6 a manager changed the colours'; end if;
  npass := npass + 1;

  -- C7 Another business neither sees nor changes them
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.organisations where id = org_a;
  if n <> 0 or public.workspace_context('bc-a-' || sfx) is not null then reset role; raise exception 'BUSINESS COLOURS TEST FAILED: C7 business B sees A'; end if;
  update public.organisations set app_colours = own where id = org_a;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'BUSINESS COLOURS TEST FAILED: C7 business B changed A'; end if;
  npass := npass + 1;

  -- C8 A visitor who is not signed in has nothing
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  ok := false;
  begin perform app_colours from public.organisations; exception when insufficient_privilege then ok := true; end;
  if ok then ok := false; begin update public.organisations set app_colours = null; exception when insufficient_privilege then ok := true; end; end if;
  reset role;
  if not ok then raise exception 'BUSINESS COLOURS TEST FAILED: C8 anon'; end if;
  npass := npass + 1;

  -- C9 Only this column was opened: the mark of a demo stays shut
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin update public.organisations set is_demo = true where id = org_a; exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'BUSINESS COLOURS TEST FAILED: C9'; end if;
  npass := npass + 1;

  -- C10 The change is in the audit log with the person, the old value and the new one; going back to Sunrise too
  select count(*) into before_logs from public.audit_logs where organisation_id = org_a and entity_type = 'organisations' and changes ? 'app_colours' and action = 'update';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.organisations set app_colours = null where id = org_a;
  reset role;
  select count(*) into n from public.audit_logs where organisation_id = org_a and entity_type = 'organisations' and action = 'update' and changes ? 'app_colours';
  if n <> before_logs + 1 or not exists (select 1 from public.audit_logs where organisation_id = org_a and actor_id = uo and action = 'update'
    and changes -> 'app_colours' = '{"old": {"palette": "golden-amber"}, "new": null}'::jsonb) then raise exception 'BUSINESS COLOURS TEST FAILED: C10 (% then %)', before_logs, n; end if;
  npass := npass + 1;

  -- C11 A demo has none: its owner is refused, and a business with colours can't become one
  update public.organisations set is_demo = true where id = org_a;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin update public.organisations set app_colours = '{"palette": "bordo"}' where id = org_a; exception when check_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'BUSINESS COLOURS TEST FAILED: C11 a demo was coloured'; end if;
  update public.organisations set is_demo = false, app_colours = own where id = org_a;
  ok := false;
  begin update public.organisations set is_demo = true where id = org_a; exception when check_violation then ok := true; end;
  if not ok then raise exception 'BUSINESS COLOURS TEST FAILED: C11 a coloured business became a demo'; end if;
  npass := npass + 1;

  raise exception 'BUSINESS COLOURS TESTS PASSED (%/11)', npass;
end;
$t$;
