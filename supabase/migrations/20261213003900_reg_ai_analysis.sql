-- Taventra Hub · Regulatory Intelligence R3 (11/12/2026): explanations of document versions.
-- Plan: docs/superpowers/plans/2026-12-11-regulatory-intelligence-r3.md (Task 1); spec §8.
--   * A platform admin starts analysis from the Console (owner decision 11/12/2026): no cron path, no new secret.
--   * ai_practice: built from the document's own text, free. ai_live: AI Core gateway, only with the server's
--     proof (private.ai_server_proof_ok) and within the platform budget reg_ai_monthly_budget_pence (default 0 = off).
--   * private.reg_ai_runs logs every run with its estimated cost; failures count towards the month.
--   * Businesses see an AI explanation only for a version a platform admin has verified.
--   * The four read-only Assistant tools are added to the AI Core catalogue.
-- Tests: supabase/tests/regulatory_r3_test.sql.

create table private.reg_ai_runs (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.reg_item_versions (id),
  actor uuid,
  method text not null check (method in ('ai_practice', 'ai_live')),
  model text check (char_length(model) <= 100),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_millipence integer not null default 0 check (cost_millipence >= 0),
  outcome text not null check (outcome in ('recorded', 'failed', 'skipped')),
  error text check (char_length(error) <= 500),
  created_at timestamptz not null default now()
);
comment on table private.reg_ai_runs is 'One analysis run of a regulatory version (practice or live), with its estimated cost. Platform only.';
create index reg_ai_runs_created_idx on private.reg_ai_runs (created_at desc);
create index reg_ai_runs_version_idx on private.reg_ai_runs (version_id);
alter table private.reg_ai_runs enable row level security;
revoke all on private.reg_ai_runs from public, anon, authenticated;

alter table public.reg_analyses
  add constraint reg_analyses_ai_run_fkey foreign key (ai_run_id) references private.reg_ai_runs (id);
create index reg_analyses_ai_run_idx on public.reg_analyses (ai_run_id);

insert into private.app_settings (key, value) values ('reg_ai_monthly_budget_pence', '0')
on conflict (key) do nothing;

-- Estimated cost recorded this calendar month (Europe/London), in millipence.
create or replace function private.reg_ai_used_this_month()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(r.cost_millipence), 0)::bigint from private.reg_ai_runs r
  where r.created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
$$;
revoke all on function private.reg_ai_used_this_month() from public, anon, authenticated;

create or replace function private.reg_ai_budget_pence()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case when s.value ~ '^[0-9]{1,7}$' then s.value::integer end
                   from private.app_settings s where s.key = 'reg_ai_monthly_budget_pence'), 0);
$$;
revoke all on function private.reg_ai_budget_pence() from public, anon, authenticated;

-- Current versions that have text and no analysis of the method asked for (a live analysis also
-- covers practice). Oldest first. Each body is cut so a version sends at most 60,000 characters.
create or replace function public.reg_admin_analysis_queue(p_limit integer default 10, p_method text default 'ai_practice')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_methods text[];
begin
  perform private.check_reg_admin();
  if p_method is null or p_method not in ('ai_practice', 'ai_live') then
    raise exception 'invalid_method' using errcode = 'P0001';
  end if;
  v_methods := case when p_method = 'ai_live' then array['ai_live'] else array['ai_practice', 'ai_live'] end;
  return coalesce((
    select jsonb_agg(q.entry order by q.retrieved_at, q.version_id)
    from (
      select v.id as version_id, v.retrieved_at,
             jsonb_build_object(
               'version_id', v.id, 'item_id', i.id, 'title', i.title, 'authority', i.authority,
               'changes', v.changes,
               'previous_version_id', (select p.id from public.reg_item_versions p
                                       where p.item_id = i.id and p.version_no = v.version_no - 1),
               'sections', (select jsonb_agg(jsonb_build_object('anchor', s.anchor, 'heading', s.heading,
                                                                'body', left(s.body, greatest(0, 60000 - s.before)::integer))
                                             order by s.ord)
                            from (select x.ord, x.anchor, x.heading, x.body,
                                         coalesce(sum(char_length(x.body)) over (order by x.ord
                                           rows between unbounded preceding and 1 preceding), 0) as before
                                  from public.reg_version_sections x where x.version_id = v.id) s
                            where s.before < 60000)
             ) as entry
      from public.reg_items i
      join public.reg_item_versions v on v.id = i.current_version_id
      where i.status in ('awaiting_verification', 'verified', 'analysed')
        and exists (select 1 from public.reg_version_sections s where s.version_id = v.id)
        and not exists (select 1 from public.reg_analyses a where a.version_id = v.id and a.method = any (v_methods))
      order by v.retrieved_at, v.id
      limit greatest(1, least(coalesce(p_limit, 10), 50))
    ) q
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.reg_admin_analysis_queue(integer, text) from public, anon;
grant execute on function public.reg_admin_analysis_queue(integer, text) to authenticated;

create or replace function public.reg_admin_ai_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.check_reg_admin();
  return jsonb_build_object(
    'budget_pence', private.reg_ai_budget_pence(),
    'used_millipence_this_month', private.reg_ai_used_this_month(),
    'waiting_practice', jsonb_array_length(public.reg_admin_analysis_queue(50, 'ai_practice')),
    'waiting_live', jsonb_array_length(public.reg_admin_analysis_queue(50, 'ai_live'))
  );
end;
$$;
revoke all on function public.reg_admin_ai_status() from public, anon;
grant execute on function public.reg_admin_ai_status() to authenticated;

-- Records one explanation. p_fields must carry the four arrays of the fixed form (checked again in
-- the app with Zod). A live one needs the server's proof and must fit in this month's budget.
create or replace function public.reg_admin_record_analysis(
  p_version uuid, p_method text, p_fields jsonb, p_run jsonb, p_proof text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item uuid;
  v_run uuid;
  v_id uuid;
  v_cost integer;
  k text;
begin
  perform private.check_reg_admin();
  if p_method is null or p_method not in ('ai_practice', 'ai_live') then
    raise exception 'invalid_method' using errcode = 'P0001';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' or octet_length(p_fields::text) > 60000 then
    raise exception 'invalid_fields' using errcode = 'P0001';
  end if;
  foreach k in array array['points', 'duties', 'dates', 'still_to_verify'] loop
    if jsonb_typeof(p_fields -> k) is distinct from 'array' then
      raise exception 'invalid_fields' using errcode = 'P0001';
    end if;
  end loop;
  v_cost := case when coalesce(p_run ->> 'cost_millipence', '0') ~ '^[0-9]{1,9}$'
                 then (coalesce(p_run ->> 'cost_millipence', '0'))::integer end;
  if v_cost is null then
    raise exception 'invalid_run' using errcode = 'P0001';
  end if;
  select item_id into v_item from public.reg_item_versions where id = p_version;
  if v_item is null then
    raise exception 'version_not_found' using errcode = 'P0001';
  end if;
  if p_method = 'ai_live' then
    if not private.ai_server_proof_ok(p_proof)
       or private.reg_ai_used_this_month() + v_cost > private.reg_ai_budget_pence()::bigint * 1000 then
      raise exception 'ai_live_refused' using errcode = 'P0001';
    end if;
  else
    v_cost := 0;
  end if;
  insert into private.reg_ai_runs (version_id, actor, method, model, input_tokens, output_tokens, cost_millipence, outcome)
  values (p_version, (select auth.uid()), p_method, left(p_run ->> 'model', 100),
          case when coalesce(p_run ->> 'input_tokens', '0') ~ '^[0-9]{1,9}$' then (coalesce(p_run ->> 'input_tokens', '0'))::integer else 0 end,
          case when coalesce(p_run ->> 'output_tokens', '0') ~ '^[0-9]{1,9}$' then (coalesce(p_run ->> 'output_tokens', '0'))::integer else 0 end,
          v_cost, 'recorded')
  returning id into v_run;
  insert into public.reg_analyses (version_id, method, ai_run_id, fields)
  values (p_version, p_method, v_run, p_fields)
  returning id into v_id;
  insert into public.reg_events (item_id, version_id, kind, actor, detail)
  values (v_item, p_version, 'analysed', (select auth.uid()), jsonb_build_object('method', p_method, 'analysis_id', v_id));
  return v_id;
end;
$$;
revoke all on function public.reg_admin_record_analysis(uuid, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.reg_admin_record_analysis(uuid, text, jsonb, jsonb, text) to authenticated;

-- A run that produced nothing usable (bad reply, provider error): logged with its cost, nothing stored.
create or replace function public.reg_admin_record_analysis_failure(p_version uuid, p_method text, p_run jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_reg_admin();
  if p_method is null or p_method not in ('ai_practice', 'ai_live') then
    raise exception 'invalid_method' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.reg_item_versions where id = p_version) then
    raise exception 'version_not_found' using errcode = 'P0001';
  end if;
  insert into private.reg_ai_runs (version_id, actor, method, model, cost_millipence, outcome, error)
  values (p_version, (select auth.uid()), p_method, left(p_run ->> 'model', 100),
          case when coalesce(p_run ->> 'cost_millipence', '0') ~ '^[0-9]{1,9}$'
               then (coalesce(p_run ->> 'cost_millipence', '0'))::integer else 0 end,
          'failed', left(p_run ->> 'error', 500));
end;
$$;
revoke all on function public.reg_admin_record_analysis_failure(uuid, text, jsonb) from public, anon;
grant execute on function public.reg_admin_record_analysis_failure(uuid, text, jsonb) to authenticated;

-- Businesses see an AI explanation only once a platform admin has verified that version.
drop policy "Readers and platform admins can read" on public.reg_analyses;
create policy "Readers see rules and verified explanations; platform admins see all" on public.reg_analyses
  for select to authenticated
  using (
    (select private.is_platform_admin())
    or ((select private.reg_reader())
        and (method = 'rules'
             or version_id in (select v.version_id from public.reg_verifications v where v.decision = 'verified')))
  );

-- The Assistant's read-only regulatory tools (src/core/ai/tools/regulatory.ts).
insert into private.ai_core_tools (name, sensitivity, access, permission, min_level) values
  ('reg_search', 'operational', 'read', 'regulatory.view', 'department'),
  ('reg_item', 'operational', 'read', 'regulatory.view', 'department'),
  ('reg_obligations', 'operational', 'read', 'regulatory.view', 'department'),
  ('reg_controls', 'operational', 'read', 'regulatory.view', 'department');
update private.ai_core_tools t set modules = v.modules
from (values
  ('reg_search', array['regulatory_intelligence']),
  ('reg_item', array['regulatory_intelligence']),
  ('reg_obligations', array['regulatory_intelligence']),
  ('reg_controls', array['regulatory_intelligence'])
) as v(name, modules)
where t.name = v.name;
