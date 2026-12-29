-- Taventra Hub · Switched-off approvals are told, own shares, and the access log without the kind of a request (review of HR pay, 29/12/2026).
--
--  * Somebody with hr.approve could switch "a second person agrees" off, change a rate alone and switch it on again; only the access log knew that
--    set-up was opened. Now everybody else who may approve gets a notice at once: which business step, never a person or an amount.
--  * Nobody changes the number of their own shares, as with their own amounts.
--  * hr_access_log_list() no longer hands over whether a pay request was a bonus: its readers may not see pay.
-- Previous hr_save_setup: 20270117030500. hr_set_benefit_member: 20270117040500. hr_access_log_list: 20270115200090.
-- Test: supabase/tests/pay_review_test.sql. Rollback: docs/rollback/2027-01-17-hr-pay-review.sql.
do $mig$
declare
  d text; r record;
begin
  for r in select * from (values
    ('public.hr_save_setup(uuid,integer,jsonb)', '  -- which choices, never what they were set to
', '  if o.pay_second_person and not s.pay_second_person or o.vacancy_approval and not s.vacancy_approval then
    perform private.notify(p_org, x.u, ''hr.approval_off'', ''An approval step was switched off'', ''Open HR set-up to see it. If you did not expect this, ask who changed it.'', ''/staff/hr-setup'')
    from private.members_with_permission(p_org, ''hr.approve'') x(u);
  end if;
  -- which choices, never what they were set to
'),
    ('public.hr_set_benefit_member(uuid,uuid,jsonb)', '  if v_note is not null and b.kind = ''health''', '  if b.kind = ''shares'' and private.my_membership(b.organisation_id) = p_membership
     and nullif((p_payload ->> ''shares'')::integer, 0) is distinct from (select x.shares from private.hr_benefit_members x where x.benefit_id = b.id and x.membership_id = p_membership) then
    raise exception ''Somebody else has to change the number of your own shares.'' using errcode = ''42501'';
  end if;
  if v_note is not null and b.kind = ''health'''),
    ('public.hr_access_log_list(uuid,integer)', 'l.action, l.detail
', 'l.action, case l.action when ''ask_pay'' then l.detail - ''kind'' else l.detail end
')) v(f, o, n)
  loop
    d := pg_get_functiondef(r.f::regprocedure);
    if length(d) - length(replace(d, r.o, '')) <> length(r.o) then raise exception '% is not the expected version; nothing changed.', r.f; end if;
    execute replace(d, r.o, r.n);
  end loop;
end
$mig$;
