-- Taventra Hub · Supplier approval, supplier documents and the delivery link (HACCP and supplier
-- approval, task 2; 10/12/2026). Design: docs/superpowers/specs/2026-12-10-haccp-supplier-approval-design.md §5.2.
--
-- Evidence of supplier checks for the due diligence defence (Food Safety Act 1990 s.21) and
-- "one step back" traceability (Reg. (EC) 178/2002 Art. 18). The app calls this evidence of
-- the business's checks, never a legal approval.
--
--   * public.fs_supplier_statuses: append-only history of approval decisions with the checks
--     made (registration, hygiene rating, certification, food safety system, products). The latest
--     row is the current status; a supplier with none is not_assessed. Written only by
--     public.fs_set_supplier_status (food_safety.manage). Approved and conditional default to a
--     review in 12 months.
--   * public.fs_supplier_current: one row per supplier with its status, review date and counts of
--     expired / soon-expiring documents (security_invoker, so the caller's RLS applies).
--   * public.fs_supplier_documents + private bucket supplier-docs (certificates, insurance,
--     specifications). Rows are readable by Food safety staff (record or manage) so the delivery
--     form can warn about an expired certificate; the files only by food_safety.manage.
--   * fs_deliveries.supplier_id: a delivery check can name a supplier from the list. If the supplier
--     is not approved (or conditional), or has an expired document, the delivery still goes in but
--     needs a reason (warn, don't block); the status at that moment is kept with the delivery.
--   * Business events supplier.status_changed and delivery.unapproved_supplier (AI Core).
--   * Retention: fs_purge_expired also removes supplier documents uploaded before the retention
--     cutoff whose expiry date passed more than 12 months ago (or that have none). The approval
--     history is kept with the supplier.
--   * Backfill: existing deliveries are linked to the supplier with the same name; names with no
--     supplier become suppliers (not assessed).

-- Approval history ------------------------------------------------------------------------------

create table public.fs_supplier_statuses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  supplier_id uuid not null,
  status text not null check (status in ('not_assessed', 'approved', 'conditional', 'suspended')),
  condition_text text check (condition_text is null or char_length(condition_text) <= 500),
  reason text check (reason is null or char_length(reason) <= 500),
  la_registered boolean,
  hygiene_rating text check (hygiene_rating is null or hygiene_rating in
    ('0', '1', '2', '3', '4', '5', 'pass', 'improvement_required', 'awaiting', 'exempt')),
  rating_checked_on date,
  certification text check (certification is null or char_length(certification) <= 200),
  certification_expires_on date,
  has_food_safety_system boolean,
  products text check (products is null or char_length(products) <= 500),
  notes text check (notes is null or char_length(notes) <= 1000),
  review_due_on date,
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default clock_timestamp(),
  check (status <> 'conditional' or char_length(btrim(coalesce(condition_text, ''))) >= 3),
  check (status <> 'suspended' or char_length(btrim(coalesce(reason, ''))) >= 3),
  foreign key (supplier_id, organisation_id) references public.suppliers (id, organisation_id) on delete cascade
);
create index fs_supplier_statuses_supplier_idx on public.fs_supplier_statuses (supplier_id, set_at desc);
create index fs_supplier_statuses_org_idx on public.fs_supplier_statuses (organisation_id);
create index fs_supplier_statuses_fk_idx on public.fs_supplier_statuses (supplier_id, organisation_id);
create index fs_supplier_statuses_by_idx on public.fs_supplier_statuses (set_by);

alter table public.fs_supplier_statuses enable row level security;
revoke all on public.fs_supplier_statuses from public, anon, authenticated;
grant select on public.fs_supplier_statuses to authenticated;
comment on table public.fs_supplier_statuses is
  'Append-only supplier approval history (latest row = current status). Written only by fs_set_supplier_status.';

create policy "Food safety staff can view supplier approvals"
  on public.fs_supplier_statuses for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false))
  );

-- Documents -------------------------------------------------------------------------------------

create table public.fs_supplier_documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  supplier_id uuid not null,
  doc_type text not null check (doc_type in ('certificate', 'insurance', 'specification', 'other')),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  path text not null unique check (char_length(path) <= 300),
  expires_on date,
  expiry_event_sent_on date,
  uploaded_by uuid references auth.users (id) on delete set null,
  uploaded_at timestamptz not null default now(),
  foreign key (supplier_id, organisation_id) references public.suppliers (id, organisation_id) on delete cascade
);
create index fs_supplier_documents_supplier_idx on public.fs_supplier_documents (supplier_id, organisation_id);
create index fs_supplier_documents_org_expiry_idx on public.fs_supplier_documents (organisation_id, expires_on);
create index fs_supplier_documents_by_idx on public.fs_supplier_documents (uploaded_by);

alter table public.fs_supplier_documents enable row level security;
revoke all on public.fs_supplier_documents from public, anon, authenticated;
grant select on public.fs_supplier_documents to authenticated;
comment on table public.fs_supplier_documents is
  'Supplier certificates, insurance and specifications. Files in the private supplier-docs bucket ({org}/{supplier}/{uuid}.{ext}). Written only by fs_add_supplier_document / fs_remove_supplier_document.';

create policy "Food safety staff can view supplier documents"
  on public.fs_supplier_documents for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false))
  );

-- Current status per supplier -------------------------------------------------------------------

create view public.fs_supplier_current with (security_invoker = true) as
select s.id as supplier_id, s.organisation_id, s.name, s.archived_at,
       coalesce(st.status, 'not_assessed') as status, st.condition_text, st.reason, st.review_due_on, st.set_at,
       coalesce(d.expired, 0) as docs_expired, coalesce(d.expiring_30, 0) as docs_expiring_30
from public.suppliers s
left join lateral (
  select x.status, x.condition_text, x.reason, x.review_due_on, x.set_at
  from public.fs_supplier_statuses x where x.supplier_id = s.id
  order by x.set_at desc, x.id desc limit 1
) st on true
left join lateral (
  select count(*) filter (where y.expires_on < current_date)::int as expired,
         count(*) filter (where y.expires_on >= current_date and y.expires_on <= current_date + 30)::int as expiring_30
  from public.fs_supplier_documents y where y.supplier_id = s.id
) d on true;
revoke all on public.fs_supplier_current from public, anon, authenticated;
grant select on public.fs_supplier_current to authenticated;

-- Helpers ---------------------------------------------------------------------------------------

create function private.fs_supplier_status(p_supplier_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select x.status from public.fs_supplier_statuses x where x.supplier_id = p_supplier_id
                   order by x.set_at desc, x.id desc limit 1), 'not_assessed');
$$;
revoke all on function private.fs_supplier_status(uuid) from public, anon, authenticated;

create function private.fs_can_manage(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'food_safety') and private.has_permission(p_org, 'food_safety.manage');
$$;
revoke all on function private.fs_can_manage(uuid) from public, anon, authenticated;

-- Set a supplier's status -----------------------------------------------------------------------

create function public.fs_set_supplier_status(p_organisation_id uuid, p_supplier_id uuid, p_status text,
                                              p_details jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_from text;
  d jsonb := coalesce(p_details, '{}'::jsonb);
  v_condition text := nullif(btrim(coalesce(d->>'condition_text', '')), '');
  v_reason text := nullif(btrim(coalesce(d->>'reason', '')), '');
  v_review date;
begin
  if not private.fs_can_manage(p_organisation_id) then
    raise exception 'You cannot change supplier approvals.' using errcode = '42501';
  end if;
  if jsonb_typeof(d) <> 'object' then
    raise exception 'invalid_details' using errcode = 'P0001';
  end if;
  if p_status is null or p_status not in ('not_assessed', 'approved', 'conditional', 'suspended') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.organisation_id = p_organisation_id) then
    raise exception 'Supplier not found.' using errcode = 'P0002';
  end if;
  if p_status = 'conditional' and char_length(coalesce(v_condition, '')) < 3 then
    raise exception 'condition_required' using errcode = 'P0001';
  end if;
  if p_status = 'suspended' and char_length(coalesce(v_reason, '')) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  v_review := nullif(d->>'review_due_on', '')::date;
  if v_review is null and p_status in ('approved', 'conditional') then
    v_review := (current_date + interval '12 months')::date;
  end if;

  -- One decision at a time per supplier, so "from" is the true previous status.
  perform 1 from public.suppliers where id = p_supplier_id for update;
  v_from := private.fs_supplier_status(p_supplier_id);

  insert into public.fs_supplier_statuses (organisation_id, supplier_id, status, condition_text, reason, la_registered,
    hygiene_rating, rating_checked_on, certification, certification_expires_on, has_food_safety_system, products,
    notes, review_due_on, set_by)
  values (p_organisation_id, p_supplier_id, p_status,
    case when p_status = 'conditional' then v_condition end, v_reason,
    (d->>'la_registered')::boolean, nullif(btrim(coalesce(d->>'hygiene_rating', '')), ''),
    nullif(d->>'rating_checked_on', '')::date, nullif(btrim(coalesce(d->>'certification', '')), ''),
    nullif(d->>'certification_expires_on', '')::date, (d->>'has_food_safety_system')::boolean,
    nullif(btrim(coalesce(d->>'products', '')), ''), nullif(btrim(coalesce(d->>'notes', '')), ''),
    v_review, (select auth.uid()))
  returning id into v_id;

  perform private.emit_business_event(p_organisation_id, 'supplier.status_changed', 'supplier', p_supplier_id,
    p_payload => jsonb_build_object('supplier_id', p_supplier_id, 'from', v_from, 'to', p_status));
  return v_id;
exception
  when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
    raise exception 'invalid_details' using errcode = 'P0001';
end;
$$;
revoke all on function public.fs_set_supplier_status(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.fs_set_supplier_status(uuid, uuid, text, jsonb) to authenticated;

-- Documents: add and remove ---------------------------------------------------------------------

create function public.fs_add_supplier_document(p_organisation_id uuid, p_supplier_id uuid, p_doc_type text,
                                                p_title text, p_path text, p_expires_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
begin
  if not private.fs_can_manage(p_organisation_id) then
    raise exception 'You cannot change supplier documents.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.organisation_id = p_organisation_id) then
    raise exception 'Supplier not found.' using errcode = 'P0002';
  end if;
  if p_doc_type is null or p_doc_type not in ('certificate', 'insurance', 'specification', 'other') then
    raise exception 'invalid_doc_type' using errcode = 'P0001';
  end if;
  if char_length(v_title) not between 2 and 120 then
    raise exception 'Give the document a title (2 to 120 characters).' using errcode = 'P0001';
  end if;
  -- The file must sit in this organisation's folder for this supplier, with a generated name.
  if p_path is null
     or p_path !~ ('^' || p_organisation_id::text || '/' || p_supplier_id::text
                   || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'That file could not be attached.' using errcode = 'P0001';
  end if;
  insert into public.fs_supplier_documents (organisation_id, supplier_id, doc_type, title, path, expires_on, uploaded_by)
  values (p_organisation_id, p_supplier_id, p_doc_type, v_title, p_path, p_expires_on, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.fs_add_supplier_document(uuid, uuid, text, text, text, date) from public, anon;
grant execute on function public.fs_add_supplier_document(uuid, uuid, text, text, text, date) to authenticated;

create function public.fs_remove_supplier_document(p_organisation_id uuid, p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.fs_can_manage(p_organisation_id) then
    raise exception 'You cannot change supplier documents.' using errcode = '42501';
  end if;
  delete from public.fs_supplier_documents where id = p_document_id and organisation_id = p_organisation_id;
  if not found then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.fs_remove_supplier_document(uuid, uuid) from public, anon;
grant execute on function public.fs_remove_supplier_document(uuid, uuid) to authenticated;

-- Storage: private bucket, food_safety.manage only (set-based checks) ---------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('supplier-docs', 'supplier-docs', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Food safety managers can upload supplier documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'supplier-docs'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('food_safety.manage')), false)
    and exists (select 1 from public.suppliers s
                where s.id = private.try_uuid((storage.foldername(name))[2])
                  and s.organisation_id = private.try_uuid((storage.foldername(name))[1]))
  );

create policy "Food safety managers can view supplier documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'supplier-docs'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('food_safety.manage')), false)
  );

-- Only files no document row refers to (removed, purged or an abandoned upload).
create policy "Food safety managers can delete unused supplier documents"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'supplier-docs'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('food_safety.manage')), false)
    and not exists (select 1 from public.fs_supplier_documents d where d.path = storage.objects.name)
  );

-- Deliveries: the supplier link and the warning -------------------------------------------------

alter table public.fs_deliveries
  add column supplier_id uuid,
  add column supplier_status_at_delivery text
    check (supplier_status_at_delivery is null
           or supplier_status_at_delivery in ('not_assessed', 'approved', 'conditional', 'suspended')),
  add column unapproved_reason text check (unapproved_reason is null or char_length(unapproved_reason) <= 500),
  add constraint fs_deliveries_supplier_fkey foreign key (supplier_id, organisation_id)
    references public.suppliers (id, organisation_id);
create index fs_deliveries_supplier_idx on public.fs_deliveries (supplier_id, organisation_id);
-- The status at delivery is always set by the trigger, so it is not granted.
grant insert (supplier_id, unapproved_reason) on public.fs_deliveries to authenticated;

create function private.fs_delivery_supplier_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_expired boolean;
begin
  new.supplier_status_at_delivery := null;
  new.unapproved_reason := nullif(btrim(new.unapproved_reason), '');
  if new.supplier_id is null then
    new.unapproved_reason := null;
    return new;
  end if;
  select s.name into v_name from public.suppliers s
  where s.id = new.supplier_id and s.organisation_id = new.organisation_id;
  if v_name is null then
    raise exception 'Supplier not found.' using errcode = 'P0002';
  end if;
  new.supplier_name := v_name;
  new.supplier_status_at_delivery := private.fs_supplier_status(new.supplier_id);
  v_expired := exists (select 1 from public.fs_supplier_documents d
                       where d.supplier_id = new.supplier_id and d.expires_on < current_date);
  if new.supplier_status_at_delivery in ('approved', 'conditional') and not v_expired then
    new.unapproved_reason := null;
  elsif char_length(coalesce(new.unapproved_reason, '')) < 3 then
    raise exception 'unapproved_reason_required' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.fs_delivery_supplier_check() from public, anon, authenticated;

-- Named to run before fs_deliveries_before_insert (triggers fire in name order), so a corrective
-- action opened for the delivery carries the supplier's name from the list.
create trigger fs_deliveries_a_supplier_check before insert on public.fs_deliveries
  for each row execute function private.fs_delivery_supplier_check();

create function private.fs_delivery_supplier_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'delivery.unapproved_supplier', 'delivery', new.id,
    p_location_id => new.location_id, p_occurred_at => new.recorded_at,
    p_payload => jsonb_build_object('delivery_id', new.id, 'supplier_id', new.supplier_id,
                                    'status', new.supplier_status_at_delivery));
  return null;
end;
$$;
revoke all on function private.fs_delivery_supplier_event() from public, anon, authenticated;

create trigger fs_deliveries_supplier_event after insert on public.fs_deliveries
  for each row when (new.unapproved_reason is not null)
  execute function private.fs_delivery_supplier_event();

-- Business events: who can read the new kinds ---------------------------------------------------
-- The read policy is extended, not copied: its current text is kept and the new kinds are added.
--   supplier.status_changed: Food safety staff (record or manage) in the organisation.
--   delivery.unapproved_supplier: Food safety, at a property I can access (as the delivery).
do $$
declare v_qual text;
begin
  select qual into v_qual from pg_policies
  where schemaname = 'public' and tablename = 'business_events' and policyname = 'business_events_read';
  if v_qual is null then
    raise exception 'fs_supplier_approval: business_events_read policy not found';
  end if;
  execute 'drop policy business_events_read on public.business_events';
  execute format($p$
    create policy business_events_read on public.business_events for select to authenticated
    using ((%s)
      or (sensitivity <> 'restricted'
          and organisation_id in (select private.rls_member_orgs())
          and organisation_id in (select private.rls_module_orgs('food_safety'))
          and ((kind = 'supplier.status_changed'
                and (organisation_id in (select private.rls_permission_orgs('food_safety.record'))
                     or organisation_id in (select private.rls_permission_orgs('food_safety.manage'))))
               or (kind = 'delivery.unapproved_supplier'
                   and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
                        or (organisation_id, location_id) in
                           (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))))))
  $p$, v_qual);
end;
$$;

-- Retention: supplier documents too -------------------------------------------------------------

create or replace function public.fs_purge_expired(p_org uuid, p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_months int;
  v_cutoff timestamptz;
  v_temps int;
  v_deliveries int;
  v_signoffs int;
  v_docs int;
  v_photos text[];
  v_doc_paths text[];
begin
  if not private.has_permission(p_org, 'org.manage') or not private.module_member(p_org, 'food_safety') then
    raise exception 'Only an owner can delete food safety records.' using errcode = '42501';
  end if;
  select food_safety_retention_months into v_months from public.organisations where id = p_org;
  if v_months is null then
    raise exception 'Choose how long to keep food safety records first.' using errcode = 'P0001';
  end if;
  v_cutoff := now() - make_interval(months => v_months);

  if p_dry_run then
    select count(*) into v_temps from public.fs_temperature_logs where organisation_id = p_org and recorded_at < v_cutoff;
    select count(*) into v_deliveries from public.fs_deliveries where organisation_id = p_org and recorded_at < v_cutoff;
    select count(*) into v_signoffs from public.fs_cleaning_signoffs where organisation_id = p_org and signed_at < v_cutoff;
    select count(*) into v_docs from public.fs_supplier_documents
    where organisation_id = p_org and uploaded_at < v_cutoff
      and (expires_on is null or expires_on < (current_date - interval '12 months')::date);
    return jsonb_build_object('cutoff', v_cutoff, 'temperatures', v_temps, 'deliveries', v_deliveries,
                              'signoffs', v_signoffs, 'supplier_documents', v_docs, 'photos', '[]'::jsonb,
                              'document_paths', '[]'::jsonb);
  end if;

  with d as (delete from public.fs_temperature_logs where organisation_id = p_org and recorded_at < v_cutoff
             returning photo_path)
  select count(*), coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}') into v_temps, v_photos from d;
  with d as (delete from public.fs_deliveries where organisation_id = p_org and recorded_at < v_cutoff
             returning photo_path)
  select count(*), v_photos || coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}')
    into v_deliveries, v_photos from d;
  with d as (delete from public.fs_cleaning_signoffs where organisation_id = p_org and signed_at < v_cutoff
             returning photo_path)
  select count(*), v_photos || coalesce(array_agg(photo_path) filter (where photo_path is not null), '{}')
    into v_signoffs, v_photos from d;
  with d as (delete from public.fs_supplier_documents
             where organisation_id = p_org and uploaded_at < v_cutoff
               and (expires_on is null or expires_on < (current_date - interval '12 months')::date)
             returning path)
  select count(*), coalesce(array_agg(path), '{}') into v_docs, v_doc_paths from d;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'food_safety_retention', p_org,
          jsonb_build_object('kept_months', v_months, 'cutoff', v_cutoff, 'temperatures', v_temps,
                             'deliveries', v_deliveries, 'signoffs', v_signoffs, 'supplier_documents', v_docs,
                             'photos', coalesce(array_length(v_photos, 1), 0)));

  return jsonb_build_object('cutoff', v_cutoff, 'temperatures', v_temps, 'deliveries', v_deliveries,
                            'signoffs', v_signoffs, 'supplier_documents', v_docs, 'photos', to_jsonb(v_photos),
                            'document_paths', to_jsonb(v_doc_paths));
end;
$$;

-- Backfill: link deliveries to the supplier list ------------------------------------------------

create function private.fs_link_delivery_suppliers(p_org uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Names with no supplier at all become suppliers (not assessed), one per name ignoring case.
  insert into public.suppliers (organisation_id, name)
  select distinct on (d.organisation_id, lower(btrim(d.supplier_name))) d.organisation_id, btrim(d.supplier_name)
  from public.fs_deliveries d
  where d.supplier_id is null and (p_org is null or d.organisation_id = p_org)
    and not exists (select 1 from public.suppliers s where s.organisation_id = d.organisation_id
                    and lower(btrim(s.name)) = lower(btrim(d.supplier_name)))
  order by d.organisation_id, lower(btrim(d.supplier_name)), d.recorded_at desc;

  -- Link where exactly one current supplier matches, or none is current and exactly one archived does.
  update public.fs_deliveries d set supplier_id = m.supplier_id
  from (
    select d2.id as delivery_id,
           coalesce(
             case when count(*) filter (where s.archived_at is null) = 1
                  then (array_agg(s.id) filter (where s.archived_at is null))[1] end,
             case when count(*) filter (where s.archived_at is null) = 0 and count(*) = 1
                  then (array_agg(s.id))[1] end) as supplier_id
    from public.fs_deliveries d2
    join public.suppliers s on s.organisation_id = d2.organisation_id
                            and lower(btrim(s.name)) = lower(btrim(d2.supplier_name))
    where d2.supplier_id is null and (p_org is null or d2.organisation_id = p_org)
    group by d2.id
  ) m
  where d.id = m.delivery_id and m.supplier_id is not null;
end;
$$;
revoke all on function private.fs_link_delivery_suppliers(uuid) from public, anon, authenticated;

select private.fs_link_delivery_suppliers();
