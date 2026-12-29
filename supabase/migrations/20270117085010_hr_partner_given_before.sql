-- Taventra Hub · A line that left for a company and got no answer stays "no answer", whatever happens next (independent review of 20270117080300).
--
--  * It became "cancelled" when its payroll file was replaced before the next try, or when "Send again" was pressed and the company then
--    disconnected. "Cancelled" means that it never left, so the same days could go to a company again without the question "they could be
--    paid twice". Now a line that left once (attempt > 0) says "no answer" in both cases, and counts as given.
--  * So does a line that left without an answer and lost its payroll number before the next try.
--  * The history counts "no answer" with what is still open, so that such a batch never reads "received".
-- Test: supabase/tests/hr_last_review_test.sql (C1, C2). Rollback: docs/rollback/2027-01-17-hr-connections.sql.
do $mig$
declare
  p record; d text; e text;
begin
  for p in select * from (values
    ('private.tg_hr_partner_disconnected()', 'case o.state when ''sent'' then ''no_answer'' else ''cancelled'' end', 'case when o.attempt > 0 then ''no_answer'' else ''cancelled'' end'),
    ('public.hr_partner_batch(uuid)', 'set state = ''cancelled'', answer_code = ''gone''', 'set state = case when o.attempt > 0 then ''no_answer'' else ''cancelled'' end, answer_code = ''gone'''),
    ('private.hr_partner_start(uuid,text,public.integration_connections,uuid,boolean)', '(o.state <> ''refused'' or x.provider is null)',
      '(o.state <> ''refused'' or x.provider is null or o.answer_code = ''no_payroll_number'' and o.attempt > 0)'),
    ('public.hr_partner_history(uuid)', '''open'', (select count(*) from private.hr_partner_outbox o where o.batch_id = b.id and o.state in (''waiting'', ''sent''))',
      '''open'', (select count(*) from private.hr_partner_outbox o where o.batch_id = b.id and o.state in (''waiting'', ''sent'', ''no_answer''))')) x(fn, was, now) loop
    d := pg_catalog.pg_get_functiondef(p.fn::regprocedure);
    e := replace(d, p.was, p.now);
    if length(e) - length(d) <> length(p.now) - length(p.was) then raise exception '% is not the expected version; nothing changed.', p.fn; end if;
    execute e;
  end loop;
end;
$mig$;
