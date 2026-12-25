-- Taventra Hub · Events invoices 3/5: payments and refunds recorded by hand, and what is still owed.
-- Plan: docs/superpowers/plans/2026-12-25-events-invoices.md. Tests: supabase/tests/events_invoices_test.sql (V10–V14).
--  * public.ev_invoice_payments: money in (or out, for a refund). A wrong one is reversed and stays on record.
--  * private.ev_invoice_money: total, credited, paid, balance and status, always worked out, never stored.
--  * method 'moved': money kept for another invoice, a refund on one and a payment on the other.
--  * "Deposit paid" on the booking follows its deposit invoices (private.ev_refresh_deposit_paid).
-- No card is taken: these are notes of money that moved somewhere else.

create table public.ev_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  invoice_id uuid not null,
  refund boolean not null default false,
  amount_pence integer not null check (amount_pence between 1 and 100000000),
  paid_on date not null,
  method text not null check (method in ('bank', 'card', 'cash', 'cheque', 'moved', 'other')),
  reference text check (char_length(reference) <= 100),
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  reversed_by uuid references public.profiles (id) on delete set null,
  reversed_at timestamptz,
  reversed_reason text check (char_length(reversed_reason) <= 300),
  check ((reversed_at is null) = (reversed_reason is null)),
  foreign key (invoice_id, organisation_id) references public.ev_invoices (id, organisation_id)
);
create index ev_invoice_payments_invoice_idx on public.ev_invoice_payments (invoice_id, organisation_id);
create index ev_invoice_payments_org_idx on public.ev_invoice_payments (organisation_id, paid_on);
create index ev_invoice_payments_recorded_by_idx on public.ev_invoice_payments (recorded_by);
create index ev_invoice_payments_reversed_by_idx on public.ev_invoice_payments (reversed_by);
create trigger ev_invoice_payments_fixed before update on public.ev_invoice_payments
  for each row execute function private.ev_keep_as_written('reversed_by', 'reversed_at', 'reversed_reason');
create trigger ev_invoice_payments_audit after insert or update or delete on public.ev_invoice_payments
  for each row execute function private.audit_row_change('organisation_id', 'amount_pence', 'reference', 'reversed_reason');

alter table public.ev_invoice_payments enable row level security;
revoke all on public.ev_invoice_payments from anon, authenticated;
grant select on public.ev_invoice_payments to authenticated;
create policy "Invoice holders can view payments"
  on public.ev_invoice_payments for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false)
    -- the invoices' own policy decides which properties
    and invoice_id in (select i.id from public.ev_invoices i)
  );

-- Total, credited, paid (less refunds), balance and status of the invoices asked for: one invoice, one booking, one
-- property, or a whole business (all null). Statuses: not_due, due_soon (today and the next 6 days), overdue, paid,
-- refund (more was paid than is owed), credited, and credit for a credit note.
create function private.ev_invoice_money(p_org uuid, p_location uuid, p_event uuid, p_invoice uuid)
returns table (invoice_id uuid, event_id uuid, location_id uuid, kind text, number text, seq integer, issued_on date, due_on date,
  total_pence integer, credited_pence integer, paid_pence integer, balance_pence integer, state text)
language sql
stable
security definer
set search_path = ''
as $$
  with m as (
    select i.*, private.org_today(i.organisation_id) as today,
      coalesce((select sum(c.total_pence) from public.ev_invoices c where c.credits_id = i.id), 0)::integer as credited,
      coalesce((select sum(case when p.refund then -p.amount_pence else p.amount_pence end)
                from public.ev_invoice_payments p where p.invoice_id = i.id and p.reversed_at is null), 0)::integer as paid
    from public.ev_invoices i
    where i.organisation_id = p_org and (p_location is null or i.location_id = p_location)
      and (p_event is null or i.event_id = p_event) and (p_invoice is null or i.id = p_invoice)
  )
  select m.id, m.event_id, m.location_id, m.kind, m.number, m.seq, m.issued_on, m.due_on, m.total_pence, m.credited, m.paid,
    case when m.kind = 'credit' then 0 else m.total_pence - m.credited - m.paid end,
    case when m.kind = 'credit' then 'credit'
         when m.total_pence - m.credited - m.paid < 0 then 'refund'
         when m.credited = m.total_pence then 'credited'
         when m.total_pence - m.credited - m.paid = 0 then 'paid'
         when m.due_on < m.today then 'overdue'
         when m.due_on <= m.today + 6 then 'due_soon'
         else 'not_due' end
  from m;
$$;
revoke all on function private.ev_invoice_money(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- The day the booking's deposit invoices were paid in full, or null: none stands, or money is still owed on one.
create function private.ev_deposit_paid_on(p_event uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case when bool_and(m.balance_pence <= 0) then max(p.paid_on) end
  from public.ev_events e
  cross join lateral private.ev_invoice_money(e.organisation_id, null, e.id, null) m
  left join lateral (select max(x.paid_on) as paid_on from public.ev_invoice_payments x
                     where x.invoice_id = m.invoice_id and x.reversed_at is null and not x.refund) p on true
  where e.id = p_event and m.kind = 'deposit' and m.credited_pence < m.total_pence;
$$;
revoke all on function private.ev_deposit_paid_on(uuid) from public, anon, authenticated;

-- p_before: ev_deposit_paid_on before the change. A day that somebody typed on the booking is left as it is.
create function private.ev_refresh_deposit_paid(p_event uuid, p_before date)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ev_event_details d set deposit_paid_on = x.paid_on, updated_at = now()
  from (select private.ev_deposit_paid_on(p_event) as paid_on) x
  where d.event_id = p_event and d.deposit_paid_on is not distinct from p_before and x.paid_on is distinct from p_before;
$$;
revoke all on function private.ev_refresh_deposit_paid(uuid, date) from public, anon, authenticated;

-- One booking's invoices, for its page. People who run events but do not hold events.invoices get the status and no amounts.
create function public.ev_invoice_states(p_org uuid, p_event uuid)
returns table (invoice_id uuid, kind text, number text, issued_on date, due_on date, state text, total_pence integer, balance_pence integer,
  stands boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_full boolean;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  v_full := e.id is not null and coalesce(private.ev_can(p_org, e.location_id, 'events.invoices'), false);
  if not v_full then
    perform private.ev_require_manage(p_org, e.location_id);
  end if;
  return query
  select m.invoice_id, m.kind, m.number, m.issued_on, m.due_on, m.state,
    -- an invoice from the property the booking was at before belongs to that property's people
    case when v_full and private.ev_can(p_org, m.location_id, 'events.invoices') then m.total_pence end,
    case when v_full and private.ev_can(p_org, m.location_id, 'events.invoices') then m.balance_pence end,
    -- not a credit note, and not credited in full: with money to refund, the state alone does not say it
    m.kind <> 'credit' and m.credited_pence < m.total_pence
  from private.ev_invoice_money(p_org, null, p_event, null) m
  order by m.issued_on desc, m.seq desc;
end;
$$;
revoke all on function public.ev_invoice_states(uuid, uuid) from public, anon;
grant execute on function public.ev_invoice_states(uuid, uuid) to authenticated;

-- Every invoice of a property, with amounts, for the invoices page and the accountant's file.
create function public.ev_invoice_list(p_org uuid, p_location uuid)
returns table (invoice_id uuid, event_id uuid, kind text, number text, seq integer, issued_on date, due_on date, total_pence integer,
  credited_pence integer, paid_pence integer, balance_pence integer, state text, client text, event_title text, event_on timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.ev_require_invoices(p_org, p_location);
  return query
  select m.invoice_id, m.event_id, m.kind, m.number, m.seq, m.issued_on, m.due_on, m.total_pence, m.credited_pence, m.paid_pence,
    m.balance_pence, m.state, coalesce(i.content #>> '{client,company}', i.content #>> '{client,name}'),
    i.content #>> '{event,title}', (i.content #>> '{event,starts_at}')::timestamptz
  from private.ev_invoice_money(p_org, p_location, null, null) m
  join public.ev_invoices i on i.id = m.invoice_id
  order by m.seq desc;
end;
$$;
revoke all on function public.ev_invoice_list(uuid, uuid) from public, anon;
grant execute on function public.ev_invoice_list(uuid, uuid) to authenticated;

-- The invoice, after locking its booking, for somebody who may work with invoices at both properties.
create function private.ev_invoice_for_holder(p_org uuid, p_invoice uuid)
returns public.ev_invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.ev_invoices;
begin
  select * into i from public.ev_invoices x where x.id = p_invoice and x.organisation_id = p_org;
  perform private.ev_require_invoices(p_org, i.location_id);
  -- the invoice's own property decides who may record money for it; the lock is the booking's
  perform 1 from public.ev_events e where e.id = i.event_id for update;
  return i;
end;
$$;
revoke all on function private.ev_invoice_for_holder(uuid, uuid) from public, anon, authenticated;

-- p_seen: the balance on the page. If somebody recorded a payment meanwhile it differs, and nothing is saved twice.
-- p_over: the person ticked that more was paid than is owed.
create function public.ev_record_payment(p_org uuid, p_invoice uuid, p_amount integer, p_on date, p_method text, p_reference text,
  p_refund boolean, p_over boolean, p_seen integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.ev_invoices := private.ev_invoice_for_holder(p_org, p_invoice);
  m record;
  v_id uuid;
  v_today date := private.org_today(p_org);
  v_paid_on date := private.ev_deposit_paid_on(i.event_id);
begin
  if i.kind = 'credit' then
    raise exception 'Record a refund on the invoice, not on the credit note.' using errcode = '22023';
  end if;
  select * into m from private.ev_invoice_money(p_org, null, null, i.id);
  if m.balance_pence is distinct from p_seen then
    raise exception 'A payment or credit note was added since you opened the page. Refresh the page and look again.' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount not between 1 and 100000000 then
    raise exception 'Give the amount, more than zero.' using errcode = '22023';
  end if;
  if p_on is null or p_on > v_today or p_on < i.issued_on - 366 then
    raise exception 'Give the day the money was paid. It cannot be in the future.' using errcode = '22023';
  end if;
  if coalesce(p_refund, false) then
    if p_amount > m.paid_pence then
      raise exception 'A refund cannot be more than was paid on this invoice.' using errcode = '22023';
    end if;
  elsif p_amount > greatest(m.balance_pence, 0) and not coalesce(p_over, false) then
    raise exception 'This is more than is owed. If they did pay more, tick the box and save again.' using errcode = '22023';
  end if;
  insert into public.ev_invoice_payments (organisation_id, invoice_id, refund, amount_pence, paid_on, method, reference, recorded_by)
  values (p_org, i.id, coalesce(p_refund, false), p_amount, p_on, p_method,
    private.ev_json_text(to_jsonb(p_reference), 'The reference', 100), (select auth.uid()))
  returning id into v_id;
  perform private.ev_refresh_deposit_paid(i.event_id, v_paid_on);
  return v_id;
exception
  when check_violation or not_null_violation then
    raise exception 'Choose how it was paid.' using errcode = '22023';
end;
$$;
revoke all on function public.ev_record_payment(uuid, uuid, integer, date, text, text, boolean, boolean, integer) from public, anon;
grant execute on function public.ev_record_payment(uuid, uuid, integer, date, text, text, boolean, boolean, integer) to authenticated;

create function public.ev_reverse_payment(p_org uuid, p_payment uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.ev_invoice_payments;
  i public.ev_invoices;
  m record;
  v_paid_on date;
  v_reason text := private.ev_json_text(to_jsonb(p_reason), 'The reason', 300);
begin
  select * into p from public.ev_invoice_payments x where x.id = p_payment and x.organisation_id = p_org;
  i := private.ev_invoice_for_holder(p_org, p.invoice_id);
  if v_reason is null then
    raise exception 'Say why this entry is wrong.' using errcode = '22023';
  end if;
  select * into p from public.ev_invoice_payments x where x.id = p_payment for update;
  if p.reversed_at is not null then
    raise exception 'This entry has been reversed already.' using errcode = 'P0001';
  end if;
  select * into m from private.ev_invoice_money(p_org, null, null, i.id);
  if not p.refund and m.paid_pence - p.amount_pence < 0 then
    raise exception 'A refund was recorded after this payment. Reverse the refund first.' using errcode = 'P0001';
  end if;
  v_paid_on := private.ev_deposit_paid_on(i.event_id);
  update public.ev_invoice_payments set reversed_at = now(), reversed_by = (select auth.uid()), reversed_reason = v_reason where id = p.id;
  perform private.ev_refresh_deposit_paid(i.event_id, v_paid_on);
end;
$$;
revoke all on function public.ev_reverse_payment(uuid, uuid, text) from public, anon;
grant execute on function public.ev_reverse_payment(uuid, uuid, text) to authenticated;
