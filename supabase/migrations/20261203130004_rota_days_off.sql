-- Rota: days off. A rota manager marks a day someone is not working (a rest day
-- they asked for, or a planned day off) straight from the week grid. It is not
-- leave: it uses no allowance and is not paid. People see their own days off;
-- managers see and change them for the people they manage.
create table public.rota_days_off (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  day date not null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (membership_id, day),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index rota_days_off_org_day_idx on public.rota_days_off (organisation_id, day);
create index rota_days_off_created_by_idx on public.rota_days_off (created_by);

alter table public.rota_days_off enable row level security;
revoke all on public.rota_days_off from public, anon, authenticated;
grant select, delete on public.rota_days_off to authenticated;
grant insert (organisation_id, membership_id, day) on public.rota_days_off to authenticated;
-- No update grant: remove a day off and mark another.

create policy "People see their own days off; rota managers see their team's"
  on public.rota_days_off for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and (coalesce(membership_id in (select m.membership_id from private.rls_my_memberships() m), false)
         or coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false))
  );
create policy "Rota managers mark days off for their team"
  on public.rota_days_off for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
  );
create policy "Rota managers remove days off for their team"
  on public.rota_days_off for delete to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(membership_id in (select private.rls_manageable_members('rota.manage')), false)
  );
