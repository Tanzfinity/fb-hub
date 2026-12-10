-- Taventra Hub · HR staff documents (owner, 10/12/2026).
--   * private.staff_documents: right-to-work copies, contracts and other HR documents per person,
--     reached only through hr_* functions. HR managers (hr.view + two-step sign-in, private.hr_can)
--     add, open and remove; the person can list and open their own. Leave and sickness documents
--     are deliberately not supported (owner decision: staff must not upload them).
--   * Files in the private bucket staff-docs at {org}/{membership}/{uuid}.{ext}.
--   * Every add, list (by someone other than the person), open, removal and purge goes to
--     private.hr_access_log with the document id and type only (no titles or paths).
--   * Retention: right to work 2 years after employment ends (GOV.UK), contracts and other
--     documents 6 years after ([A] limitation period). Employment end = memberships.ends_on, else
--     the day the person was deleted. The daily sweep deletes due records and queues their files in
--     private.storage_purge_queue; the storage-purge Edge Function (service role) deletes the
--     files, because storage files cannot be deleted from SQL.
--   * "Check again on" dates: HR managers are notified once, 28 days ahead.

-- Access log: new actions ------------------------------------------------------------------
alter table private.hr_access_log drop constraint hr_access_log_action_check;
alter table private.hr_access_log add constraint hr_access_log_action_check check (action in
  ('view_details', 'reveal_ni', 'update_details', 'view_pay', 'set_pay', 'export_payroll', 'view_pay_list',
   'view_documents', 'add_document', 'open_document', 'remove_document', 'purge_document'));

-- Generic queue of storage files to delete (read by the storage-purge Edge Function) ----------
create table private.storage_purge_queue (
  id bigint generated always as identity primary key,
  bucket_id text not null check (bucket_id in ('staff-docs')),
  path text not null check (char_length(path) between 3 and 400),
  queued_at timestamptz not null default now(),
  done_at timestamptz
);
create unique index storage_purge_queue_pending_idx on private.storage_purge_queue (bucket_id, path) where done_at is null;
create index storage_purge_queue_done_idx on private.storage_purge_queue (done_at) where done_at is not null;
alter table private.storage_purge_queue enable row level security;
revoke all on private.storage_purge_queue from public, anon, authenticated;

-- Documents ---------------------------------------------------------------------------------
create table private.staff_documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null references public.memberships (id) on delete cascade,
  kind text not null check (kind in ('right_to_work', 'contract', 'other')),
  title text not null check (char_length(title) between 2 and 120),
  path text not null unique,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  check_again_on date check (check_again_on is null or check_again_on between date '2000-01-01' and date '2100-12-31'),
  reminded_on date,
  uploaded_by uuid,
  uploaded_at timestamptz not null default now()
);
create index staff_documents_member_idx on private.staff_documents (membership_id, uploaded_at desc);
create index staff_documents_org_idx on private.staff_documents (organisation_id);
create index staff_documents_check_idx on private.staff_documents (check_again_on)
  where check_again_on is not null and reminded_on is null;
alter table private.staff_documents enable row level security;
revoke all on private.staff_documents from public, anon, authenticated;
comment on table private.staff_documents is
  'HR documents per person (right to work, contract, other). Files in the private staff-docs bucket ({org}/{membership}/{uuid}.{ext}). Reached only through hr_documents_list / hr_add_document / hr_open_document / hr_remove_document. No leave or health documents.';

-- Set-based helpers for the storage policies (evaluated once per statement) ------------------
create or replace function private.rls_hr_document_orgs()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organisation_id from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and private.hr_can(m.organisation_id, 'hr.view');
$$;
revoke all on function private.rls_hr_document_orgs() from public, anon;
grant execute on function private.rls_hr_document_orgs() to authenticated;

create or replace function private.rls_staff_document_paths()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select d.path from private.staff_documents d
  where d.organisation_id in (select private.rls_hr_document_orgs());
$$;
revoke all on function private.rls_staff_document_paths() from public, anon;
grant execute on function private.rls_staff_document_paths() to authenticated;

-- Functions ---------------------------------------------------------------------------------
create or replace function public.hr_documents_list(p_membership uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_self boolean;
  v_out jsonb;
begin
  select organisation_id into v_org from public.memberships where id = p_membership;
  if v_org is null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  v_self := private.my_membership(v_org) is not distinct from p_membership
            and private.module_member(v_org, 'hr_pay');
  if not v_self and not private.hr_can(v_org, 'hr.view') then
    raise exception 'You cannot see these documents.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'kind', d.kind, 'title', d.title, 'mime', d.mime,
           'check_again_on', d.check_again_on, 'uploaded_at', d.uploaded_at,
           'uploaded_by_name', coalesce(nullif(p.preferred_name, ''), p.full_name))
         order by d.uploaded_at desc, d.id), '[]'::jsonb)
  into v_out
  from private.staff_documents d
  left join public.profiles p on p.id = d.uploaded_by
  where d.membership_id = p_membership;
  if not v_self then
    perform private.hr_log(v_org, p_membership, 'view_documents', null);
  end if;
  return v_out;
end;
$$;

create or replace function public.hr_add_document(p_membership uuid, p_kind text, p_title text,
                                                  p_path text, p_check_again_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id uuid;
  v_title text := btrim(coalesce(p_title, ''));
  v_ext text;
begin
  select organisation_id into v_org from public.memberships where id = p_membership and deleted_at is null;
  if v_org is null then
    raise exception 'Person not found.' using errcode = 'P0002';
  end if;
  if not private.hr_can(v_org, 'hr.view') then
    raise exception 'You cannot add documents for this person.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('right_to_work', 'contract', 'other') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  if char_length(v_title) not between 2 and 120 then
    raise exception 'Give the document a title (2 to 120 characters).' using errcode = 'P0001';
  end if;
  -- The file must sit in this person's folder with a generated name.
  if p_path is null
     or p_path !~ ('^' || v_org::text || '/' || p_membership::text
                   || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'That file could not be attached.' using errcode = 'P0001';
  end if;
  v_ext := substring(p_path from '\.([a-z]+)$');
  insert into private.staff_documents (organisation_id, membership_id, kind, title, path, mime, check_again_on, uploaded_by)
  values (v_org, p_membership, p_kind, v_title, p_path,
          case v_ext when 'pdf' then 'application/pdf' when 'png' then 'image/png'
                     when 'webp' then 'image/webp' else 'image/jpeg' end,
          p_check_again_on, (select auth.uid()))
  returning id into v_id;
  perform private.hr_log(v_org, p_membership, 'add_document', jsonb_build_object('document_id', v_id, 'kind', p_kind));
  return v_id;
end;
$$;

create or replace function public.hr_open_document(p_document uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d private.staff_documents;
  v_self boolean;
begin
  select * into d from private.staff_documents where id = p_document;
  if d.id is null then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
  v_self := private.my_membership(d.organisation_id) is not distinct from d.membership_id
            and private.module_member(d.organisation_id, 'hr_pay');
  if not v_self and not private.hr_can(d.organisation_id, 'hr.view') then
    raise exception 'You cannot open this document.' using errcode = '42501';
  end if;
  if not v_self then
    perform private.hr_log(d.organisation_id, d.membership_id, 'open_document',
                           jsonb_build_object('document_id', d.id, 'kind', d.kind));
  end if;
  return d.path;
end;
$$;

create or replace function public.hr_remove_document(p_document uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d private.staff_documents;
begin
  select * into d from private.staff_documents where id = p_document for update;
  if d.id is null then
    raise exception 'Document not found.' using errcode = 'P0002';
  end if;
  if not private.hr_can(d.organisation_id, 'hr.view') then
    raise exception 'You cannot remove this document.' using errcode = '42501';
  end if;
  delete from private.staff_documents where id = d.id;
  insert into private.storage_purge_queue (bucket_id, path) values ('staff-docs', d.path)
  on conflict (bucket_id, path) where done_at is null do nothing;
  perform private.hr_log(d.organisation_id, d.membership_id, 'remove_document',
                         jsonb_build_object('document_id', d.id, 'kind', d.kind));
  -- The caller removes the file at once (the storage policy allows unreferenced files only);
  -- the queue is the backstop.
  return d.path;
end;
$$;

revoke all on function public.hr_documents_list(uuid) from public, anon;
revoke all on function public.hr_add_document(uuid, text, text, text, date) from public, anon;
revoke all on function public.hr_open_document(uuid) from public, anon;
revoke all on function public.hr_remove_document(uuid) from public, anon;
grant execute on function public.hr_documents_list(uuid) to authenticated;
grant execute on function public.hr_add_document(uuid, text, text, text, date) to authenticated;
grant execute on function public.hr_open_document(uuid) to authenticated;
grant execute on function public.hr_remove_document(uuid) to authenticated;

-- Purge queue access for the storage-purge Edge Function (service role only) -----------------
create or replace function public.storage_purge_due(p_limit integer)
returns table (id bigint, bucket_id text, path text)
language sql
stable
security definer
set search_path = ''
as $$
  -- Never a file a record still refers to.
  select q.id, q.bucket_id, q.path from private.storage_purge_queue q
  where q.done_at is null
    and not (q.bucket_id = 'staff-docs' and exists (select 1 from private.staff_documents d where d.path = q.path))
  order by q.id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000);
$$;

create or replace function public.storage_purge_done(p_ids bigint[])
returns void
language sql
security definer
set search_path = ''
as $$
  update private.storage_purge_queue set done_at = now() where id = any (p_ids) and done_at is null;
$$;

revoke all on function public.storage_purge_due(integer) from public, anon, authenticated;
revoke all on function public.storage_purge_done(bigint[]) from public, anon, authenticated;
grant execute on function public.storage_purge_due(integer) to service_role;
grant execute on function public.storage_purge_done(bigint[]) to service_role;

-- Daily sweep: retention and "check again" reminders ----------------------------------------
create or replace function private.staff_documents_sweep(p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_purged int := 0;
  v_reminded int := 0;
  r record;
begin
  with ended as (
    select m.id, coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as ended_on
    from public.memberships m
    where m.ends_on is not null or m.deleted_at is not null
  ), due as (
    select sd.id from private.staff_documents sd
    join ended e on e.id = sd.membership_id
    where e.ended_on + case when sd.kind = 'right_to_work' then interval '2 years' else interval '6 years' end < v_today
    order by sd.uploaded_at, sd.id
    limit greatest(coalesce(p_limit, 500), 1)
    for update of sd skip locked
  ), gone as (
    delete from private.staff_documents sd using due where sd.id = due.id
    returning sd.id, sd.organisation_id, sd.membership_id, sd.kind, sd.path
  ), queued as (
    insert into private.storage_purge_queue (bucket_id, path)
    select 'staff-docs', g.path from gone g
    on conflict (bucket_id, path) where done_at is null do nothing
  ), logged as (
    insert into private.hr_access_log (organisation_id, actor_id, membership_id, action, detail)
    select g.organisation_id, null, g.membership_id, 'purge_document',
           jsonb_build_object('document_id', g.id, 'kind', g.kind)
    from gone g
  )
  select count(*) into v_purged from gone;

  for r in
    select sd.id, sd.organisation_id, sd.membership_id, sd.title, sd.check_again_on,
           coalesce(nullif(p.preferred_name, ''), p.full_name, 'A team member') as person
    from private.staff_documents sd
    join public.memberships m on m.id = sd.membership_id and m.deleted_at is null and m.status = 'active'
    left join public.profiles p on p.id = m.user_id
    where sd.check_again_on is not null and sd.reminded_on is null
      and sd.check_again_on <= v_today + 28
    order by sd.check_again_on, sd.id
    limit greatest(coalesce(p_limit, 500), 1)
    for update of sd skip locked
  loop
    perform private.notify(r.organisation_id, u, 'hr.document_check_due', 'Document check due',
              r.person || ': "' || r.title || '" needs checking again by ' || to_char(r.check_again_on, 'DD/MM/YYYY') || '.',
              '/staff/' || r.membership_id, true)
    from private.members_with_permission(r.organisation_id, 'hr.view') u;
    update private.staff_documents set reminded_on = v_today where id = r.id;
    v_reminded := v_reminded + 1;
  end loop;

  delete from private.storage_purge_queue where done_at < now() - interval '30 days';
  return jsonb_build_object('purged', v_purged, 'reminded', v_reminded);
end;
$$;
revoke all on function private.staff_documents_sweep(integer) from public, anon, authenticated;

insert into private.notification_kind_modules (kind_prefix, module_key) values ('hr', 'hr_pay')
on conflict (kind_prefix) do nothing;

select cron.unschedule(j.jobid) from cron.job j where j.jobname = 'staff-documents-sweep';
select cron.schedule('staff-documents-sweep', '13 5 * * *', 'select private.staff_documents_sweep(500)');

-- Storage: private bucket ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-docs', 'staff-docs', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "HR managers can upload staff documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'staff-docs'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_hr_document_orgs()), false)
    and exists (select 1 from public.memberships m
                where m.id = private.try_uuid((storage.foldername(name))[2])
                  and m.organisation_id = private.try_uuid((storage.foldername(name))[1])
                  and m.deleted_at is null)
  );

create policy "HR managers and the person can view staff documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'staff-docs'
    and (
      coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_hr_document_orgs()), false)
      or coalesce((private.try_uuid((storage.foldername(name))[1]), private.try_uuid((storage.foldername(name))[2])) in (
           select m.organisation_id, m.id from public.memberships m
           where m.user_id = (select auth.uid()) and m.deleted_at is null), false)
    )
  );

-- Only files no document record refers to (removed, purged or an abandoned upload).
create policy "HR managers can delete unused staff documents"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'staff-docs'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_hr_document_orgs()), false)
    and not coalesce(name in (select private.rls_staff_document_paths()), false)
  );
