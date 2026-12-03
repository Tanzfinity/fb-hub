-- F&B Hub · Faster row-level security, part 2 (03/12/2026): rewrite the policies.
-- Uses private.rls_rewrite() and the set-returning helpers from rls_set_based_checks; see that
-- migration for the reasoning. Each call whose arguments are plain column references becomes the
-- same condition written as a set test, evaluated once per statement.

do $rewrite$
declare
  p record;
  v_using text;
  v_check text;
  v_sql text;
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'private\.(module_member|has_permission|is_org_member|can_access_location|can_manage_department|can_access_department|can_view_member|can_manage_member|my_membership)\('
  loop
    v_using := private.rls_rewrite(p.qual);
    v_check := private.rls_rewrite(p.with_check);
    if v_using is not distinct from p.qual and v_check is not distinct from p.with_check then
      continue;
    end if;
    v_sql := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if v_using is not null then
      v_sql := v_sql || ' using (' || v_using || ')';
    end if;
    if v_check is not null then
      v_sql := v_sql || ' with check (' || v_check || ')';
    end if;
    execute v_sql;
  end loop;
end $rewrite$;
