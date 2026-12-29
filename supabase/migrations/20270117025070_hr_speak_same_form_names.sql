-- Taventra Hub · A form sent again: another reader or a name added since then counts as a change too (independent review, 29/12/2026).
-- Before: a name added after a lost answer was dropped without a word, so that person was not shut out. A report that arrived without a
-- name still gives its code, now with "changed", and the page says that the change was not sent.
-- Test: supabase/tests/hr_speak_review_test.sql (V3). Rollback: goes with hr_speak_up() in docs/rollback/2027-01-17-hr-speak.sql.
do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.hr_speak_up(uuid,jsonb,uuid)'::regprocedure);
  o := $q$    if c.nameless then return jsonb_build_object('sent', true, 'code', private.hr_speak_code(p_client_id)); end if;
    if v_nameless or v_text is distinct from (select g.body from private.hr_case_messages g where g.case_id = c.id order by g.id limit 1) then
      return jsonb_build_object('sent', false, 'why', 'already');
    end if;
$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'hr_speak_up is not the expected version; nothing changed.'; end if;
  d := replace(d, E'  v_text text;\n', E'  v_text text;\n  v_changed boolean;\n');
  execute replace(d, o, $q$    v_changed := v_nameless is distinct from c.nameless or v_reader is distinct from c.reader_id
      or v_text is distinct from (select g.body from private.hr_case_messages g where g.case_id = c.id order by g.id limit 1)
      or exists (select 1 from jsonb_array_elements(coalesce(p_payload -> 'about', '[]')) e
                 where not exists (select 1 from private.hr_case_people q where q.case_id = c.id and q.role = 'about'
                                   and (q.user_id = private.try_uuid(e ->> 'user_id')
                                        or e ->> 'user_id' is null and (q.user_id in (select private.hr_case_by_name(p_org, e ->> 'name')) or private.hr_name_words(q.name) = private.hr_name_words(e ->> 'name')))));
    if c.nameless then
      return jsonb_build_object('sent', true, 'code', private.hr_speak_code(p_client_id)) || case when v_changed then '{"changed": true}' else '{}' end::jsonb;
    end if;
    if v_changed then return jsonb_build_object('sent', false, 'why', 'already'); end if;
$q$);
end
$mig$;
