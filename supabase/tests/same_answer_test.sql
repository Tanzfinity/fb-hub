-- Taventra Hub · Another business's person and nobody at all get the same answer (code audit L3).
-- Self-rolling-back. success → "SAME ANSWER TESTS PASSED (8/8)". Development database only.
do $t$
declare
  d uuid;
  sfx text := substr(md5(random()::text), 1, 8);
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  org uuid; org_b uuid; mb uuid; mo uuid; q text; a text; b text; passed int := 0;
  k constant text := 'SAME ANSWER TEST FAILED: ';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sa-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[ua, ub, us]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(ua, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'SA', 'sa-' || sfx))::uuid;
  org_b := pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, ''{pub}'', ''Pub B'')', 'SB', 'sb-' || sfx))::uuid;
  insert into public.memberships (organisation_id, user_id, role_id) select org_b, us, id from public.roles where organisation_id = org_b and key = 'team_member' returning id into mb;
  select id into mo from public.memberships where organisation_id = org_b and user_id = ub;

  foreach q in array array['select public.delete_member(%L)', 'select public.reactivate_member(%L)', 'select public.set_member_dates(%L, current_date, null)'] loop
    a := pg_temp.as_user(ua, format(q, gen_random_uuid()));
    b := pg_temp.as_user(ua, format(q, mb));
    if a <> b or a <> 'ERR:P0002:Person not found.' then raise exception '% %: unknown [%], other [%]', k, q, a, b; end if;
    passed := passed + 1;
  end loop;
  -- The four staff document functions: the same words for no person or document and for another business's
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime)
  values (org_b, mb, 'contract', 'Contract', org_b || '/' || mb || '/' || gen_random_uuid() || '.pdf', 'application/pdf') returning id into d;
  foreach q in array array['select public.hr_documents_list(%L)', 'select public.hr_add_document(%L, ''contract'', ''Contract'', ''x'', null)',
                           'select public.hr_open_document(%L)', 'select public.hr_remove_document(%L)'] loop
    a := pg_temp.as_user(ua, format(q, gen_random_uuid()));
    b := pg_temp.as_user(ua, format(q, case when q like '%\_document(%' and q not like '%add%' then d else mb end));
    if a <> b or a not like 'ERR:P0002:% not found.' then raise exception '% %: unknown [%], other [%]', k, q, a, b; end if;
    passed := passed + 1;
  end loop;
  -- Inside a business nothing changes: staff are still told they may not, and an owner still can
  if pg_temp.as_user(us, format('select public.reactivate_member(%L)', mo)) not like 'ERR:42501:You do not have permission%'
     or pg_temp.as_user(us, format('select public.delete_member(%L)', mo)) not like 'ERR:42501:You do not have permission%'
     or pg_temp.as_user(ub, format('select public.set_member_dates(%L, current_date, null)', mb)) <> 'saved'
     or pg_temp.as_user(ub, format('select public.delete_member(%L)', mb)) <> '' then raise exception '%own business', k; end if;
  passed := passed + 1;
  raise exception 'SAME ANSWER TESTS PASSED (%/8)', passed;
end;
$t$;
