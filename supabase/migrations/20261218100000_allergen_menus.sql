-- Taventra Hub · Allergens: staff menus (owner approved 18/12/2026, Allergy check step 2).
-- A menu is a named list of live dishes ("Lunch", "Room service") that narrows the staff
-- Allergy check. Staff-facing only: never printed or shown to customers.
-- Tables are read-only to signed-in users in the Allergens module; writes go through
-- allergen_menu_save() / allergen_menu_archive(), which need allergens.manage.
-- Tests: supabase/tests/allergen_menus_test.sql.

create table public.allergen_menus (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60 and name = btrim(name)),
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);
create unique index allergen_menus_live_name
  on public.allergen_menus (organisation_id, lower(name)) where archived_at is null;

create table public.allergen_menu_dishes (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  menu_id uuid not null,
  recipe_id uuid not null,
  primary key (menu_id, recipe_id),
  foreign key (menu_id, organisation_id) references public.allergen_menus (id, organisation_id) on delete cascade,
  foreign key (recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id) on delete cascade
);
create index allergen_menus_created_by on public.allergen_menus (created_by);
create index allergen_menu_dishes_menu_org on public.allergen_menu_dishes (menu_id, organisation_id);
create index allergen_menu_dishes_recipe_org on public.allergen_menu_dishes (recipe_id, organisation_id);
create index allergen_menu_dishes_org on public.allergen_menu_dishes (organisation_id);

alter table public.allergen_menus enable row level security;
alter table public.allergen_menu_dishes enable row level security;

revoke all on public.allergen_menus, public.allergen_menu_dishes from public, anon, authenticated;
grant select on public.allergen_menus, public.allergen_menu_dishes to authenticated;

create policy "Allergens members can view menus"
  on public.allergen_menus for select to authenticated
  using (organisation_id in (select private.rls_module_orgs('allergens')));
create policy "Allergens members can view menu dishes"
  on public.allergen_menu_dishes for select to authenticated
  using (organisation_id in (select private.rls_module_orgs('allergens')));

-- Creates (p_menu null) or renames a live menu and replaces its dish list. Dishes must be
-- live, top-level dishes of the same business. Returns the menu id.
create function public.allergen_menu_save(p_org uuid, p_menu uuid, p_name text, p_recipes uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_ids uuid[] := coalesce((select array_agg(distinct x) from unnest(p_recipes) x where x is not null), '{}');
  v_menu uuid := p_menu;
begin
  if (select auth.uid()) is null
     or not private.module_member(p_org, 'allergens')
     or not private.has_permission(p_org, 'allergens.manage') then
    raise exception 'You don''t have permission to change menus.' using errcode = '42501';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 60 then
    raise exception 'Give the menu a name of 2 to 60 characters.' using errcode = 'P0001';
  end if;
  if cardinality(v_ids) > 500 then
    raise exception 'A menu can hold up to 500 dishes.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_ids) x
    where not exists (select 1 from public.allergen_recipes r
                      where r.id = x and r.organisation_id = p_org
                        and not r.is_sub_recipe and r.archived_at is null)) then
    raise exception 'Choose dishes from this business''s current dishes.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.allergen_menus m
             where m.organisation_id = p_org and m.archived_at is null
               and lower(m.name) = lower(v_name) and m.id is distinct from v_menu) then
    raise exception 'There is already a menu called %.', v_name using errcode = 'P0001';
  end if;

  if v_menu is null then
    insert into public.allergen_menus (organisation_id, name) values (p_org, v_name) returning id into v_menu;
  else
    update public.allergen_menus set name = v_name, updated_at = now()
    where id = v_menu and organisation_id = p_org and archived_at is null;
    if not found then
      raise exception 'Menu not found.' using errcode = 'P0001';
    end if;
    delete from public.allergen_menu_dishes where menu_id = v_menu and not (recipe_id = any (v_ids));
  end if;
  insert into public.allergen_menu_dishes (organisation_id, menu_id, recipe_id)
  select p_org, v_menu, x from unnest(v_ids) x
  on conflict do nothing;
  return v_menu;
end;
$$;

create function public.allergen_menu_archive(p_org uuid, p_menu uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or not private.module_member(p_org, 'allergens')
     or not private.has_permission(p_org, 'allergens.manage') then
    raise exception 'You don''t have permission to change menus.' using errcode = '42501';
  end if;
  update public.allergen_menus set archived_at = now(), updated_at = now()
  where id = p_menu and organisation_id = p_org and archived_at is null;
  if not found then
    raise exception 'Menu not found.' using errcode = 'P0001';
  end if;
end;
$$;

revoke all on function public.allergen_menu_save(uuid, uuid, text, uuid[]) from public, anon;
revoke all on function public.allergen_menu_archive(uuid, uuid) from public, anon;
grant execute on function public.allergen_menu_save(uuid, uuid, text, uuid[]) to authenticated;
grant execute on function public.allergen_menu_archive(uuid, uuid) to authenticated;
