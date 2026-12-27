-- Taventra Hub · Finance Part 3: what a review of the daily close found (27/12/2026).
--
--  * Everybody who hands a day in is kept, through sending back and reopening, and none of them signs it unless the business lets one person close a day. A
--    hand-in that would leave nobody to sign is refused, with who should do it instead. The signed copy lists the hand-ins before it.
--  * A day that was closed or handed in counts, whatever the first day to close says now, and also when daily close is switched off.
--  * A line paid out of a till that became a bill belongs to the day. A recount keeps it apart (`carried`) and adds only its own lines. The counter is told how
--    many there are, without words or amounts, and a count made without knowing of them is refused. Voiding the bill leaves the line until the till is counted again.
--  * A till put away is counted for the days before that, or somebody says why it was not used that day; the copy keeps the words.
--  * Money paid out of a till before payments were recorded becomes a paid bill: the payment is known, so nothing is guessed. Ordinary bills keep their rule.
--  * How long ago a count was made orders the counts, not what the phone's clock says.
--  * Takings takes the lock of the day before any row, in the order of the day itself.
-- Tests: supabase/tests/fin_day_fixes_test.sql

alter table private.fin_till_counts drop constraint fin_till_counts_card_pence_check,
  add constraint fin_till_counts_card_pence_check check (card_pence between -10000000000 and 10000000000);   -- below zero: more was refunded than sold
alter table private.fin_paid_out add column carried boolean not null default false;   -- a bill already when the till was counted again: not this counter's line
alter table private.fin_day_reasons add column not_used boolean not null default false check (not not_used or till_id is not null);   -- a till put away that nobody used that day

create table private.fin_day_hand_ins (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  handed_in_by uuid references public.profiles (id) on delete set null,
  handed_in_at timestamptz not null,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_day_hand_ins_day_idx on private.fin_day_hand_ins (location_id, organisation_id, day);
create index fin_day_hand_ins_org_idx on private.fin_day_hand_ins (organisation_id);
create index fin_day_hand_ins_by_idx on private.fin_day_hand_ins (handed_in_by);
create trigger fin_day_hand_ins_fixed before update on private.fin_day_hand_ins for each row execute function private.ev_keep_as_written();
alter table private.fin_day_hand_ins enable row level security;
revoke all on private.fin_day_hand_ins from public, anon, authenticated;
insert into private.fin_day_hand_ins (organisation_id, location_id, day, handed_in_by, handed_in_at)
select z.organisation_id, z.location_id, z.day, z.submitted_by, z.submitted_at from private.fin_day_closes z where z.submitted_by is not null
union select d.organisation_id, d.location_id, d.day, d.submitted_by, d.submitted_at from private.fin_days d where d.submitted_by is not null;

create or replace function private.fin_closes_days(p_location uuid, p_day date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_close_settings s where s.location_id = p_location and s.from_day <= p_day)
      or exists (select 1 from private.fin_day_closes z where z.location_id = p_location and z.day = p_day)
      or exists (select 1 from private.fin_days d where d.location_id = p_location and d.day = p_day and d.status = 'handed_in');
$$;

-- A till that was put away is still one of the tills of the days before.
create function private.fin_till_on(p_till private.fin_tills, p_day date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_till.archived_at is null or private.fin_trading_day(p_till.archived_at, (private.fin_settings_of(p_till.organisation_id)).day_ends_at) > p_day;
$$;

create or replace function public.fin_hand_in_count(p_org uuid, p_till uuid, p_day date, p_client_id uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_till private.fin_tills;
  v_old private.fin_till_counts;
  v_same private.fin_till_counts;
  v_id uuid;
  v_at timestamptz;
  v_notes bigint;
  v_paid jsonb;
  v_billed integer;
begin
  select * into v_till from private.fin_tills t where t.id = p_till and t.organisation_id = p_org;
  if v_till.id is null then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.require_count_till(p_org, v_till.location_id);
  if p_day is null or p_client_id is null then raise exception 'Choose the day.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_day);
  perform private.fin_lock_day(v_till.location_id, p_day);

  select * into v_same from private.fin_till_counts c where c.organisation_id = p_org and c.client_id = p_client_id;
  if v_same.id is not null then
    if v_same.counted_by is distinct from (select auth.uid()) or v_same.till_id <> p_till or v_same.day <> p_day then
      raise exception 'That count was already handed in for another till or day.' using errcode = '22023';
    end if;
    return v_same.id;
  end if;

  if exists (select 1 from public.locations l where l.id = v_till.location_id and l.archived_at is not null) then
    raise exception 'That property is not used any more.' using errcode = '22023';
  end if;
  if not private.fin_till_on(v_till, p_day) then raise exception 'That till is not used any more.' using errcode = '22023'; end if;
  if p_day > private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at) then
    raise exception 'That day has not started yet.' using errcode = '22023';
  end if;
  if not private.fin_closes_days(v_till.location_id, p_day) then
    raise exception 'This property does not close that day.' using errcode = '22023';
  end if;
  if private.fin_day_signed(v_till.location_id, p_day) or private.fin_month_locked(p_org, v_till.location_id, p_day, p_day) then
    raise exception 'That day is closed. Ask a manager to open it again.' using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p_payload) k where k not in ('notes', 'coins_pence', 'card_pence', 'reason', 'paid_out', 'counted_at', 'sent_at', 'billed'))
     or jsonb_typeof(p_payload -> 'notes') is distinct from 'object' or jsonb_typeof(p_payload -> 'coins_pence') is distinct from 'number'
     or exists (select 1 from jsonb_each(p_payload -> 'notes') n where n.key not in ('5000', '2000', '1000', '500') or n.value #>> '{}' !~ '^\d{1,6}$' or jsonb_typeof(n.value) <> 'number')
     or coalesce(jsonb_typeof(p_payload -> 'paid_out'), 'array') <> 'array' or coalesce(jsonb_typeof(p_payload -> 'billed'), 'number') <> 'number' then
    raise exception 'That count is not complete. Check each box.' using errcode = '22023';
  end if;
  v_paid := coalesce(p_payload -> 'paid_out', '[]');
  if jsonb_array_length(v_paid) > 30 then raise exception 'A count can list up to 30 things paid from the till.' using errcode = '22023'; end if;
  select coalesce(sum(n.key::bigint * (n.value #>> '{}')::bigint), 0) into v_notes from jsonb_each(p_payload -> 'notes') n;

  begin
    -- what the phone's clock says does not matter, only how long ago the count was made; a time ahead is now
    v_at := least(clock_timestamp(), coalesce(clock_timestamp() - ((p_payload ->> 'sent_at')::timestamptz - (p_payload ->> 'counted_at')::timestamptz), (p_payload ->> 'counted_at')::timestamptz));
    select * into v_old from private.fin_till_counts c where c.till_id = p_till and c.day = p_day order by c.version desc limit 1;
    if v_old.counted_at > v_at then
      raise exception 'This till was counted again after your count. Tell a manager what you counted.' using errcode = '22023';
    end if;
    -- the lines that are a bill belong to the day: a count that was made without knowing of them could list them again
    select count(*) into v_billed from private.fin_paid_out o join private.fin_bills b on b.id = o.bill_id and b.voided_at is null where o.count_id = v_old.id;
    if v_paid <> '[]' and coalesce((p_payload ->> 'billed')::integer, 0) <> v_billed then
      raise exception 'What was made into a bill from this till changed after you opened this page. Nothing was saved. Open the till again, and list only what is not a bill yet.' using errcode = '22023';
    end if;
    insert into private.fin_till_counts (organisation_id, location_id, till_id, day, version, notes, coins_pence, counted_pence, float_pence, card_pence, reason, client_id, counted_by, counted_at)
    values (p_org, v_till.location_id, p_till, p_day, coalesce(v_old.version, 0) + 1, p_payload -> 'notes', (p_payload ->> 'coins_pence')::bigint,
      v_notes + (p_payload ->> 'coins_pence')::bigint, v_till.float_pence, (p_payload ->> 'card_pence')::bigint, nullif(btrim(p_payload ->> 'reason'), ''),
      p_client_id, (select auth.uid()), v_at)
    returning id into v_id;
    insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence, bill_id, carried)
    select p_org, v_till.location_id, v_id, o.what, o.pence, o.bill_id, true from private.fin_paid_out o join private.fin_bills b on b.id = o.bill_id and b.voided_at is null where o.count_id = v_old.id;
    insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence)
    select p_org, v_till.location_id, v_id, btrim(e ->> 'what'), (e ->> 'pence')::bigint from jsonb_array_elements(v_paid) e;
  exception
    when check_violation or not_null_violation or data_exception then
      if sqlstate = '22023' then raise; end if;
      raise exception 'That count is not complete. Check each box, and say what each payment from the till was for.' using errcode = '22023';
  end;
  perform private.fin_audit(p_org, 'insert', 'fin_till_counts', v_id, array['count']);
  return v_id;
end;
$$;

-- As before. A line that is a bill is counted, not shown: neither its words nor its amount. Tills put away are there for the days before.
create or replace function public.fin_my_tills(p_org uuid, p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
as $$
declare
  v_today date;
  v_day date;
begin
  perform private.require_count_till(p_org, null);
  v_today := private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at);
  v_day := least(coalesce(p_day, v_today), v_today);
  return jsonb_build_object('today', v_today, 'day', v_day, 'properties', coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name,
      'closed', private.fin_day_signed(l.id, v_day) or private.fin_month_locked(p_org, l.id, v_day, v_day),
      'tills', (
        select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'float_pence', t.float_pence, 'counted', c.id is not null,
          -- how many lines are a bill already, by whoever counted: the next count must not list them again
          'billed', (select count(*) from private.fin_paid_out o join private.fin_bills b on b.id = o.bill_id and b.voided_at is null where o.count_id = c.id),
          'mine', case when c.counted_by = (select auth.uid()) then jsonb_build_object(
            'notes', c.notes, 'coins_pence', c.coins_pence, 'counted_pence', c.counted_pence, 'float_pence', c.float_pence, 'card_pence', c.card_pence,
            'reason', c.reason, 'handed_in_at', c.handed_in_at,
            'paid_out', coalesce((select jsonb_agg(jsonb_build_object('what', o.what, 'pence', o.pence) order by o.what, o.id) from private.fin_paid_out o
              where o.count_id = c.id and not o.carried and not exists (select 1 from private.fin_bills b where b.id = o.bill_id and b.voided_at is null)), '[]')) end)
          -- only where the business chose to show it, and once the report is typed
          || case when s.hide_report is false and h.pence is not null then jsonb_build_object('expected_pence', h.pence + t.float_pence) else '{}' end
          order by t.created_at, t.id)
        from private.fin_tills t left join private.fin_counts_of(l.id, v_day, v_day) c on c.till_id = t.id
        left join private.fin_close_settings s on s.location_id = l.id
        left join lateral (select max(y.reported_pence) as pence from private.fin_day_payments y where y.location_id = l.id and y.day = v_day and y.till_id = t.id and y.kind = 'cash') h on true
        where t.location_id = l.id and private.fin_till_on(t, v_day))) order by l.name, l.id)
    from public.locations l
    where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id) and private.fin_closes_days(l.id, v_day)
      and exists (select 1 from private.fin_tills t where t.location_id = l.id and private.fin_till_on(t, v_day))), '[]'));
end;
$$;

create or replace function private.fin_day_figures(p_org uuid, p_location uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  v_ends constant time := (private.fin_settings_of(p_org)).day_ends_at;
  v_needs constant text[] := private.fin_day_needs(p_org, p_location, p_day);
  v_reason constant text := (select r.reason from private.fin_day_reasons r where r.location_id = p_location and r.day = p_day and r.till_id is null);
  v_shut constant boolean := exists (select 1 from private.fin_closed_days d where d.location_id = p_location and d.day = p_day);
  v_sales jsonb; v_other jsonb; v_pays jsonb; v_tills jsonb; v_stops jsonb := '[]'; x record;
  v_net bigint; v_vat bigint; v_more bigint; v_due bigint; v_reported bigint; v_differs bigint; v_cash bigint; v_card bigint; v_bank bigint; v_out bigint; v_used integer; v_unused integer;
begin
  select coalesce(jsonb_agg(jsonb_build_object('stream', s.stream, 'owner', s.owner, 'source', s.source, 'from_system', s.from_system, 'at_till', s.at_till, 'net_pence', s.net_pence,
           'vat_pence', s.vat_pence, 'food_pence', s.food_pence, 'drink_pence', s.drink_pence, 'status', case when s.status is null and s.stream = any (v_needs) then 'missing' else s.status end) order by s.n), '[]') into v_sales
  from private.fin_sales_of_days(p_org, p_location, p_day, p_day) s
  where s.status is not null or s.owner = 'takings' or s.stream = any (v_needs);
  -- totals: what the tills have to explain, without a type that nobody sold or usually sells
  select case when count(*) = 0 and v_shut then 0 when bool_and(s.e ->> 'net_pence' is not null) then sum((s.e ->> 'net_pence')::bigint) end,
         case when count(*) = 0 and v_shut then 0 when bool_and(s.e ->> 'vat_pence' is not null) then sum((s.e ->> 'vat_pence')::bigint) end into v_net, v_vat
  from jsonb_array_elements(v_sales) s(e) where (s.e ->> 'at_till')::boolean and s.e ->> 'status' is not null and s.e ->> 'status' <> 'not_connected';

  for x in select e.e ->> 'stream' as stream, e.e ->> 'status' as status, e.e ->> 'owner' as owner, (e.e ->> 'net_pence')::bigint as net, (e.e ->> 'vat_pence')::bigint as vat, (e.e ->> 'food_pence')::bigint + (e.e ->> 'drink_pence')::bigint as split
           from jsonb_array_elements(v_sales) with ordinality e(e, n) where (e.e ->> 'at_till')::boolean and e.e ->> 'status' is not null order by e.n loop
    if x.status = 'missing' then v_stops := v_stops || jsonb_build_object('code', case when x.owner = 'spa' then 'spa_price' else 'sale' end, 'stream', x.stream);
    elsif x.status = 'choose_source' then v_stops := v_stops || jsonb_build_object('code', 'choose', 'stream', x.stream);
    elsif x.net is not null and x.vat is null then v_stops := v_stops || jsonb_build_object('code', 'vat', 'stream', x.stream); end if;
    if x.split <> x.net then v_stops := v_stops || jsonb_build_object('code', 'split', 'stream', x.stream); end if;
  end loop;
  if v_net is null and v_stops = '[]' then
    v_stops := v_stops || jsonb_build_object('code', 'no_sales');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'what', coalesce(o.what, i.number), 'payment_id', o.invoice_payment_id, 'undone', p.reversed_at is not null,
           'pence', coalesce(o.pence, case when p.reversed_at is not null then 0 when p.refund then -p.amount_pence else p.amount_pence end))
           order by array_position(array['tips', 'vouchers_sold', 'deposits', 'guest_accounts_paid', 'other'], o.kind), o.created_at, o.id), '[]'),
         coalesce(sum(coalesce(o.pence, case when p.reversed_at is not null then 0 when p.refund then -p.amount_pence else p.amount_pence end)), 0)
    into v_other, v_more
  from private.fin_day_other o left join public.ev_invoice_payments p on p.id = o.invoice_payment_id left join public.ev_invoices i on i.id = p.invoice_id
  where o.location_id = p_location and o.organisation_id = p_org and o.day = p_day;
  if exists (select 1 from jsonb_array_elements(v_other) e where (e ->> 'undone')::boolean) then v_stops := v_stops || jsonb_build_object('code', 'payment_undone'); end if;
  v_due := v_net + v_vat + v_more;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'counted', q.count_id is not null, 'used', q.used, 'version', q.version, 'counted_by', q.counted_by, 'counted_at', q.counted_at,
           'counted_pence', q.counted_pence, 'float_pence', q.float_pence, 'card_pence', q.card_pence, 'paid_out_pence', q.paid_pence, 'paid_out', q.paid,
           'cash_reported', q.cash, 'card_reported', q.card, 'cash_difference', q.cash_diff, 'card_difference', q.card_diff, 'reason', q.reason, 'said', q.said, 'put_away', q.put_away, 'not_used', q.not_used) order by q.created_at, q.id), '[]'), coalesce(sum(q.paid_pence), 0), count(*) filter (where q.used), count(q.not_used)
    into v_tills, v_out, v_used, v_unused
  from (select w.*, w.asked and w.not_used is null as used from (select t.id, t.name, t.created_at, n.id as count_id, n.version, n.counted_by, n.counted_at, n.counted_pence, n.float_pence, n.card_pence, coalesce(o.pence, 0) as paid_pence, coalesce(o.list, '[]') as paid, h.cash, h.card,
               n.counted_pence - n.float_pence + coalesce(o.pence, 0) - h.cash as cash_diff, n.card_pence - h.card as card_diff,
               (select r.reason from private.fin_day_reasons r where r.location_id = p_location and r.day = p_day and r.till_id = t.id and not r.not_used) as reason, n.reason as said, t.archived_at is not null as put_away,
               -- a count, or an amount on the till report, says that it was used after all
               case when n.id is null and coalesce(h.cash, 0) = 0 and coalesce(h.card, 0) = 0 then (select r.reason from private.fin_day_reasons r where r.location_id = p_location and r.day = p_day and r.till_id = t.id and r.not_used) end as not_used,
               n.id is not null or private.fin_trading_day(t.created_at, v_ends) <= p_day or h.cash is not null or h.card is not null as asked
        from private.fin_tills t left join private.fin_counts_of(p_location, p_day, p_day) n on n.till_id = t.id
        left join lateral (select sum(y.pence)::bigint as pence, jsonb_agg(jsonb_build_object('id', y.id, 'what', y.what, 'pence', y.pence) order by y.what, y.id) as list from private.fin_paid_out y where y.count_id = n.id) o on true
        cross join lateral (select max(y.reported_pence) filter (where y.kind = 'cash') as cash, max(y.reported_pence) filter (where y.kind = 'card') as card
                            from private.fin_day_payments y where y.location_id = p_location and y.day = p_day and y.till_id = t.id) h
        where t.location_id = p_location and t.organisation_id = p_org
          and (n.id is not null or h.cash is not null or h.card is not null or private.fin_till_on(t, p_day))) w) q;
  -- a till that was added after this day is listed, so that it can be counted, but nothing waits for it
  select case when bool_and(e ->> 'cash_difference' is not null) then sum((e ->> 'cash_difference')::bigint) end,
         case when bool_and(e ->> 'card_difference' is not null or (e ->> 'card_pence' is null and e ->> 'card_reported' is null)) then coalesce(sum((e ->> 'card_difference')::bigint), 0) end,
         case when bool_and((e ->> 'counted')::boolean) then sum((e ->> 'counted_pence')::bigint - (e ->> 'float_pence')::bigint) end,
         case when bool_and(e ->> 'cash_reported' is not null and (e ->> 'card_reported' is not null or e ->> 'card_pence' is null)) then sum((e ->> 'cash_reported')::bigint + coalesce((e ->> 'card_reported')::bigint, 0)) end
    into v_cash, v_card, v_bank, v_reported from jsonb_array_elements(v_tills) e where (e ->> 'used')::boolean;
  if v_used = 0 and v_unused > 0 then v_cash := 0; v_card := 0; v_bank := 0; v_reported := 0;
  elsif v_used = 0 then v_stops := v_stops || jsonb_build_object('code', case when v_tills = '[]' then 'no_tills' else 'no_count' end); end if;
  for x in select e.e, e.e ->> 'name' as name from jsonb_array_elements(v_tills) with ordinality e(e, n) where (e.e ->> 'used')::boolean order by e.n loop
    if not (x.e ->> 'counted')::boolean then v_stops := v_stops || jsonb_build_object('code', 'count', 'name', x.name); end if;
    if x.e ->> 'cash_reported' is null then v_stops := v_stops || jsonb_build_object('code', 'cash_report', 'name', x.name); end if;
    if (x.e ->> 'counted')::boolean and (x.e ->> 'card_pence' is null) <> (x.e ->> 'card_reported' is null) then
      v_stops := v_stops || jsonb_build_object('code', case when x.e ->> 'card_pence' is null then 'card_slip' else 'card_report' end, 'name', x.name);
    end if;
    if greatest(abs((x.e ->> 'cash_difference')::bigint), abs((x.e ->> 'card_difference')::bigint)) > c.reason_over_pence and coalesce(x.e ->> 'reason', x.e ->> 'said') is null then
      v_stops := v_stops || jsonb_build_object('code', 'reason', 'name', x.name);
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('kind', k.k, 'pence', p.reported_pence) order by k.n), '[]'), case when bool_and(p.reported_pence is not null) then v_reported + coalesce(sum(p.reported_pence), 0) when count(*) = 0 then v_reported end,
         v_stops || coalesce(jsonb_agg(jsonb_build_object('code', 'pay_type', 'kind', k.k) order by k.n) filter (where p.reported_pence is null), '[]')
    into v_pays, v_reported, v_stops
  from unnest(array['bank', 'voucher', 'guest_account', 'other']) with ordinality k(k, n)
  left join private.fin_day_payments p on p.location_id = p_location and p.day = p_day and p.till_id is null and p.kind = k.k
  where k.k = any (c.pay_types) or p.id is not null;
  v_differs := v_reported - v_due;
  if abs(v_differs) > c.reason_over_pence and v_reason is null then v_stops := v_stops || jsonb_build_object('code', 'report_reason'); end if;

  return jsonb_build_object('shut', v_shut, 'sales', v_sales, 'other', v_other, 'payments', v_pays, 'tills', v_tills, 'reason', v_reason, 'reason_over_pence', c.reason_over_pence, 'stops', v_stops,
    'totals', jsonb_build_object('net', v_net, 'vat', v_vat, 'gross', v_net + v_vat, 'other', v_more, 'to_account_for', v_due, 'reported', v_reported, 'report_difference', v_differs,
      'cash_difference', v_cash, 'card_difference', v_card, 'paid_out', v_out, 'to_bank', v_bank));
end;
$$;

create or replace function private.fin_day_part(p_location uuid, p_day date, p_user uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from private.fin_till_counts c where c.location_id = p_location and c.day = p_day and c.counted_by = p_user) then 'counted'
              when exists (select 1 from private.fin_day_hand_ins h where h.location_id = p_location and h.day = p_day and h.handed_in_by = p_user) then 'handed_in' end;
$$;

-- Who has all of these permissions, and the whole of that property.
create function private.fin_people_who(p_org uuid, p_location uuid, p_keys text[])
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.memberships m
  where m.organisation_id = p_org and m.status = 'active' and m.user_id is not null
    and not exists (select 1 from unnest(p_keys) k where not exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = k))
    and (exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
         or exists (select 1 from public.employee_assignments a where a.membership_id = m.id and a.location_id = p_location
                    and (a.department_id is null or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all'))));
$$;

create or replace function private.fin_sign_people(p_org uuid, p_location uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$ select private.fin_people_who(p_org, p_location, '{finance.view,finance.close_day}') $$;

-- Who may still sign that day: they did not count a till, nor hand the day in, ever.
create function private.fin_free_to_sign(p_org uuid, p_location uuid, p_day date)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select u.id from private.fin_sign_people(p_org, p_location) u(id) where private.fin_day_part(p_location, p_day, u.id) is null;
$$;

create or replace function private.fin_tell_day_ready()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- once for this day on one date, however often it is sent back and handed in again
  update private.fin_days d set told_on = private.org_today(d.organisation_id) where d.id = new.id and d.told_on is distinct from private.org_today(d.organisation_id);
  if not found then return null; end if;
  perform private.notify(new.organisation_id, u.id, 'finance.day_ready', to_char(new.day, 'FMDay DD/MM/YYYY') || ' is ready to sign', (select l.name from public.locations l where l.id = new.location_id),
                         '/finance/daily-close/' || new.location_id || '/' || new.day)
  from private.fin_sign_people(new.organisation_id, new.location_id) u(id)
  where u.id is distinct from new.submitted_by
    and not ((private.fin_close_settings_of(new.organisation_id, new.location_id)).second_person and private.fin_day_part(new.location_id, new.day, u.id) is not null);
  return null;
end;
$$;

create or replace function public.fin_save_day(p_org uuid, p_location uuid, p_day date, p_payload jsonb, p_version integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.bills', coalesce(p_version, -1));
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  -- a way to pay that was switched off since still takes the amount that is there
  v_kinds constant text[] := c.pay_types || array(select y.kind from private.fin_day_payments y where y.location_id = p_location and y.day = p_day);
  x record; s record; v_net bigint; v_count integer; v_sales boolean := false;
begin
  if d.status = 'closed' then raise exception 'That day is closed. Somebody who manages Finance can open it again.' using errcode = '22023'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or p_payload = '{}' or exists (select 1 from jsonb_each(p_payload) e where e.key not in ('sales', 'payments', 'other', 'events', 'reasons', 'not_used')
       or jsonb_typeof(e.value) <> case when e.key = 'sales' then 'object' else 'array' end) then
    raise exception 'Those amounts are not valid.' using errcode = '22023';
  end if;
  begin
    for x in select e.key as stream, e.value as v from jsonb_each(coalesce(p_payload -> 'sales', '{}')) e order by e.key loop
      if jsonb_typeof(x.v) <> 'object' or exists (select 1 from jsonb_each(x.v) e where e.key not in ('net_pence', 'was_pence', 'vat_pence', 'food_pence', 'drink_pence') or jsonb_typeof(e.value) not in ('number', 'null')) then raise exception using errcode = '22P02'; end if;
      select * into s from private.fin_sales_of_days(p_org, p_location, p_day, p_day) y where y.stream = x.stream;
      if not found then raise exception 'These sales are set as not used. Change this in Finance set-up.' using errcode = '22023'; end if;
      if s.owner in ('events', 'spa') then raise exception 'These sales come from %, so they cannot be typed here.', initcap(s.owner) using errcode = '22023'; end if;
      v_net := s.net_pence;
      if x.v ? 'net_pence' and (x.v ->> 'net_pence')::bigint is distinct from s.net_pence then
        v_net := (x.v ->> 'net_pence')::bigint; v_sales := true;
        if s.status = 'monthly' then raise exception 'These sales are typed once a month. To type them by day, take the amount of the month away, or change this in Finance set-up.' using errcode = '22023'; end if;
        if s.from_system or s.status = 'choose_source' or exists (select 1 from public.sales_records r where r.location_id = p_location and r.day = p_day and r.stream = x.stream and r.source not in ('manual') and r.source !~ '^mock_') then
          raise exception 'A connected till sent these sales, so they cannot be typed over.' using errcode = '22023';
        end if;
        -- Takings, or somebody else, changed it since: what the page showed is not put back
        if (x.v ->> 'was_pence')::bigint is distinct from s.net_pence then
          raise exception 'Someone changed this day after you opened it. Nothing was saved. Look at the day as it is now, then try again.' using errcode = '22023';
        end if;
        if v_net is null then
          delete from public.sales_records r where r.location_id = p_location and r.day = p_day and r.stream = x.stream and r.source = 'manual' and r.covers is null;
          update public.sales_records r set net_pence = null, entered_by = (select auth.uid()), updated_at = now() where r.location_id = p_location and r.day = p_day and r.stream = x.stream and r.source = 'manual';
        else
          insert into public.sales_records as r (organisation_id, location_id, day, stream, source, net_pence, entered_by) values (p_org, p_location, p_day, x.stream, 'manual', v_net, (select auth.uid()))
          on conflict (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz))) do update set net_pence = excluded.net_pence, entered_by = excluded.entered_by, updated_at = now();
        end if;
      end if;
      insert into private.fin_day_sales as f (organisation_id, location_id, day, stream, vat_pence, food_pence, drink_pence)
      values (p_org, p_location, p_day, x.stream, (x.v ->> 'vat_pence')::bigint, (x.v ->> 'food_pence')::bigint, (x.v ->> 'drink_pence')::bigint)
      on conflict (location_id, day, stream) do update set vat_pence = case when x.v ? 'vat_pence' then excluded.vat_pence else f.vat_pence end,
        food_pence = case when x.v ? 'food_pence' then excluded.food_pence else f.food_pence end, drink_pence = case when x.v ? 'drink_pence' then excluded.drink_pence else f.drink_pence end;
      if exists (select 1 from private.fin_day_sales f where f.location_id = p_location and f.day = p_day and f.stream = x.stream and f.food_pence + f.drink_pence <> v_net) then
        raise exception 'Food and drink together must be %, the sales without VAT.', private.fin_pounds(v_net) using errcode = '22023';
      end if;
    end loop;

    if p_payload ? 'payments' then
      delete from private.fin_day_payments y where y.location_id = p_location and y.day = p_day;
      for x in select e ->> 'kind' as kind, (e ->> 'till_id')::uuid as till, (e ->> 'pence')::bigint as pence from jsonb_array_elements(p_payload -> 'payments') e where e ->> 'pence' is not null loop
        if x.kind is null or not (x.kind in ('cash', 'card') or x.kind = any (v_kinds)) or (x.till is not null and not exists (select 1 from private.fin_tills t where t.id = x.till and t.location_id = p_location)) then raise exception using errcode = '22P02'; end if;
        insert into private.fin_day_payments (organisation_id, location_id, day, till_id, kind, reported_pence) values (p_org, p_location, p_day, x.till, x.kind, x.pence);
      end loop;
    end if;
    if p_payload ? 'other' then
      if jsonb_array_length(p_payload -> 'other') > 50 then raise exception 'A day can list up to 50 of these.' using errcode = '22023'; end if;
      delete from private.fin_day_other y where y.location_id = p_location and y.day = p_day and y.invoice_payment_id is null;
      insert into private.fin_day_other (organisation_id, location_id, day, kind, what, pence)
      select p_org, p_location, p_day, e.e ->> 'kind', nullif(btrim(e.e ->> 'what'), ''), (e.e ->> 'pence')::bigint from jsonb_array_elements(p_payload -> 'other') with ordinality e(e, n) order by e.n;
      if exists (select 1 from private.fin_day_other y where y.location_id = p_location and y.day = p_day and y.pence is null and y.invoice_payment_id is null) then raise exception using errcode = '22P02'; end if;
    end if;
    if p_payload ? 'events' then
      delete from private.fin_day_other y where y.location_id = p_location and y.day = p_day and y.invoice_payment_id is not null;
      insert into private.fin_day_other (organisation_id, location_id, day, kind, invoice_payment_id)
      select p_org, p_location, p_day, 'deposits', p.id from jsonb_array_elements_text(p_payload -> 'events') e join public.ev_invoice_payments p on p.id = e::uuid join public.ev_invoices i on i.id = p.invoice_id
      where p.organisation_id = p_org and i.location_id = p_location and p.paid_on = p_day and p.reversed_at is null and p.method <> 'moved' and private.module_enabled(p_org, 'events');
      get diagnostics v_count = row_count;
      if v_count <> jsonb_array_length(p_payload -> 'events') then raise exception 'That event payment is not of this property and day, or was undone in Events.' using errcode = '22023'; end if;
    end if;
    if p_payload ? 'reasons' then
      delete from private.fin_day_reasons y where y.location_id = p_location and y.day = p_day and (not y.not_used or y.till_id in (select (e ->> 'till_id')::uuid from jsonb_array_elements(p_payload -> 'reasons') e));
      insert into private.fin_day_reasons (organisation_id, location_id, day, till_id, reason)
      select p_org, p_location, p_day, (e ->> 'till_id')::uuid, btrim(e ->> 'reason') from jsonb_array_elements(p_payload -> 'reasons') e where nullif(btrim(e ->> 'reason'), '') is not null;
    end if;
    -- only what is named: an empty reason takes it back
    for x in select (e ->> 'till_id')::uuid as till, nullif(btrim(e ->> 'reason'), '') as reason, e ? 'reason' and jsonb_typeof(e -> 'reason') = 'null' as back from jsonb_array_elements(coalesce(p_payload -> 'not_used', '[]')) e loop
      if not exists (select 1 from private.fin_tills t where t.id = x.till and t.location_id = p_location and t.archived_at is not null and private.fin_till_on(t, p_day)) then
        raise exception 'Only a till that was put away can be left out of a day.' using errcode = '22023';
      end if;
      if exists (select 1 from private.fin_till_counts n where n.till_id = x.till and n.day = p_day) or exists (select 1 from private.fin_day_payments y where y.till_id = x.till and y.day = p_day and y.reported_pence <> 0) then
        raise exception 'That till was counted, or has a till report, so it was used that day.' using errcode = '22023';
      end if;
      if x.reason is null and not x.back then raise exception 'Say why the till was not used, in 2 to 500 letters.' using errcode = '22023'; end if;
      delete from private.fin_day_reasons y where y.till_id = x.till and y.day = p_day;
      if x.reason is not null then
        insert into private.fin_day_reasons (organisation_id, location_id, day, till_id, reason, not_used) values (p_org, p_location, p_day, x.till, x.reason, true);
      end if;
    end loop;
  exception
    when unique_violation then raise exception 'The same thing is there twice. Nothing was saved.' using errcode = '22023';
    when check_violation or not_null_violation or foreign_key_violation or data_exception then
      if sqlstate = '22023' then raise; end if;
      raise exception 'Those amounts are not valid. Check each box.' using errcode = '22023';
  end;

  -- changed after it was handed in: somebody hands it in again, so that a second person sees the change
  insert into private.fin_days as y (organisation_id, location_id, day) values (p_org, p_location, p_day)
  on conflict (location_id, day) do update set revision = y.revision + 1, status = case when y.reopened_at is null then 'draft' else 'reopened' end, submitted_by = null, submitted_at = null, updated_at = clock_timestamp()
  returning * into d;
  if v_sales then perform private.fin_mark_stale(p_org, false, p_location, p_day, p_day); end if;
  perform private.fin_day_audit(d, case when d.revision = 1 then 'insert' else 'update' end, array(select k from jsonb_object_keys(p_payload) k order by k));
  return d.revision;
end;
$$;

create or replace function public.fin_hand_in_day(p_org uuid, p_location uuid, p_day date, p_version integer)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.bills', coalesce(p_version, -1));
  v_stops jsonb;
  v_me constant uuid := (select auth.uid()); v_free uuid[]; v_names text;
  v_at constant timestamptz := clock_timestamp();
begin
  if d.status = 'closed' then raise exception 'That day is closed already.' using errcode = '22023'; end if;
  if d.status = 'handed_in' then raise exception 'That day is handed in already.' using errcode = '22023'; end if;
  v_stops := private.fin_day_figures(p_org, p_location, p_day) -> 'stops';
  if v_stops <> '[]' then raise exception 'This day is not ready yet: %.', private.fin_stop_words(v_stops) using errcode = '22023'; end if;
  if (private.fin_close_settings_of(p_org, p_location)).second_person then
    v_free := array(select private.fin_free_to_sign(p_org, p_location, p_day));
    if array_remove(v_free, v_me) = '{}' then
      select string_agg(p.full_name, ', ' order by p.full_name) into v_names
      from private.fin_people_who(p_org, p_location, '{finance.view,finance.bills}') u(id) join public.profiles p on p.id = u.id where u.id <> v_me and v_free <> '{}';
      if v_names is not null then
        raise exception 'If you hand this day in, nobody else is left to sign it. Ask one of these people to hand it in: %.', v_names using errcode = '22023';
      end if;
      raise exception 'There is nobody else left to sign this day: everyone who may sign counted a till or handed it in. Somebody who manages Finance can let another person sign, or one person close a day in Finance set-up.' using errcode = '22023';
    end if;
  end if;
  insert into private.fin_day_hand_ins (organisation_id, location_id, day, handed_in_by, handed_in_at) values (p_org, p_location, p_day, v_me, v_at);
  insert into private.fin_days as y (organisation_id, location_id, day, status, submitted_by, submitted_at) values (p_org, p_location, p_day, 'handed_in', v_me, v_at)
  on conflict (location_id, day) do update set revision = y.revision + 1, status = 'handed_in', submitted_by = excluded.submitted_by, submitted_at = excluded.submitted_at,
    sent_back_by = null, sent_back_at = null, sent_back_reason = null, updated_at = clock_timestamp()
  returning * into d;
  perform private.fin_day_audit(d, 'update', array['status']);
  return d.revision;
end;
$$;

create or replace function public.fin_close_day(p_org uuid, p_location uuid, p_day date, p_version integer, p_seen text)
returns integer
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  d private.fin_days := private.fin_day_for(p_org, p_location, p_day, 'finance.close_day', null);
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  v_me constant uuid := (select auth.uid());
  v_at constant timestamptz := clock_timestamp();
  v_part text; f jsonb; v_version integer;
begin
  if d.status = 'closed' then
    raise exception 'This day is closed already, by % at %.', coalesce((select p.full_name from public.profiles p where p.id = d.signed_by), 'somebody else'), to_char(d.signed_at at time zone 'Europe/London', 'HH24:MI') using errcode = '22023';
  end if;
  if p_version is distinct from coalesce(d.revision, 0) then
    raise exception 'Someone changed this day after you opened it. Nothing was saved. Look at the day as it is now, then try again.' using errcode = '22023';
  end if;
  v_part := private.fin_day_part(p_location, p_day, v_me);
  if c.second_person and d.status is distinct from 'handed_in' then raise exception 'The day must be handed in before somebody signs it.' using errcode = '22023'; end if;
  if c.second_person and v_part is not null then
    raise exception '%', case v_part when 'counted' then 'You counted a till on this day, so somebody else must sign it.' else 'You handed in this day, so somebody else must sign it.' end using errcode = '22023';
  end if;
  f := private.fin_day_figures(p_org, p_location, p_day);
  if f -> 'stops' <> '[]' then raise exception 'This day cannot be closed yet: %.', private.fin_stop_words(f -> 'stops') using errcode = '22023'; end if;
  if p_seen is distinct from private.fin_day_seen(f) then
    raise exception 'A sale or a count came in after you opened the day. Nothing was saved. Look at the day as it is now, then sign.' using errcode = '22023';
  end if;
  v_version := coalesce((select max(z.version) from private.fin_day_closes z where z.location_id = p_location and z.day = p_day), 0) + 1;
  insert into private.fin_day_closes (organisation_id, location_id, day, version, figures, one_person, submitted_by, submitted_at, signed_by, reopened_by, reopened_at, reopened_reason)
  values (p_org, p_location, p_day, v_version, f - 'stops', v_part is not null or d.submitted_at is null, case when d.submitted_at is null then v_me else d.submitted_by end, coalesce(d.submitted_at, v_at), v_me, d.reopened_by, d.reopened_at, d.reopened_reason);
  if d.submitted_at is null then
    insert into private.fin_day_hand_ins (organisation_id, location_id, day, handed_in_by, handed_in_at) values (p_org, p_location, p_day, v_me, v_at);
  end if;
  insert into private.fin_days as y (organisation_id, location_id, day, status, submitted_by, submitted_at, signed_by, signed_at) values (p_org, p_location, p_day, 'closed', v_me, v_at, v_me, clock_timestamp())
  on conflict (location_id, day) do update set revision = y.revision + 1, status = 'closed', submitted_by = case when y.submitted_at is null then v_me else y.submitted_by end, submitted_at = coalesce(y.submitted_at, excluded.submitted_at),
    signed_by = v_me, signed_at = excluded.signed_at, sent_back_by = null, sent_back_at = null, sent_back_reason = null, reopened_by = null, reopened_at = null, reopened_reason = null, updated_at = clock_timestamp()
  returning * into d;
  perform private.fin_day_audit(d, 'update', array['status']);
  return v_version;
end;
$$;

create or replace function public.fin_day(p_org uuid, p_location uuid, p_day date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d private.fin_days;
  z private.fin_day_closes;
  c constant private.fin_close_settings := private.fin_close_settings_of(p_org, p_location);
  v_live jsonb; v_seen text;
begin
  if p_location is null or p_day is null then raise exception 'Choose a property and a day.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_day(p_day);
  select * into d from private.fin_days x where x.location_id = p_location and x.day = p_day and x.organisation_id = p_org;
  if d.status = 'closed' then
    select * into z from private.fin_day_closes x where x.location_id = p_location and x.day = p_day order by x.version desc limit 1;
    v_live := z.figures || '{"stops": []}';
  else
    v_live := private.fin_day_figures(p_org, p_location, p_day); v_seen := private.fin_day_seen(v_live);
  end if;
  -- people by name; the copy itself keeps only who it was
  v_live := jsonb_set(v_live, '{tills}', coalesce((select jsonb_agg((e.e - 'counted_by') || jsonb_build_object('counted_by', private.fin_person((e.e ->> 'counted_by')::uuid),
      'paid_out', (select coalesce(jsonb_agg(o || jsonb_build_object('bill_id', (select b.id from private.fin_paid_out y join private.fin_bills b on b.id = y.bill_id and b.voided_at is null where y.id = (o ->> 'id')::uuid))), '[]') from jsonb_array_elements(e.e -> 'paid_out') o)) order by e.n)
    from jsonb_array_elements(v_live -> 'tills') with ordinality e(e, n)), '[]'));
  return jsonb_build_object(
    'day', p_day, 'today', private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at), 'closes', private.fin_closes_days(p_location, p_day), 'status', coalesce(d.status, 'not_started'), 'revision', coalesce(d.revision, 0), 'seen', v_seen,
    'month_locked', private.fin_month_locked(p_org, p_location, p_day, p_day), 'shut', (select x.reason from private.fin_closed_days x where x.location_id = p_location and x.day = p_day),
    'submitted_by', private.fin_person(d.submitted_by), 'submitted_at', d.submitted_at, 'signed_by', private.fin_person(d.signed_by), 'signed_at', d.signed_at, 'one_person', z.one_person,
    'sent_back', case when d.sent_back_at is not null then jsonb_build_object('by', private.fin_person(d.sent_back_by), 'at', d.sent_back_at, 'reason', d.sent_back_reason) end,
    'reopened', case when d.reopened_at is not null then jsonb_build_object('by', private.fin_person(d.reopened_by), 'at', d.reopened_at, 'reason', d.reopened_reason) end,
    -- who handed it in before the hand-in that is there now
    'hand_ins', (select coalesce(jsonb_agg(jsonb_build_object('by', private.fin_person(h.handed_in_by), 'at', h.handed_in_at) order by h.handed_in_at), '[]')
                 from private.fin_day_hand_ins h where h.location_id = p_location and h.day = p_day and h.handed_in_at is distinct from d.submitted_at),
    'nobody_signs', d.status = 'handed_in' and c.second_person and not exists (select 1 from private.fin_free_to_sign(p_org, p_location, p_day)),
    'second_person', c.second_person, 'my_part', private.fin_day_part(p_location, p_day, (select auth.uid())), 'pay_types', to_jsonb(c.pay_types), 'figures', v_live,
    'changed', case when d.status = 'closed' then (select coalesce(jsonb_agg(jsonb_build_object('stream', y.stream, 'was', y.was_pence, 'now', y.now_pence)), '[]') from private.fin_days_changed(p_org, p_location, p_day, p_day) y) else '[]' end,
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('version', y.version, 'signed_by', private.fin_person(y.signed_by), 'signed_at', y.signed_at, 'one_person', y.one_person, 'totals', y.figures -> 'totals',
        'reopened_by', private.fin_person(y.reopened_by), 'reopened_at', y.reopened_at, 'reopened_reason', y.reopened_reason,
        'hand_ins', (select coalesce(jsonb_agg(jsonb_build_object('by', private.fin_person(h.handed_in_by), 'at', h.handed_in_at) order by h.handed_in_at), '[]') from private.fin_day_hand_ins h
                     where h.location_id = p_location and h.day = p_day and h.handed_in_at <= y.signed_at
                       and not exists (select 1 from private.fin_day_closes e where e.location_id = p_location and e.day = p_day and e.version < y.version and e.signed_at >= h.handed_in_at))) order by y.version desc), '[]')
      from private.fin_day_closes y where y.location_id = p_location and y.day = p_day),
    -- event payments of that day that no day counts yet: a number and an amount, no names
    'offers', case when d.status is distinct from 'closed' and private.module_enabled(p_org, 'events') then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'invoice', i.number, 'method', p.method, 'pence', case when p.refund then -p.amount_pence else p.amount_pence end) order by p.recorded_at, p.id), '[]')
      from public.ev_invoice_payments p join public.ev_invoices i on i.id = p.invoice_id
      where p.organisation_id = p_org and i.location_id = p_location and p.paid_on = p_day and p.reversed_at is null and p.method <> 'moved' and not exists (select 1 from private.fin_day_other o where o.invoice_payment_id = p.id)) else '[]' end);
end;
$$;

create or replace function public.fin_close_month(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  v_today date; v_from date; v_to date;
begin
  if p_location is null or m0 is null then raise exception 'Choose a property and a month.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_day(p_month);
  v_today := private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at);
  v_from := greatest(m0, least((private.fin_close_settings_of(p_org, p_location)).from_day, (select min(z.day) from private.fin_day_closes z where z.location_id = p_location and z.day >= m0), (select min(d.day) from private.fin_days d where d.location_id = p_location and d.status = 'handed_in' and d.day >= m0)));
  v_to := least((m0 + interval '1 month - 1 day')::date, v_today);
  return jsonb_build_object('month', m0, 'today', v_today, 'from_day', (private.fin_close_settings_of(p_org, p_location)).from_day, 'locked', private.fin_month_locked(p_org, p_location, m0, m0),
    'days', case when v_from is null or v_from > v_to then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'status', case when d.id is null and h.day is not null then 'shut' else coalesce(d.status, case when n.day is not null then 'draft' else 'not_started' end) end,
        'changed', ch.day is not null, 'submitted_by', private.fin_person(d.submitted_by), 'signed_by', private.fin_person(d.signed_by), 'one_person', z.one_person, 'my_part', private.fin_day_part(p_location, g::date, (select auth.uid())),
        'net_pence', case when z.id is not null then (z.figures #>> '{totals,net}')::bigint else s.net end, 'cash_difference', (z.figures #>> '{totals,cash_difference}')::bigint, 'to_bank', (z.figures #>> '{totals,to_bank}')::bigint) order by g), '[]')
      from generate_series(v_from, v_to, interval '1 day') g
      left join private.fin_days d on d.location_id = p_location and d.day = g::date
      left join lateral (select x.* from private.fin_day_closes x where x.location_id = p_location and x.day = g::date and d.status = 'closed' order by x.version desc limit 1) z on true
      left join private.fin_closed_days h on h.location_id = p_location and h.day = g::date
      left join (select distinct c.day from private.fin_till_counts c where c.location_id = p_location and c.day between v_from and v_to) n on n.day = g::date
      left join (select distinct c.day from private.fin_days_changed(p_org, p_location, v_from, v_to) c) ch on ch.day = g::date
      left join (select x.day, sum(x.net_pence)::bigint as net from private.fin_sales_of_days(p_org, p_location, v_from, v_to) x where x.at_till group by x.day) s on s.day = g::date
      where private.fin_closes_days(p_location, g::date)) end,
    'not_banked_pence', private.fin_not_banked(p_org, p_location),
    'bankings', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'banked_on', b.banked_on, 'pence', b.pence, 'reference', b.reference, 'recorded_by', private.fin_person(b.recorded_by)) order by b.banked_on desc, b.recorded_at desc), '[]')
                 from private.fin_bankings b where b.location_id = p_location and b.removed_at is null and b.banked_on between m0 and (m0 + interval '1 month - 1 day')::date));
end;
$$;

-- What was counted on every day that was closed, by its last signed copy, less what went to the bank. A day that was opened again keeps the copy until the next.
create or replace function private.fin_not_banked(p_org uuid, p_location uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum((z.figures #>> '{totals,to_bank}')::bigint) from (select distinct on (x.day) x.figures from private.fin_day_closes x where x.location_id = p_location and x.organisation_id = p_org order by x.day, x.version desc) z), 0)::bigint
       - coalesce((select sum(b.pence) from private.fin_bankings b where b.location_id = p_location and b.organisation_id = p_org and b.removed_at is null), 0)::bigint;
$$;

create or replace function public.fin_save_banking(p_org uuid, p_location uuid, p_id uuid, p_banked_on date, p_pence bigint, p_reference text)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare v_id uuid;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_lock(p_org);
  if p_id is not null and p_pence is null then
    update private.fin_bankings b set removed_at = clock_timestamp(), removed_by = (select auth.uid()) where b.id = p_id and b.location_id = p_location and b.organisation_id = p_org and b.removed_at is null returning b.id into v_id;
    if v_id is null then raise exception 'That was not found. Somebody may have taken it away.' using errcode = '22023'; end if;
    perform private.fin_audit(p_org, 'delete', 'fin_bankings', v_id, array['removed_at']);
    return v_id;
  end if;
  if p_id is not null then raise exception 'What went to the bank is never written over. Take it away, and add it again.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_banked_on);
  if p_banked_on is null or p_banked_on > private.org_today(p_org) then raise exception 'Choose the day it went to the bank, not later than today.' using errcode = '22023'; end if;
  begin
    insert into private.fin_bankings (organisation_id, location_id, banked_on, pence, reference, recorded_by) values (p_org, p_location, p_banked_on, p_pence, nullif(btrim(p_reference), ''), (select auth.uid())) returning id into v_id;
  exception when check_violation or not_null_violation then
    raise exception 'Enter the amount that was banked, more than £0, and a reference of up to 80 letters.' using errcode = '22023';
  end;
  perform private.fin_audit(p_org, 'insert', 'fin_bankings', v_id, array['banked_on', 'pence', 'reference']);
  return v_id;
end;
$$;

create or replace function public.fin_bill_paid_out(p_org uuid, p_paid_out uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  o record;
  v_bill uuid;
begin
  select x.id, x.pence, x.bill_id, c.location_id, c.day, c.till_id, c.version into o from private.fin_paid_out x join private.fin_till_counts c on c.id = x.count_id where x.id = p_paid_out and x.organisation_id = p_org;
  -- somebody else's gets the same answer as one that does not exist
  if o.id is null then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.require_finance(p_org, 'finance.bills', o.location_id);
  perform private.fin_lock_day(o.location_id, o.day);
  perform private.fin_lock(p_org);
  select x.bill_id into o.bill_id from private.fin_paid_out x where x.id = o.id for update;
  if exists (select 1 from private.fin_bills b where b.id = o.bill_id and b.voided_at is null) then raise exception 'This is a bill already.' using errcode = '22023'; end if;
  if exists (select 1 from private.fin_till_counts c where c.till_id = o.till_id and c.day = o.day and c.version > o.version) then
    raise exception 'This till was counted again. Open the day to see what was paid out now.' using errcode = '22023';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or p ?| array['id', 'seen', 'bill_date', 'location_id', 'is_credit', 'is_capital'] then raise exception 'This bill is not valid.' using errcode = '22023'; end if;
  if (p ->> 'net_pence')::numeric + coalesce((p ->> 'vat_pence')::numeric, 0) is distinct from o.pence::numeric then
    raise exception 'The bill must be %, what was paid out of the till.', private.fin_pounds(o.pence) using errcode = '22023';
  end if;
  v_bill := public.fin_save_bill(p_org, p || jsonb_build_object('location_id', o.location_id, 'bill_date', o.day));
  if (private.fin_settings_of(p_org)).payments_from is not null then
    -- from before payments were recorded: this payment is known, so the bill is not taken for one that was settled somewhere
    update private.fin_bills b set still_owed = true where b.id = v_bill and coalesce(b.due_date, b.bill_date) < (private.fin_settings_of(p_org)).payments_from;
    perform public.fin_pay_bills(p_org, o.day, 'cash', null, jsonb_build_array(jsonb_build_object('bill_id', v_bill, 'amount_pence', o.pence, 'seen', (select b.updated_at::text from private.fin_bills b where b.id = v_bill))));
  end if;
  update private.fin_paid_out x set bill_id = v_bill where x.id = o.id;
  return v_bill;
exception
  when data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'This bill is not valid.' using errcode = '22023';
end;
$$;

-- As before, for every day that counts: also one that was closed and is before the first day to close now, or without daily close.
create or replace function private.fin_days_left(p_org uuid, p_location uuid, p_month date)
returns table (open date[], changed date[])
language sql stable security definer set search_path = '' as $$
  with t as (
    select date_trunc('month', p_month)::date as a, least((date_trunc('month', p_month) + interval '1 month - 1 day')::date, private.fin_trading_day(now(), (private.fin_settings_of(p_org)).day_ends_at) - 1) as b
  )
  select array(select g::date from t cross join generate_series(t.a, t.b, interval '1 day') g
               where private.fin_closes_days(p_location, g::date) and not private.fin_day_signed(p_location, g::date)
                 and (not exists (select 1 from private.fin_closed_days c where c.location_id = p_location and c.day = g::date) or exists (select 1 from private.fin_day_closes z where z.location_id = p_location and z.day = g::date)) order by 1),
         array(select distinct c.day from t cross join lateral private.fin_days_changed(p_org, p_location, t.a, t.b) c order by 1);
$$;

create or replace function public.fin_close_left(p_org uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_sign boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_check_day(p_month);
  v_sign := coalesce(private.fin_can(p_org, 'finance.close_day'), false);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'open', to_jsonb(x.open), 'changed', to_jsonb(x.changed), 'confirmed', coalesce(cardinality(m.open_days), 0), 'not_banked_pence', private.fin_not_banked(p_org, l.id),
      'to_sign', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'mine', v_sign and (not s.second_person or private.fin_day_part(l.id, d.day, (select auth.uid())) is null)) order by d.day), '[]')
                  from private.fin_days d where d.location_id = l.id and d.status = 'handed_in' and not private.fin_month_locked(p_org, l.id, d.day, d.day))) order by l.name, l.id), '[]')
    from public.locations l join private.fin_close_settings s on s.location_id = l.id
    left join private.fin_latest_months(p_org) m on m.location_id = l.id and m.month = date_trunc('month', p_month)::date and m.status = 'locked'
    cross join lateral (select case when m.id is null then y.open else '{}' end as open, case when m.id is null then y.changed else '{}' end as changed from private.fin_days_left(p_org, l.id, p_month) y) x
    where l.organisation_id = p_org and l.archived_at is null and (s.from_day is not null or exists (select 1 from private.fin_days d where d.location_id = l.id and d.status <> 'draft')) and l.id in (select private.fin_locations(p_org)));
end;
$$;

CREATE OR REPLACE FUNCTION public.takings_save(p_org uuid, p_location uuid, p_day date, p_stream text, p_net_pence bigint, p_covers integer, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if (select auth.uid()) is null
     or not private.module_member(p_org, 'rota')
     or not private.has_permission(p_org, 'takings.manage') then
    raise exception 'You don''t have permission to enter takings.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'Choose one of your sites.' using errcode = 'P0001';
  end if;
  if not private.can_access_location(p_org, p_location) then
    raise exception 'You don''t work at this site.' using errcode = '42501';
  end if;
  if not exists (select 1 from private.rls_whole_property_locations() w
                 where w.organisation_id = p_org and w.location_id = p_location) then
    raise exception 'Takings are for the people who run the whole property.' using errcode = '42501';
  end if;
  if p_stream is null or p_stream not in ('food_drink', 'rooms', 'events', 'spa', 'other') then
    raise exception 'Choose the type of sales.' using errcode = 'P0001';
  end if;
  if p_day is null or p_day > v_today then
    raise exception 'Takings can only be entered for today or earlier.' using errcode = 'P0001';
  end if;
  if p_day < v_today - 731 then
    raise exception 'Takings can be entered for the last two years only.' using errcode = 'P0001';
  end if;
  if p_net_pence is not null and (p_net_pence < 0 or p_net_pence > 100000000000) then
    raise exception 'Enter sales of £0 or more.' using errcode = 'P0001';
  end if;
  if p_covers is not null and (p_covers < 0 or p_covers > 100000) then
    raise exception 'Enter covers between 0 and 100,000.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 200 then
    raise exception 'Keep the note to 200 characters.' using errcode = 'P0001';
  end if;
  -- the day before any row, like a save of the day in Finance: otherwise each could wait for the other
  perform private.fin_lock_day(p_location, p_day);
  if exists (select 1 from public.sales_records s
             where s.location_id = p_location and s.day = p_day and s.stream = p_stream
               and s.source <> 'manual') then
    raise exception 'A connected system has sent sales for this day, so they can''t be typed over.' using errcode = 'P0001';
  end if;

  if p_net_pence is null and p_covers is null then
    delete from public.sales_records s
    where s.location_id = p_location and s.day = p_day and s.stream = p_stream and s.source = 'manual';
    return;
  end if;

  insert into public.sales_records as s (organisation_id, location_id, day, stream, source, net_pence, covers, note, entered_by)
  values (p_org, p_location, p_day, p_stream, 'manual', p_net_pence, p_covers, v_note, (select auth.uid()))
  on conflict (location_id, day, stream, source, (coalesce(starts_at, '-infinity'::timestamptz)))
  do update set net_pence = excluded.net_pence, covers = excluded.covers, note = excluded.note,
                entered_by = excluded.entered_by, updated_at = now();
end;
$function$;

revoke all on function private.fin_till_on(private.fin_tills, date), private.fin_people_who(uuid, uuid, text[]), private.fin_free_to_sign(uuid, uuid, date) from public, anon, authenticated;
