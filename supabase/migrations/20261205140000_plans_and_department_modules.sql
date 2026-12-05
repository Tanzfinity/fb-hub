-- Taventra Hub · Module plans (1/4): plans, department-scoped modules, department allocation.
--
-- Businesses are sold modules by signed contract (no online payments). The platform admin
-- records grants in subscription_entitlements (module rows, and package rows that point at
-- a plan here). A business then switches granted modules on (organisation_modules) and may
-- limit department-scoped modules to some departments (department_modules).

-- Plans: named bundles of modules, edited by the platform admin only.
create table public.plans (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null check (length(name) between 1 and 80),
  module_keys text[] not null default '{}',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.plans is 'Contract plans (bundles of modules). Written only by admin_save_plan().';
create trigger plans_set_updated_at before update on public.plans
  for each row execute function private.set_updated_at();
insert into public.plans (key, name) values ('base', 'Base plan');

alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
grant select on public.plans to authenticated;
create policy plans_select on public.plans for select to authenticated using (true);

-- People modules are never limited by department (owner decision 05/12/2026).
alter table public.modules add column department_scoped boolean not null default true;
update public.modules set department_scoped = false
where key in ('staff', 'rota', 'time_attendance', 'hr_pay');

-- Grants: who recorded them and a note (for example a contract reference).
alter table public.subscription_entitlements
  add column created_by uuid references auth.users (id) on delete set null,
  add column note text check (note is null or length(note) <= 200);
create index subscription_entitlements_created_by_idx on public.subscription_entitlements (created_by);
create index subscription_entitlements_package_key_idx on public.subscription_entitlements (package_key);

create or replace function private.check_entitlement_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'package' and not exists (select 1 from public.plans where key = new.package_key) then
    raise exception 'Unknown plan.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.check_entitlement_plan() from public, anon, authenticated;
create trigger subscription_entitlements_check_plan before insert or update on public.subscription_entitlements
  for each row execute function private.check_entitlement_plan();

-- Members with modules.manage can see their own business's grants (plan summary).
create policy subscription_entitlements_select on public.subscription_entitlements for select to authenticated
  using (organisation_id in (select private.rls_permission_orgs('modules.manage')));
grant select on public.subscription_entitlements to authenticated;

-- Department allocation. No rows for a department = not restricted.
create table public.department_modules (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  department_id uuid not null references public.departments (id) on delete cascade,
  module_key text not null references public.modules (key),
  created_at timestamptz not null default now(),
  primary key (department_id, module_key)
);
comment on table public.department_modules is 'Which department-scoped modules a department uses. Written only by set_department_modules().';
create index department_modules_organisation_id_idx on public.department_modules (organisation_id);
create index department_modules_module_key_idx on public.department_modules (module_key);

alter table public.department_modules enable row level security;
revoke all on public.department_modules from anon, authenticated;
grant select on public.department_modules to authenticated;
create policy department_modules_select on public.department_modules for select to authenticated
  using (organisation_id in (select private.rls_member_orgs()));
