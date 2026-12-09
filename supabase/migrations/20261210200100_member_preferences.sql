-- Taventra Hub · Workspace foundation W2 · Personal workspace preferences (10/12/2026)
--
-- One small JSON document per person and surface: the order and hidden cards of their dashboard,
-- their phone tabs, shortcuts, landing page or a page's view options. A preference is only a
-- presentation choice: the app applies it to the items the person is already allowed
-- (applyPreference in src/core/workspace-prefs.ts) and nothing in the database reads it for
-- access. Each person reads and writes only their own rows, in businesses where their membership
-- is active. Nobody else, including the owner, can read them. Deleting the person
-- (delete_member) or their membership removes them.

create table public.member_preferences (
  membership_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  surface text not null
    check (surface ~ '^(dashboard|phone_tabs|shortcuts|landing|page:[a-z0-9][a-z0-9_/-]{0,119})$'),
  schema_version integer not null default 1 check (schema_version between 1 and 1000),
  doc jsonb not null default '{}'::jsonb
    check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 16384),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (membership_id, surface),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
comment on table public.member_preferences is
  'A person''s own workspace layout choices (order/hidden keys per surface). Presentation only: never read for access.';
create index member_preferences_membership_org_idx on public.member_preferences (membership_id, organisation_id);
create index member_preferences_organisation_idx on public.member_preferences (organisation_id);
create trigger member_preferences_set_updated_at before update on public.member_preferences
  for each row execute function private.set_updated_at();

alter table public.member_preferences enable row level security;
revoke all on public.member_preferences from public, anon, authenticated;
grant select, delete on public.member_preferences to authenticated;
grant insert (membership_id, organisation_id, surface, schema_version, doc) on public.member_preferences to authenticated;
grant update (schema_version, doc) on public.member_preferences to authenticated;

create policy "People read their own preferences"
  on public.member_preferences for select to authenticated
  using ((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a));
create policy "People add their own preferences"
  on public.member_preferences for insert to authenticated
  with check ((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a));
create policy "People change their own preferences"
  on public.member_preferences for update to authenticated
  using ((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a))
  with check ((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a));
create policy "People remove their own preferences"
  on public.member_preferences for delete to authenticated
  using ((organisation_id, membership_id) in (select a.organisation_id, a.membership_id from private.rls_my_memberships() a));

-- Save (insert or replace) the signed-in person's own preference for one surface in one business.
-- SECURITY INVOKER: RLS and the column grants above still apply; the membership is the caller's own.
create or replace function public.save_my_preference(
  p_org uuid, p_surface text, p_doc jsonb, p_schema_version integer default 1)
returns void
language plpgsql
set search_path = ''
as $$
declare v_membership uuid;
begin
  select a.membership_id into v_membership from private.rls_my_memberships() a where a.organisation_id = p_org;
  if v_membership is null then
    raise exception 'You are not a member of this business.' using errcode = '42501';
  end if;
  insert into public.member_preferences (membership_id, organisation_id, surface, schema_version, doc)
  values (v_membership, p_org, p_surface, coalesce(p_schema_version, 1), p_doc)
  on conflict (membership_id, surface)
  do update set doc = excluded.doc, schema_version = excluded.schema_version;
end;
$$;
revoke all on function public.save_my_preference(uuid, text, jsonb, integer) from public, anon;
grant execute on function public.save_my_preference(uuid, text, jsonb, integer) to authenticated;

-- delete_member keeps the membership row (marked deleted); remove the person's preferences then.
create or replace function private.membership_deleted_clear_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.member_preferences where membership_id = new.id;
  return null;
end;
$$;
revoke all on function private.membership_deleted_clear_preferences() from public, anon, authenticated;
create trigger memberships_deleted_clear_preferences
  after update of deleted_at on public.memberships
  for each row when (new.deleted_at is not null and old.deleted_at is null)
  execute function private.membership_deleted_clear_preferences();
