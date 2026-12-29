-- Taventra Hub · Files of a case (plan "HR: the 7 pillars", task 5).
--  * Private bucket hr-case-files, {business}/{case}/{random}.{ext}: no name of a person or of the file in the path.
--  * Uploading: only into a case the person may open. Reading: only a file this person opened through hr_case_open_file() in
--    the last 2 minutes, so nothing is read from Storage without a line in the case's own log.
--  * Nobody can delete or list from the app. Removed files, files of a deleted case and uploads that were never added go through
--    private.storage_purge_queue.
--  * storage_purge_due(): previous version 20261213001900 (or later; read from the database).
-- Test: supabase/tests/hr_cases_test.sql.
create table private.hr_case_files (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.hr_cases (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  path text not null unique,
  mime text not null,
  by_user uuid not null,
  by_name text not null,
  added_on date not null
);
create index hr_case_files_case_idx on private.hr_case_files (case_id);
create index hr_case_files_org_idx on private.hr_case_files (organisation_id);
alter table private.hr_case_files enable row level security;
revoke all on private.hr_case_files from public, anon, authenticated, service_role;

alter table private.storage_purge_queue drop constraint storage_purge_queue_bucket_id_check;
alter table private.storage_purge_queue add constraint storage_purge_queue_bucket_id_check check (bucket_id ~ '^[a-z][a-z0-9-]{2,60}$');

create or replace function private.hr_case_files_of(p_case uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'mime', f.mime, 'by', f.by_name, 'on', f.added_on) order by f.added_on desc, f.title, f.id), '[]'::jsonb)
  from private.hr_case_files f where f.case_id = p_case;
$$;

create function public.hr_case_add_file(p_case uuid, p_title text, p_path text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c private.hr_cases := private.hr_case_get(p_case, true);
  v_title text := btrim(coalesce(p_title, ''));
  v_id uuid;
begin
  if char_length(v_title) not between 2 and 120 then raise exception 'Give the file a name (2 to 120 characters).' using errcode = 'P0001'; end if;
  if p_path is null or p_path !~ ('^' || c.organisation_id || '/' || c.id || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-case-files' and o.name = p_path)
     or exists (select 1 from private.hr_case_files f where f.path = p_path) then
    raise exception 'That file could not be attached.' using errcode = 'P0001';
  end if;
  if (select count(*) from private.hr_case_files where case_id = c.id) >= 200 then raise exception 'This case has 200 files, the most it can hold.' using errcode = 'P0001'; end if;
  insert into private.hr_case_files (case_id, organisation_id, title, path, mime, by_user, by_name, added_on)
  values (c.id, c.organisation_id, v_title, p_path,
          case substring(p_path from '\.([a-z]+)$') when 'pdf' then 'application/pdf' when 'png' then 'image/png' when 'webp' then 'image/webp' else 'image/jpeg' end,
          (select auth.uid()), private.hr_case_name((select auth.uid())), private.org_today(c.organisation_id))
  returning id into v_id;
  perform private.hr_case_write_log(c.id, c.organisation_id, 'file_added', v_title);
  return v_id;
end;
$$;

-- Gives the path for a short signed link, after writing the opening in the log.
create function public.hr_case_open_file(p_file uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare f private.hr_case_files; c private.hr_cases;
begin
  select * into f from private.hr_case_files where id = p_file;
  c := private.hr_case_get(f.case_id, false);       -- no file: the same "Not found."
  perform private.hr_case_write_log(c.id, c.organisation_id, 'file_opened', f.title, f.id);
  return f.path;
end;
$$;

create function public.hr_case_remove_file(p_file uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare f private.hr_case_files; c private.hr_cases;
begin
  select * into f from private.hr_case_files where id = p_file;
  c := private.hr_case_get(f.case_id, true);
  if private.hr_held(c.organisation_id, 'cases', c.id, null) then raise exception 'This case is kept for a claim, so its files stay.' using errcode = 'P0001'; end if;
  delete from private.hr_case_files where id = f.id;
  perform private.hr_case_write_log(c.id, c.organisation_id, 'file_removed', f.title);
end;
$$;

-- However a file record goes (by hand, with its case, or with the business), the file itself is queued.
create function private.tg_hr_case_file_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.storage_purge_queue (bucket_id, path) values ('hr-case-files', old.path) on conflict (bucket_id, path) where done_at is null do nothing;
  return null;
end;
$$;
create trigger hr_case_files_gone after delete on private.hr_case_files for each row execute function private.tg_hr_case_file_gone();

-- Storage: set-based, asked once per statement ------------------------------------------------------------------------
create function private.rls_hr_case_folders()
returns setof text
language sql stable security definer set search_path = '' as $$
  select c.organisation_id || '/' || c.id from private.hr_cases c
  where c.state = 'open' and c.id in (select h.case_id from private.hr_case_handlers h where h.user_id = (select auth.uid()) and h.removed_on is null)
    and private.hr_can_open_case(c.id);
$$;
create function private.rls_hr_case_files_opened()
returns setof text
language sql stable security definer set search_path = '' as $$
  select f.path from private.hr_case_log g join private.hr_case_files f on f.id = g.file_id and f.case_id = g.case_id
  where g.actor_id = (select auth.uid()) and g.action = 'file_opened' and g.at > now() - interval '2 minutes' and private.hr_can_open_case(g.case_id);
$$;
create index hr_case_log_actor_idx on private.hr_case_log (actor_id, at desc) where action = 'file_opened';
revoke all on function private.rls_hr_case_folders(), private.rls_hr_case_files_opened() from public, anon;
grant execute on function private.rls_hr_case_folders(), private.rls_hr_case_files_opened() to authenticated;
revoke all on function private.tg_hr_case_file_gone() from public, anon, authenticated;
revoke all on function public.hr_case_add_file(uuid, text, text), public.hr_case_open_file(uuid), public.hr_case_remove_file(uuid) from public, anon;
grant execute on function public.hr_case_add_file(uuid, text, text), public.hr_case_open_file(uuid), public.hr_case_remove_file(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hr-case-files', 'hr-case-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "Case handlers can upload to their open cases"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-case-files'
    and coalesce((storage.foldername(name))[1] || '/' || (storage.foldername(name))[2] in (select private.rls_hr_case_folders()), false)
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$');
create policy "Case handlers can read a file they just opened"
  on storage.objects for select to authenticated
  using (bucket_id = 'hr-case-files' and name in (select private.rls_hr_case_files_opened()));

create or replace function public.storage_purge_due(p_limit integer)
returns table (id bigint, bucket_id text, path text)
language sql stable security definer set search_path = '' as $$
  -- Never a file a record still refers to.
  select q.id, q.bucket_id, q.path from private.storage_purge_queue q
  where q.done_at is null
    and not (q.bucket_id = 'staff-docs' and exists (select 1 from private.staff_documents d where d.path = q.path))
    and not (q.bucket_id = 'hr-case-files' and exists (select 1 from private.hr_case_files f where f.path = q.path))
  order by q.id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000);
$$;

-- The nightly clean-up also takes uploads that were never added to a case.
create or replace function private.hr_purge_cases(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with due as (
    select c.id from private.hr_cases c
    where c.state = 'closed' and c.closed_on + make_interval(months => private.hr_keep_months(c.organisation_id, 'cases')) < p_today
      and not private.hr_held(c.organisation_id, 'cases', c.id, null)
    order by c.closed_on, c.id limit greatest(coalesce(p_limit, 500), 1) for update of c skip locked
  ), gone as (delete from private.hr_cases c using due where c.id = due.id returning c.id)
  select count(*) into n from gone;
  insert into private.storage_purge_queue (bucket_id, path)
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id = 'hr-case-files' and o.created_at < now() - interval '1 day'
    and not exists (select 1 from private.hr_case_files f where f.path = o.name)
  on conflict (bucket_id, path) where done_at is null do nothing;
  return n;
end;
$$;
