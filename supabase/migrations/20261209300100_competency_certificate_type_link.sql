-- Taventra Hub · Competency compliance: certificates can name their qualification type (09/12/2026).
--
-- A nullable link from a certificate to one of the business's qualification types. Existing
-- certificates keep their free-text name and stay unlinked; the compliance check also matches an
-- unlinked certificate whose name equals a type's name (ignoring case and spaces). The composite
-- foreign key keeps the link inside the same business. Staff managers may set or change it
-- (the existing update policy applies); nothing else about certificates changes.
-- Tests: supabase/tests/competency_compliance_test.sql (C4, C11).

alter table public.certificates add column qualification_type_id uuid;
alter table public.certificates
  add constraint certificates_qualification_type_fkey
  foreign key (qualification_type_id, organisation_id)
  references public.qualification_types (id, organisation_id) on delete set null (qualification_type_id);
create index certificates_qualification_type_idx
  on public.certificates (qualification_type_id, organisation_id);

grant insert (qualification_type_id), update (qualification_type_id) on public.certificates to authenticated;
