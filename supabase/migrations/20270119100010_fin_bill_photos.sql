-- Taventra Hub · Finance Part 4 (1/8): photos of bills.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 1.
--
--  * finance.send_bill: photograph a bill at your own property. No two-step sign-in, like counting a till, because it shows nothing but
--    what the person sent: no amount, and no other bill.
--  * A photo waits until the office types it in, or says why it is not a bill. That can be undone.
--  * Private bucket bill-files, {business}/{person}/{random}.jpg|png|pdf. Nobody can change, list or delete a file from the app. A photo
--    that was never sent goes after two days, through private.storage_purge_queue and the nightly job that is there already.
--  * storage_purge_due() and storage_purge(): patched from the versions in the database.
-- Test: supabase/tests/fin_bill_photos_test.sql

insert into public.permissions (key, module_key, description) values
  ('finance.send_bill', 'finance', 'Send photos of bills to the office (shows no amounts)')
on conflict (key) do nothing;
insert into public.role_template_permissions (role_key, permission_key)
select k, 'finance.send_bill' from unnest(array['owner', 'admin', 'general_manager', 'manager', 'duty_manager', 'department_manager', 'head_chef', 'supervisor']) k
on conflict do nothing;
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key = 'finance.send_bill'
on conflict do nothing;

create table private.fin_bill_photos (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                                            -- empty: a bill of the business itself
  supplier_id uuid references public.suppliers (id) on delete set null,
  batch_id uuid,                                               -- the delivery that the sender chose
  pages text[] not null check (cardinality(pages) between 1 and 20),
  client_id uuid not null,
  status text not null default 'waiting' check (status in ('waiting', 'typed_in', 'not_a_bill')),
  bill_id uuid references private.fin_bills (id) on delete set null,
  reason text check (char_length(btrim(reason)) between 2 and 300),
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now(),
  check ((status = 'not_a_bill') = (reason is not null)),
  check (bill_id is null or status = 'typed_in'),
  unique (organisation_id, client_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_bill_photos_org_idx on private.fin_bill_photos (organisation_id, status, sent_at);
create index fin_bill_photos_location_idx on private.fin_bill_photos (location_id, organisation_id);
create index fin_bill_photos_supplier_idx on private.fin_bill_photos (supplier_id);
create index fin_bill_photos_bill_idx on private.fin_bill_photos (bill_id);
create index fin_bill_photos_sent_by_idx on private.fin_bill_photos (sent_by);
create index fin_bill_photos_pages_idx on private.fin_bill_photos using gin (pages);
alter table private.fin_bill_photos enable row level security;
revoke all on private.fin_bill_photos from public, anon, authenticated, service_role;

create function private.require_send_bill(p_org uuid, p_location uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.module_member(p_org, 'finance') and private.has_permission(p_org, 'finance.send_bill')
                  and (p_location is null or private.can_access_location(p_org, p_location)), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
end;
$$;

-- New pages: uploaded by this person, there, and on no other photo. Returns them in their order.
create function private.fin_new_pages(p_org uuid, p_pages jsonb)
returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare v text[]; n integer;
begin
  if jsonb_typeof(p_pages) is distinct from 'array' or exists (select 1 from jsonb_array_elements(p_pages) e where jsonb_typeof(e) <> 'string') then
    raise exception 'These photos are not valid.' using errcode = '22023';
  end if;
  v := array(select e from jsonb_array_elements_text(p_pages) with ordinality t(e, i) order by i);
  n := cardinality(v);
  if n not between 1 and 20 then raise exception 'Add from 1 to 20 pages.' using errcode = '22023'; end if;
  if n <> (select count(distinct x) from unnest(v) x)
     or exists (select 1 from unnest(v) x where x !~ ('^' || p_org || '/' || (select auth.uid()) || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|pdf)$'))
     or n <> (select count(*) from storage.objects o where o.bucket_id = 'bill-files' and o.name = any (v)) then
    raise exception 'A photo did not arrive. Take it again, then send.' using errcode = '22023';
  end if;
  if exists (select 1 from private.fin_bill_photos p where p.pages && v) then
    raise exception 'One of these photos was sent already.' using errcode = '22023';
  end if;
  return v;
end;
$$;

create function public.fin_send_bill(p_org uuid, p_location uuid, p_client_id uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me constant uuid := (select auth.uid());
  v_id uuid; v_supplier uuid; v_batch uuid; v_pages text[];
begin
  if p_location is null then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.require_send_bill(p_org, p_location);
  if p_client_id is null or jsonb_typeof(p_payload) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('pages', 'supplier_id', 'batch_id')) then
    raise exception 'These photos are not valid.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  -- a retry from the phone
  select p.id into v_id from private.fin_bill_photos p where p.organisation_id = p_org and p.client_id = p_client_id and p.sent_by = v_me;
  if v_id is not null then return v_id; end if;
  if exists (select 1 from public.locations l where l.id = p_location and l.archived_at is not null) then
    raise exception 'This property is closed.' using errcode = '22023';
  end if;
  v_pages := private.fin_new_pages(p_org, p_payload -> 'pages');
  v_supplier := private.try_uuid(p_payload ->> 'supplier_id');
  if p_payload ->> 'supplier_id' is not null and not exists (select 1 from public.suppliers s where s.id = v_supplier and s.organisation_id = p_org) then
    raise exception 'That supplier was not found.' using errcode = '22023';
  end if;
  v_batch := private.try_uuid(p_payload ->> 'batch_id');
  if p_payload ->> 'batch_id' is not null and not exists (
      select 1 from public.st_movements m where m.batch_id = v_batch and m.organisation_id = p_org and m.location_id = p_location and m.kind = 'delivery') then
    raise exception 'That delivery was not found.' using errcode = '22023';
  end if;
  insert into private.fin_bill_photos (organisation_id, location_id, supplier_id, batch_id, pages, client_id, sent_by)
  values (p_org, p_location, v_supplier, v_batch, v_pages, p_client_id, v_me) returning id into v_id;
  perform private.fin_audit(p_org, 'insert', 'fin_bill_photos', v_id, array['pages']);
  return v_id;
end;
$$;

-- What the sender can choose: names only.
create function public.fin_send_bill_choices(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_places uuid[];
begin
  perform private.require_send_bill(p_org, null);
  v_places := array(select l.id from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id));
  return jsonb_build_object(
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name, l.id), '[]') from public.locations l where l.id = any (v_places)),
    'suppliers', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by lower(s.name), s.id), '[]') from public.suppliers s
                  where s.organisation_id = p_org and s.archived_at is null),
    'deliveries', case when private.module_enabled(p_org, 'stock') then (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.batch_id, 'location_id', d.location_id, 'supplier_id', d.supplier_id, 'at', d.at) order by d.at desc, d.batch_id), '[]')
      from (select m.batch_id, m.location_id, m.supplier_id, min(m.occurred_at) as at from public.st_movements m
            where m.organisation_id = p_org and m.location_id = any (v_places) and m.kind = 'delivery' and m.batch_id is not null and m.occurred_at > now() - interval '14 days'
            group by 1, 2, 3 order by 4 desc limit 100) d) else '[]' end);
end;
$$;

create function public.fin_my_sent_bills(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_send_bill(p_org, null);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'supplier', s.name, 'location_id', p.location_id, 'property', l.name, 'sent_at', p.sent_at, 'status', p.status, 'reason', p.reason, 'pages', p.pages)
                                    order by p.sent_at desc, p.id), '[]')
          from (select * from private.fin_bill_photos x where x.organisation_id = p_org and x.sent_by = (select auth.uid()) order by x.sent_at desc, x.id limit 30) p
          left join public.suppliers s on s.id = p.supplier_id left join public.locations l on l.id = p.location_id);
end;
$$;

-- For the office: those that wait, and those put aside in the last 60 days, so that it can be undone.
create function public.fin_bill_photos(p_org uuid, p_location uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_whole boolean; v_mine uuid[];
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.bills', p_location); end if;
  v_whole := private.fin_whole_business(p_org); v_mine := array(select private.fin_locations(p_org));
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'location_id', p.location_id, 'supplier_id', p.supplier_id, 'supplier', s.name, 'batch_id', p.batch_id, 'pages', p.pages,
                                                       'status', p.status, 'reason', p.reason, 'sent_by', f.full_name, 'sent_at', p.sent_at) order by p.status desc, p.sent_at, p.id), '[]')
          from private.fin_bill_photos p left join public.suppliers s on s.id = p.supplier_id left join public.profiles f on f.id = p.sent_by
          where p.organisation_id = p_org and (p.status = 'waiting' or p.status = 'not_a_bill' and p.sent_at > now() - interval '60 days')
            and case when p_location is not null then p.location_id = p_location when p.location_id is null then v_whole else p.location_id = any (v_mine) end);
end;
$$;

-- A photo that the caller may work with. Somebody else's gets the same answer as one that does not exist.
create function private.require_fin_photo(p_org uuid, p_id uuid)
returns private.fin_bill_photos
language plpgsql security definer set search_path = '' as $$
declare p private.fin_bill_photos;
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_lock(p_org);
  select * into p from private.fin_bill_photos x where x.id = p_id and x.organisation_id = p_org for update;
  if p.id is null or not coalesce(case when p.location_id is null then private.fin_whole_business(p_org) else p.location_id in (select private.fin_locations(p_org)) end, false) then
    raise exception 'That photo was not found.' using errcode = '22023';
  end if;
  return p;
end;
$$;

-- With a reason: it is not a bill. Without one: back to the list.
create function public.fin_set_photo_aside(p_org uuid, p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare p private.fin_bill_photos := private.require_fin_photo(p_org, p_id);
begin
  if p.status = 'typed_in' then raise exception 'This photo was typed in already.' using errcode = '22023'; end if;
  if p_reason is not null and char_length(btrim(p_reason)) not between 2 and 300 then raise exception 'Say why it is not a bill.' using errcode = '22023'; end if;
  update private.fin_bill_photos x set status = case when p_reason is null then 'waiting' else 'not_a_bill' end, reason = btrim(p_reason) where x.id = p_id;
  perform private.fin_audit(p_org, 'update', 'fin_bill_photos', p_id, array['status']);
end;
$$;

-- One file, asked for by its path: the person who took it, or the office of its property with two-step sign-in.
create function private.rls_can_see_bill_file(p_path text)
returns boolean
language plpgsql stable security definer set search_path = '' cost 1000 as $$
declare
  v_org constant uuid := private.try_uuid(split_part(p_path, '/', 1));
  p private.fin_bill_photos;
begin
  if v_org is null or not coalesce(private.module_member(v_org, 'finance'), false) then return false; end if;
  select * into p from private.fin_bill_photos x where x.pages @> array[p_path] and x.organisation_id = v_org order by x.sent_at limit 1;
  if p.id is null then return false; end if;
  return coalesce(p.sent_by = (select auth.uid()) and private.has_permission(v_org, 'finance.send_bill'), false)
    or coalesce(private.fin_can(v_org, 'finance.bills') and case when p.location_id is null then private.fin_whole_business(v_org) else p.location_id in (select private.fin_locations(v_org)) end, false);
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bill-files', 'bill-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "People who send or type in bills can upload their own photos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'bill-files'
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|pdf)$'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('finance'))
    and (private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('finance.send_bill'))
         or private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('finance.bills'))));
-- Asked for one name at a time (a short signed link), so the function runs for one row.
create policy "Bill photos open for who sent them and for the office"
  on storage.objects for select to authenticated
  using (bucket_id = 'bill-files' and private.rls_can_see_bill_file(name));

-- However a photo goes (only with its business), its files are queued.
create function private.tg_fin_bill_photo_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.storage_purge_queue (bucket_id, path) select 'bill-files', x from unnest(old.pages) x on conflict (bucket_id, path) where done_at is null do nothing;
  return null;
end;
$$;
create trigger fin_bill_photos_gone after delete on private.fin_bill_photos for each row execute function private.tg_fin_bill_photo_gone();

create function private.fin_bill_files_sweep()
returns void
language sql security definer set search_path = '' as $$
  insert into private.storage_purge_queue (bucket_id, path)
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id = 'bill-files' and o.created_at < now() - interval '2 days' and not exists (select 1 from private.fin_bill_photos p where p.pages @> array[o.name])
  order by o.created_at limit 1000
  on conflict (bucket_id, path) where done_at is null do nothing;
$$;

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.storage_purge_due(integer)'::regprocedure);
  o := '  order by q.id';
  if position(o in d) = 0 or position('bill-files' in d) > 0 then raise exception 'storage_purge_due is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$    and not (q.bucket_id = 'bill-files' and exists (select 1 from private.fin_bill_photos b where b.pages @> array[q.path]))
$q$ || o);
  d := pg_get_functiondef('private.storage_purge()'::regprocedure);
  o := '  if not exists (select 1 from private.storage_purge_queue q where q.done_at is null) then';
  if position(o in d) = 0 or position('fin_bill_files_sweep' in d) > 0 then raise exception 'storage_purge is not the expected version; nothing changed.'; end if;
  execute replace(d, o, E'  perform private.fin_bill_files_sweep();\n' || o);
end
$mig$;

revoke all on function private.require_send_bill(uuid, uuid), private.fin_new_pages(uuid, jsonb), private.require_fin_photo(uuid, uuid), private.rls_can_see_bill_file(text),
  private.tg_fin_bill_photo_gone(), private.fin_bill_files_sweep() from public, anon, authenticated;
grant execute on function private.rls_can_see_bill_file(text) to authenticated;
revoke all on function public.fin_send_bill(uuid, uuid, uuid, jsonb), public.fin_send_bill_choices(uuid), public.fin_my_sent_bills(uuid), public.fin_bill_photos(uuid, uuid),
  public.fin_set_photo_aside(uuid, uuid, text) from public, anon;
grant execute on function public.fin_send_bill(uuid, uuid, uuid, jsonb), public.fin_send_bill_choices(uuid), public.fin_my_sent_bills(uuid), public.fin_bill_photos(uuid, uuid),
  public.fin_set_photo_aside(uuid, uuid, text) to authenticated;
