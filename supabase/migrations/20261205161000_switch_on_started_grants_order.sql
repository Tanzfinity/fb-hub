-- Taventra Hub · Module plans: fix the ordering in private.switch_on_started_grants (05/12/2026).
-- SELECT DISTINCT needs its ORDER BY columns in the select list.
-- Tests: supabase/tests/module_plans_minors_test.sql (M5).

create or replace function private.switch_on_started_grants()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_ids uuid[];
  v_n int := 0;
begin
  select coalesce(array_agg(se.id), '{}') into v_ids
  from public.subscription_entitlements se
  where se.start_applied_at is null and se.kind in ('module', 'package')
    and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now());
  if cardinality(v_ids) = 0 then
    return 0;
  end if;
  -- dependencies first (modules with none sort before those that need one)
  for r in
    select distinct x.organisation_id, m.key, cardinality(m.depends_on) as deps, m.sort_order
    from (
      select se.organisation_id, se.module_key as key from public.subscription_entitlements se
      where se.id = any (v_ids) and se.kind = 'module'
      union
      select se.organisation_id, unnest(p.module_keys) from public.subscription_entitlements se
      join public.plans p on p.key = se.package_key
      where se.id = any (v_ids) and se.kind = 'package'
    ) x
    join public.modules m on m.key = x.key and m.status = 'available'
    join public.organisations o on o.id = x.organisation_id and o.archived_at is null
    order by x.organisation_id, deps, m.sort_order
  loop
    perform private.grant_switch_on(r.organisation_id, r.key);
    v_n := v_n + 1;
  end loop;
  update public.subscription_entitlements set start_applied_at = now() where id = any (v_ids);
  return v_n;
end;
$$;
revoke all on function private.switch_on_started_grants() from public, anon, authenticated;
