-- Phase 8E follow-up: who accepted which legal document, and when.
-- A business owner accepts the terms of service, the data processing agreement and
-- the acceptable use policy when creating a workspace (for the business); every
-- other person accepts the acceptable use policy once per version before using a
-- workspace. Rows are evidence: they are never changed or deleted by users.

create table public.legal_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  organisation_id uuid references public.organisations (id) on delete cascade,
  document text not null check (document in ('terms-of-service', 'data-processing-agreement', 'acceptable-use-policy')),
  version text not null check (version ~ '^[0-9]{1,3}\.[0-9]{1,3}$'),
  accepted_at timestamptz not null default now(),
  constraint legal_acceptances_once unique nulls not distinct (user_id, organisation_id, document, version)
);
comment on table public.legal_acceptances is
  'Evidence of acceptance of the legal pages (/legal). Written only by accept_legal_documents(); never updated.';

create index legal_acceptances_user_idx on public.legal_acceptances (user_id, document, version);
create index legal_acceptances_org_idx on public.legal_acceptances (organisation_id);

alter table public.legal_acceptances enable row level security;

-- People see their own acceptances; people who manage the business see the business's.
create policy legal_acceptances_select on public.legal_acceptances
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or coalesce(organisation_id in (select private.rls_permission_orgs('org.manage')), false)
  );

revoke all on public.legal_acceptances from anon, authenticated;
grant select on public.legal_acceptances to authenticated;

-- Records acceptance of one or more documents at a version. With an organisation, the
-- person must be able to manage it (accepting for the business); the acceptable use
-- policy may be accepted with or without one. Demo (anonymous) sessions are refused.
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
  on conflict on constraint legal_acceptances_once do nothing;
end;
$$;
revoke all on function public.accept_legal_documents(text[], text, uuid) from public, anon;
grant execute on function public.accept_legal_documents(text[], text, uuid) to authenticated;
