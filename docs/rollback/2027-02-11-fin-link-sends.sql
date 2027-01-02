-- Roll back 20270211100040_fin_link_sends.sql.
-- Drafts that were sent stay in Xero, and Taventra Hub no longer knows which bills they were: sending switched on again after this would look for each one first.
-- Payments that came from Xero stay, as "Other" with the reference "Xero". What a person said about suppliers, accounts and VAT is deleted.
-- Sending stops, also where it was switched on.
update private.fin_links set can_send = false, send_from = null where can_send or send_from is not null;
drop trigger fin_links_rules_of_sending on private.fin_links;
drop trigger fin_links_sending_after on private.fin_links;
drop trigger fin_links_leave_bills on private.fin_links;
drop trigger fin_link_bills_left on private.fin_link_bills;
update private.fin_bill_payments set method = 'other', reference = coalesce(reference, 'Xero') where method = 'xero';

-- the texts of the migration, the other way round and the last one first
do $p$
declare s text; x record;
begin
  for x in select * from (values
    (1, 'private.fin_link_lacks(private.fin_links)', $q$array['accounting.invoices.read', 'accounting.invoices'])) x(n, part, lacks)$q$, $q$array['accounting.invoices.read', 'accounting.invoices']),
    (3, 'send', l.can_send and not l.scopes @> array['accounting.invoices', 'accounting.contacts', 'accounting.attachments'])) x(n, part, lacks)$q$),
    (2, 'public.fin_link_options(uuid,uuid,text,jsonb)', $q$v_from date; v_today$q$, $q$v_from date; v_send date; v_today$q$),
    (3, 'public.fin_link_options(uuid,uuid,text,jsonb)', $q$when x.key = 'bills_from' then$q$, $q$when x.key = 'send_from' then (o -> 'can_send')::text is not distinct from 'true' and jsonb_typeof(x.value) = 'string' when x.key = 'bills_from' then$q$),
    (4, 'public.fin_link_options(uuid,uuid,text,jsonb)', $q$  update private.fin_links x set can_send = $q$, $q$  -- from which day is asked each time it is switched on
  if (o -> 'can_send')::text is not distinct from 'true' then
    if o ->> 'send_from' ~ '^\d{4}-\d{2}-\d{2}$' then
      begin v_send := (o ->> 'send_from')::date; exception when datetime_field_overflow or invalid_datetime_format then v_send := null; end;
    end if;
    if v_send is null or v_send not between v_today - 366 and v_today + 31 then raise exception 'Choose the day from which approved bills are sent: in the last year, or in the next month.' using errcode = '22023'; end if;
  end if;
  if coalesce((o ->> 'can_send')::boolean, l.can_send) and coalesce(o ->> 'bills_in', l.bills_in) = 'provider' then
    raise exception 'The bills of a company are kept in Xero, or sent there from here. Switch one off first.' using errcode = '22023';
  end if;
  update private.fin_links x set send_from = case when o ? 'can_send' then v_send else x.send_from end, can_send = $q$),
    (5, 'public.fin_links(uuid)', $q$'can_send', l.can_send,$q$, $q$'can_send', l.can_send, 'send_from', l.send_from, 'send_problem', l.send_problem, 'has_sent', exists (select 1 from private.fin_link_sends q where q.link_id = l.id and q.state = 'sent'), 'sent_read_at', l.sent_read_at, 'sent_problem', l.sent_problem,$q$),
    (6, 'public.fin_link_exchange(text,uuid)', $q$'bills_in', l.bills_in) from private.fin_links l$q$, $q$'bills_in', l.bills_in) || case when exists (select 1 from private.fin_link_sends q where q.link_id = l.id and q.state = 'sent') then '{"has_sent": true}'::jsonb else '{}' end from private.fin_links l$q$),
    (7, 'public.fin_link_claim(text,uuid,uuid)', $q$'paid_from', (date_trunc$q$, $q$-- bills that went there: those that are not finished or were not read since they went or were joined, and all that changed since the last time
    'sent', (select jsonb_build_object('bills', coalesce(jsonb_agg(q.external_id order by q.sent_at desc) filter (where not (q.sent_figures -> 'credit')::boolean and (q.there ->> 'status' not in ('paid', 'voided', 'deleted') or q.sent_at > coalesce(l.sent_read_at, '-infinity'))), '[]'),
        'credits', coalesce(jsonb_agg(q.external_id order by q.sent_at desc) filter (where (q.sent_figures -> 'credit')::boolean and (q.there ->> 'status' not in ('paid', 'voided', 'deleted') or q.sent_at > coalesce(l.sent_read_at, '-infinity'))), '[]'), 'since', l.sent_read_at - interval '10 minutes', 'asked_at', now())
      from private.fin_link_sends q where q.link_id = l.id and q.state = 'sent' and (l.sent_read_at >= l.round_at) is not true and (l.provider = 'mock_xero' or l.scopes && array['accounting.invoices.read', 'accounting.invoices']) having count(*) > 0),
    'paid_from', (date_trunc$q$),
    (8, 'public.fin_pay_bills(uuid,date,text,text,jsonb)', $q$or jsonb_typeof(e -> 'seen') is distinct from 'string')$q$, $q$or jsonb_typeof(e -> 'seen') is distinct from 'string' or jsonb_typeof(e -> 'in_books') not in ('boolean', 'null'))$q$),
    (9, 'public.fin_pay_bills(uuid,date,text,text,jsonb)', $q$e ->> 'seen' as seen from$q$, $q$e ->> 'seen' as seen, (e ->> 'in_books')::boolean as in_books from$q$),
    (10, 'public.fin_pay_bills(uuid,date,text,text,jsonb)', $q$method, reference, recorded_by)$q$, $q$method, reference, in_books, recorded_by)$q$),
    (11, 'public.fin_pay_bills(uuid,date,text,text,jsonb)', $q$nullif(btrim(p_reference), ''), (select auth.uid()));$q$, $q$nullif(btrim(p_reference), ''), i.in_books, (select auth.uid()));$q$),
    (12, 'private.finance_attention(uuid)', $q$  if v_adds then
$q$, $q$  if v_adds and p_org is distinct from private.shared_demo() then
    return query
    select 'bill_in_accounts', 2, case when count(*) = 1 then '1 bill needs you in Xero' else count(*) || ' bills need you in Xero' end, null::text, null::timestamptz,
      '/finance/costs' || case when count(*) = 1 then '/' || min(q.bill_id::text) else '' end, coalesce(q.location_id, p_org), q.location_id
    from private.fin_send_asks(p_org) q group by q.location_id;
  end if;
  if v_adds then
$q$),
    (13, 'private.action_items_for(uuid,text[])', $q$'bill_question', 'accounts_sign_in'$q$, $q$'bill_question', 'accounts_sign_in', 'bill_in_accounts'$q$),
    (14, 'private.action_kind_departments()', $q$    ('accounts_sign_in',             array['mine']),
$q$, $q$    ('accounts_sign_in',             array['mine']),
    ('bill_in_accounts',             array['mine']),
$q$),
    -- a company that moved its bills to Xero later: one that was sent there and counts here, by its day here, doesn't count a second time as a bill of Xero
    (15, 'private.fin_link_bill_parts(uuid,integer)', $q$z.link_id = k.id and z.bill_date >= k.bills_from)$q$, $q$z.link_id = k.id and z.bill_date >= k.bills_from
    and z.external_id not in (select q.external_id from k join private.fin_link_sends q on q.link_id = k.id and q.external_id is not null and q.state = 'sent' cross join lateral (select y.voided_at, y.bill_date from private.fin_bills y where y.id = q.bill_id offset 0) c where c.voided_at is null and c.bill_date < k.bills_from))$q$),
    -- and one of that day or later that went there, and is not among the bills that are read there (a draft, or it has an earlier day there), goes on counting here
    (16, 'private.fin_cash_moves(uuid,uuid)', $q$  v_parts private.fin_link_part[] := '{}';$q$, $q$  v_here constant uuid[] := array(select h from private.fin_link_still_here(p_company) h);   -- but not these: they went there, and don't count there yet
  v_parts private.fin_link_part[] := '{}';$q$),
    (17, 'private.fin_cash_moves(uuid,uuid)', $q$f.paid_on >= v_open and b.bill_date < v_kept$q$, $q$f.paid_on >= v_open and (b.bill_date < v_kept or b.id = any (v_here))$q$),
    (18, 'private.fin_cash_moves(uuid,uuid)', $q$not b.is_credit and b.bill_date < v_kept and$q$, $q$not b.is_credit and (b.bill_date < v_kept or b.id = any (v_here)) and$q$),
    (19, 'private.fin_cash_moves(uuid,uuid)', $q$f.bill_date >= v_kept and f.voided_at$q$, $q$f.bill_date >= v_kept and f.id <> all (v_here) and f.voided_at$q$),
    (20, 'private.fin_cash_moves(uuid,uuid)', $q$b.bill_date < v_kept and b.bill_date between$q$, $q$(b.bill_date < v_kept or b.id = any (v_here)) and b.bill_date between$q$),
    (21, 'private.fin_cash_moves(uuid,uuid)', $q$b.bill_date < v_kept and f.paid_on between$q$, $q$(b.bill_date < v_kept or b.id = any (v_here)) and f.paid_on between$q$),
    (22, 'private.fin_cash_moves(uuid,uuid)', $q$b.bill_date < v_kept and k.due between$q$, $q$(b.bill_date < v_kept or b.id = any (v_here)) and k.due between$q$),
    -- one that went there with its own deliveries or order, which are taken off here already: it covers no other delivery or order
    (24, 'private.fin_cash_moves(uuid,uuid)', $q$  v_orders uuid[] := '{}';$q$, $q$  v_own constant text[] := array(select q.external_id from private.fin_links k join private.fin_link_sends q on q.link_id = k.id and q.state = 'sent' and q.external_id is not null
      cross join lateral (select y.id, y.voided_at, y.order_id, y.purchase_id from private.fin_bills y where y.id = q.bill_id offset 0) c
    where k.company_id = p_company and k.status <> 'disconnected' and c.voided_at is null and (c.order_id is not null or c.purchase_id is not null or exists (select 1 from private.fin_bill_lines y where y.bill_id = c.id and y.live)));
  v_orders uuid[] := '{}';$q$),
    (25, 'private.fin_cash_moves(uuid,uuid)', $q$p.bill <> all (v_stands) and p.day$q$, $q$p.bill <> all (v_stands || v_own) and p.day$q$),
    (26, 'private.fin_cash_moves(uuid,uuid)', $q$v_parts, v_stands || v_bought) u)$q$, $q$v_parts, v_stands || v_bought || v_own) u)$q$),
    -- what went there counts once, here or there: only the others are asked about. And one that is typed in both, with a day on each side of the change, counts twice
    (23, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$ = p_company group by k.bills_from
$q$, $q$ = p_company
      and (c.is_credit or not exists (select 1 from private.fin_link_sends q where q.link_id = k.id and q.bill_id = c.id and q.state = 'sent' and not private.fin_send_gone(q.there))) group by k.bills_from
    union all select 25, 'link_twice', string_agg(distinct c.supplier_name, ', '), count(distinct c.id) from k join private.fin_bills c on c.organisation_id = p_org and c.voided_at is null and not c.is_credit and c.bill_date between k.bills_from - 31 and k.bills_from - 1
      and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company and private.fin_line_figure(c.line) is distinct from 'wages' and not exists (select 1 from private.fin_lines y where y.key = c.line and y.section = 'below')
      join private.fin_link_bills z on z.link_id = k.id and z.bill_date >= k.bills_from and z.total_pence = c.net_pence + c.vat_pence and private.fin_supplier_key(z.supplier_name) = private.fin_supplier_key(c.supplier_name)
        and case when nullif(btrim(c.reference), '') is null or z.number is null then z.bill_date - c.bill_date <= 6 else z.bill_date - c.bill_date <= 31 and lower(btrim(c.reference)) = lower(z.number) end
      where k.bills_in = 'provider' and not exists (select 1 from private.fin_link_sends q where q.link_id = k.id and q.bill_id = c.id and q.state = 'sent') having count(*) > 0
$q$)) y(n, fn, was, becomes) order by n desc loop
    s := pg_get_functiondef(x.fn::regprocedure);
    if (length(s) - length(replace(s, x.becomes, ''))) <> length(x.becomes) then raise exception '% has changed: read it again (%).', x.fn, x.n; end if;
    execute replace(s, x.becomes, x.was);
  end loop;
end $p$;

do $p$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
    and p.proname in ('fin_send_can', 'fin_send_block', 'fin_send_figures', 'fin_send_stamp', 'fin_send_pay_like', 'fin_send_gone', 'fin_send_foreign', 'fin_send_due', 'fin_send_round', 'fin_send_open', 'fin_send_link', 'fin_send_facts', 'fin_send_next', 'fin_send_start', 'fin_send_taken', 'fin_send_is_there', 'fin_send_done', 'fin_send_photo', 'fin_send_removed', 'fin_send_close_round', 'fin_send_pay_why', 'fin_send_settle', 'fin_send_take_payments', 'fin_send_problems', 'fin_send_lost', 'fin_send_bills', 'fin_send_again', 'fin_send_answer', 'fin_send_close', 'fin_send_looked', 'fin_send_now', 'fin_send_view', 'fin_send_asks', 'fin_sends', 'fin_bill_sending', 'fin_link_practice_sent', 'fin_link_save_sent', 'fin_link_still_here', 'fin_link_left_out', 'tg_fin_link_left', 'tg_fin_link_bills_left', 'require_fin_send', 'tg_fin_link_sending', 'tg_fin_link_sending_after') loop
    execute format('drop function %s', f);
  end loop;
end $p$;

drop table private.fin_link_payments;
drop table private.fin_link_sends;
drop table private.fin_link_suppliers;
drop table private.fin_link_accounts;
drop table private.fin_link_tax;
drop table private.fin_link_left;

alter table private.fin_bill_payments
  drop column in_books,
  drop constraint fin_bill_payments_method_check,
  add constraint fin_bill_payments_method_check check (method in ('bank', 'card', 'cash', 'direct_debit', 'credit', 'other'));
alter table private.fin_links
  drop constraint fin_links_send_from_a_day,
  drop constraint fin_links_send_or_keep,
  drop column send_from,
  drop column send_worker,
  drop column send_until,
  drop column send_job_id,
  drop column send_job_at,
  drop column send_problem,
  drop column sent_read_at,
  drop column sent_problem,
  drop column short_code,
  drop column rounding_key;
