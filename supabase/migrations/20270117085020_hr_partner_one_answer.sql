-- Taventra Hub · A file that says two things about one person (independent review of 20270117080400).
--
--  * The second row was named as "repeated", but its "received" or "refused" had been written already and won. A row with a wrong pay slip
--    day was named as not understood, and yet its answer was written.
--  * Now a row is written only when all of it is understood, and the first row about a person is the one that counts.
-- Test: supabase/tests/hr_last_review_test.sql (C3). Rollback: docs/rollback/2027-01-17-hr-connections.sql.
do $mig$
declare
  d text := pg_catalog.pg_get_functiondef('private.hr_partner_take(uuid,text,public.integration_connections,boolean,uuid,jsonb)'::regprocedure); e text;
  v_was constant text := $a$        elsif p_batch is null then v_code := 'batch';
        else
$a$;
  v_now constant text := $a$        elsif p_batch is null then v_code := 'batch';
        elsif 'result' || coalesce(v_mid::text, v_practice) = any (v_seen) then v_code := 'repeated';
        elsif j ? 'pay_slip_on' and private.hr_partner_day(j ->> 'pay_slip_on') is null then v_code := 'date';
        else
$a$;
  v_was2 constant text := $a$else v_answered := v_answered + 1; end if;$a$;
  v_now2 constant text := $a$else v_answered := v_answered + 1; v_seen := v_seen || ('result' || coalesce(v_mid::text, v_practice)); end if;$a$;
  v_was3 constant text := $a$    v_mark := coalesce(v_what, 'result') || coalesce$a$;
  v_now3 constant text := $a$    if v_what is null then continue; end if;       -- an answer alone: written and marked above
    v_mark := v_what || coalesce$a$;
  v_was4 constant text := $a$    v_seen := v_seen || v_mark;
    if v_what is null then continue; end if;
$a$;
  v_now4 constant text := $a$    v_seen := v_seen || v_mark;
$a$;
begin
  e := replace(replace(replace(replace(d, v_was, v_now), v_was2, v_now2), v_was3, v_now3), v_was4, v_now4);
  if length(e) - length(d) <> length(v_now || v_now2 || v_now3 || v_now4) - length(v_was || v_was2 || v_was3 || v_was4)
     or position(v_now in e) = 0 or position(v_now2 in e) = 0 or position(v_now3 in e) = 0 or position(v_was4 in e) > 0 then
    raise exception 'hr_partner_take is not the expected version; nothing changed.';
  end if;
  execute e;
end;
$mig$;
