-- Taventra Hub · Nothing of a given demo is open to the public (owner decision of 30/12/2026).
-- A copy of the example business is signed in to with a link and no password, and a business's own demo is tried by people we don't know yet.
-- So neither has a public job page, spa booking page or enquiry form, nor links to event documents: nobody outside can be asked for their details
-- there. The rule asks what the business is, not how its account was made. All of it can be set up and seen inside, and works once it is bought.
-- The shared example business and real businesses are as before.
-- Test: supabase/tests/console_demos_full_test.sql (C12). Roll back: docs/rollback/2027-01-20-console-demos.sql

create function private.demo_not_public(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $function$ select coalesce(private.demo_kind(p_org) in ('own', 'sample'), false); $function$;
revoke all on function private.demo_not_public(uuid) from public, anon, authenticated;

do $$
declare c record; v_def text;
begin
  for c in select * from (values
      ('private.hr_job_org(text)', 'where j.slug = p_slug and private.hr_part_on(', 'where j.slug = p_slug and not private.demo_not_public(o.id) and private.hr_part_on('),
      ('private.spa_online_location(text)', 'and s.online_enabled and private.module_enabled(', 'and s.online_enabled and not private.demo_not_public(o.id) and private.module_enabled('),
      ('private.ev_online_location(text)', 'and s.enabled and private.module_enabled(', 'and s.enabled and not private.demo_not_public(o.id) and private.module_enabled('),
      ('private.ev_document_by_token(text)', E'\n    and private.module_enabled(', E'\n    and not private.demo_not_public(o.id) and private.module_enabled(')) x(fn, old, new)
  loop
    v_def := pg_get_functiondef(c.fn::regprocedure);
    if cardinality(string_to_array(v_def, c.old)) <> 2 then raise exception 'demos: "%" is not once in %', c.old, c.fn; end if;
    execute replace(v_def, c.old, c.new);
  end loop;
end $$;
