-- Erasing people who accepted the same legal document (found in the check of the launch fixes, 29/12/2026).
-- Erasing an account keeps its acceptances without the name (user_id becomes null). The unique rule treated two nameless
-- rows as the same row, so the second erasure failed and the whole nightly job (private.purge_deleted_members) with it.
-- The rule now counts only rows that still belong to somebody.
-- Rollback: docs/rollback/2026-12-29-launch-review.sql. Tests: legal_acceptances_test.sql (L9).

alter table public.legal_acceptances drop constraint legal_acceptances_once;
create unique index legal_acceptances_once on public.legal_acceptances (user_id, organisation_id, document, version)
  nulls not distinct where user_id is not null;

create or replace function public.accept_legal_documents(
  p_documents text[], p_version text, p_organisation_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to accept the terms.' using errcode = '42501';
  end if;
  if p_documents is null or cardinality(p_documents) = 0 or cardinality(p_documents) > 3 then
    raise exception 'Choose what to accept.' using errcode = '22023';
  end if;
  if p_organisation_id is not null and not private.has_permission(p_organisation_id, 'org.manage') then
    raise exception 'Only someone who manages this business can accept its terms.' using errcode = '42501';
  end if;
  if p_organisation_id is null and exists (
    select 1 from unnest(p_documents) d where d <> 'acceptable-use-policy'
  ) then
    raise exception 'The terms are accepted for a business.' using errcode = '22023';
  end if;

  insert into public.legal_acceptances (user_id, organisation_id, document, version)
  select v_user, p_organisation_id, d, p_version
  from (select distinct unnest(p_documents) as d) docs
  on conflict (user_id, organisation_id, document, version) where user_id is not null do nothing;
end;
$$;
