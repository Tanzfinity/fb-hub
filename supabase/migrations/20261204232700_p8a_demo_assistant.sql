-- Phase 8A: the assistant in the Oakmere showcase demo (step 22 of the builder).
-- Turns the module on and keeps the assistant in practice mode (no AI service) with
-- suggestions drafted for review. No sample questions: the log fills as people ask.

create or replace function private.demo_assistant(p_org uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'assistant') on conflict do nothing;
  insert into public.ai_settings (organisation_id, mode, automation_level, monthly_limit, updated_by)
  values (p_org, 'practice', 'draft', 300, v_login)
  on conflict (organisation_id) do update
    set mode = 'practice', automation_level = 'draft', monthly_limit = 300,
        updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke all on function private.demo_assistant(uuid, jsonb) from public, anon, authenticated;

-- Step 22 of the builder.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform private.demo_events(v_org, v_a, v_b, v_users, v_today);\n';
  v_new text := E'  perform private.demo_events(v_org, v_a, v_b, v_users, v_today);\n\n'
    || E'  -- 22. Assistant in practice mode (Phase 8A, 04/12/2026).\n'
    || E'  perform private.demo_assistant(v_org, v_users);\n';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: events step not found';
  end if;
  if position('demo_assistant' in v_def) = 0 then
    execute replace(v_def, v_old, v_new);
  end if;
end;
$$;
