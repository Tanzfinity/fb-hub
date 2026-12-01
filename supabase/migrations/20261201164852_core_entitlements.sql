-- F&B Hub · Phase 1 · Module entitlements
--
-- organisation_modules: which modules an organisation has switched on.
-- subscription_entitlements: why it is allowed to (trial, manual, package, and
-- later Stripe). Stripe will only ever write to subscription_entitlements.

create table public.organisation_modules (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  module_key text not null references public.modules (key),
  enabled_at timestamptz not null default now(),
  enabled_by uuid references auth.users (id) on delete set null,
  disabled_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (organisation_id, module_key)
);

comment on table public.organisation_modules is 'Disabling a module keeps its data but makes it unreachable (module_enabled() in RLS).';

create index organisation_modules_module_key_idx on public.organisation_modules (module_key);
create trigger organisation_modules_set_updated_at before update on public.organisation_modules
  for each row execute function private.set_updated_at();

create table public.subscription_entitlements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('module', 'package', 'limit')),
  module_key text references public.modules (key),
  package_key text,
  limit_key text,
  limit_value int,
  source text not null check (source in ('trial', 'manual', 'package', 'stripe')),
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  external_ref text, -- reserved for a Stripe subscription item id
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (kind = 'module' and module_key is not null)
    or (kind = 'package' and package_key is not null)
    or (kind = 'limit' and limit_key is not null and limit_value is not null)
  ),
  check (valid_to is null or valid_to > valid_from)
);

create index subscription_entitlements_organisation_id_idx on public.subscription_entitlements (organisation_id);
create index subscription_entitlements_module_key_idx on public.subscription_entitlements (module_key);
create trigger subscription_entitlements_set_updated_at before update on public.subscription_entitlements
  for each row execute function private.set_updated_at();

alter table public.organisation_modules enable row level security;
alter table public.subscription_entitlements enable row level security;

revoke all on public.organisation_modules, public.subscription_entitlements from anon, authenticated;
