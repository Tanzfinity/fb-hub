-- Taventra Hub · One supplier list in the core platform (HACCP and supplier approval, task 1; 10/12/2026).
--
-- Stock's supplier list (public.st_suppliers) becomes the business's single supplier list,
-- public.suppliers, so Food safety (delivery checks and supplier approval) and Stock share it.
-- Design: docs/superpowers/specs/2026-12-10-haccp-supplier-approval-design.md §5.1.
--
--   * The table is renamed, not copied: every id, foreign key (st_items, st_movements), row and
--     the audit trigger stay as they are. Indexes, constraints, the trigger and the policy get
--     the new name.
--   * New column address: suppliers' names and addresses are what traceability needs
--     (Reg. (EC) 178/2002 Art. 18, "one step back").
--   * Who can read it: members with Stock access (stock.count / stock.manage) where Stock is on,
--     or with Food safety access (food_safety.record / food_safety.manage) where Food safety is on.
--     Set-based helpers only (SECURITY.md §1u).
--   * Who can add and edit: stock.manage (Stock on) or food_safety.manage (Food safety on), through
--     public.st_save_supplier (new last argument p_address) and public.st_set_supplier_archived.
--     There are still no direct writes.
--   * The two other functions whose bodies named st_suppliers (st_save_item, st_book_delivery)
--     are recreated with the new name only; their text is otherwise unchanged.

alter table public.st_suppliers rename to suppliers;

alter table public.suppliers
  add column address text check (address is null or char_length(address) <= 300);

-- Names that still said st_suppliers
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'public.suppliers'::regclass and conname like 'st_suppliers%'
  loop
    execute format('alter table public.suppliers rename constraint %I to %I',
                   r.conname, regexp_replace(r.conname, '^st_suppliers', 'suppliers'));
  end loop;
  for r in select c.relname from pg_index i join pg_class c on c.oid = i.indexrelid
           where i.indrelid = 'public.suppliers'::regclass and c.relname like 'st_suppliers%'
  loop
    execute format('alter index public.%I rename to %I',
                   r.relname, regexp_replace(r.relname, '^st_suppliers', 'suppliers'));
  end loop;
end;
$$;
alter trigger st_suppliers_audit on public.suppliers rename to suppliers_audit;

comment on table public.suppliers is
  'The business''s supplier list, shared by Food safety and Stock. Written only through st_save_supplier / st_set_supplier_archived.';

-- Read: Stock access where Stock is on, or Food safety access where Food safety is on
drop policy "Stock users can view suppliers" on public.suppliers;
create policy "Stock or food safety users can view suppliers"
  on public.suppliers for select to authenticated
  using (
    (coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
     and (coalesce(organisation_id in (select private.rls_permission_orgs('stock.count')), false)
          or coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false)))
    or
    (coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
     and (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
          or coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)))
  );

-- Who may change the list
create function private.can_manage_suppliers(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.st_can(p_org, null, 'stock.manage')
      or (private.module_member(p_org, 'food_safety') and private.has_permission(p_org, 'food_safety.manage'));
$$;
revoke all on function private.can_manage_suppliers(uuid) from public, anon;

drop function public.st_save_supplier(uuid, uuid, text, text, text, text, text, text, text);
create function public.st_save_supplier(
  p_organisation_id uuid, p_supplier_id uuid, p_name text, p_contact_name text, p_phone text,
  p_email text, p_account_ref text, p_order_days text, p_notes text, p_address text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_supplier_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
begin
  if not private.can_manage_suppliers(p_organisation_id) then
    raise exception 'You cannot change suppliers.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Give the supplier a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address, or leave it blank.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_address, '')) > 300 then
    raise exception 'The address must be 300 characters or fewer.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.suppliers s where s.organisation_id = p_organisation_id
             and s.archived_at is null and lower(btrim(s.name)) = lower(v_name)
             and s.id is distinct from p_supplier_id) then
    raise exception 'There is already a supplier called %.', v_name using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.suppliers (organisation_id, name, contact_name, phone, email, account_ref, order_days, notes,
                                  address, created_by)
    values (p_organisation_id, v_name, nullif(btrim(coalesce(p_contact_name, '')), ''), nullif(btrim(coalesce(p_phone, '')), ''),
      v_email, nullif(btrim(coalesce(p_account_ref, '')), ''), nullif(btrim(coalesce(p_order_days, '')), ''),
      nullif(btrim(coalesce(p_notes, '')), ''), v_address, (select auth.uid()))
    returning id into v_id;
  else
    update public.suppliers set name = v_name,
      contact_name = nullif(btrim(coalesce(p_contact_name, '')), ''), phone = nullif(btrim(coalesce(p_phone, '')), ''),
      email = v_email, account_ref = nullif(btrim(coalesce(p_account_ref, '')), ''),
      order_days = nullif(btrim(coalesce(p_order_days, '')), ''), notes = nullif(btrim(coalesce(p_notes, '')), ''),
      address = v_address, updated_at = now()
    where id = p_supplier_id and organisation_id = p_organisation_id;
    if not found then
      raise exception 'Supplier not found.' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.st_save_supplier(uuid, uuid, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.st_save_supplier(uuid, uuid, text, text, text, text, text, text, text, text) to authenticated;

create or replace function public.st_set_supplier_archived(p_organisation_id uuid, p_supplier_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.suppliers;
begin
  if not private.can_manage_suppliers(p_organisation_id) then
    raise exception 'You cannot change suppliers.' using errcode = '42501';
  end if;
  select * into s from public.suppliers where id = p_supplier_id and organisation_id = p_organisation_id for update;
  if s.id is null then
    raise exception 'Supplier not found.' using errcode = 'P0002';
  end if;
  if not p_archived and exists (select 1 from public.suppliers x where x.organisation_id = p_organisation_id
      and x.archived_at is null and lower(btrim(x.name)) = lower(btrim(s.name)) and x.id <> s.id) then
    raise exception 'There is already a supplier called %.', s.name using errcode = 'P0001';
  end if;
  update public.suppliers set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
  where id = s.id;
end;
$$;

-- st_save_item and st_book_delivery: the same text with the table's new name
do $$
declare r record; v_def text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('st_save_item', 'st_book_delivery')
  loop
    v_def := pg_get_functiondef(r.oid);
    if position('public.st_suppliers' in v_def) = 0 then
      raise exception 'core_suppliers: expected public.st_suppliers in %', r.oid::regprocedure;
    end if;
    execute replace(v_def, 'public.st_suppliers', 'public.suppliers');
  end loop;
end;
$$;
