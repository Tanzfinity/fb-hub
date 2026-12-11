-- Taventra Hub · Food & Beverage tools 4/6: the refusals log.
-- Design: docs/superpowers/specs/2026-12-11-fnb-prep-86-refusals-design.md §3 and §6 (approved 11/12/2026).
--
--   * fnb_refusals: each time staff refuse to sell alcohol or another age-restricted product. Never
--     a customer's name or photo; the optional description (≤ 200 characters) is for recognising the
--     situation only. Kept 12 months, then deleted by the retention job (6/6).
--   * fnb_refusal_notes: corrections and manager comments, append only.
--   * Records never change: signed-in users have SELECT only, and a trigger refuses any update
--     (other than the one-off review and links cleared when a person is deleted) and any delete
--     (other than the retention job and deletes cascading from a deleted property or business).
--   * Reading: Daily Operations on, access to the property, and fnb.refusals_view (everything) or
--     fnb.refusals_record (their own records and the notes on them).
--   * Writing: fnb_record_refusal (record or view), fnb_review_refusal (view),
--     fnb_add_refusal_note (view, or the person who recorded it).
-- Tests: supabase/tests/fnb_test.sql (F10-F14, F17, F18).

create table public.fnb_refusals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  occurred_at timestamptz not null,
  area text not null check (area in ('bar', 'restaurant', 'other')),
  product text not null check (product in ('alcohol', 'other_age_restricted')),
  reason text not null check (reason in
    ('no_id', 'id_not_accepted', 'appeared_underage', 'intoxicated', 'proxy_purchase', 'behaviour', 'other')),
  id_type_seen text check (id_type_seen is null or id_type_seen in ('passport', 'driving_licence', 'pass_card', 'other')),
  description text check (description is null or char_length(description) <= 200),
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now(),
  witness_id uuid references public.memberships (id) on delete set null,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fnb_refusals_org_loc_idx on public.fnb_refusals (organisation_id, location_id, occurred_at desc);
create index fnb_refusals_unreviewed_idx on public.fnb_refusals (organisation_id) where reviewed_at is null;
create index fnb_refusals_occurred_idx on public.fnb_refusals (occurred_at);
create index fnb_refusals_recorded_by_idx on public.fnb_refusals (recorded_by);
create index fnb_refusals_witness_idx on public.fnb_refusals (witness_id);
create index fnb_refusals_reviewed_by_idx on public.fnb_refusals (reviewed_by);

create table public.fnb_refusal_notes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  refusal_id uuid not null references public.fnb_refusals (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fnb_refusal_notes_refusal_idx on public.fnb_refusal_notes (refusal_id, created_at);
create index fnb_refusal_notes_org_loc_idx on public.fnb_refusal_notes (organisation_id, location_id);
create index fnb_refusal_notes_by_idx on public.fnb_refusal_notes (created_by);

comment on table public.fnb_refusals is
  'Refused sales of alcohol or age-restricted products. No customer names or photos. Never changed; deleted after 12 months.';
comment on table public.fnb_refusal_notes is 'Corrections and manager comments on refusals. Append only.';

-- Records never change ----------------------------------------------------------------------------

create function private.fnb_refusal_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_links constant text[] := array['recorded_by', 'reviewed_by', 'witness_id', 'created_by'];
begin
  if tg_op = 'UPDATE' then
    -- A person's account or membership deleted: the link is cleared (cascading, depth > 1).
    if pg_trigger_depth() > 1 and (to_jsonb(new) - v_links) = (to_jsonb(old) - v_links) then
      return new;
    end if;
    -- The one-off review.
    if tg_table_name = 'fnb_refusals' then
      if (to_jsonb(old) ->> 'reviewed_at') is null and (to_jsonb(new) ->> 'reviewed_at') is not null
         and (to_jsonb(new) - array['reviewed_by', 'reviewed_at']) = (to_jsonb(old) - array['reviewed_by', 'reviewed_at']) then
        return new;
      end if;
    end if;
    raise exception 'refusal_immutable' using errcode = 'P0001';
  end if;
  if pg_trigger_depth() > 1 or current_setting('taventra.fnb_retention', true) = 'on' then
    return old;
  end if;
  raise exception 'refusal_immutable' using errcode = 'P0001';
end;
$$;
revoke all on function private.fnb_refusal_guard() from public, anon, authenticated;

create trigger fnb_refusals_guard before update or delete on public.fnb_refusals
  for each row execute function private.fnb_refusal_guard();
create trigger fnb_refusal_notes_guard before update or delete on public.fnb_refusal_notes
  for each row execute function private.fnb_refusal_guard();

-- Grants and read policies ------------------------------------------------------------------------

alter table public.fnb_refusals enable row level security;
alter table public.fnb_refusal_notes enable row level security;
revoke all on public.fnb_refusals, public.fnb_refusal_notes from public, anon, authenticated;
grant select on public.fnb_refusals, public.fnb_refusal_notes to authenticated;

create policy "Managers see refusals at their properties; staff see their own"
  on public.fnb_refusals for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                     (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('fnb.refusals_view')), false)
         or (recorded_by = (select auth.uid())
             and coalesce(organisation_id in (select private.rls_permission_orgs('fnb.refusals_record')), false)))
  );

create policy "People who can see a refusal can see its notes"
  on public.fnb_refusal_notes for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
    and refusal_id in (select r.id from public.fnb_refusals r)
  );

-- Functions ---------------------------------------------------------------------------------------

create function public.fnb_record_refusal(
  p_org uuid, p_location uuid, p_occurred_at timestamptz, p_area text, p_product text, p_reason text,
  p_id_type text, p_description text, p_witness uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not (private.fnb_can(p_org, p_location, 'fnb.refusals_record')
          or private.fnb_can(p_org, p_location, 'fnb.refusals_view')) then
    raise exception 'You cannot record refusals here.' using errcode = '42501';
  end if;
  if p_occurred_at is null or p_occurred_at > now() + interval '5 minutes'
     or p_occurred_at < now() - interval '7 days' then
    raise exception 'invalid_time' using errcode = 'P0001';
  end if;
  if p_area is null or p_area not in ('bar', 'restaurant', 'other') then
    raise exception 'invalid_area' using errcode = 'P0001';
  end if;
  if p_product is null or p_product not in ('alcohol', 'other_age_restricted') then
    raise exception 'invalid_product' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in
     ('no_id', 'id_not_accepted', 'appeared_underage', 'intoxicated', 'proxy_purchase', 'behaviour', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001';
  end if;
  if p_id_type is not null and p_id_type not in ('passport', 'driving_licence', 'pass_card', 'other') then
    raise exception 'invalid_id_type' using errcode = 'P0001';
  end if;
  if p_description is not null and char_length(btrim(p_description)) > 200 then
    raise exception 'invalid_description' using errcode = 'P0001';
  end if;
  if p_witness is not null and not exists (
       select 1 from public.memberships m
       where m.id = p_witness and m.organisation_id = p_org and m.status = 'active') then
    raise exception 'invalid_person' using errcode = 'P0001';
  end if;
  insert into public.fnb_refusals (organisation_id, location_id, occurred_at, area, product, reason,
                                   id_type_seen, description, recorded_by, witness_id)
  values (p_org, p_location, p_occurred_at, p_area, p_product, p_reason, p_id_type,
          nullif(btrim(coalesce(p_description, '')), ''), (select auth.uid()), p_witness)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.fnb_review_refusal(p_org uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fnb_refusals;
begin
  select * into v from public.fnb_refusals r where r.id = p_id and r.organisation_id = p_org;
  if v.id is null then
    raise exception 'Refusal not found.' using errcode = 'P0002';
  end if;
  if not private.fnb_can(p_org, v.location_id, 'fnb.refusals_view') then
    raise exception 'You cannot review refusals here.' using errcode = '42501';
  end if;
  if v.reviewed_at is not null then
    raise exception 'already_reviewed' using errcode = 'P0001';
  end if;
  update public.fnb_refusals set reviewed_by = (select auth.uid()), reviewed_at = now() where id = p_id;
end;
$$;

create function public.fnb_add_refusal_note(p_org uuid, p_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fnb_refusals;
  v_id uuid;
begin
  select * into v from public.fnb_refusals r where r.id = p_id and r.organisation_id = p_org;
  if v.id is null then
    raise exception 'Refusal not found.' using errcode = 'P0002';
  end if;
  if not (private.fnb_can(p_org, v.location_id, 'fnb.refusals_view')
          or (v.recorded_by = (select auth.uid())
              and private.fnb_can(p_org, v.location_id, 'fnb.refusals_record'))) then
    raise exception 'You cannot add notes to this refusal.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 500 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  insert into public.fnb_refusal_notes (organisation_id, location_id, refusal_id, body, created_by)
  values (p_org, v.location_id, v.id, btrim(p_body), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.fnb_record_refusal(uuid, uuid, timestamptz, text, text, text, text, text, uuid)',
    'public.fnb_review_refusal(uuid, uuid)',
    'public.fnb_add_refusal_note(uuid, uuid, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
