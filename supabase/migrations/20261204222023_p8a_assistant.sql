-- Taventra Hub · Phase 8A · Assistant (AI Stages F–G), built without live AI calls.
--
--  * Module "assistant" and three permissions:
--      assistant.ask     ask questions answered from the business's published SOPs
--      assistant.copilot ask the Manager Copilot about today's work, using records the
--                        person can already see
--      assistant.manage  choose practice or live answers, the automation level and the
--                        monthly limit, and read the request log
--  * ai_settings: one row per business. mode 'practice' answers from records without any
--    AI service; 'live' would use the AI service once the owner connects one (the server
--    refuses 'live' while no key is configured). automation_level: 'suggest' (text only),
--    'draft' (suggested tasks need a person to create them), 'routine' (suggested tasks for
--    the person asking are created for them and logged).
--  * ai_requests: a log of every question (kept 90 days), its outcome and the records used.
--    Live requests count towards the monthly limit.
--  * assistant_search_sops(): full-text search over published SOPs. SECURITY INVOKER, so the
--    SOP library's own RLS decides what a person can find.
-- The assistant only reads. It never changes allergen records, never says a dish is safe
-- for an allergic guest and never sees HR & Pay data.

-- Module and permissions -----------------------------------------------------------
insert into public.modules (key, name, description, category, depends_on, status, sort_order)
values ('assistant', 'Assistant',
        'Answers from your own SOPs for staff, and a Manager Copilot for today''s work. Practice mode works without any AI service.',
        'management', '{}', 'available', 150)
on conflict (key) do update
  set status = 'available', description = excluded.description, category = excluded.category;

insert into public.permissions (key, module_key, description) values
  ('assistant.ask', 'assistant', 'Ask questions answered from the business''s published SOPs'),
  ('assistant.copilot', 'assistant', 'Ask the Manager Copilot about today''s work, using records they can already see'),
  ('assistant.manage', 'assistant', 'Choose how the assistant answers and what it may do, set its monthly limit and read its log')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'assistant.ask' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'assistant.copilot' from public.role_template_permissions where permission_key = 'reports.view'
union
select role_key, 'assistant.manage' from public.role_template_permissions where permission_key = 'modules.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('assistant.ask', 'assistant.copilot', 'assistant.manage')
on conflict do nothing;

-- Tasks made by the assistant are labelled.
alter table public.tasks drop constraint tasks_source_type_check;
alter table public.tasks add constraint tasks_source_type_check
  check (source_type in ('manual', 'handover', 'corrective_action', 'recurrence', 'assistant'));

-- Settings ---------------------------------------------------------------------------
create table public.ai_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  mode text not null default 'practice' check (mode in ('practice', 'live')),
  automation_level text not null default 'draft' check (automation_level in ('suggest', 'draft', 'routine')),
  monthly_limit integer not null default 300 check (monthly_limit between 0 and 100000),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index ai_settings_updated_by_idx on public.ai_settings (updated_by);

-- Request log ------------------------------------------------------------------------
create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  location_id uuid,
  kind text not null check (kind in ('sop', 'copilot')),
  mode text not null check (mode in ('practice', 'live')),
  question text not null check (char_length(btrim(question)) between 2 and 500),
  outcome text not null default 'pending'
    check (outcome in ('pending', 'answered', 'no_source', 'safety', 'declined', 'error')),
  model text check (model is null or char_length(model) <= 80),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  tasks_created integer not null default 0 check (tasks_created between 0 and 10),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id)
);
create index ai_requests_org_idx on public.ai_requests (organisation_id, created_at desc);
create index ai_requests_user_idx on public.ai_requests (user_id, created_at desc);
create index ai_requests_location_idx on public.ai_requests (location_id);

alter table public.ai_settings enable row level security;
alter table public.ai_requests enable row level security;
revoke all on public.ai_settings, public.ai_requests from anon, authenticated;
grant select on public.ai_settings, public.ai_requests to authenticated;

create policy "Assistant users can view their business's assistant settings"
  on public.ai_settings for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('assistant')), false));

create policy "People see their own questions; assistant managers see the log"
  on public.ai_requests for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('assistant')), false)
    and (user_id = (select auth.uid())
         or coalesce(organisation_id in (select private.rls_permission_orgs('assistant.manage')), false))
  );

-- Functions ----------------------------------------------------------------------------
create or replace function public.ai_save_settings(
  p_organisation_id uuid, p_mode text, p_automation_level text, p_monthly_limit integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.manage')) then
    raise exception 'You do not have permission to change the assistant settings.' using errcode = '42501';
  end if;
  if p_mode not in ('practice', 'live') or p_automation_level not in ('suggest', 'draft', 'routine')
     or p_monthly_limit is null or p_monthly_limit not between 0 and 100000 then
    raise exception 'Check the assistant settings and try again.' using errcode = 'P0001';
  end if;
  insert into public.ai_settings (organisation_id, mode, automation_level, monthly_limit, updated_by, updated_at)
  values (p_organisation_id, p_mode, p_automation_level, p_monthly_limit, auth.uid(), now())
  on conflict (organisation_id) do update
    set mode = excluded.mode, automation_level = excluded.automation_level,
        monthly_limit = excluded.monthly_limit, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_organisation_id, auth.uid(), 'assistant.settings_changed', 'ai_settings', p_organisation_id,
          jsonb_build_object('mode', p_mode, 'automation_level', p_automation_level, 'monthly_limit', p_monthly_limit));
end;
$$;

-- Starts a logged request. Checks the module, the permission for the kind of question, the
-- property, that the mode matches the business's setting and (for live answers) the limit.
create or replace function public.ai_begin_request(
  p_organisation_id uuid, p_kind text, p_location_id uuid, p_question text, p_mode text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ai_settings;
  used integer;
  new_id uuid;
begin
  if p_kind not in ('sop', 'copilot') or p_mode not in ('practice', 'live') then
    raise exception 'Unknown kind of question.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id,
                case when p_kind = 'sop' then 'assistant.ask' else 'assistant.copilot' end)) then
    raise exception 'You do not have permission to use the assistant.' using errcode = '42501';
  end if;
  if p_location_id is not null and not private.can_access_location(p_organisation_id, p_location_id) then
    raise exception 'You do not have access to that property.' using errcode = '42501';
  end if;
  if p_question is null or char_length(btrim(p_question)) not between 2 and 500 then
    raise exception 'Ask a question between 2 and 500 characters long.' using errcode = 'P0001';
  end if;
  select * into s from public.ai_settings where organisation_id = p_organisation_id;
  if p_mode = 'live' then
    if coalesce(s.mode, 'practice') <> 'live' then
      raise exception 'Live answers are switched off for this business.' using errcode = 'P0001';
    end if;
    select count(*) into used from public.ai_requests r
    where r.organisation_id = p_organisation_id and r.mode = 'live'
      and r.created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
    if used >= coalesce(s.monthly_limit, 300) then
      raise exception 'This business has reached its assistant limit for this month.' using errcode = 'P0001';
    end if;
  end if;
  insert into public.ai_requests (organisation_id, user_id, location_id, kind, mode, question)
  values (p_organisation_id, auth.uid(), p_location_id, p_kind, p_mode, btrim(p_question))
  returning id into new_id;
  return new_id;
end;
$$;

-- Records how a request ended. Only the person who asked can finish it, once.
create or replace function public.ai_finish_request(
  p_organisation_id uuid, p_request_id uuid, p_outcome text, p_model text,
  p_input_tokens integer, p_output_tokens integer, p_sources jsonb, p_tasks_created integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_outcome not in ('answered', 'no_source', 'safety', 'declined', 'error') then
    raise exception 'Unknown outcome.' using errcode = 'P0001';
  end if;
  update public.ai_requests r
  set outcome = p_outcome,
      model = left(p_model, 80),
      input_tokens = greatest(p_input_tokens, 0),
      output_tokens = greatest(p_output_tokens, 0),
      sources = case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end,
      tasks_created = least(greatest(coalesce(p_tasks_created, 0), 0), 10),
      finished_at = now()
  where r.id = p_request_id and r.organisation_id = p_organisation_id
    and r.user_id = auth.uid() and r.outcome = 'pending';
  if not found then
    raise exception 'That request cannot be updated.' using errcode = 'P0001';
  end if;
end;
$$;

-- This month's use, for the settings page and the limit warning.
create or replace function public.ai_usage(p_organisation_id uuid)
returns table (live_used integer, practice_used integer, monthly_limit integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.module_member(p_organisation_id, 'assistant') then
    raise exception 'The assistant is not switched on for this business.' using errcode = '42501';
  end if;
  return query
  select
    count(*) filter (where r.mode = 'live')::integer,
    count(*) filter (where r.mode = 'practice')::integer,
    coalesce((select s.monthly_limit from public.ai_settings s where s.organisation_id = p_organisation_id), 300)
  from public.ai_requests r
  where r.organisation_id = p_organisation_id
    and r.created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
end;
$$;

-- Full-text search over the SOPs the person can read (RLS applies: SECURITY INVOKER).
-- Any word of the question can match; the best matches come first.
create or replace function public.assistant_search_sops(p_organisation_id uuid, p_query text, p_limit integer default 5)
returns table (document_id uuid, version_id uuid, title text, body text, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select to_tsquery('english', string_agg(quote_literal(lexeme) || ':*', ' | ')) as tsq
    from unnest(to_tsvector('english', left(coalesce(p_query, ''), 500)))
  )
  select d.id, v.id, d.title, v.body,
         ts_rank(setweight(to_tsvector('english', d.title), 'A') || setweight(to_tsvector('english', v.body), 'B'), q.tsq) as rank
  from q
  join public.sop_documents d on d.organisation_id = p_organisation_id and d.archived_at is null
  join public.sop_versions v on v.id = d.current_version_id and v.status = 'published'
  where q.tsq is not null
    and (setweight(to_tsvector('english', d.title), 'A') || setweight(to_tsvector('english', v.body), 'B')) @@ q.tsq
  order by rank desc, d.title, d.id
  limit least(greatest(coalesce(p_limit, 5), 1), 10);
$$;

revoke all on function public.ai_save_settings(uuid, text, text, integer) from public, anon;
revoke all on function public.ai_begin_request(uuid, text, uuid, text, text) from public, anon;
revoke all on function public.ai_finish_request(uuid, uuid, text, text, integer, integer, jsonb, integer) from public, anon;
revoke all on function public.ai_usage(uuid) from public, anon;
revoke all on function public.assistant_search_sops(uuid, text, integer) from public, anon;
grant execute on function public.ai_save_settings(uuid, text, text, integer) to authenticated;
grant execute on function public.ai_begin_request(uuid, text, uuid, text, text) to authenticated;
grant execute on function public.ai_finish_request(uuid, uuid, text, text, integer, integer, jsonb, integer) to authenticated;
grant execute on function public.ai_usage(uuid) to authenticated;
grant execute on function public.assistant_search_sops(uuid, text, integer) to authenticated;

-- Questions are kept for 90 days, then deleted.
create or replace function private.purge_ai_requests()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.ai_requests where created_at < now() - interval '90 days';
$$;
revoke all on function private.purge_ai_requests() from public;
select cron.schedule('purge-ai-requests', '43 3 * * *', 'select private.purge_ai_requests()');
