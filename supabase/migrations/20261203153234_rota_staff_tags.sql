-- Taventra Hub · Rota R4 · Staff tags for planning ("Key holder", "Cocktail
-- trained", "Weekend only" …). A rota manager creates tags and puts them on
-- people, then filters, groups or spotlights the rota board by tag. Tags are
-- planning labels, not HR records: only people who plan the rota see them.
-- Do not use them for sensitive personal data (the settings page says so).
create table public.rota_tags (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  colour text not null default 'slate'
    check (colour in ('teal', 'blue', 'violet', 'pink', 'red', 'orange', 'amber', 'green', 'slate')),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organisation_id, name),
  unique (id, organisation_id)
);
create index rota_tags_created_by_idx on public.rota_tags (created_by);

create table public.rota_tag_members (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  tag_id uuid not null,
  membership_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tag_id, membership_id),
  foreign key (tag_id, organisation_id) references public.rota_tags (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index rota_tag_members_org_idx on public.rota_tag_members (organisation_id);
create index rota_tag_members_member_idx on public.rota_tag_members (membership_id);

alter table public.rota_tags enable row level security;
alter table public.rota_tag_members enable row level security;
revoke all on public.rota_tags, public.rota_tag_members from public, anon, authenticated;
grant select, delete on public.rota_tags, public.rota_tag_members to authenticated;
grant insert (organisation_id, name, colour) on public.rota_tags to authenticated;
grant update (name, colour) on public.rota_tags to authenticated;
grant insert (organisation_id, tag_id, membership_id) on public.rota_tag_members to authenticated;

create policy "Rota planners see tags"
  on public.rota_tags for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
  );
create policy "Rota planners add tags"
  on public.rota_tags for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
  );
create policy "Rota planners change tags"
  on public.rota_tags for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
  )
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
  );
create policy "Rota planners remove tags"
  on public.rota_tags for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
  );

create policy "Rota planners see who has a tag"
  on public.rota_tag_members for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
  );
create policy "Rota planners tag the people they manage"
  on public.rota_tag_members for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
  );
create policy "Rota planners untag the people they manage"
  on public.rota_tag_members for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
  );
