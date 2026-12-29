-- Taventra Hub · Wrong codes typed by one person no longer lock everybody out (independent review, 29/12/2026).
-- Before: after 500 wrong codes in a business on one day, the right code opened nothing either. Anybody could do that every day, the person
-- a report is about included, and by watching their own code stop could count other people's tries.
-- A code has 16 letters out of 32 (2^80): it can't be guessed, with or without a limit. So the right code always works. Wrong ones are
-- counted up to 500 a day and never who, as before.
-- Test: supabase/tests/hr_speak_review_test.sql (V4), hr_speak_up_test.sql (R4).
do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('private.hr_report_find(uuid,uuid,text)'::regprocedure);
  o := $q$  if coalesce((select t.wrong from private.hr_case_tries t where t.organisation_id = p_org and t.day = v_today), 0) >= 500 then return null; end if;
$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'private.hr_report_find is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$$q$);
  d := pg_get_functiondef('private.hr_report_find(uuid,uuid,text)'::regprocedure);
  o := $q$do update set wrong = t.wrong + 1;$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'private.hr_report_find is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$do update set wrong = t.wrong + 1 where t.wrong < 500;$q$);
end
$mig$;
