-- F&B Hub · Phase 3 · SOP Library: versions, approval, publication, acknowledgement
--
-- Workflow: draft → in_review → published (previous published → superseded),
-- or in_review → rejected → (edited) draft. Content is editable only while a
-- draft. Status changes happen only through public.sop_transition().

create table public.sop_categories (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organisation_id, name),
  unique (id, organisation_id)
);

create table public.sop_documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  category_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  owner_id uuid default auth.uid() references auth.users (id) on delete set null,
  review_due_on date,
  current_version_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (category_id, organisation_id) references public.sop_categories (id, organisation_id)
    on delete set null (category_id)
);

create table public.sop_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  document_id uuid not null,
  version_no int not null check (version_no > 0),
  status text not null default 'draft'
    check (status in ('draft', 'in_review', 'published', 'superseded', 'rejected')),
  body text not null default '' check (char_length(body) <= 50000),
  change_summary text check (change_summary is null or char_length(change_summary) <= 500),
  requires_acknowledgement boolean not null default true,
  target_role_ids uuid[] not null default '{}',
  target_location_ids uuid[] not null default '{}',
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decision_comment text check (decision_comment is null or char_length(decision_comment) <= 1000),
  published_at timestamptz,
  unique (document_id, version_no),
  unique (id, organisation_id),
  foreign key (document_id, organisation_id) references public.sop_documents (id, organisation_id) on delete cascade
);

alter table public.sop_documents
  add foreign key (current_version_id) references public.sop_versions (id) on delete set null;

-- At most one working copy (draft, in review or rejected) per document.
create unique index sop_versions_one_working_copy
  on public.sop_versions (document_id) where status in ('draft', 'in_review', 'rejected');

create table public.sop_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version_id uuid not null,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  unique (version_id, user_id),
  foreign key (version_id, organisation_id) references public.sop_versions (id, organisation_id) on delete cascade
);

create index sop_categories_org_idx on public.sop_categories (organisation_id);
create index sop_documents_org_idx on public.sop_documents (organisation_id);
create index sop_documents_category_idx on public.sop_documents (category_id);
create index sop_documents_current_idx on public.sop_documents (current_version_id);
create index sop_versions_document_idx on public.sop_versions (document_id);
create index sop_versions_org_status_idx on public.sop_versions (organisation_id, status);
create index sop_acknowledgements_version_idx on public.sop_acknowledgements (version_id);
create index sop_acknowledgements_user_idx on public.sop_acknowledgements (user_id);
create index sop_acknowledgements_org_idx on public.sop_acknowledgements (organisation_id);

create trigger sop_documents_set_updated_at before update on public.sop_documents
  for each row execute function private.set_updated_at();
create trigger sop_versions_set_updated_at before update on public.sop_versions
  for each row execute function private.set_updated_at();

-- Content can change only while the version is a draft (or rejected → back to draft).
create or replace function private.sop_version_before_update()
returns trigger
language plpgsql
security invoker -- must run as the caller so current_user identifies direct client edits
set search_path = ''
as $$
begin
  -- Workflow changes run inside sop_transition() as its owner; only direct
  -- client edits (role "authenticated") are restricted here.
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.status not in ('draft', 'rejected') then
    raise exception 'Only drafts can be edited. Start a new version instead.' using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status then
    raise exception 'Use the review workflow to change status.' using errcode = 'P0001';
  end if;
  if old.status = 'rejected' then
    new.status := 'draft';
    new.decided_by := null;
    new.decided_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.sop_version_before_update() from public;
create trigger sop_versions_before_update before update on public.sop_versions
  for each row execute function private.sop_version_before_update();

create trigger sop_documents_audit after insert or update on public.sop_documents
  for each row execute function private.audit_row_change('organisation_id');
create trigger sop_versions_audit after insert or update on public.sop_versions
  for each row execute function private.audit_row_change('organisation_id');
create trigger sop_acknowledgements_audit after insert on public.sop_acknowledgements
  for each row execute function private.audit_row_change('organisation_id');

-- Who must acknowledge a version.
create or replace function private.sop_ack_required(p_version uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.sop_versions v
    join public.sop_documents d on d.id = v.document_id and d.current_version_id = v.id and d.archived_at is null
    join public.memberships m on m.organisation_id = v.organisation_id and m.user_id = p_user and m.status = 'active'
    where v.id = p_version
      and v.status = 'published'
      and v.requires_acknowledgement
      and (cardinality(v.target_role_ids) = 0 or m.role_id = any (v.target_role_ids))
      and (
        cardinality(v.target_location_ids) = 0
        or exists (select 1 from public.role_permissions rp
                   where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
        or exists (select 1 from public.employee_assignments ea
                   where ea.membership_id = m.id and ea.location_id = any (v.target_location_ids))
      )
  );
$$;

revoke all on function private.sop_ack_required(uuid, uuid) from public;
grant execute on function private.sop_ack_required(uuid, uuid) to authenticated;

-- Row Level Security --------------------------------------------------------------
alter table public.sop_categories enable row level security;
alter table public.sop_documents enable row level security;
alter table public.sop_versions enable row level security;
alter table public.sop_acknowledgements enable row level security;

revoke all on public.sop_categories, public.sop_documents, public.sop_versions, public.sop_acknowledgements
  from anon, authenticated;
grant select on public.sop_categories, public.sop_documents, public.sop_versions, public.sop_acknowledgements
  to authenticated;
grant insert (organisation_id, name) on public.sop_categories to authenticated;
grant update (name, archived_at) on public.sop_categories to authenticated;
grant insert (organisation_id, category_id, title, review_due_on) on public.sop_documents to authenticated;
grant update (category_id, title, review_due_on, archived_at) on public.sop_documents to authenticated;
grant insert (organisation_id, document_id, version_no, body, change_summary, requires_acknowledgement,
  target_role_ids, target_location_ids) on public.sop_versions to authenticated;
grant update (body, change_summary, requires_acknowledgement, target_role_ids, target_location_ids)
  on public.sop_versions to authenticated;
grant insert (organisation_id, version_id) on public.sop_acknowledgements to authenticated;

create policy "Members can view SOP categories"
  on public.sop_categories for select to authenticated
  using ((select private.module_member(organisation_id, 'sop_library')));
create policy "Editors can manage SOP categories"
  on public.sop_categories for insert to authenticated
  with check ((select private.module_member(organisation_id, 'sop_library'))
              and (select private.has_permission(organisation_id, 'sops.edit')));
create policy "Editors can update SOP categories"
  on public.sop_categories for update to authenticated
  using ((select private.has_permission(organisation_id, 'sops.edit')))
  with check ((select private.has_permission(organisation_id, 'sops.edit')));

create policy "Members can view SOP documents"
  on public.sop_documents for select to authenticated
  using ((select private.module_member(organisation_id, 'sop_library')));
create policy "Editors can create SOP documents"
  on public.sop_documents for insert to authenticated
  with check ((select private.module_member(organisation_id, 'sop_library'))
              and (select private.has_permission(organisation_id, 'sops.edit')));
create policy "Editors can update SOP documents"
  on public.sop_documents for update to authenticated
  using ((select private.module_member(organisation_id, 'sop_library'))
         and (select private.has_permission(organisation_id, 'sops.edit')))
  with check ((select private.has_permission(organisation_id, 'sops.edit')));

-- Published and superseded versions are visible to everyone; working copies to editors/approvers.
create policy "Members can view published versions; editors see working copies"
  on public.sop_versions for select to authenticated
  using (
    (select private.module_member(organisation_id, 'sop_library'))
    and (
      status in ('published', 'superseded')
      or (select private.has_permission(organisation_id, 'sops.edit'))
      or (select private.has_permission(organisation_id, 'sops.approve'))
    )
  );
create policy "Editors can start new versions"
  on public.sop_versions for insert to authenticated
  with check ((select private.module_member(organisation_id, 'sop_library'))
              and (select private.has_permission(organisation_id, 'sops.edit')));
create policy "Editors can edit drafts"
  on public.sop_versions for update to authenticated
  using ((select private.module_member(organisation_id, 'sop_library'))
         and (select private.has_permission(organisation_id, 'sops.edit')))
  with check ((select private.has_permission(organisation_id, 'sops.edit')));

create policy "People see their own acknowledgements; managers see all"
  on public.sop_acknowledgements for select to authenticated
  using (
    (select private.module_member(organisation_id, 'sop_library'))
    and (
      user_id = (select auth.uid())
      or (select private.has_permission(organisation_id, 'sops.edit'))
      or (select private.has_permission(organisation_id, 'sops.approve'))
    )
  );
create policy "People acknowledge procedures that apply to them"
  on public.sop_acknowledgements for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select private.module_member(organisation_id, 'sop_library'))
    and private.sop_ack_required(version_id, (select auth.uid()))
  );

-- Workflow RPC -----------------------------------------------------------------
create or replace function public.sop_transition(p_version_id uuid, p_action text, p_comment text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.sop_versions;
  v_title text;
  v_user uuid;
  v_member record;
begin
  select * into v from public.sop_versions where id = p_version_id for update;
  if not found or not private.module_member(v.organisation_id, 'sop_library') then
    raise exception 'Procedure not found.' using errcode = 'P0001';
  end if;
  select title into v_title from public.sop_documents where id = v.document_id;

  if p_action = 'submit' then
    if not private.has_permission(v.organisation_id, 'sops.edit') then
      raise exception 'You don''t have permission to submit procedures.' using errcode = '42501';
    end if;
    if v.status not in ('draft', 'rejected') then
      raise exception 'Only drafts can be submitted for review.' using errcode = 'P0001';
    end if;
    if char_length(btrim(v.body)) < 10 then
      raise exception 'Write the procedure before submitting it.' using errcode = 'P0001';
    end if;
    update public.sop_versions
      set status = 'in_review', submitted_by = (select auth.uid()), submitted_at = now(),
          decided_by = null, decided_at = null, decision_comment = null
      where id = v.id;
    for v_user in select * from private.members_with_permission(v.organisation_id, 'sops.approve') loop
      perform private.notify(v.organisation_id, v_user, 'sop.review_requested',
        'Procedure awaiting approval: ' || v_title, coalesce(v.change_summary, ''), '/sops/' || v.document_id);
    end loop;

  elsif p_action in ('approve', 'reject') then
    if not private.has_permission(v.organisation_id, 'sops.approve') then
      raise exception 'You don''t have permission to approve procedures.' using errcode = '42501';
    end if;
    if v.status <> 'in_review' then
      raise exception 'Only procedures in review can be approved or rejected.' using errcode = 'P0001';
    end if;

    if p_action = 'reject' then
      if nullif(btrim(p_comment), '') is null then
        raise exception 'Explain what needs to change.' using errcode = 'P0001';
      end if;
      update public.sop_versions
        set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(),
            decision_comment = left(btrim(p_comment), 1000)
        where id = v.id;
      perform private.notify(v.organisation_id, v.submitted_by, 'sop.rejected',
        'Changes requested: ' || v_title, btrim(p_comment), '/sops/' || v.document_id);
    else
      update public.sop_versions set status = 'superseded'
        where document_id = v.document_id and status = 'published';
      update public.sop_versions
        set status = 'published', decided_by = (select auth.uid()), decided_at = now(),
            decision_comment = nullif(left(btrim(coalesce(p_comment, '')), 1000), ''), published_at = now()
        where id = v.id;
      update public.sop_documents set current_version_id = v.id where id = v.document_id;

      for v_member in
        select m.user_id from public.memberships m
        where m.organisation_id = v.organisation_id and m.status = 'active'
      loop
        if private.sop_ack_required(v.id, v_member.user_id) then
          perform private.notify(v.organisation_id, v_member.user_id, 'sop.published',
            'Please read: ' || v_title,
            coalesce(v.change_summary, 'A procedure you follow has been updated.'), '/sops/' || v.document_id);
        end if;
      end loop;
    end if;
  else
    raise exception 'Unknown action.' using errcode = 'P0001';
  end if;

  return (select status from public.sop_versions where id = v.id);
end;
$$;

revoke all on function public.sop_transition(uuid, text, text) from public, anon;
grant execute on function public.sop_transition(uuid, text, text) to authenticated;

-- Acknowledgement progress for a version (managers only; RLS applies).
create or replace function public.sop_acknowledgement_status(p_version_id uuid)
returns table (user_id uuid, full_name text, email text, acknowledged_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.user_id, coalesce(p.preferred_name, p.full_name), p.email::text, a.acknowledged_at
  from public.sop_versions v
  join public.memberships m on m.organisation_id = v.organisation_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  left join public.sop_acknowledgements a on a.version_id = v.id and a.user_id = m.user_id
  where v.id = p_version_id
    and (private.has_permission(v.organisation_id, 'sops.edit') or private.has_permission(v.organisation_id, 'sops.approve'))
    and private.sop_ack_required(v.id, m.user_id)
  order by a.acknowledged_at nulls first, p.full_name;
$$;

revoke all on function public.sop_acknowledgement_status(uuid) from public, anon;
grant execute on function public.sop_acknowledgement_status(uuid) to authenticated;
