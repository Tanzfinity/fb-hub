-- Taventra Hub · Oakmere showcase demo: a map position for both sites (owner approval
-- 12/12/2026). Weather comes from each site's Clock-in position, and a rebuild left the
-- demo with none, so the rota lost its forecast. Oakmere is fictional: central London
-- (51.5072, -0.1276) is used, as in other test businesses. Adds step 33 to the builder.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo weather position step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: expected text not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 33. A map position for every site, so the rota shows the weather (12/12/2026).\n'
    || E'  begin\n'
    || E'    insert into public.clock_settings (location_id, organisation_id, latitude, longitude)\n'
    || E'    select l.id, v_org, 51.5072, -0.1276 from public.locations l where l.organisation_id = v_org\n'
    || E'    on conflict (location_id) do update\n'
    || E'      set latitude = excluded.latitude, longitude = excluded.longitude, updated_at = now();\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo weather position step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
