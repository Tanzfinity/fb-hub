-- Taventra Hub · Competency compliance: certificates can name their qualification type (09/12/2026).
--
-- A nullable link from a certificate to one of the business's qualification types. Existing
-- certificates keep their free-text name and stay unlinked; the compliance check also matches an
-- unlinked certificate whose name equals a type's name (ignoring case, surrounding spaces and
-- repeated inner spaces). The composite foreign key keeps the link inside the same business.
-- Staff managers may set or change it (the existing update policy applies). A certificate cannot
-- be newly linked to an archived type (trigger below); a link made before the type was archived
-- stays. Nothing else about certificates changes.
-- Tests: supabase/tests/competency_compliance_test.sql (C4, C11, C15).

alter table public.certificates add column qualification_type_id uuid;
alter table public.certificates
  add constraint certificates_qualification_type_fkey
  foreign key (qualification_type_id, organisation_id)
  references public.qualification_types (id, organisation_id) on delete set null (qualification_type_id);
create index certificates_qualification_type_idx
  on public.certificates (qualification_type_id, organisation_id);

grant insert (qualification_type_id), update (qualification_type_id) on public.certificates to authenticated;

create or replace function private.certificate_type_not_archived()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.qualification_type_id is not null
     and (tg_op = 'INSERT' or new.qualification_type_id is distinct from old.qualification_type_id)
     and exists (select 1 from public.qualification_types qt
                 where qt.id = new.qualification_type_id and qt.archived_at is not null) then
    raise exception 'That qualification type is archived. Choose another or restore it first.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.certificate_type_not_archived() from public, anon, authenticated;
create trigger certificates_type_not_archived
  before insert or update of qualification_type_id on public.certificates
  for each row execute function private.certificate_type_not_archived();
