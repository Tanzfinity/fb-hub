-- Taventra Hub · Courses and qualifications set for a person (owner, 21/12/2026).
--
-- Staff managers (anyone with staff.manage: owner, admin, HR & payroll, managers) add a course or
-- qualification a person must do (name, optional provider, "complete by" date, notes and an
-- optional link to the business's qualification types). The person sees their own list read-only.
-- When it is done, a staff manager records the certificate against it (the existing certificates
-- table) with public.complete_assigned_qualification(), which adds the certificate and links it in
-- one step; a linked record is "done". Removing the certificate puts the record back to "to do"
-- (the link is cleared by the foreign key). Records only: there is no course content, delivery,
-- scheduling or progress here, and there must never be (Master Assessment §9).
--
-- Scope: the same rules as certificates — a person sees their own; staff managers see and change
-- the people they can manage (private.rls_manageable_members: their department, or everyone with
-- locations.access_all). RLS uses the set-based private.rls_* helpers (SECURITY.md §1u).
-- Tests: supabase/tests/assigned_qualifications_test.sql.

-- A certificate can be named together with its person, so the link below stays on one person.
create unique index certificates_id_org_member_key
  on public.certificates (id, organisation_id, membership_id);

create table public.assigned_qualifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  provider text check (provider is null or char_length(provider) <= 120),
  due_on date check (due_on is null or due_on between date '2000-01-01' and date '2100-12-31'),
  notes text check (notes is null or char_length(notes) <= 1000),
  qualification_type_id uuid,
  certificate_id uuid,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (membership_id, organisation_id)
    references public.memberships (id, organisation_id) on delete cascade,
  foreign key (qualification_type_id, organisation_id)
    references public.qualification_types (id, organisation_id) on delete set null (qualification_type_id),
  foreign key (certificate_id, organisation_id, membership_id)
    references public.certificates (id, organisation_id, membership_id) on delete set null (certificate_id)
);
comment on table public.assigned_qualifications is
  'Courses and qualifications a person must do (records only, no course content). Done when certificate_id links the certificate.';
create index assigned_qualifications_org_idx on public.assigned_qualifications (organisation_id);
create index assigned_qualifications_member_idx
  on public.assigned_qualifications (membership_id, organisation_id, due_on);
create index assigned_qualifications_type_idx
  on public.assigned_qualifications (qualification_type_id, organisation_id);
-- One certificate completes at most one record.
create unique index assigned_qualifications_certificate_key
  on public.assigned_qualifications (certificate_id, organisation_id, membership_id);
create index assigned_qualifications_created_by_idx on public.assigned_qualifications (created_by);

create trigger assigned_qualifications_set_updated_at before update on public.assigned_qualifications
  for each row execute function private.set_updated_at();
-- A record cannot be newly linked to an archived qualification type (same rule as certificates).
create trigger assigned_qualifications_type_not_archived
  before insert or update of qualification_type_id on public.assigned_qualifications
  for each row execute function private.certificate_type_not_archived();
create trigger audit_assigned_qualifications after insert or update or delete on public.assigned_qualifications
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS -------------------------------------------------------------------------
alter table public.assigned_qualifications enable row level security;
revoke all on public.assigned_qualifications from public, anon, authenticated;
grant select on public.assigned_qualifications to authenticated;
grant insert (organisation_id, membership_id, name, provider, due_on, notes, qualification_type_id)
  on public.assigned_qualifications to authenticated;
grant update (name, provider, due_on, notes, qualification_type_id, certificate_id)
  on public.assigned_qualifications to authenticated;
grant delete on public.assigned_qualifications to authenticated;

create policy "Members see their courses and qualifications; managers see their team's"
  on public.assigned_qualifications for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(membership_id in (select private.rls_viewable_members('staff.view')), false)
  );
create policy "Staff managers add courses and qualifications for their team"
  on public.assigned_qualifications for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('staff.manage')), false)
  );
create policy "Staff managers edit their team's courses and qualifications"
  on public.assigned_qualifications for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('staff.manage')), false)
  )
  with check (coalesce(membership_id in (select private.rls_manageable_members('staff.manage')), false));
create policy "Staff managers remove their team's courses and qualifications"
  on public.assigned_qualifications for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('staff')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('staff.manage')), false)
  );

-- Record the certificate and mark the record done, in one step -------------------------------
-- SECURITY INVOKER: the caller's RLS applies to every read and write (only staff managers of
-- that person can add the certificate and update the record). Blank name or issuer fall back to
-- the record's name and provider; the certificate takes the record's qualification type.
create or replace function public.complete_assigned_qualification(
  p_id uuid, p_name text, p_issuer text, p_issued_on date, p_expires_on date)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.assigned_qualifications%rowtype;
  v_cert uuid;
begin
  select * into r from public.assigned_qualifications where id = p_id for update;
  if not found then
    raise exception 'That course or qualification was not found.' using errcode = 'P0002';
  end if;
  if r.certificate_id is not null then
    raise exception 'That course or qualification already has a certificate.' using errcode = 'P0001';
  end if;
  insert into public.certificates
    (organisation_id, membership_id, name, issuer, issued_on, expires_on, qualification_type_id)
  values (r.organisation_id, r.membership_id,
          coalesce(nullif(btrim(p_name), ''), r.name),
          coalesce(nullif(btrim(p_issuer), ''), r.provider),
          p_issued_on, p_expires_on, r.qualification_type_id)
  returning id into v_cert;
  update public.assigned_qualifications set certificate_id = v_cert where id = r.id;
  if not found then
    raise exception 'You cannot change this person''s courses and qualifications.' using errcode = '42501';
  end if;
  return v_cert;
end;
$$;
revoke all on function public.complete_assigned_qualification(uuid, text, text, date, date) from public, anon;
grant execute on function public.complete_assigned_qualification(uuid, text, text, date, date) to authenticated;
