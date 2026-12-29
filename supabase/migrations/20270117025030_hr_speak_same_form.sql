-- Taventra Hub · A form sent again after a lost answer, with something changed (independent review, 29/12/2026).
-- Before: sent with a name, the answer got lost, "Keep my name out of it" ticked, sent again: the app said "Sent" and gave a code that opened
-- nothing, while the reader had the first one with the name. Changed words were lost in the same way.
-- Now: what arrived without a name always gives its own code; what arrived with a name says so when anything is different ("already").
-- Test: supabase/tests/hr_speak_review_test.sql (V3).
do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.hr_speak_up(uuid,jsonb,uuid)'::regprocedure);
  o := $q$  if exists (select 1 from private.hr_cases where form_hash = v_form) then
    return jsonb_build_object('sent', true) || case when v_nameless then jsonb_build_object('code', private.hr_speak_code(p_client_id)) else '{}' end;
  end if;$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_speak_up is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$  select * into c from private.hr_cases where form_hash = v_form;
  if c.id is not null then
    if c.nameless then return jsonb_build_object('sent', true, 'code', private.hr_speak_code(p_client_id)); end if;
    if v_nameless or v_text is distinct from (select g.body from private.hr_case_messages g where g.case_id = c.id order by g.id limit 1) then
      return jsonb_build_object('sent', false, 'why', 'already');
    end if;
    return jsonb_build_object('sent', true);
  end if;$q$);
  d := pg_get_functiondef('public.hr_speak_up(uuid,jsonb,uuid)'::regprocedure);
  o := $q$    when unique_violation then null;                                 -- the same form at the same moment: made once$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_speak_up is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$    when unique_violation then                                       -- the same form at the same moment: made once
      if v_nameless is distinct from (select k.nameless from private.hr_cases k where k.form_hash = v_form) then return jsonb_build_object('sent', false, 'why', 'already'); end if;$q$);
end
$mig$;
