-- Taventra Hub · Events proposals and contracts 2/4: drafts, the sums, and issued versions.
-- Plan: docs/superpowers/plans/2026-12-25-events-contracts.md. Tests: supabase/tests/events_contracts_test.sql (C3–C6, C12–C18).
--  * public.ev_document_drafts: one working copy per booking and kind.
--  * public.ev_documents: issued versions. The content is frozen; a change is a new version.
--  * private.ev_document_links: the hash of each organiser's link. The link itself is kept nowhere.
--  * private.ev_document_build: the one place where a document's money and VAT are worked out.
-- Lock order everywhere: the booking first, then its documents.

create table public.ev_document_drafts (
  event_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('proposal', 'contract')),
  content jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_id, kind),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_document_drafts_event_idx on public.ev_document_drafts (event_id, organisation_id);
create index ev_document_drafts_org_idx on public.ev_document_drafts (organisation_id);
create index ev_document_drafts_updated_by_idx on public.ev_document_drafts (updated_by);
create trigger ev_document_drafts_audit after insert or update or delete on public.ev_document_drafts
  for each row execute function private.audit_row_change('organisation_id', 'content');

create table public.ev_documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  event_id uuid not null,
  kind text not null check (kind in ('proposal', 'contract')),
  version integer not null check (version >= 1),
  content jsonb not null,
  -- SHA-256 of the content exactly as stored: what an acceptance stands for
  fingerprint text not null,
  valid_until date not null,
  -- the booking as it was: if any of these change, the document can no longer be accepted
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location_id uuid not null,
  space_id uuid,
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz not null default now(),
  withdrawn_by uuid references public.profiles (id) on delete set null,
  withdrawn_at timestamptz,
  accepted_at timestamptz,
  accepted_on date,
  accepted_name text check (char_length(accepted_name) between 2 and 120),
  accepted_how text check (accepted_how in ('online', 'paper')),
  -- who recorded a signature on paper
  accepted_by uuid references public.profiles (id) on delete set null,
  sheet_copied_at timestamptz,
  sheet_copied_by uuid references public.profiles (id) on delete set null,
  unique (event_id, kind, version),
  check (num_nulls(accepted_at, accepted_on, accepted_name, accepted_how) in (0, 4)),
  check (accepted_at is null or withdrawn_at is null),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_documents_event_idx on public.ev_documents (event_id, organisation_id);
create index ev_documents_org_idx on public.ev_documents (organisation_id);
create index ev_documents_issued_by_idx on public.ev_documents (issued_by);
create index ev_documents_withdrawn_by_idx on public.ev_documents (withdrawn_by);
create index ev_documents_accepted_by_idx on public.ev_documents (accepted_by);
create index ev_documents_sheet_copied_by_idx on public.ev_documents (sheet_copied_by);
create trigger ev_documents_fixed before update on public.ev_documents
  for each row execute function private.ev_keep_as_written('withdrawn_by', 'withdrawn_at', 'accepted_at', 'accepted_on',
    'accepted_name', 'accepted_how', 'accepted_by', 'sheet_copied_at', 'sheet_copied_by');
create trigger ev_documents_audit after insert or update or delete on public.ev_documents
  for each row execute function private.audit_row_change('organisation_id', 'content', 'accepted_name');

create table private.ev_document_links (
  document_id uuid primary key references public.ev_documents (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);
alter table private.ev_document_links enable row level security;
revoke all on private.ev_document_links from public, anon, authenticated;

alter table public.ev_document_drafts enable row level security;
alter table public.ev_documents enable row level security;
revoke all on public.ev_document_drafts, public.ev_documents from anon, authenticated;
grant select on public.ev_document_drafts, public.ev_documents to authenticated;
create policy "Events managers can view draft documents"
  on public.ev_document_drafts for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and event_id in (select e.id from public.ev_events e
                     where (e.organisation_id, e.location_id) in
                           (select k.organisation_id, k.location_id
                            from private.rls_department_kind_or_absent_locations('events') k))
  );
create policy "Events managers can view issued documents"
  on public.ev_documents for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and event_id in (select e.id from public.ev_events e
                     where (e.organisation_id, e.location_id) in
                           (select k.organisation_id, k.location_id
                            from private.rls_department_kind_or_absent_locations('events') k))
  );

-- What a draft may hold, and nothing else. Being complete is checked when it is sent, not here.
create function private.ev_document_clean(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  x jsonb;
  v_lines jsonb := '[]';
  v_payments jsonb := '[]';
  v_guests integer := private.ev_json_int(p -> 'guests', 'The number of guests', 1, 10000);
  v_minimum integer := private.ev_json_int(p -> 'minimum', 'The minimum number', 1, 10000);
begin
  if jsonb_typeof(p) is distinct from 'object' or v_guests is null then
    raise exception 'Give the number of guests.' using errcode = '22023';
  end if;
  if v_minimum > v_guests then
    raise exception 'The minimum number cannot be more than the number of guests.' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p -> 'lines', '[]')) <> 'array' or jsonb_array_length(coalesce(p -> 'lines', '[]')) > 60 then
    raise exception 'A document can have up to 60 lines.' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p -> 'payments', '[]')) <> 'array' or jsonb_array_length(coalesce(p -> 'payments', '[]')) > 6 then
    raise exception 'A document can have up to 6 payments after the deposit.' using errcode = '22023';
  end if;
  for x in select v from jsonb_array_elements(coalesce(p -> 'lines', '[]')) with ordinality a(v, ord) order by ord loop
    if jsonb_typeof(x) <> 'object' or jsonb_typeof(x -> 'per_person') is distinct from 'boolean'
       or coalesce(x ->> 'section', '') not in ('timings', 'food', 'drinks', 'room', 'equipment', 'staffing', 'other')
       or private.ev_json_text(x -> 'name', 'The name of a line', 120) is null
       or private.ev_json_int(x -> 'price_pence', 'A price', -10000000, 10000000) is null
       or (not (x ->> 'per_person')::boolean and private.ev_json_int(x -> 'quantity', 'A quantity', 1, 10000) is null) then
      raise exception 'Every line needs a name, a price and a quantity.' using errcode = '22023';
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'name', private.ev_json_text(x -> 'name', 'The name of a line', 120),
      'note', private.ev_json_text(x -> 'note', 'The note on a line', 300),
      'section', x ->> 'section', 'per_person', x -> 'per_person',
      'quantity', case when not (x ->> 'per_person')::boolean then private.ev_json_int(x -> 'quantity', 'A quantity', 1, 10000) end,
      'price_pence', private.ev_json_int(x -> 'price_pence', 'A price', -10000000, 10000000),
      'vat_bp', private.ev_json_int(x -> 'vat_bp', 'A VAT rate', 0, 10000)));
  end loop;
  for x in select v from jsonb_array_elements(coalesce(p -> 'payments', '[]')) with ordinality a(v, ord) order by ord loop
    if private.ev_json_date(x -> 'due_on', 'A payment date') is null
       or private.ev_json_int(x -> 'amount_pence', 'A payment', 1, 100000000) is null then
      raise exception 'Every payment needs a date and an amount.' using errcode = '22023';
    end if;
    v_payments := v_payments || jsonb_build_array(jsonb_build_object('due_on', private.ev_json_date(x -> 'due_on', 'A payment date'),
      'amount_pence', private.ev_json_int(x -> 'amount_pence', 'A payment', 1, 100000000)));
  end loop;
  return jsonb_build_object(
    'client_name', private.ev_json_text(p -> 'client_name', 'The client''s name', 120),
    'client_company', private.ev_json_text(p -> 'client_company', 'The company', 120),
    'client_address', private.ev_json_text(p -> 'client_address', 'The client''s address', 400, true),
    'guests', v_guests, 'minimum', v_minimum,
    'valid_until', private.ev_json_date(p -> 'valid_until', 'Valid until'),
    'notes', private.ev_json_text(p -> 'notes', 'The notes', 3000, true),
    'deposit_pence', nullif(private.ev_json_int(p -> 'deposit_pence', 'The deposit', 0, 100000000), 0),
    'deposit_due_on', private.ev_json_date(p -> 'deposit_due_on', 'The deposit date'),
    'lines', v_lines, 'payments', v_payments);
end;
$$;
revoke all on function private.ev_document_clean(jsonb) from public, anon, authenticated;

-- The document as the organiser will see it, with "missing": what stops it from being sent.
-- Prices include VAT. For each rate: gross = the sum of its lines, VAT = gross x rate / (100% + rate), rounded once.
create function private.ev_document_build(e public.ev_events, p_kind text, c jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.ev_sales_settings;
  t public.ev_terms_versions;
  v_lines jsonb;
  v_rates jsonb;
  v_total bigint;
  v_vat bigint;
  v_low boolean;
  v_due bigint;
  v_missing text[] := '{}';
  v_today date := private.org_today(e.organisation_id);
begin
  select * into s from public.ev_sales_settings where location_id = e.location_id;
  if p_kind = 'contract' then
    select * into t from public.ev_terms_versions where location_id = e.location_id order by version desc limit 1;
  end if;
  with l as (
    select a.ord, a.v, case when (a.v ->> 'per_person')::boolean then (c ->> 'guests')::bigint else (a.v ->> 'quantity')::bigint end as qty,
      (a.v ->> 'price_pence')::bigint as price,
      case when coalesce(s.vat_registered, false) then (a.v ->> 'vat_bp')::integer end as bp
    from jsonb_array_elements(c -> 'lines') with ordinality a(v, ord)
  ), r as (
    select l.bp, sum(l.price * l.qty) as gross,
      case when l.bp is null then 0 else round(sum(l.price * l.qty) * l.bp::numeric / (10000 + l.bp))::bigint end as vat
    from l group by l.bp
  )
  select coalesce((select jsonb_agg(l.v || jsonb_build_object('quantity', l.qty, 'vat_bp', l.bp, 'total_pence', l.price * l.qty) order by l.ord) from l), '[]'),
    coalesce((select jsonb_agg(jsonb_build_object('vat_bp', r.bp, 'gross_pence', r.gross, 'net_pence', r.gross - r.vat, 'vat_pence', r.vat)
                               order by r.bp desc nulls last) from r), '[]'),
    coalesce((select sum(r.gross) from r), 0), coalesce((select sum(r.vat) from r), 0),
    exists (select 1 from r where r.gross < 0)
  into v_lines, v_rates, v_total, v_vat, v_low;
  v_due := coalesce((c ->> 'deposit_pence')::bigint, 0)
    + coalesce((select sum((p ->> 'amount_pence')::bigint) from jsonb_array_elements(c -> 'payments') p), 0);

  if s.location_id is null then v_missing := v_missing || 'seller'::text; end if;
  if p_kind = 'contract' and t.id is null then v_missing := v_missing || 'terms'::text; end if;
  if c ->> 'client_name' is null then v_missing := v_missing || 'client'::text; end if;
  if jsonb_array_length(v_lines) = 0 then
    v_missing := v_missing || 'lines'::text;
  elsif v_low or v_total > 100000000 then
    v_missing := v_missing || 'total'::text;
  elsif v_due > v_total then
    v_missing := v_missing || 'payments'::text;
  end if;
  if (c ->> 'deposit_due_on')::date < v_today
     or exists (select 1 from jsonb_array_elements(c -> 'payments') p where (p ->> 'due_on')::date < v_today) then
    v_missing := v_missing || 'dates'::text;
  end if;
  -- nothing can be accepted once the event is over, so it must not say that it can
  if c ->> 'valid_until' is null or (c ->> 'valid_until')::date < v_today
     or (c ->> 'valid_until')::date > (e.ends_at at time zone coalesce((select o.timezone from public.organisations o
                                        where o.id = e.organisation_id), 'Europe/London'))::date then
    v_missing := v_missing || 'valid_until'::text;
  end if;

  return jsonb_build_object(
    'kind', p_kind,
    'seller', case when s.location_id is not null then jsonb_build_object('name', s.seller_name, 'address', s.address,
      'phone', s.phone, 'email', s.email, 'privacy_url', s.privacy_url) end,
    'client', jsonb_build_object('name', c ->> 'client_name', 'company', c ->> 'client_company', 'address', c ->> 'client_address'),
    'event', jsonb_build_object('title', e.title, 'type', e.event_type, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
      'venue', (select l.name from public.locations l where l.id = e.location_id),
      'room', (select p.name from public.ev_spaces p where p.id = e.space_id)),
    'guests', c -> 'guests', 'minimum', c -> 'minimum', 'valid_until', c -> 'valid_until', 'notes', c -> 'notes',
    'lines', v_lines, 'total_pence', v_total,
    'vat', case when s.vat_registered then jsonb_build_object('show_ex_vat', s.show_ex_vat, 'net_pence', v_total - v_vat,
      'vat_pence', v_vat, 'rates', v_rates) end,
    'deposit_pence', c -> 'deposit_pence', 'deposit_due_on', c -> 'deposit_due_on', 'payments', c -> 'payments',
    'balance_pence', v_total - v_due,
    'terms', case when t.id is not null then jsonb_build_object('version', t.version, 'sections', t.sections) end,
    'missing', to_jsonb(v_missing));
end;
$$;
revoke all on function private.ev_document_build(public.ev_events, text, jsonb) from public, anon, authenticated;

-- What a manager has read, as a code: sending is refused when the details, terms, booking or draft differ by then.
create function private.ev_document_check(p_built jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(p_built::text, 'sha256'), 'hex');
$$;
revoke all on function private.ev_document_check(jsonb) from public, anon, authenticated;

-- The booking, locked, after checking that the caller runs events at its property.
create function private.ev_event_for_documents(p_org uuid, p_event uuid)
returns public.ev_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  perform private.ev_require_manage(p_org, e.location_id);
  select * into e from public.ev_events where id = p_event and organisation_id = p_org for update;
  -- it may have moved to another property between the check and the lock
  perform private.ev_require_manage(p_org, e.location_id);
  return e;
end;
$$;
revoke all on function private.ev_event_for_documents(uuid, uuid) from public, anon, authenticated;

create function private.ev_document_kind(p_kind text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in ('proposal', 'contract') then
    raise exception 'Choose a proposal or a contract.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.ev_document_kind(text) from public, anon, authenticated;

-- p_seen: when the draft on the page was saved, or null for a new one. A colleague's later work is never overwritten.
create function public.ev_save_draft(p_org uuid, p_event uuid, p_kind text, p_content jsonb, p_seen timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events := private.ev_event_for_documents(p_org, p_event);
begin
  perform private.ev_document_kind(p_kind);
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_document_drafts d where d.event_id = e.id and d.kind = p_kind
             and d.updated_at is distinct from p_seen and d.updated_by is distinct from (select auth.uid())) then
    raise exception 'A colleague changed this since you opened the page. Copy what you need, then open the page again.' using errcode = 'P0001';
  end if;
  insert into public.ev_document_drafts as d (event_id, organisation_id, kind, content, updated_by)
  values (e.id, p_org, p_kind, private.ev_document_clean(p_content), (select auth.uid()))
  on conflict (event_id, kind) do update
    set content = excluded.content, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke all on function public.ev_save_draft(uuid, uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.ev_save_draft(uuid, uuid, text, jsonb, timestamptz) to authenticated;

-- The draft as it would be sent, with the code to send it by (check), or null when nothing is saved yet.
create function public.ev_preview_document(p_org uuid, p_event uuid, p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  perform private.ev_require_manage(p_org, e.location_id);
  return (select b.v || jsonb_build_object('check', private.ev_document_check(b.v))
          from public.ev_document_drafts d cross join lateral (select private.ev_document_build(e, p_kind, d.content) as v) b
          where d.event_id = e.id and d.kind = p_kind);
end;
$$;
revoke all on function public.ev_preview_document(uuid, uuid, text) from public, anon;
grant execute on function public.ev_preview_document(uuid, uuid, text) to authenticated;

create function private.ev_document_set_link(p_document uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
begin
  insert into private.ev_document_links as l (document_id, token_hash)
  values (p_document, encode(extensions.digest(v_token, 'sha256'), 'hex'))
  on conflict (document_id) do update set token_hash = excluded.token_hash, created_at = now();
  return v_token;
end;
$$;
revoke all on function private.ev_document_set_link(uuid) from public, anon, authenticated;

-- What stands between a document and its acceptance: open, accepted, withdrawn, replaced, changed, past or expired.
create function private.ev_document_state(d public.ev_documents, e public.ev_events)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when d.accepted_at is not null then 'accepted'
    when d.withdrawn_at is not null then 'withdrawn'
    when exists (select 1 from public.ev_documents n where n.event_id = d.event_id and n.kind = d.kind and n.version > d.version) then 'replaced'
    when e.status = 'cancelled'
      or (e.starts_at, e.ends_at, e.location_id, e.space_id) is distinct from (d.starts_at, d.ends_at, d.location_id, d.space_id) then 'changed'
    when e.status = 'completed' or e.ends_at < now() then 'past'
    when d.valid_until < private.org_today(d.organisation_id) then 'expired'
    else 'open' end;
$$;
revoke all on function private.ev_document_state(public.ev_documents, public.ev_events) from public, anon, authenticated;

-- For the manager's screens: the state of every document of a booking.
create function public.ev_document_states(p_org uuid, p_event uuid)
returns table (document_id uuid, state text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  perform private.ev_require_manage(p_org, e.location_id);
  return query select d.id, private.ev_document_state(d, e) from public.ev_documents d where d.event_id = e.id;
end;
$$;
revoke all on function public.ev_document_states(uuid, uuid) from public, anon;
grant execute on function public.ev_document_states(uuid, uuid) to authenticated;

-- p_check: the code of what the manager read (ev_preview_document).
create function public.ev_issue_document(p_org uuid, p_event uuid, p_kind text, p_check text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events := private.ev_event_for_documents(p_org, p_event);
  v jsonb;
  v_id uuid;
  v_version integer;
begin
  perform private.ev_document_kind(p_kind);
  if e.status in ('cancelled', 'completed') or e.ends_at < now() then
    raise exception 'This event is closed or in the past.' using errcode = 'P0001';
  end if;
  select private.ev_document_build(e, p_kind, d.content) into v
  from public.ev_document_drafts d where d.event_id = e.id and d.kind = p_kind;
  if v is null or v -> 'missing' <> '[]' then
    raise exception 'This is not complete yet. Save it and see what is missing.' using errcode = 'P0001';
  end if;
  if private.ev_document_check(v) is distinct from p_check then
    raise exception 'This was changed since you opened the page. Refresh the page, read it again, then make the link.' using errcode = 'P0001';
  end if;
  v := v - 'missing';
  select coalesce(max(d.version), 0) + 1 into v_version from public.ev_documents d where d.event_id = e.id and d.kind = p_kind;
  if v_version > 50 then
    raise exception 'This booking already has 50 versions.' using errcode = 'P0001';
  end if;
  insert into public.ev_documents (organisation_id, event_id, kind, version, content, fingerprint, valid_until, starts_at, ends_at,
    location_id, space_id, issued_by)
  values (p_org, e.id, p_kind, v_version, v, encode(extensions.digest(v::text, 'sha256'), 'hex'), (v ->> 'valid_until')::date,
    e.starts_at, e.ends_at, e.location_id, e.space_id, (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'version', v_version, 'token', private.ev_document_set_link(v_id));
end;
$$;
revoke all on function public.ev_issue_document(uuid, uuid, text, text) from public, anon;
grant execute on function public.ev_issue_document(uuid, uuid, text, text) to authenticated;

-- The document, locked after its booking. 42501 when it is not the caller's to run.
create function private.ev_document_for_manager(p_org uuid, p_document uuid, out d public.ev_documents, out e public.ev_events)
language plpgsql
security definer
set search_path = ''
as $$
begin
  select * into d from public.ev_documents where id = p_document and organisation_id = p_org;
  e := private.ev_event_for_documents(p_org, d.event_id);
  select * into d from public.ev_documents where id = p_document and organisation_id = p_org for update;
end;
$$;
revoke all on function private.ev_document_for_manager(uuid, uuid) from public, anon, authenticated;

-- Only the hash of a link is kept, so a lost one cannot be shown again: this makes another, and the old one stops.
create function public.ev_new_document_link(p_org uuid, p_document uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  x record;
begin
  select * into x from private.ev_document_for_manager(p_org, p_document);
  if private.ev_document_state(x.d, x.e) not in ('open', 'accepted') then
    raise exception 'This version can no longer be opened. Send a new version.' using errcode = 'P0001';
  end if;
  return private.ev_document_set_link(p_document);
end;
$$;
revoke all on function public.ev_new_document_link(uuid, uuid) from public, anon;
grant execute on function public.ev_new_document_link(uuid, uuid) to authenticated;

create function public.ev_withdraw_document(p_org uuid, p_document uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x record;
begin
  select * into x from private.ev_document_for_manager(p_org, p_document);
  if private.ev_document_state(x.d, x.e) in ('accepted', 'withdrawn', 'replaced') then
    raise exception 'Only a version still waiting for an answer can be withdrawn.' using errcode = 'P0001';
  end if;
  update public.ev_documents set withdrawn_at = now(), withdrawn_by = (select auth.uid()) where id = p_document;
end;
$$;
revoke all on function public.ev_withdraw_document(uuid, uuid) from public, anon;
grant execute on function public.ev_withdraw_document(uuid, uuid) to authenticated;

-- The one way a document becomes accepted. An accepted contract also fills in the booking's money details (the deposit
-- only while it is not marked as paid). The booking's status does not change: the manager confirms it.
create function private.ev_document_accept(d public.ev_documents, p_name text, p_how text, p_on date, p_by uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ev_documents set accepted_at = now(), accepted_on = p_on, accepted_name = p_name, accepted_how = p_how, accepted_by = p_by
  where id = d.id;
  if d.kind = 'contract' then
    insert into public.ev_event_details as x (event_id, organisation_id, quoted_total_pence, deposit_pence, deposit_due_on)
    values (d.event_id, d.organisation_id, (d.content ->> 'total_pence')::integer, (d.content ->> 'deposit_pence')::integer,
      case when d.content ->> 'deposit_pence' is not null then coalesce((d.content ->> 'deposit_due_on')::date, p_on) end)
    on conflict (event_id) do update
      set quoted_total_pence = excluded.quoted_total_pence,
          deposit_pence = case when x.deposit_paid_on is null then excluded.deposit_pence else x.deposit_pence end,
          deposit_due_on = case when x.deposit_paid_on is null then excluded.deposit_due_on else x.deposit_due_on end,
          updated_at = now();
  end if;
end;
$$;
revoke all on function private.ev_document_accept(public.ev_documents, text, text, date, uuid) from public, anon, authenticated;

create function private.ev_signatory(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_name, ''));
begin
  if char_length(v) not between 2 and 120 or v ~ '[[:cntrl:]]' then
    raise exception 'Give the full name (up to 120 characters).' using errcode = '22023';
  end if;
  return v;
end;
$$;
revoke all on function private.ev_signatory(text) from public, anon, authenticated;

create function public.ev_record_signature(p_org uuid, p_document uuid, p_name text, p_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x record;
  v_state text;
begin
  select * into x from private.ev_document_for_manager(p_org, p_document);
  v_state := private.ev_document_state(x.d, x.e);
  if v_state not in ('open', 'expired', 'past') then
    raise exception 'This version can no longer be accepted.' using errcode = 'P0001';
  end if;
  if (x.e).status = 'completed' then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if p_on is null or p_on > private.org_today(p_org) or p_on > (x.d).valid_until
     or p_on < ((x.d).issued_at at time zone coalesce((select o.timezone from public.organisations o where o.id = p_org), 'Europe/London'))::date then
    raise exception 'The date signed must be between the day it was sent and the last day it was valid, and not in the future.' using errcode = 'P0001';
  end if;
  perform private.ev_document_accept(x.d, private.ev_signatory(p_name), 'paper', p_on, (select auth.uid()));
end;
$$;
revoke all on function public.ev_record_signature(uuid, uuid, text, date) from public, anon;
grant execute on function public.ev_record_signature(uuid, uuid, text, date) to authenticated;

-- Once per booking, when a manager asks: accepted lines go after whatever the sheet holds. Discounts are left out.
create function public.ev_document_to_sheet(p_org uuid, p_document uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  x record;
  v_have integer;
  v_add integer;
begin
  select * into x from private.ev_document_for_manager(p_org, p_document);
  if (x.d).accepted_at is null then
    raise exception 'Only accepted lines can be copied.' using errcode = 'P0001';
  end if;
  if (x.e).status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  -- Copying is once per booking, so it must be the lines that stand.
  if exists (select 1 from public.ev_documents d where d.event_id = (x.e).id and d.accepted_at is not null
             and ((d.kind = (x.d).kind and d.version > (x.d).version) or (d.kind = 'contract' and (x.d).kind = 'proposal'))) then
    raise exception 'A later version or a contract has been accepted. Copy the lines from that one.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_documents d where d.event_id = (x.e).id and d.sheet_copied_at is not null) then
    raise exception 'Lines were already copied to this function sheet. Change the sheet by hand.' using errcode = 'P0001';
  end if;
  select count(*) into v_have from public.ev_sheet_lines s where s.event_id = (x.e).id;
  select count(*) into v_add from jsonb_array_elements((x.d).content -> 'lines') l where (l ->> 'price_pence')::integer >= 0;
  if v_have + v_add > 200 then
    raise exception 'The function sheet has room for % more lines and this has %.', 200 - v_have, v_add using errcode = 'P0001';
  end if;
  set constraints public.ev_sheet_lines_event_id_position_key deferred;
  update public.ev_sheet_lines s set position = o.rn - 1
  from (select l.id, row_number() over (order by l.position, l.id) as rn from public.ev_sheet_lines l where l.event_id = (x.e).id) o
  where s.id = o.id and s.position <> o.rn - 1;
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, description, quantity, unit_price_pence, notes)
  select p_org, (x.e).id, v_have + (row_number() over (order by a.ord))::integer - 1, a.v ->> 'section', a.v ->> 'name',
    (a.v ->> 'quantity')::integer, (a.v ->> 'price_pence')::integer, a.v ->> 'note'
  from jsonb_array_elements((x.d).content -> 'lines') with ordinality a(v, ord)
  where (a.v ->> 'price_pence')::integer >= 0;
  set constraints public.ev_sheet_lines_event_id_position_key immediate;
  update public.ev_documents set sheet_copied_at = now(), sheet_copied_by = (select auth.uid()) where id = p_document;
  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = (x.e).id;
  return v_add;
end;
$$;
revoke all on function public.ev_document_to_sheet(uuid, uuid) from public, anon;
grant execute on function public.ev_document_to_sheet(uuid, uuid) to authenticated;

-- A year after the event, drafts and versions nobody accepted go. Accepted ones are the business's records and stay.
create function private.ev_documents_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.ev_document_drafts d using public.ev_events e
  where e.id = d.event_id and e.ends_at < now() - interval '12 months';
  delete from public.ev_documents d using public.ev_events e
  where e.id = d.event_id and e.ends_at < now() - interval '12 months' and d.accepted_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.ev_documents_purge() from public, anon, authenticated;
select cron.schedule('ev-documents-purge', '53 4 * * *', 'select private.ev_documents_purge()');
