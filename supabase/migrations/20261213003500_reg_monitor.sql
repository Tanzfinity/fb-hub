-- Taventra Hub · Regulatory Intelligence R2 (1/3): the monitor's queue, deduplication, versions and
-- source health (spec §7; plan Task 12). The pattern is pms-sync's: pg_cron → a queued job row →
-- pg_net posts the job id to the reg-monitor Edge Function → it claims the job and writes back only
-- through these service-role functions.
--
--  * Kill switch: private.app_settings reg_monitor_enabled = 'on' (absent = off). Scheduled checks
--    queue nothing while it is off.
--  * private.reg_monitor_jobs: one row per check, either a source (feed, search, page) or a Library
--    document. Claimed once, within 10 minutes; writes are refused after it is finished.
--  * Deduplication: canonical URL first, then the source's own id (GOV.UK content id, legislation
--    URI) kept in reg_items.external_id. Every listing is a sighting.
--  * A new version only when the text's hash or the source's updated date changed; first version
--    'new', later 'amended' unless the source says otherwise; withdrawn content keeps its versions.
--  * Health: 'working' only after a check that recorded a dated entry or a new version. Failures
--    back off 1 h, 4 h, then 'failing' with 12 h at the third, then daily (spec §7); HTTP
--    401/403/451 or a robots refusal → 'blocked', never queued again until an admin changes it.
--  * Runs (feed checks) are kept 90 days, jobs 30 days.

alter table public.reg_items
  add column external_id text check (length(external_id) <= 300),
  add column doc_checked_at timestamptz;
create unique index reg_items_external_id_idx on public.reg_items (external_id) where external_id is not null;
comment on column public.reg_items.external_id is 'The source''s own id (GOV.UK content id or legislation URI): the second deduplication key.';
comment on column public.reg_items.doc_checked_at is 'When the monitor last fetched this Library document.';

create table private.reg_monitor_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('source_check', 'document_fetch')),
  source_id uuid references public.reg_sources (id) on delete cascade,
  item_id uuid references public.reg_items (id) on delete cascade,
  run_id uuid references public.reg_monitor_runs (id) on delete set null,
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  attempts integer not null default 0,
  manual boolean not null default false,
  dated_entries integer not null default 0,
  outcome text check (length(outcome) <= 40),
  detail jsonb not null default '{}',
  check ((kind = 'source_check' and source_id is not null and item_id is null)
         or (kind = 'document_fetch' and item_id is not null and source_id is null))
);
comment on table private.reg_monitor_jobs is 'Regulatory monitor jobs: one check of a source or a Library document. Service role only. Kept 30 days.';
create index reg_monitor_jobs_source_idx on private.reg_monitor_jobs (source_id, queued_at desc);
create index reg_monitor_jobs_item_idx on private.reg_monitor_jobs (item_id, queued_at desc);
create index reg_monitor_jobs_run_idx on private.reg_monitor_jobs (run_id);
create index reg_monitor_jobs_queued_idx on private.reg_monitor_jobs (queued_at);
alter table private.reg_monitor_jobs enable row level security;
revoke all on private.reg_monitor_jobs from public, anon, authenticated;

-- How often a Library document is fetched again when no feed has reported a change.
create or replace function private.reg_document_interval()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '7 days' $$;
revoke all on function private.reg_document_interval() from public, anon, authenticated;

-- Queue due checks (cron every 30 minutes) ---------------------------------------------------
create or replace function private.reg_queue_checks()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url');
  v_n integer := 0;
  r record;
  v_job uuid;
begin
  if coalesce((select s.value from private.app_settings s where s.key = 'reg_monitor_enabled'), 'off') <> 'on' then
    return 0;
  end if;
  -- At most one job per host per run, so no site gets parallel requests (legislation.gov.uk asks
  -- for five seconds between requests); the rest wait for the next run
  for r in
    select q.kind, q.source_id, q.item_id from
    (select distinct on (d.host) d.kind, d.source_id, d.item_id, d.due
     from (
     select 'source_check'::text as kind, s.id as source_id, null::uuid as item_id, coalesce(s.next_check_at, '-infinity') as due,
            substring(s.feed_url from '^https://([^/?#]+)') as host
     from public.reg_sources s
     where s.enabled and s.status not in ('blocked', 'disabled')
       and (s.next_check_at is null or s.next_check_at <= now())
       and not exists (select 1 from private.reg_monitor_jobs j
                       where j.source_id = s.id and j.finished_at is null and j.queued_at > now() - interval '30 minutes')
     union all
     select 'document_fetch', null, i.id, coalesce(i.doc_checked_at, '-infinity'),
            substring(i.canonical_url from '^https://([^/?#]+)')
     from public.reg_items i
     where i.in_library and i.status not in ('withdrawn', 'superseded')
       and (i.doc_checked_at is null or i.doc_checked_at <= now() - private.reg_document_interval())
       and not exists (select 1 from private.reg_monitor_jobs j
                       where j.item_id = i.id and j.finished_at is null and j.queued_at > now() - interval '30 minutes')
     ) d
     order by d.host, d.due, d.kind, d.source_id, d.item_id) q
    order by q.due, q.kind, q.source_id, q.item_id
    limit 10
  loop
    insert into private.reg_monitor_jobs (kind, source_id, item_id)
    values (r.kind, r.source_id, r.item_id)
    returning id into v_job;
    if v_url is not null then
      perform net.http_post(
        url := v_url || '/reg-monitor',
        body := jsonb_build_object('job_id', v_job),
        headers := '{"Content-Type": "application/json"}'::jsonb,
        timeout_milliseconds := 5000
      );
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function private.reg_queue_checks() from public, anon, authenticated;

-- An open, claimed job (or an error) ---------------------------------------------------------
create or replace function private.reg_open_job(p_job uuid)
returns private.reg_monitor_jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.reg_monitor_jobs;
begin
  select * into v from private.reg_monitor_jobs j
  where j.id = p_job and j.claimed_at is not null and j.finished_at is null
    and j.claimed_at > now() - interval '15 minutes'
  for update;
  if v.id is null then
    raise exception 'This monitor job is not open.' using errcode = 'P0001';
  end if;
  return v;
end;
$$;
revoke all on function private.reg_open_job(uuid) from public, anon, authenticated;

-- Hosts the monitor may fetch: enabled sources and Library documents.
create or replace function private.reg_allow_hosts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(distinct h order by h), '[]'::jsonb)
  from (
    select lower(substring(u from '^https://([^/:?#]+)')) as h
    from (select s.feed_url as u from public.reg_sources s where s.enabled
          union all select s.homepage_url from public.reg_sources s where s.enabled
          union all select i.canonical_url from public.reg_items i where i.in_library) x
  ) y
  where h is not null;
$$;
revoke all on function private.reg_allow_hosts() from public, anon, authenticated;

-- Claim a job (service role only) ------------------------------------------------------------
create or replace function public.reg_claim_job(p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.reg_monitor_jobs;
  v_run uuid;
  s public.reg_sources;
  i public.reg_items;
  v_hash text;
  v_updated timestamptz;
begin
  update private.reg_monitor_jobs j
  set claimed_at = now(), attempts = j.attempts + 1
  where j.id = p_job and j.claimed_at is null and j.finished_at is null
    and j.queued_at > now() - interval '10 minutes'
  returning * into v;
  if v.id is null then
    return null;
  end if;
  if v.kind = 'source_check' then
    -- scheduled checks only for switched-on, unblocked sources; a manual "Test now" for any
    select * into s from public.reg_sources
    where id = v.source_id and ((enabled and status not in ('blocked', 'disabled')) or v.manual);
    if s.id is null then
      update private.reg_monitor_jobs set finished_at = now(), outcome = 'skipped' where id = v.id;
      return null;
    end if;
    insert into public.reg_monitor_runs (source_id, outcome) values (s.id, 'running') returning id into v_run;
    update private.reg_monitor_jobs set run_id = v_run where id = v.id;
    return jsonb_build_object(
      'kind', 'source_check', 'job_id', v.id,
      'source', jsonb_build_object('id', s.id, 'key', s.key, 'authority', s.authority, 'method', s.method,
                                   'feed_url', s.feed_url, 'homepage_url', s.homepage_url,
                                   'jurisdictions', to_jsonb(s.jurisdictions), 'categories', to_jsonb(s.categories)),
      -- a source being tested before it is switched on may fetch its own host
      'allow_hosts', private.reg_allow_hosts()
                     || jsonb_build_array(lower(substring(s.feed_url from '^https://([^/:?#]+)'))));
  end if;
  select * into i from public.reg_items where id = v.item_id;
  select ver.content_hash, ver.source_updated_at into v_hash, v_updated
  from public.reg_item_versions ver where ver.id = i.current_version_id;
  return jsonb_build_object(
    'kind', 'document_fetch', 'job_id', v.id,
    'item', jsonb_build_object('id', i.id, 'canonical_url', i.canonical_url, 'legislation_uri', i.legislation_uri,
                               'authority', i.authority, 'title', i.title, 'doc_type', i.doc_type,
                               'jurisdictions', to_jsonb(i.jurisdictions), 'categories', to_jsonb(i.categories),
                               'content_hash', v_hash, 'source_updated_at', v_updated),
    'allow_hosts', private.reg_allow_hosts());
end;
$$;
revoke all on function public.reg_claim_job(uuid) from public, anon, authenticated;
grant execute on function public.reg_claim_job(uuid) to service_role;

-- Record what a source listed (service role only) --------------------------------------------
-- p_entries: [{url (canonical, https), title, published_at, updated_at, summary, external_id}], at most
-- 200. Returns {items: [{url, item_id, is_new, needs_fetch}], new_items}.
create or replace function public.reg_record_entries(p_job uuid, p_entries jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.reg_monitor_jobs;
  s public.reg_sources;
  e record;
  v_item uuid;
  v_new boolean;
  v_fetch boolean;
  v_current timestamptz;
  v_has_version boolean;
  v_out jsonb := '[]'::jsonb;
  v_new_n integer := 0;
  v_dated integer := 0;
  v_latest timestamptz;
begin
  v := private.reg_open_job(p_job);
  if v.kind <> 'source_check' then
    raise exception 'Entries belong to a source check.' using errcode = '22023';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) > 200
     or exists (select 1 from jsonb_array_elements(p_entries) x where jsonb_typeof(x) <> 'object') then
    raise exception 'Entries must be a list of at most 200.' using errcode = '22023';
  end if;
  select * into s from public.reg_sources where id = v.source_id;
  for e in
    select x.url, left(coalesce(nullif(btrim(x.title), ''), x.url), 500) as title,
           x.published_at, x.updated_at, left(x.external_id, 300) as external_id
    from jsonb_to_recordset(p_entries) as x(url text, title text, published_at timestamptz, updated_at timestamptz,
                                            summary text, external_id text)
  loop
    if e.url is null or e.url !~ '^https://[a-z0-9.-]+(/|$)' or length(e.url) > 2000 then
      raise exception 'Every entry needs an https address.' using errcode = '22023';
    end if;
    v_new := false;
    select id into v_item from public.reg_items where canonical_url = e.url;
    if v_item is null and e.external_id is not null then
      select id into v_item from public.reg_items where external_id = e.external_id;
    end if;
    if v_item is null then
      insert into public.reg_items (canonical_url, title, authority, jurisdictions, categories, published_at, external_id,
                                    legislation_uri)
      values (e.url, e.title, s.authority, s.jurisdictions, s.categories, coalesce(e.published_at, e.updated_at),
              e.external_id,
              case when e.url ~ '^https://www\.legislation\.gov\.uk/' then e.url end)
      returning id into v_item;
      insert into public.reg_events (item_id, source_id, kind, detail)
      values (v_item, s.id, 'detected', jsonb_build_object('url', e.url));
      v_new := true;
      v_new_n := v_new_n + 1;
    end if;
    insert into public.reg_sightings (item_id, source_id, entry_url)
    values (v_item, s.id, e.url)
    on conflict (item_id, source_id, entry_url) do update set seen_at = now();
    if e.published_at is not null or e.updated_at is not null then
      v_dated := v_dated + 1;
      v_latest := greatest(v_latest, e.published_at, e.updated_at);
    end if;
    select ver.source_updated_at, true into v_current, v_has_version
    from public.reg_items i join public.reg_item_versions ver on ver.id = i.current_version_id
    where i.id = v_item;
    v_fetch := v_new or not coalesce(v_has_version, false)
               or (e.updated_at is not null and (v_current is null or e.updated_at > v_current));
    v_out := v_out || jsonb_build_object('url', e.url, 'item_id', v_item, 'is_new', v_new, 'needs_fetch', v_fetch);
    v_current := null;
    v_has_version := null;
  end loop;
  update private.reg_monitor_jobs set dated_entries = dated_entries + v_dated where id = v.id;
  update public.reg_monitor_runs
  set entries_read = entries_read + jsonb_array_length(p_entries), new_items = new_items + v_new_n
  where id = v.run_id;
  if v_latest is not null then
    update public.reg_sources set last_item_at = greatest(last_item_at, v_latest) where id = s.id;
  end if;
  return jsonb_build_object('items', v_out, 'new_items', v_new_n);
end;
$$;
revoke all on function public.reg_record_entries(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reg_record_entries(uuid, jsonb) to service_role;

-- Record a retrieved version (service role only) ---------------------------------------------
-- p_version: {content_hash, source_updated_at, change_kind?, changes?, withdrawn?, changes_not_applied?,
--             analysis?: {doc_type, categories, areas, department_kinds, nations}}
-- p_sections: [{anchor, heading, text}] (plain text), at most 2000.
-- Returns the current version (unchanged when neither hash nor updated date moved on).
create or replace function public.reg_record_version(p_job uuid, p_item uuid, p_version jsonb, p_sections jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.reg_monitor_jobs;
  i public.reg_items;
  prev public.reg_item_versions;
  v_hash text := left(p_version ->> 'content_hash', 128);
  v_updated timestamptz := (p_version ->> 'source_updated_at')::timestamptz;
  v_withdrawn boolean := coalesce((p_version ->> 'withdrawn')::boolean, false);
  v_kind text := p_version ->> 'change_kind';
  v_analysis jsonb := p_version -> 'analysis';
  v_ver uuid;
  v_no integer;
  v_secs jsonb;
  v_changes jsonb;
begin
  v := private.reg_open_job(p_job);
  if v_hash is null or v_hash = '' then
    raise exception 'A version needs its content hash.' using errcode = '22023';
  end if;
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) > 2000
     or exists (select 1 from jsonb_array_elements(p_sections) x
                where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'text', '') = '') then
    raise exception 'Sections must be a list of at most 2000, each with text.' using errcode = '22023';
  end if;
  if v_kind is not null and v_kind not in ('new', 'amended', 'replaced', 'withdrawn') then
    raise exception 'Unknown change kind.' using errcode = '22023';
  end if;
  -- a document job may only write its own item; a source job only items its source has listed
  if (v.kind = 'document_fetch' and v.item_id <> p_item)
     or (v.kind = 'source_check' and not exists (select 1 from public.reg_sightings g
                                                 where g.item_id = p_item and g.source_id = v.source_id)) then
    raise exception 'This job cannot write that item.' using errcode = '42501';
  end if;
  select * into i from public.reg_items where id = p_item for update;
  select * into prev from public.reg_item_versions where id = i.current_version_id;
  if prev.id is not null and prev.content_hash = v_hash and not v_withdrawn
     and (v_updated is null or (prev.source_updated_at is not null and v_updated <= prev.source_updated_at)) then
    return prev.id;
  end if;

  v_kind := case when v_withdrawn then 'withdrawn' when prev.id is null then 'new' else coalesce(v_kind, 'amended') end;
  select coalesce(max(version_no), 0) + 1 into v_no from public.reg_item_versions where item_id = p_item;

  -- The sections as they will be stored: anchors lower case, safe characters and unique within the
  -- version; bodies within the column's 100,000 bytes (25,000 characters always fit).
  select coalesce(jsonb_agg(jsonb_build_object('ord', s.ord, 'anchor', s.anchor, 'heading', s.heading, 'body', s.body)
                            order by s.ord), '[]'::jsonb)
  into v_secs
  from (
    select (x.ord - 1)::integer as ord,
           case when count(*) over (partition by a.anchor) > 1 then left(a.anchor, 110) || '-' || x.ord else a.anchor end as anchor,
           left(nullif(btrim(x.heading), ''), 500) as heading,
           case when octet_length(x.body) <= 100000 then x.body else left(x.body, 25000) end as body
    from jsonb_array_elements(p_sections) with ordinality as e(val, ord)
    cross join lateral (select e.val ->> 'heading' as heading, e.val ->> 'text' as body, e.ord) x
    cross join lateral (
      select coalesce(nullif(regexp_replace(regexp_replace(lower(coalesce(e.val ->> 'anchor', '')), '[^a-z0-9._-]+', '-', 'g'),
                                            '^[^a-z0-9]+', ''), ''), 's' || e.ord) as anchor0
    ) a0
    cross join lateral (select left(a0.anchor0, 120) as anchor) a
  ) s;

  -- Comparison with the previous version (spec §8): anchors added, removed, and changed in heading
  -- or text. Versions are immutable, so it is worked out before the row is written.
  v_changes := case when jsonb_typeof(p_version -> 'changes') = 'object' then p_version -> 'changes' end;
  if prev.id is not null then
    with n as (select * from jsonb_to_recordset(v_secs) as t(ord integer, anchor text, heading text, body text)),
         o as (select ord, anchor, heading, body from public.reg_version_sections where version_id = prev.id)
    select coalesce(v_changes, '{}'::jsonb) || jsonb_build_object(
             'added', coalesce((select jsonb_agg(n.anchor order by n.ord) from n
                                where not exists (select 1 from o where o.anchor = n.anchor)), '[]'::jsonb),
             'removed', coalesce((select jsonb_agg(o.anchor order by o.ord) from o
                                  where not exists (select 1 from n where n.anchor = o.anchor)), '[]'::jsonb),
             'changed', coalesce((select jsonb_agg(n.anchor order by n.ord) from n join o on o.anchor = n.anchor
                                  where md5(n.body) <> md5(o.body) or n.heading is distinct from o.heading), '[]'::jsonb))
    into v_changes;
  end if;

  insert into public.reg_item_versions (item_id, version_no, content_hash, source_updated_at, change_kind, changes)
  values (p_item, v_no, v_hash, v_updated, v_kind, v_changes)
  returning id into v_ver;

  insert into public.reg_version_sections (version_id, ord, anchor, heading, body)
  select v_ver, t.ord, t.anchor, t.heading, t.body
  from jsonb_to_recordset(v_secs) as t(ord integer, anchor text, heading text, body text);

  if v_analysis is not null and jsonb_typeof(v_analysis) = 'object' then
    insert into public.reg_analyses (version_id, method, fields) values (v_ver, 'rules', v_analysis);
  end if;

  update public.reg_items set
    current_version_id = v_ver,
    status = case when v_withdrawn then 'withdrawn'
                  when status in ('verified', 'superseded') then status
                  when v_analysis is not null then 'awaiting_verification'
                  else 'retrieved' end,
    withdrawn_at = case when v_withdrawn then now() else withdrawn_at end,
    changes_not_applied = coalesce((p_version ->> 'changes_not_applied')::boolean, false),
    -- automatic classification only fills what nobody has verified
    doc_type = case when status <> 'verified' and v_analysis ? 'doc_type'
                         and v_analysis ->> 'doc_type' in ('legislation', 'guidance', 'standard', 'announcement')
                    then v_analysis ->> 'doc_type' else doc_type end,
    categories = case when status <> 'verified' and jsonb_typeof(v_analysis -> 'categories') = 'array'
                      then array(select c from jsonb_array_elements_text(v_analysis -> 'categories') c
                                 where c in ('food_safety', 'health_safety', 'fire_safety', 'employment', 'licensing',
                                             'environment', 'data_protection', 'accessibility', 'consumer',
                                             'industry_guidance', 'other'))
                      else categories end,
    area_keys = case when status <> 'verified' and jsonb_typeof(v_analysis -> 'areas') = 'array'
                     then array(select c from jsonb_array_elements_text(v_analysis -> 'areas') c where c ~ '^[a-z_]{1,40}$')
                     else area_keys end,
    department_kinds = case when status <> 'verified' and jsonb_typeof(v_analysis -> 'department_kinds') = 'array'
                            then array(select c from jsonb_array_elements_text(v_analysis -> 'department_kinds') c
                                       where c ~ '^[a-z_]{1,40}$')
                            else department_kinds end,
    jurisdictions = case when status <> 'verified' and jsonb_typeof(v_analysis -> 'nations') = 'array'
                         then array(select c from jsonb_array_elements_text(v_analysis -> 'nations') c
                                    where c in ('england', 'wales', 'scotland', 'northern_ireland'))
                         else jurisdictions end,
    doc_checked_at = case when v.kind = 'document_fetch' then now() else doc_checked_at end,
    updated_at = now()
  where id = p_item;

  insert into public.reg_events (item_id, version_id, source_id, kind, detail)
  values (p_item, v_ver, v.source_id, case when v_withdrawn then 'withdrawn' else 'version_added' end,
          jsonb_build_object('version_no', v_no, 'change_kind', v_kind));
  update public.reg_monitor_runs set new_versions = new_versions + 1 where id = v.run_id;
  return v_ver;
end;
$$;
revoke all on function public.reg_record_version(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.reg_record_version(uuid, uuid, jsonb, jsonb) to service_role;

-- Finish a job and update the source's health (service role only) ----------------------------
-- p_outcome: ok | http_401 | http_403 | http_451 | robots | timeout | http_error | parse_error |
-- too_large | blocked_host | redirect_off_host | error. p_detail: {error?} (shown to platform admins).
create or replace function public.reg_finish_job(p_job uuid, p_outcome text, p_detail jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v private.reg_monitor_jobs;
  s public.reg_sources;
  v_error text := left(nullif(btrim(coalesce(p_detail ->> 'error', '')), ''), 2000);
  v_blocked boolean := p_outcome in ('http_401', 'http_403', 'http_451', 'robots');
  v_versions integer := 0;
  v_fail integer;
begin
  if p_outcome is null or p_outcome !~ '^[a-z0-9_]{1,40}$' then
    raise exception 'Unknown outcome.' using errcode = '22023';
  end if;
  v := private.reg_open_job(p_job);
  update private.reg_monitor_jobs
  set finished_at = now(), outcome = p_outcome,
      detail = case when jsonb_typeof(p_detail) = 'object' then p_detail else '{}'::jsonb end
  where id = v.id;

  if v.kind = 'document_fetch' then
    update public.reg_items set doc_checked_at = now() where id = v.item_id;
    return;
  end if;

  select coalesce(r.new_versions, 0) into v_versions from public.reg_monitor_runs r where r.id = v.run_id;
  update public.reg_monitor_runs
  set finished_at = now(),
      outcome = case when p_outcome = 'ok' then 'ok' when v_blocked then 'blocked' else 'failed' end,
      error = case when p_outcome = 'ok' then null else coalesce(v_error, p_outcome) end
  where id = v.run_id;

  select * into s from public.reg_sources where id = v.source_id for update;
  if not s.enabled then
    -- a test of a switched-off source: record the result, leave its status and schedule alone
    update public.reg_sources set
      last_success_at = case when p_outcome = 'ok' and (v.dated_entries > 0 or v_versions > 0) then now() else last_success_at end,
      last_error = case when p_outcome = 'ok' then (case when v.dated_entries > 0 or v_versions > 0 then null
                                                         else 'The check found no dated entries.' end)
                        else coalesce(v_error, p_outcome) end,
      updated_at = now()
    where id = s.id;
  elsif p_outcome = 'ok' then
    update public.reg_sources set
      status = case when v.dated_entries > 0 or v_versions > 0 then 'working'
                    when status = 'failing' then 'not_checked' else status end,
      last_success_at = case when v.dated_entries > 0 or v_versions > 0 then now() else last_success_at end,
      last_error = case when v.dated_entries > 0 or v_versions > 0 then null
                        else 'The check found no dated entries.' end,
      consecutive_failures = 0,
      next_check_at = now() + case when method = 'page_watch' then greatest(check_interval, interval '12 hours')
                                   else check_interval end,
      updated_at = now()
    where id = s.id;
  elsif v_blocked then
    update public.reg_sources set status = 'blocked', next_check_at = null,
      last_error = coalesce(v_error, p_outcome), updated_at = now()
    where id = s.id;
  else
    v_fail := s.consecutive_failures + 1;
    update public.reg_sources set
      consecutive_failures = v_fail,
      status = case when v_fail >= 3 then 'failing' else status end,
      next_check_at = now() + case v_fail when 1 then interval '1 hour' when 2 then interval '4 hours'
                                          when 3 then interval '12 hours' else interval '24 hours' end,
      last_error = coalesce(v_error, p_outcome),
      updated_at = now()
    where id = s.id;
  end if;
end;
$$;
revoke all on function public.reg_finish_job(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.reg_finish_job(uuid, text, jsonb) to service_role;

-- Purge (nightly) ------------------------------------------------------------------------------
create or replace function private.reg_monitor_purge()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.reg_monitor_jobs where queued_at < now() - interval '30 days';
  delete from public.reg_monitor_runs where started_at < now() - interval '90 days';
end;
$$;
revoke all on function private.reg_monitor_purge() from public, anon, authenticated;

select cron.unschedule(j.jobid) from cron.job j where j.jobname in ('reg-monitor', 'reg-monitor-purge');
select cron.schedule('reg-monitor', '*/30 * * * *', 'select private.reg_queue_checks()');
select cron.schedule('reg-monitor-purge', '23 3 * * *', 'select private.reg_monitor_purge()');
