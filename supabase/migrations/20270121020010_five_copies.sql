-- Taventra Hub · Five example demos at once instead of ten (owner decision of 30/12/2026).
-- A copy takes about 65 MB of the 500 MB of the free plan. More are given again by the row demo_copies_max in private.app_settings.
-- Roll back: docs/rollback/2027-01-21-demos-finish.sql. Test: supabase/tests/demos_finish_test.sql

CREATE OR REPLACE FUNCTION private.demo_copies_max()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select s.value::integer from private.app_settings s where s.key = 'demo_copies_max' and s.value ~ '^[0-9]{1,3}$'), 5);
$function$;

-- The words when it is full also say when there is room again: an ended copy is deleted by the next clean-up.
do $$
declare v_fn text; v_def text; v_old text := 'There are already % example demos, the most at once. End one first.';
begin
  foreach v_fn in array array['public.admin_create_demo(uuid,text,text,text,text,text[],date,uuid)', 'public.admin_demo_retry(uuid)'] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if cardinality(string_to_array(v_def, v_old)) <> 2 then raise exception 'demos: the words are not once in %', v_fn; end if;
    execute replace(v_def, v_old, 'There are already % example demos open, the most at once. End one you no longer need, wait 15 minutes and try again.');
  end loop;
end $$;
