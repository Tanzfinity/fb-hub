-- Oakmere showcase demo: Regulatory Intelligence, R1 (owner request, 11/12/2026).
--
-- A new step 32 gives the demo:
--   * the regulatory_intelligence module (the grant comes from the organisation_modules trigger);
--   * both properties set to England, so the nation filters have something to work with;
--   * five licences of its own: a premises licence for each property (annual fee dates in 40 and
--     10 days, so the Action Centre shows "Licence date coming up", one of them red), the General
--     Manager's personal licence (no expiry, as in England), a pavement licence for the Brasserie
--     expiring in 50 days and the food business registration;
--   * conditions on the House premises licence, as the business would type them from its licence,
--     none linked to a check yet, so "No check linked" shows.
-- Every name, reference and council is fictional. No library items are added: the shared library
-- only ever holds text fetched from official sources. If the step fails it is skipped with a
-- warning and the rebuild carries on. Nothing here rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_regulatory(p_org uuid, p_mems jsonb, p_house uuid, p_brasserie uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := (p_mems ->> 'login')::uuid;
  v_gm uuid := coalesce((p_mems ->> 'gm')::uuid, v_owner);
  v_bmgr uuid := coalesce((p_mems ->> 'bmgr')::uuid, v_gm);
  v_gm_name text;
  v_today date := private.org_today(p_org);
  v_house_lic uuid;
  v_lic uuid;
begin
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'regulatory_intelligence') on conflict do nothing;

  update public.locations set nation = 'england'
  where organisation_id = p_org and id in (p_house, p_brasserie);

  select coalesce(nullif(trim(p.full_name), ''), 'General Manager') into v_gm_name
  from public.memberships m join public.profiles p on p.id = m.user_id
  where m.id = v_gm;

  insert into public.reg_licences
    (organisation_id, location_id, type, reference, issuing_authority, holder_membership_id, holder_name,
     granted_on, expires_on, next_date_on, next_date_kind, status, notes)
  values
    (p_org, p_house, 'premises', 'ODC/PREM/0412', 'Oakmere District Council', v_gm, v_gm_name,
     v_today - 2190, null, v_today + 40, 'fee', 'active',
     'Designated premises supervisor: the General Manager. Plan of the premises kept in the office.')
  returning id into v_house_lic;

  insert into public.reg_licences
    (organisation_id, location_id, type, reference, issuing_authority, holder_membership_id, holder_name,
     granted_on, expires_on, next_date_on, next_date_kind, status)
  values
    (p_org, p_brasserie, 'premises', 'ODC/PREM/0587', 'Oakmere District Council', v_bmgr, null,
     v_today - 1460, null, v_today + 10, 'fee', 'active'),
    (p_org, null, 'personal', 'ODC/PERS/2291', 'Oakmere District Council', v_gm, v_gm_name,
     v_today - 3285, null, null, null, 'active'),
    (p_org, p_brasserie, 'pavement', 'ODC/PAV/0093', 'Oakmere District Council', null, null,
     v_today - 315, v_today + 50, null, null, 'active'),
    (p_org, p_house, 'food_registration', 'ODC/FBR/1170', 'Oakmere District Council', null, null,
     v_today - 2400, null, null, null, 'active');

  insert into public.reg_licence_conditions (organisation_id, licence_id, number, text, created_by)
  values
    (p_org, v_house_lic, '1', 'CCTV covering every entrance is kept working whenever the premises are open, and recordings are kept for 31 days.', null),
    (p_org, v_house_lic, '2', 'A Challenge 25 policy is followed for every sale of alcohol.', null),
    (p_org, v_house_lic, '3', 'A refusals log is kept and checked by the designated premises supervisor every month.', null),
    (p_org, v_house_lic, '4', 'Staff selling alcohol receive training before their first shift, with a written record kept.', null);

  for v_lic in select id from public.reg_licences where organisation_id = p_org loop
    insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot, actor)
    values (p_org, v_lic, 'saved', '{}'::jsonb, null);
  end loop;
end;
$$;

revoke all on function private.demo_regulatory(uuid, jsonb, uuid, uuid) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo regulatory step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: expected text not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 32. Regulatory Intelligence: licences and conditions (11/12/2026).\n'
    || E'  begin\n'
    || E'    perform private.demo_regulatory(v_org, v_mems, v_a, v_b);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo regulatory step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
