-- Oakmere showcase demo: hotel figures in practice mode (step 24 of the builder, PMS Task 8,
-- 06/12/2026).
--
-- private.demo_pms(p_org, p_location) switches the pms module on (for a demo organisation the
-- module trigger gives it a trial grant, as for every other module; nothing is written to
-- subscription_entitlements here), then saves a practice connection for the hotel property with
-- 48 rooms to sell. The builder passes Oakmere House; with no property given (the /demo sandbox),
-- the business's first property is used (the visitor's main hotel). The builder backdates both
-- Oakmere properties to the same created_at, so it must name the property. The connection is
-- saved through public.pms_save_connection acting as the signed-in demo person, so the usual
-- permission check and audit row apply. It then fills the 14 practice days at once
-- (private.pms_queue_sync), so Today, the rota and the week plan show "Practice figures" straight
-- away. Practice mode never contacts Guestline. Nothing here rebuilds the demo: the owner asks for
-- rebuilds.
--
-- The builder's call is wrapped in its own block: if the step fails, it is skipped with a warning
-- ("demo pms step skipped: ...") and the rest of the rebuild carries on.

create or replace function private.demo_pms(p_org uuid, p_location uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loc uuid;
  v_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'demo pms step: run it as the demo login';
  end if;

  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'pms')
  on conflict do nothing;

  select l.id into v_loc
  from public.locations l
  where l.organisation_id = p_org and l.archived_at is null
    and (p_location is null or l.id = p_location)
  order by l.created_at, l.id
  limit 1;
  if v_loc is null then
    raise exception 'demo pms step: the property was not found';
  end if;

  v_id := public.pms_save_connection(v_loc, 'practice', null, null, null, null, null, 48);
  perform private.pms_queue_sync(v_id);
end;
$$;
revoke all on function private.demo_pms(uuid, uuid) from public, anon, authenticated;

-- Step 24 of the builder, after the Assistant step (22).
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform private.demo_assistant(v_org, v_users);\n';
  v_new text := E'  perform private.demo_assistant(v_org, v_users);\n\n'
    || E'  -- 24. Hotel figures in practice mode (PMS, 06/12/2026). If it fails, the step is skipped\n'
    || E'  -- with a warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform set_config(''request.jwt.claims'', json_build_object(''sub'', v_login, ''role'', ''authenticated'')::text, true);\n'
    || E'    perform private.demo_pms(v_org, v_a);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo pms step skipped: %'', sqlerrm;\n'
    || E'  end;\n';
begin
  if position('demo pms step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: assistant step (22) not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
