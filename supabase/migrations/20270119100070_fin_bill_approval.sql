-- Taventra Hub · Finance Part 4 (7/8): approve a bill before it is paid.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 7.
--
--  * From the day the business chose, a new bill waits for approval, unless it is small enough. It counts in the profit and in what is
--    owed from the start, because the cost is real; it only can't be recorded as paid, and a credit note can't be used.
--  * A change of the amount, supplier, dates, property, number, photo, delivery, repair, purchase or credits asks for approval again.
--    The steps before it stay: private.fin_bill_steps is never changed. An older bill that somebody changes asks for approval as well.
--  * Nobody approves a bill they typed in, joined or changed. When nobody else can approve that amount, they can, and the record says so.
--  * Bills of one supplier at one property, dated or added on the same day, count together for the limit, so that splitting a bill does
--    not get round it.
--  * Money that went out of the till already: the bill waits, and the payment is recorded when it is approved.
--  * My work says how many bills wait for this person. One notice a day, without amounts or names.
--  * fin_bills gets the column approval. fin_pay_bills, fin_use_credit, fin_bill, fin_bill_paid_out, fin_save_bill_setup,
--    private.action_items_for and private.action_kind_departments are patched from the versions in the database.
-- Test: supabase/tests/fin_bill_approval_test.sql

alter table private.fin_bills
  add column approval text not null default 'not_needed' check (approval in ('not_needed', 'waiting', 'sent_back', 'approved')),
  add column approved_alone boolean not null default false,
  add constraint fin_bills_alone_check check (not approved_alone or approval = 'approved');
create index finance_bills_waiting_idx on private.fin_bills (organisation_id) where approval in ('waiting', 'sent_back') and voided_at is null;
-- the other bills of one supplier, without reading the names on all of them
create index fin_bills_same_supplier_idx on private.fin_bills (organisation_id, private.fin_same_words(supplier_name)) where voided_at is null;

create table private.fin_bill_steps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  bill_id uuid not null references private.fin_bills (id) on delete cascade,
  step text not null check (step in ('sent', 'changed', 'sent_back', 'approved')),
  by_person uuid references public.profiles (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  note text check (char_length(btrim(note)) between 2 and 300),
  figures jsonb not null,                                      -- the bill as it was at this step
  check (step <> 'sent_back' or note is not null)
);
create index fin_bill_steps_bill_idx on private.fin_bill_steps (bill_id, at);
create index fin_bill_steps_org_idx on private.fin_bill_steps (organisation_id);
create index fin_bill_steps_by_idx on private.fin_bill_steps (by_person);
alter table private.fin_bill_steps enable row level security;
revoke all on private.fin_bill_steps from public, anon, authenticated, service_role;

create function private.fin_guard_bill_steps()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- a person who is deleted leaves the step; a business that is deleted takes it along
  if tg_op = 'UPDATE' and new.by_person is null
     and (new.id, new.organisation_id, new.bill_id, new.step, new.at, new.note, new.figures) is not distinct from (old.id, old.organisation_id, old.bill_id, old.step, old.at, old.note, old.figures) then
    return new;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from private.fin_bills b where b.id = old.bill_id) then return old; end if;
  raise exception 'The history of a bill can''t be changed.' using errcode = '22023';
end;
$$;
create trigger fin_bill_steps_kept before update or delete on private.fin_bill_steps for each row execute function private.fin_guard_bill_steps();

/* This bill with the others of its supplier at this property that are dated or were added on the same day. */
create function private.fin_bill_together(b private.fin_bills)
returns table (id uuid, pence bigint)
language sql stable security definer set search_path = '' as $$
  select x.id, x.net_pence + x.vat_pence from private.fin_bills x
  where x.organisation_id = b.organisation_id and x.voided_at is null and x.is_credit = b.is_credit and x.location_id is not distinct from b.location_id
    and (x.bill_date = b.bill_date
         or x.created_at >= ((b.created_at at time zone 'Europe/London')::date)::timestamp at time zone 'Europe/London'
            and x.created_at < ((b.created_at at time zone 'Europe/London')::date + 1)::timestamp at time zone 'Europe/London')
    and private.fin_same_words(x.supplier_name) = private.fin_same_words(b.supplier_name);
$$;

/* Everybody who typed it in, joined it or changed it. */
create function private.fin_bill_authors(b private.fin_bills)
returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array(select b.created_by where b.created_by is not null
               union select s.by_person from private.fin_bill_steps s where s.bill_id = b.id and s.step in ('sent', 'changed') and s.by_person is not null);
$$;

/* Who can approve this much for this bill: the permission, the limit of the role, the property, and pay for a bill that is pay. */
create function private.fin_bill_approvers(b private.fin_bills, p_pence bigint)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id
  from private.fin_people_who(b.organisation_id, case when not exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below') then b.location_id end,
         array['finance.approve_bills'] || case when private.fin_line_figure(b.line) = 'wages' then array['pay.manage'] else '{}' end) u(id)
  join public.memberships m on m.organisation_id = b.organisation_id and m.user_id = u.id
  cross join lateral private.fin_role_limit(m.role_id) q
  where q.allowed and (q.max_pence is null or q.max_pence >= p_pence);
$$;

/* Whether this person can approve this bill, and why not. why: cant, over (the limit), author (somebody else does it), photo, alone, yes. */
create function private.fin_bill_approval(b private.fin_bills)
returns table (why text, pence bigint, together integer, max_pence bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me constant uuid := (select auth.uid());
  l record;
  v_authors uuid[];
  v_author boolean;
begin
  select sum(t.pence), count(*) into pence, together from private.fin_bill_together(b) t;
  select * into l from private.fin_bill_limit(b.organisation_id, b.location_id, v_me);
  max_pence := l.max_pence;
  v_authors := private.fin_bill_authors(b);
  v_author := coalesce(v_me = any (v_authors), false);
  why := case
    when not l.allowed or not coalesce(private.fin_can(b.organisation_id, 'finance.approve_bills'), false) or not private.fin_sees_bill(b) then 'cant'
    when l.max_pence < pence then 'over'
    when v_author and exists (select 1 from private.fin_bill_approvers(b, pence) a where a <> all (v_authors)) then 'author'
    when (private.fin_bill_settings_of(b.organisation_id)).needs_photo and cardinality(b.pages) = 0 then 'photo'
    when v_author then 'alone' else 'yes' end;
  return next;
end;
$$;

create function private.fin_bill_step(b private.fin_bills, p_step text, p_by uuid, p_note text default null)
returns void
language sql security definer set search_path = '' as $$
  insert into private.fin_bill_steps (organisation_id, bill_id, step, by_person, note, figures)
  values (b.organisation_id, b.id, p_step, p_by, nullif(btrim(p_note), ''),
          jsonb_build_object('supplier_name', b.supplier_name, 'reference', b.reference, 'bill_date', b.bill_date, 'due_date', b.due_date, 'net_pence', b.net_pence, 'vat_pence', b.vat_pence,
                             'is_credit', b.is_credit, 'location_id', b.location_id, 'pages', cardinality(b.pages)));
$$;

/* One notice a day to each person who could approve it, without a name or an amount. */
create function private.fin_tell_bill_waits(b private.fin_bills)
returns void
language sql security definer set search_path = '' as $$
  select private.notify(b.organisation_id, a, 'finance.bills_to_approve', 'Bills are waiting for your approval', null, '/finance/costs')
  from private.fin_bill_approvers(b, (select sum(t.pence)::bigint from private.fin_bill_together(b) t)) a
  where a <> all (private.fin_bill_authors(b))
    and not exists (select 1 from public.notifications n where n.organisation_id = b.organisation_id and n.recipient_id = a and n.kind = 'finance.bills_to_approve'
                    and (n.created_at at time zone 'Europe/London')::date = private.org_today(b.organisation_id));
$$;

/* A bill is new, or something about it changed. */
create function private.fin_ask_approval(p_bill uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  b private.fin_bills; x private.fin_bills;
  s private.fin_bill_settings;
  v_first boolean;
begin
  select * into b from private.fin_bills q where q.id = p_bill;
  if b.id is null or b.voided_at is not null then return; end if;
  s := private.fin_bill_settings_of(b.organisation_id);
  if s.approve_from is null or s.approve_from > private.org_today(b.organisation_id) then return; end if;
  if (select sum(t.pence) from private.fin_bill_together(b) t) <= coalesce(s.small_pence, 0) then
    if b.approval <> 'not_needed' then
      update private.fin_bills q set approval = 'not_needed', approved_alone = false where q.id = b.id;
      perform private.fin_bill_step(b, 'changed', (select auth.uid()));
    end if;
    return;
  end if;
  update private.fin_bills q set approval = 'waiting', approved_alone = false where q.id = b.id;
  v_first := not exists (select 1 from private.fin_bill_steps z where z.bill_id = b.id);
  -- typed in and joined to its delivery in one go is one step
  if v_first or not coalesce((select z.at >= now() and z.step in ('sent', 'changed') and z.by_person is not distinct from (select auth.uid())
                              from private.fin_bill_steps z where z.bill_id = b.id order by z.at desc limit 1), false) then
    perform private.fin_bill_step(b, case when v_first then 'sent' else 'changed' end, (select auth.uid()));
  end if;
  perform private.fin_tell_bill_waits(b);
  -- small ones of the same day, not paid yet, that needed no approval on their own
  for x in select q.* from private.fin_bills q where q.id in (select t.id from private.fin_bill_together(b) t where t.id <> b.id) and q.approval = 'not_needed'
             and (q.created_at at time zone 'Europe/London')::date >= s.approve_from order by q.id for update loop
    if private.fin_bill_paid(x.id) = 0 then
      update private.fin_bills q set approval = 'waiting', updated_at = clock_timestamp() where q.id = x.id;
      perform private.fin_bill_step(x, case when exists (select 1 from private.fin_bill_steps z where z.bill_id = x.id) then 'changed' else 'sent' end, x.created_by);
    end if;
  end loop;
end;
$$;

create function private.tg_fin_ask_approval()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'fin_bills' then
    perform private.fin_ask_approval(new.id);
  elsif tg_table_name = 'fin_credits_asked' then
    perform private.fin_ask_approval(q) from unnest(array[old.credit_bill_id, new.credit_bill_id]) q where q is not null;
  else
    perform private.fin_ask_approval(case when tg_op = 'DELETE' then old.bill_id else new.bill_id end);
  end if;
  return null;
end;
$$;
create trigger fin_bills_approval_new after insert on private.fin_bills for each row execute function private.tg_fin_ask_approval();
create trigger fin_bills_approval_changed after update on private.fin_bills for each row
  when (new.voided_at is null and
        (old.net_pence, old.vat_pence, old.is_credit, old.is_capital, old.supplier_name, old.reference, old.bill_date, old.due_date, old.location_id, old.company_id, old.pages, old.purchase_id, old.order_id)
        is distinct from
        (new.net_pence, new.vat_pence, new.is_credit, new.is_capital, new.supplier_name, new.reference, new.bill_date, new.due_date, new.location_id, new.company_id, new.pages, new.purchase_id, new.order_id))
  execute function private.tg_fin_ask_approval();
create trigger fin_bill_lines_approval after insert or delete or update of quantity, unit_cost_exact on private.fin_bill_lines for each row execute function private.tg_fin_ask_approval();
create trigger fin_bill_links_approval_in after insert or update of live on private.fin_bill_links for each row when (new.kind = 'repair') execute function private.tg_fin_ask_approval();
create trigger fin_bill_links_approval_out after delete on private.fin_bill_links for each row when (old.kind = 'repair') execute function private.tg_fin_ask_approval();
create trigger fin_credits_asked_approval after update of credit_bill_id on private.fin_credits_asked for each row when (old.credit_bill_id is distinct from new.credit_bill_id) execute function private.tg_fin_ask_approval();

create function private.fin_check_approved(b private.fin_bills)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if b.approval in ('waiting', 'sent_back') then
    raise exception '% from % is not approved yet, so it can''t be recorded as paid.', case when b.is_credit then 'The credit note' else 'The bill' end, b.supplier_name using errcode = '22023';
  end if;
end;
$$;

/* p_decision: approve; send_back with a question; send, by a person who may change bills, to answer it without a change. */
create function public.fin_decide_bill(p_org uuid, p_bill uuid, p_seen text, p_decision text, p_note text default null)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  b private.fin_bills;
  a record; o record;
  v_me constant uuid := (select auth.uid());
  v_note constant text := nullif(btrim(p_note), '');
  v_left bigint;
  v_fields text[] := array['approval'];
begin
  if p_decision is null or p_decision not in ('approve', 'send_back', 'send') then raise exception 'This is not valid.' using errcode = '22023'; end if;
  if not coalesce(private.fin_can(p_org, case when p_decision = 'send' then 'finance.bills' else 'finance.approve_bills' end), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
  if char_length(v_note) not between 2 and 300 then raise exception 'Write 2 to 300 letters.' using errcode = '22023'; end if;
  if b.approval = 'not_needed' then raise exception 'This bill needs no approval.' using errcode = '22023'; end if;
  if p_decision = 'approve' and b.approval = 'approved' then raise exception 'Somebody approved this bill already.' using errcode = '22023'; end if;
  if p_seen is distinct from b.updated_at::text then
    raise exception 'Someone changed this bill after you opened it. Nothing was saved. Look at it as it is now, then decide.' using errcode = '22023';
  end if;
  if p_decision = 'send' then
    if b.approval <> 'sent_back' then raise exception 'Nobody asked a question about this bill.' using errcode = '22023'; end if;
    update private.fin_bills x set approval = 'waiting', updated_at = clock_timestamp() where x.id = b.id;
    perform private.fin_bill_step(b, 'sent', v_me, v_note);
    perform private.fin_tell_bill_waits(b);
  else
    select * into a from private.fin_bill_approval(b);
    if a.why = 'cant' then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
    if p_decision = 'send_back' then
      if a.why in ('author', 'alone') then raise exception 'You added or changed this bill yourself.' using errcode = '22023'; end if;
      if v_note is null then raise exception 'Write your question.' using errcode = '22023'; end if;
      if b.approval = 'sent_back' then raise exception 'This bill was sent back already.' using errcode = '22023'; end if;
      if private.fin_bill_paid(b.id) > 0 and b.approval = 'approved' then raise exception 'This bill has a payment. Undo the payment first.' using errcode = '22023'; end if;
      update private.fin_bills x set approval = 'sent_back', approved_alone = false, updated_at = clock_timestamp() where x.id = b.id;
      perform private.fin_bill_step(b, 'sent_back', v_me, v_note);
      perform private.notify(p_org, u, 'finance.bill_question', 'There is a question about a bill you added', null, '/finance/costs/' || b.id)
      from unnest(private.fin_bill_authors(b)) u where u in (select private.fin_people_who(p_org, b.location_id, array['finance.bills']));
    else
      if a.why = 'over' then
        raise exception 'This is more than you can approve. Your limit is %.', private.fin_pounds(a.max_pence) || case when a.together > 1 then ', and bills of this supplier from the same day count together' else '' end using errcode = '22023';
      elsif a.why = 'author' then raise exception 'You added or changed this bill, so somebody else approves it.' using errcode = '22023';
      elsif a.why = 'photo' then raise exception 'Add a photo of the bill first. Your business asks for one.' using errcode = '22023';
      end if;
      if a.why = 'alone' then v_fields := v_fields || 'approved_alone'::text; end if;
      update private.fin_bills x set approval = 'approved', approved_alone = a.why = 'alone', updated_at = clock_timestamp() where x.id = b.id;
      perform private.fin_bill_step(b, 'approved', v_me, v_note);
      -- the money left the till before anybody approved it: it is recorded now
      select c.day, t.pence into o from private.fin_paid_out t join private.fin_till_counts c on c.id = t.count_id where t.bill_id = b.id limit 1;
      if o.day is not null and (private.fin_settings_of(p_org)).payments_from is not null and private.fin_bill_paid(b.id) = 0 then
        v_left := least(o.pence, private.fin_bill_left(b));
        if v_left > 0 then
          insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, recorded_by) values (p_org, b.id, o.day, v_left, 'cash', b.created_by);
          perform private.fin_audit(p_org, 'insert', 'fin_bill_payments', b.id, array['paid_on', 'amount_pence', 'method']);
        end if;
      end if;
    end if;
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_bills', b.id, v_fields || p_decision);
end;
$$;

/* Bills that wait, for the page and for My work: the first due first. */
create function public.fin_bills_to_approve(p_org uuid, p_location uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_ask bigint;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view') or private.fin_can(p_org, 'finance.approve_bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_location is not null and not private.fin_covers(p_org, p_location) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  v_ask := (private.fin_bill_settings_of(p_org)).ask_over_pence;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'location_id', b.location_id, 'supplier_name', b.supplier_name, 'reference', b.reference, 'bill_date', b.bill_date, 'due_date', b.due_date,
      'is_credit', b.is_credit, 'pence', b.net_pence + b.vat_pence, 'approval', b.approval, 'why', a.why, 'mine', (select auth.uid()) = any (private.fin_bill_authors(b)),
      'waits_for', case when a.why not in ('yes', 'alone') then private.fin_bill_waits_for(b, a.pence) end,
      -- beside a delivery or not, and on how many lines the two differ
      'checked', exists (select 1 from private.fin_bill_lines l where l.bill_id = b.id),
      'differences', case when exists (select 1 from private.fin_bill_lines l where l.bill_id = b.id)
        then (select count(*) from private.fin_bill_checks(b.id) c where greatest(c.short_pence, c.price_pence) > v_ask) else 0 end)
      order by b.due_date nulls last, b.bill_date, b.created_at, b.id), '[]')
    from private.fin_bills b cross join lateral private.fin_bill_approval(b) a
    where b.organisation_id = p_org and b.approval in ('waiting', 'sent_back') and b.voided_at is null and (p_location is null or b.location_id = p_location) and private.fin_sees_bill(b));
end;
$$;

/* Up to three names of people who can approve it: somebody who did not write it, or, when there is nobody else, the one who did. */
create function private.fin_bill_waits_for(b private.fin_bills, p_pence bigint)
returns text[]
language sql stable security definer set search_path = '' as $$
  with p as (select f.full_name, a <> all (private.fin_bill_authors(b)) as other from private.fin_bill_approvers(b, p_pence) a join public.profiles f on f.id = a)
  select array(select p.full_name from p where p.other or not exists (select 1 from p o where o.other) order by p.full_name limit 3);
$$;

/* My work: how many bills wait for this person at each property, and the questions about bills they added. */
create function private.finance_attention(p_org uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_approves boolean; v_adds boolean;
begin
  if not coalesce(private.module_member(p_org, 'finance') and private.session_is_aal2(), false) then return; end if;
  v_approves := coalesce(private.has_permission(p_org, 'finance.approve_bills'), false);
  v_adds := coalesce(private.has_permission(p_org, 'finance.bills'), false);
  if v_approves then
    return query
    select 'bill_to_approve', 2, case when count(*) = 1 then '1 bill to approve' else count(*) || ' bills to approve' end, null::text,
      min(b.due_date)::timestamp at time zone 'Europe/London', '/finance/costs' || case when count(*) = 1 then '/' || min(b.id::text) else '' end, coalesce(b.location_id, p_org), b.location_id
    from private.fin_bills b cross join lateral private.fin_bill_approval(b) a
    where b.organisation_id = p_org and b.approval = 'waiting' and b.voided_at is null and a.why in ('yes', 'alone')
    group by b.location_id;
  end if;
  if v_adds then
    return query
    select 'bill_question', 2, 'There is a question about a bill', null::text, null::timestamptz, '/finance/costs/' || b.id, b.id, b.location_id
    from private.fin_bills b
    where b.organisation_id = p_org and b.approval = 'sent_back' and b.voided_at is null and (select auth.uid()) = any (private.fin_bill_authors(b)) and private.fin_sees_bill(b);
  end if;
end;
$$;

/* How many this person can approve now, for the number on the menu. The Approvals page shows as many. */
create function private.finance_bills_waiting(p_org uuid)
returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.approve_bills'), false) then return 0; end if;
  return (select count(*) from (
    select 1 from private.fin_bills b cross join lateral private.fin_bill_approval(b) a
    where b.organisation_id = p_org and b.approval = 'waiting' and b.voided_at is null and a.why in ('yes', 'alone') limit 50) x);
end;
$$;

-- The list of bills says whether one is approved.
drop function public.fin_bills(uuid, uuid, date, date, text);
create function public.fin_bills(p_org uuid, p_location uuid, p_from date, p_to date, p_list text DEFAULT 'months'::text)
 RETURNS TABLE(id uuid, location_id uuid, company_id uuid, supplier_id uuid, supplier_name text, reference text, bill_date date, due_date date, from_month date, to_month date, line text, area text, net_pence bigint, vat_pence bigint, is_credit boolean, is_capital boolean, one_off boolean, one_off_reason text, note text, created_at timestamp with time zone, voided_at timestamp with time zone, void_reason text, seen text, people integer, paid_pence bigint, left_pence bigint, pay_state text, approval text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
declare
  v_pay boolean := coalesce(private.fin_sees_pay(p_org), false);
  v_whole boolean;
  v_mine uuid[];
  v_below text[];
  v_from constant date := (private.fin_settings_of(p_org)).payments_from;
  v_today constant date := private.org_today(p_org);
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  if p_list is null or p_list not in ('months', 'due', 'owed') then raise exception 'This list is not valid.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_from), private.fin_check_day(p_to);
  v_whole := private.fin_whole_business(p_org);
  v_mine := array(select private.fin_locations(p_org));
  -- What stands below EBITDA is for people who cover the whole business.
  v_below := case when v_whole then '{}' else array(select l.key from private.fin_lines l where l.section = 'below') end;
  return query
  select b.id, b.location_id, b.company_id, b.supplier_id, b.supplier_name, b.reference, b.bill_date, b.due_date, b.from_month, b.to_month,
    b.line, b.area, b.net_pence, b.vat_pence, b.is_credit, b.is_capital, b.one_off, b.one_off_reason, b.note, b.created_at, b.voided_at, b.void_reason, b.updated_at::text, b.people, q.paid, q.owed, q.state, b.approval
  from private.fin_bills b
  cross join lateral private.fin_bill_state(b, v_from, v_today) q
  where b.organisation_id = p_org and case p_list when 'owed' then q.owed > 0
                                              when 'due' then b.due_date between p_from and p_to and b.voided_at is null and coalesce(q.owed > 0, true)
                                              else b.from_month <= p_to and b.to_month >= date_trunc('month', p_from)::date end
    and (v_pay or private.fin_line_figure(b.line) is distinct from 'wages') and b.line <> all (v_below)
    and case when p_location is not null then b.location_id = p_location
             when b.location_id is null then v_whole
             else b.location_id = any (v_mine) end
  order by case when p_list <> 'months' then coalesce(b.due_date, 'infinity'::date) end, b.bill_date desc, b.created_at desc, b.id;
end;
$$;

do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('public.fin_pay_bills(uuid, date, text, text, jsonb)'::regprocedure);
  v := replace(s, 'b := private.fin_bill_to_pay(p_org, i.id, i.seen);', 'b := private.fin_bill_to_pay(p_org, i.id, i.seen);
    perform private.fin_check_approved(b);');
  if v = s then raise exception 'fin_pay_bills has changed: read it again.'; end if;
  execute v;

  s := pg_get_functiondef('public.fin_use_credit(uuid, uuid, uuid, bigint, text, text)'::regprocedure);
  v := replace(s, 'b := private.fin_bill_to_pay(p_org, p_bill, p_bill_seen);', 'b := private.fin_bill_to_pay(p_org, p_bill, p_bill_seen);
  perform private.fin_check_approved(c), private.fin_check_approved(b);');
  if v = s then raise exception 'fin_use_credit has changed: read it again.'; end if;
  execute v;

  -- money out of the till: the bill waits like any other, and its payment is recorded when it is approved
  s := pg_get_functiondef('public.fin_bill_paid_out(uuid, uuid, jsonb)'::regprocedure);
  v := replace(s, 'perform public.fin_pay_bills(p_org, o.day, ''cash''', 'if (select b.approval in (''not_needed'', ''approved'') from private.fin_bills b where b.id = v_bill) then
      perform public.fin_pay_bills(p_org, o.day, ''cash''');
  v := replace(v, 'where b.id = v_bill))));
  end if;', 'where b.id = v_bill))));
    end if;
  end if;');
  if v = s or v not like '%    end if;
  end if;
  update private.fin_paid_out%' then raise exception 'fin_bill_paid_out has changed: read it again.'; end if;
  execute v;

  -- a person who only approves bills opens them as well
  s := pg_get_functiondef('public.fin_bill(uuid, uuid)'::regprocedure);
  v := replace(s, 'if not coalesce(private.fin_can(p_org, ''finance.view''), false) then', 'if not coalesce(private.fin_can(p_org, ''finance.view'') or private.fin_can(p_org, ''finance.approve_bills''), false) then');
  v := replace(v, '''void_reason'', ''pages'']))', '''void_reason'', ''pages'', ''approval'', ''approved_alone'']))');
  v := replace(v, '|| private.fin_bill_checked(b) ||', '|| private.fin_bill_checked(b)
    || (select jsonb_build_object(''why'', a.why, ''limit_pence'', a.max_pence, ''together_pence'', a.pence, ''together'', a.together,
          ''waits_for'', case when b.approval in (''waiting'', ''sent_back'') and a.why not in (''yes'', ''alone'') then private.fin_bill_waits_for(b, a.pence) end,
          ''steps'', (select coalesce(jsonb_agg(jsonb_build_object(''step'', z.step, ''by'', f.full_name, ''at'', z.at, ''note'', z.note, ''pence'', (z.figures ->> ''net_pence'')::bigint + (z.figures ->> ''vat_pence'')::bigint) order by z.at, z.id), ''[]'')
                    from private.fin_bill_steps z left join public.profiles f on f.id = z.by_person where z.bill_id = b.id))
        from private.fin_bill_approval(b) a) ||');
  if v not like '%approved_alone%' or v not like '%together_pence%' or v not like '%approve_bills%' then raise exception 'fin_bill has changed: read it again.'; end if;
  execute v;

  -- and sees its photo
  s := pg_get_functiondef('private.rls_can_see_bill_file(text)'::regprocedure);
  v := replace(s, 'coalesce(private.fin_can(v_org, ''finance.view'') and (select private.fin_sees_bill(b)', 'coalesce((private.fin_can(v_org, ''finance.view'') or private.fin_can(v_org, ''finance.approve_bills'')) and (select private.fin_sees_bill(b)');
  if v = s then raise exception 'rls_can_see_bill_file has changed: read it again.'; end if;
  execute v;

  -- turned off: what waits needs no approval any more
  s := pg_get_functiondef('public.fin_save_bill_setup(uuid, jsonb)'::regprocedure);
  v := replace(s, '  select array_agg(k order by k) into v_fields', '  if n.approve_from is null and o.approve_from is not null then
    update private.fin_bills b set approval = ''not_needed'', updated_at = clock_timestamp() where b.organisation_id = p_org and b.approval in (''waiting'', ''sent_back'');
  end if;
  select array_agg(k order by k) into v_fields');
  if v = s then raise exception 'fin_save_bill_setup has changed: read it again.'; end if;
  execute v;

  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, '  -- Recipe costing: a priced dish whose expected GP', '  -- Finance: bills that wait for this person, and questions about bills they added. The function decides.
  if v_all or p_kinds && array[''bill_to_approve'', ''bill_question'']::text[] then
    return query select fa.* from private.finance_attention(p_organisation_id) fa where v_all or fa.kind = any (p_kinds);
  end if;

  -- Recipe costing: a priced dish whose expected GP');
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('public.approvals_count(uuid)'::regprocedure);
  v := replace(s, '     else 0 end)::integer', '     else 0 end
   + private.finance_bills_waiting(p_org))::integer');
  if v = s then raise exception 'approvals_count has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, '    (''letter_to_sign'',               array[''mine'']),', '    (''letter_to_sign'',               array[''mine'']),
    (''bill_to_approve'',              array[''mine'']),
    (''bill_question'',                array[''mine'']),');
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
end $p$;

revoke all on function private.fin_guard_bill_steps(), private.fin_bill_together(private.fin_bills), private.fin_bill_authors(private.fin_bills), private.fin_bill_approvers(private.fin_bills, bigint),
  private.fin_bill_approval(private.fin_bills), private.fin_bill_step(private.fin_bills, text, uuid, text), private.fin_tell_bill_waits(private.fin_bills), private.fin_ask_approval(uuid),
  private.tg_fin_ask_approval(), private.fin_check_approved(private.fin_bills), private.fin_bill_waits_for(private.fin_bills, bigint), private.finance_attention(uuid), private.finance_bills_waiting(uuid) from public, anon, authenticated, service_role;
grant execute on function private.finance_attention(uuid), private.finance_bills_waiting(uuid) to authenticated;    -- called by action_items_for and approvals_count as the person; they check for themselves
revoke all on function public.fin_decide_bill(uuid, uuid, text, text, text), public.fin_bills_to_approve(uuid, uuid), public.fin_bills(uuid, uuid, date, date, text) from public, anon;
grant execute on function public.fin_decide_bill(uuid, uuid, text, text, text), public.fin_bills_to_approve(uuid, uuid), public.fin_bills(uuid, uuid, date, date, text) to authenticated;
