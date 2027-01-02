-- Taventra Hub · Finance Part 5, 4/5: approved bills go to Xero as drafts, and what happens to them there comes back.
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, tasks 7 and 8.
--  * A bill goes when it was approved here, or when a person presses "Send to Xero" on one that needs no approval. Wages never go by themselves. It goes as a draft:
--    Taventra Hub never approves or pays anything there.
--  * Never twice: before every try the worker looks whether it is there. started_at is set just before the call and taken away only by an answer, so a bill whose answer was
--    lost is only looked for, and after 10 minutes a person is asked. What could be the same bill is a question too.
--  * A payment there is one payment here (method "xero"), once. One that was typed here is paired with it. Where the two disagree a person is told (fin_send_problems):
--    that is worked out from what is stored each time, and "looked at" holds for exactly those facts.
-- Nothing here calls anybody and nothing is scheduled.

alter table private.fin_links
  add column send_from date,                 -- approved bills of this day and later go by themselves
  add column send_worker text,
  add column send_until timestamptz,
  add column send_job_id uuid,
  add column send_job_at timestamptz,
  add column send_problem text check (send_problem in ('busy', 'failed', 'not_set_up', 'sign_in_again', 'stopped', 'permission', 'currency')),
  add column sent_read_at timestamptz,
  add column sent_problem text check (sent_problem in ('unreadable', 'permission')),
  add column short_code text check (char_length(short_code) between 1 and 50),
  add column rounding_key text check (char_length(rounding_key) between 1 and 200),
  add constraint fin_links_send_from_a_day check (can_send = (send_from is not null)),
  add constraint fin_links_send_or_keep check (not (can_send and bills_in = 'provider'));

alter table private.fin_bill_payments
  drop constraint fin_bill_payments_method_check,
  add constraint fin_bill_payments_method_check check (method in ('bank', 'card', 'cash', 'direct_debit', 'credit', 'other', 'xero')),
  add column in_books boolean;               -- what the person said: is it recorded in the accounting software as well? None: nobody asked

create table private.fin_link_sends (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  bill_id uuid not null references private.fin_bills (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'sending', 'sent', 'needs_you', 'removed')),
  reason text check (char_length(reason) between 1 and 40),
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object'),     -- what a question is about
  answers jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),   -- what a person said about this bill, for the figures of answers.for
  asked_by uuid references auth.users (id) on delete set null,
  asked boolean not null default false,      -- a person pressed; otherwise only an approved bill goes
  external_id text check (char_length(external_id) between 1 and 200),
  ours boolean not null default true,        -- false: it was there already, and joined
  joined_pay boolean not null default false, -- joined by somebody who sees pay
  figures jsonb not null default '{}',       -- the bill as it goes or went
  started_at timestamptz,                    -- from now on it may be there without our knowing
  lost_figures jsonb,                        -- as it went when no answer came: what to look for
  sent_figures jsonb,                        -- as it went, with the VAT that the other side counts
  there jsonb,                               -- as it was there when last read
  there_at timestamptz,
  approved_on date,                          -- the day on which it was first seen approved
  photos jsonb not null default '[]' check (jsonb_typeof(photos) = 'array'),      -- [{path, n, state, why, tries}]: those of the day it went
  tries integer not null default 0 check (tries >= 0),
  removals integer not null default 0 check (removals >= 0),
  next_at timestamptz,
  looked jsonb not null default '{}' check (jsonb_typeof(looked) = 'object'),     -- {kind: [stamps of the facts]}
  looked_by uuid references auth.users (id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint fin_link_sends_once unique (link_id, bill_id),
  constraint fin_link_sends_sent check (state <> 'sent' or (external_id is not null and sent_figures is not null and there is not null)),
  constraint fin_link_sends_reason check ((state in ('needs_you', 'removed')) = (reason is not null))
);
comment on table private.fin_link_sends is 'Bills that go to the accounting software as drafts, and what was last read about them there.';
create unique index fin_link_sends_external_once on private.fin_link_sends (link_id, external_id) where external_id is not null;
create index fin_link_sends_org_idx on private.fin_link_sends (organisation_id);
create index fin_link_sends_bill_idx on private.fin_link_sends (bill_id);
create index fin_link_sends_asked_idx on private.fin_link_sends (asked_by);
create index fin_link_sends_looked_idx on private.fin_link_sends (looked_by);

create table private.fin_link_payments (
  send_id uuid not null references private.fin_link_sends (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 200),
  paid_on date not null,
  amount_pence bigint not null check (amount_pence > 0),
  payment_id uuid references private.fin_bill_payments (id) on delete set null,   -- the payment here that is this one
  recorded boolean not null default false,   -- it became a payment here once: never a second time
  removed_at timestamptz,
  primary key (send_id, external_id)
);
comment on table private.fin_link_payments is 'Payments of sent bills as the accounting software has them. Nothing here is deleted by itself: one that is gone there is marked.';
create index fin_link_payments_org_idx on private.fin_link_payments (organisation_id);
create index fin_link_payments_payment_idx on private.fin_link_payments (payment_id);

-- What a person said once and that holds for the next bill as well.
create table private.fin_link_suppliers (
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  supplier_key text not null check (char_length(supplier_key) between 1 and 200),
  contact_id text check (char_length(contact_id) between 1 and 200),              -- none: it is a new one there
  primary key (link_id, supplier_key)
);
comment on table private.fin_link_suppliers is 'Which supplier there is the one of a bill here, where the names are only alike. An id, and no address or bank details.';
create index fin_link_suppliers_org_idx on private.fin_link_suppliers (organisation_id);
create table private.fin_link_accounts (
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  line text not null references private.fin_lines (key),
  area text not null,
  location_id uuid,
  account_key text not null check (char_length(account_key) between 1 and 200),
  constraint fin_link_accounts_once unique nulls not distinct (link_id, line, area, location_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table private.fin_link_accounts is 'Which account a cost goes to, where several are matched to it.';
create index fin_link_accounts_org_idx on private.fin_link_accounts (organisation_id);
create index fin_link_accounts_line_idx on private.fin_link_accounts (line);
create index fin_link_accounts_location_idx on private.fin_link_accounts (location_id, organisation_id);
create table private.fin_link_tax (
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  account_key text not null check (char_length(account_key) between 1 and 200),
  tax_type text not null check (tax_type in ('ZERORATEDINPUT', 'EXEMPTINPUT', 'NONE')),
  primary key (link_id, account_key)
);
comment on table private.fin_link_tax is 'The kind of "no VAT" for a bill without VAT, by account. 20% and 5% need no choice.';
create index fin_link_tax_org_idx on private.fin_link_tax (organisation_id);
-- Bills that were only in the accounting software when a company kept its bills here again, disconnected, or moved the first day there on, and paid ones that the reading no longer asks for. Without the supplier's name, number or account: only enough
-- to say which months are without them, until they are typed here or those accounts are used.
create table private.fin_link_left (
  company_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  books text not null check (char_length(books) between 1 and 300),   -- provider and organisation there: the same after connecting again
  external_id text not null check (char_length(external_id) between 1 and 200),
  bill_date date not null,
  total_pence bigint not null check (total_pence between 1 and 100000000000),
  supplier_mark text not null check (char_length(supplier_mark) = 32),   -- md5 of the business and the supplier's key: enough to know a bill of the same supplier in this business again. Who has the whole database can still try names
  left_at timestamptz not null,
  primary key (company_id, books, external_id),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_link_left_org_idx on private.fin_link_left (organisation_id);
create index fin_link_left_company_idx on private.fin_link_left (company_id, organisation_id);

do $p$
declare t text;
begin
  foreach t in array array['fin_link_sends', 'fin_link_payments', 'fin_link_suppliers', 'fin_link_accounts', 'fin_link_tax', 'fin_link_left'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated, service_role', t);
    execute format('create trigger aa_shared_demo before insert or update or delete on private.%I for each row execute function private.shared_demo_read_only()', t);
  end loop;
end $p$;

-- Small answers -----------------------------------------------------------------------------------------------------------------------------------------
-- Sending can be done now: every switch, the sign-in and its permissions.
create function private.fin_send_can(l private.fin_links)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(l.status = 'connected' and l.can_send and 'send' <> all (private.fin_link_lacks(l)) and private.fin_link_off(l.organisation_id, l.provider) is null
    and exists (select 1 from private.fin_companies c where c.id = l.company_id and c.archived_at is null), false);
$$;

-- Why a bill does not go over this connection; none: it may. p_asked: a person pressed for this one.
create function private.fin_send_block(b private.fin_bills, l private.fin_links, p_asked boolean)
returns text
language sql stable security definer set search_path = '' as $$
  select case
    when b.voided_at is not null then 'void'
    when b.approval = 'waiting' then 'not_approved'
    when b.approval = 'sent_back' then 'sent_back'
    when coalesce(b.company_id, private.fin_company_of(b.organisation_id, b.location_id)) is distinct from l.company_id then 'company'
    when p_asked then null
    when private.fin_line_figure(b.line) = 'wages' then 'wages'
    when b.approval <> 'approved' then 'by_hand'
    when l.send_from is null or b.bill_date < l.send_from then 'before'
    when exists (select 1 from private.fin_link_sends o where o.bill_id = b.id and o.link_id <> l.id and (o.external_id is not null or o.started_at is not null or o.lost_figures is not null or o.reason = 'by_hand')) then 'elsewhere'
  end;
$$;

create function private.fin_send_figures(b private.fin_bills)
returns jsonb
language sql immutable security definer set search_path = '' as $$
  select jsonb_build_object('supplier', btrim(b.supplier_name), 'number', nullif(btrim(b.reference), ''), 'bill_date', b.bill_date, 'due_date', b.due_date, 'net', b.net_pence, 'vat', b.vat_pence,
    'credit', b.is_credit, 'line', b.line, 'area', b.area, 'location', b.location_id, 'pages', to_jsonb(b.pages));
$$;
-- An answer about a bill holds while this stays.
create function private.fin_send_stamp(b private.fin_bills)
returns text
language sql immutable security definer set search_path = '' as $$ select md5((private.fin_send_figures(b) - 'pages' - 'due_date')::text); $$;

-- A bill there that could be a wage or a tax: on an account that is matched to one, on one that is not matched, or without lines. The rounding line says nothing.
create function private.fin_send_pay_like(l private.fin_links, p_there jsonb)
returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) = 0 or bool_or(k.key is null or not exists (select 1 from private.fin_account_map m where m.organisation_id = l.organisation_id and m.account_key = k.key)
    or exists (select 1 from private.fin_account_map m left join private.fin_lines f on f.key = m.line where m.organisation_id = l.organisation_id and m.account_key = k.key
               and (m.line is null or private.fin_line_figure(m.line) = 'wages' or f.section = 'below')))
  from jsonb_array_elements_text(case when jsonb_typeof(p_there -> 'accounts') = 'array' then p_there -> 'accounts' else '[]' end) k(key) where k.key is distinct from l.rounding_key;
$$;

create function private.fin_send_gone(p_there jsonb) returns boolean language sql immutable set search_path = '' as $$ select coalesce(p_there ->> 'status' in ('voided', 'deleted'), false); $$;
-- In another currency: none of its amounts are pounds.
create function private.fin_send_foreign(p_there jsonb) returns boolean language sql immutable set search_path = '' as $$ select coalesce(p_there ->> 'currency' <> 'GBP', false); $$;

-- Queue and worker ------------------------------------------------------------------------------------------------------------------------------------------
create function private.fin_send_due(l private.fin_links)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.fin_send_can(l) and (l.send_until is null or l.send_until <= now()) and (
    exists (select 1 from private.fin_bills b where b.organisation_id = l.organisation_id and b.approval = 'approved' and b.voided_at is null and b.bill_date >= l.send_from
            and not exists (select 1 from private.fin_link_sends s where s.link_id = l.id and s.bill_id = b.id) and private.fin_send_block(b, l, false) is null)
    or exists (select 1 from private.fin_link_sends s cross join lateral (select y as b from private.fin_bills y where y.id = s.bill_id offset 0) o cross join lateral (select (o.b).voided_at, (o.b).approval) b where s.link_id = l.id and (s.next_at is null or s.next_at <= now()) and (
         s.state = 'sending' or s.state = 'waiting' and (s.started_at is not null or private.fin_send_block(o.b, l, s.asked) is null)
         or s.state = 'sent' and s.ours and not private.fin_send_gone(s.there) and (b.voided_at is not null and s.removals < 3
              or b.voided_at is null and b.approval not in ('waiting', 'sent_back') and s.photos @> '[{"state": "waiting"}]'))));
$$;

-- Every few minutes (docs/ACTIVATION.md §9): a job with an id of its own for each company with something to send. The function is sent only the id.
create function private.fin_send_round()
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url'); v_job uuid; v_n integer := 0; x record;
begin
  if v_url is null then return 0; end if;
  for x in
    select l.id from private.fin_links l where l.can_send and (l.send_job_id is null or l.send_job_at <= now() - interval '5 minutes') and private.fin_send_due(l)
    order by l.send_job_at nulls first, l.id limit 20 for update of l skip locked
  loop
    update private.fin_links l set send_job_id = gen_random_uuid(), send_job_at = now() where l.id = x.id returning l.send_job_id into v_job;
    perform net.http_post(url := v_url || '/fin-accounts', body := jsonb_build_object('action', 'sending', 'job', v_job), headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 5000);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- One worker for a company, for ten minutes. By a job's id once, or by the connection for a person who waits. Approved bills join the queue here.
create function public.fin_send_open(p_worker text, p_link uuid default null, p_job uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links;
begin
  if coalesce(char_length(p_worker), 0) not between 1 and 200 then raise exception 'A worker has a name.' using errcode = '22023'; end if;
  if (p_link is null) = (p_job is null) then return null; end if;
  if p_job is not null then
    update private.fin_links x set send_job_id = null where x.send_job_id = p_job and x.send_job_at > now() - interval '5 minutes' returning x.* into l;
  else
    select * into l from private.fin_links x where x.id = p_link for update skip locked;
  end if;
  if l.id is null or not private.fin_send_can(l) or l.send_until > now() then return null; end if;
  update private.fin_links x set send_worker = p_worker, send_until = now() + interval '10 minutes', send_problem = null where x.id = l.id returning * into l;
  -- a worker that stopped half-way: started_at says whether the bill may be there
  update private.fin_link_sends s set state = 'waiting' where s.link_id = l.id and s.state = 'sending';
  insert into private.fin_link_sends (link_id, organisation_id, bill_id)
  select l.id, l.organisation_id, b.id from private.fin_bills b
  where b.organisation_id = l.organisation_id and b.approval = 'approved' and b.voided_at is null and b.bill_date >= l.send_from
    and not exists (select 1 from private.fin_link_sends s where s.link_id = l.id and s.bill_id = b.id) and private.fin_send_block(b, l, false) is null
  on conflict do nothing;
  return jsonb_build_object('link', l.id, 'provider', l.provider, 'slug', (select o.slug from public.organisations o where o.id = l.organisation_id));
end;
$$;

create function private.fin_send_link(p_link uuid, p_worker text)
returns private.fin_links
language sql security definer set search_path = '' as $$
  select x.* from private.fin_links x where x.id = p_link and x.send_worker = p_worker and x.send_until > now() for update;
$$;

-- What was learnt about the organisation at the start of a round.
create function public.fin_send_facts(p_link uuid, p_worker text, p_short_code text, p_rounding text)
returns boolean
language sql security definer set search_path = '' as $$
  with u as (update private.fin_links x set short_code = left(nullif(p_short_code, ''), 50), rounding_key = left(nullif(p_rounding, ''), 200) where x.id = p_link and x.send_worker = p_worker returning 1) select exists (select 1 from u);
$$;

-- The next piece of work; none: done, or a switch went off. Asked again for every bill, photo and removal. p_bills: only these, for a person who waits.
create function public.fin_send_next(p_link uuid, p_worker text, p_bills uuid[] default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; s private.fin_link_sends; b private.fin_bills; f jsonb; v_photo jsonb; v_sure jsonb; v_maybe jsonb; v_answers jsonb;
begin
  l := private.fin_send_link(p_link, p_worker);
  if l.id is null or not private.fin_send_can(l) then return null; end if;
  update private.fin_links x set send_until = now() + interval '10 minutes' where x.id = l.id;

  -- voided here: the draft there goes, if nobody has touched it
  select x.* into s from private.fin_link_sends x cross join lateral (select z.voided_at, z.approval from private.fin_bills z where z.id = x.bill_id offset 0) y
  where x.link_id = l.id and x.state = 'sent' and x.ours and y.voided_at is not null and x.removals < 3 and not private.fin_send_gone(x.there) and (x.next_at is null or x.next_at <= now()) and (p_bills is null or x.bill_id = any (p_bills))
  order by y.voided_at, x.id limit 1 for update of x;
  if s.id is not null then
    update private.fin_link_sends x set removals = x.removals + 1, next_at = now() + interval '15 minutes' where x.id = s.id;
    return jsonb_build_object('kind', 'remove', 'send', s.id, 'external_id', s.external_id, 'credit', s.sent_figures -> 'credit', 'print', s.sent_figures ->> 'print');
  end if;

  select x.* into s from private.fin_link_sends x cross join lateral (select z as b from private.fin_bills z where z.id = x.bill_id offset 0) o
  where x.link_id = l.id and x.state = 'waiting' and (x.next_at is null or x.next_at <= now()) and (p_bills is null or x.bill_id = any (p_bills)) and (x.started_at is not null or private.fin_send_block(o.b, l, x.asked) is null)
  order by x.started_at nulls last, (o.b).bill_date, x.created_at, x.id limit 1 for update of x;
  if s.id is not null then
    select * into b from private.fin_bills x where x.id = s.bill_id;
    f := case when s.started_at is not null then s.lost_figures else private.fin_send_figures(b) end;
    v_answers := case when s.answers ->> 'for' = private.fin_send_stamp(b) then s.answers else '{}' end;
    update private.fin_link_sends x set state = 'sending', tries = x.tries + 1, figures = f, updated_at = clock_timestamp() where x.id = s.id;
    with m as (
      select k.account_key, min(case when k.location_id is not distinct from b.location_id and k.area = b.area then 1 when k.location_id is null and k.area = b.area then 2 else 3 end) as rank
      from private.fin_account_map k where k.organisation_id = l.organisation_id and k.line = b.line
        and (private.fin_line_figure(b.line) = 'wages' or not exists (select 1 from private.fin_account_map w where w.organisation_id = l.organisation_id and w.account_key = k.account_key and private.fin_line_figure(w.line) = 'wages'))
      group by k.account_key),
    o as (select m.*, min(m.rank) over () as best from m)
    select coalesce(jsonb_agg(o.account_key order by o.account_key) filter (where o.rank = o.best and o.rank < 3), '[]'), coalesce(jsonb_agg(o.account_key order by o.rank, o.account_key) filter (where o.rank > o.best or o.rank = 3), '[]') into v_sure, v_maybe from o;
    return jsonb_build_object('kind', case when s.started_at is not null then 'look' else 'send' end, 'send', s.id, 'bill', b.id, 'mark', 'TH-' || upper(substr(replace(s.id::text, '-', ''), 1, 12)),
      'credit', f -> 'credit', 'capital', b.is_capital, 'supplier', f ->> 'supplier', 'number', f ->> 'number', 'bill_date', f ->> 'bill_date', 'due_date', f ->> 'due_date', 'net', f ->> 'net', 'vat', f ->> 'vat',
      -- an earlier try that nobody knows the end of, perhaps under other figures
      'also', case when s.started_at is null and s.lost_figures is not null then jsonb_build_object('number', s.lost_figures ->> 'number', 'bill_date', s.lost_figures ->> 'bill_date') end,
      'known_supplier', (select jsonb_build_object('id', z.contact_id) from private.fin_link_suppliers z where z.link_id = l.id and z.supplier_key = private.fin_supplier_key(f ->> 'supplier')),
      'accounts', jsonb_build_object('sure', v_sure, 'maybe', v_maybe),
      'account', (select z.account_key from private.fin_link_accounts z where z.link_id = l.id and z.line = b.line and z.area = b.area and z.location_id is not distinct from b.location_id),
      'split', l.split_id, 'whole', b.location_id is null or l.all_at is not distinct from b.location_id,
      'options', (select coalesce(jsonb_agg(jsonb_build_object('id', z.option_id, 'name', z.option_name) order by z.option_name, z.option_id), '[]') from private.fin_link_splits z where z.link_id = l.id and z.location_id = b.location_id),
      'option', v_answers ->> 'part', 'mixed_vat', coalesce((v_answers -> 'mixed_vat')::boolean, false), 'not_same', coalesce(v_answers -> 'not_same', '[]'),
      'no_vat', (select coalesce(jsonb_object_agg(z.account_key, z.tax_type), '{}') from private.fin_link_tax z where z.link_id = l.id));
  end if;

  -- photos of a bill that is there, one at a time
  select x.* into s from private.fin_link_sends x cross join lateral (select z.voided_at, z.approval from private.fin_bills z where z.id = x.bill_id offset 0) y
  where x.link_id = l.id and x.state = 'sent' and x.ours and y.voided_at is null and y.approval not in ('waiting', 'sent_back') and x.photos @> '[{"state": "waiting"}]' and not private.fin_send_gone(x.there)
    and (x.next_at is null or x.next_at <= now()) and (p_bills is null or x.bill_id = any (p_bills))
  order by x.sent_at, x.id limit 1 for update of x;
  if s.id is not null then
    select p into v_photo from jsonb_array_elements(s.photos) p where p ->> 'state' = 'waiting' order by (p ->> 'n')::int limit 1;
    return jsonb_build_object('kind', 'photo', 'send', s.id, 'external_id', s.external_id, 'credit', s.sent_figures -> 'credit', 'path', v_photo ->> 'path', 'n', v_photo -> 'n');
  end if;
  return null;
end;
$$;

-- Just before the call: everything once more, under the bill's lock. The answer is the key of this try; none: don't send.
create function public.fin_send_start(p_send uuid, p_worker text)
returns text
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends; l private.fin_links; b private.fin_bills;
begin
  select * into s from private.fin_link_sends x where x.id = p_send;
  if s.id is null then return null; end if;
  perform private.fin_lock(s.organisation_id);
  l := private.fin_send_link(s.link_id, p_worker);
  select * into b from private.fin_bills x where x.id = s.bill_id for update;
  select * into s from private.fin_link_sends x where x.id = p_send for update;
  if l.id is null or s.id is null or s.state <> 'sending' or s.started_at is not null then return null; end if;
  if not private.fin_send_can(l) or private.fin_send_block(b, l, s.asked) is not null or private.fin_send_figures(b) is distinct from s.figures then
    update private.fin_link_sends x set state = 'waiting' where x.id = s.id;
    return null;
  end if;
  update private.fin_link_sends x set started_at = clock_timestamp(), lost_figures = s.figures, updated_at = clock_timestamp() where x.id = s.id returning * into s;
  return 'th-' || s.id || '-' || (extract(epoch from s.started_at) * 1000)::bigint;
end;
$$;

-- One there is that of another bill here, which still counts.
create function private.fin_send_taken(p_send uuid, p_link uuid, p_external text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_link_sends x join private.fin_bills y on y.id = x.bill_id where x.link_id = p_link and x.external_id = p_external and x.id <> p_send and y.voided_at is null);
$$;

-- The bill is there: as ours, or joined to one that was typed there.
create function private.fin_send_is_there(p_send uuid, p_there jsonb, p_ours boolean, p_pay boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends; f jsonb;
begin
  select * into s from private.fin_link_sends x where x.id = p_send for update;
  f := case when p_ours then coalesce(s.lost_figures, s.figures) else s.figures end;
  -- it belonged to a bill that was voided here: entered again, it is this one
  update private.fin_link_sends x set state = 'removed', reason = 'void', external_id = null, next_at = null, updated_at = clock_timestamp() where x.link_id = s.link_id and x.id <> s.id and x.external_id = p_there ->> 'id';
  update private.fin_link_sends x set state = 'sent', reason = null, detail = '{}', external_id = p_there ->> 'id', ours = p_ours, joined_pay = p_pay, started_at = null, lost_figures = null, next_at = null, tries = 0, removals = 0, sent_at = now(), looked = '{}',
    sent_figures = (f - 'pages') || jsonb_build_object('there_vat', p_there -> 'vat', 'there_supplier', p_there -> 'supplier', 'print', p_there -> 'print'),
    there = p_there - 'payments' - 'text', there_at = now(), approved_on = case when p_there ->> 'status' in ('approved', 'paid') then private.org_today(s.organisation_id) end,
    -- the pages of the moment it went. One that was typed there has its own
    photos = case when p_ours then (select coalesce(jsonb_agg(jsonb_build_object('path', p.path, 'n', p.n, 'tries', 0, 'state', case when p.n > 10 then 'bad' else 'waiting' end) || case when p.n > 10 then '{"why": "many"}'::jsonb else '{}' end order by p.n), '[]')
      from jsonb_array_elements_text(case when jsonb_typeof(f -> 'pages') = 'array' then f -> 'pages' else '[]' end) with ordinality p(path, n)) else '[]' end,
    updated_at = clock_timestamp()
  where x.id = s.id;
  perform private.fin_send_take_payments(s.id, p_there -> 'payments');
end;
$$;

-- How a try ended. {outcome, there, mine, candidates, reason, detail, removed, not_made}
create function public.fin_send_done(p_send uuid, p_worker text, p_result jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends; l private.fin_links; b private.fin_bills; o text := p_result ->> 'outcome'; t jsonb := p_result -> 'there'; v_reason text; v_detail jsonb := '{}'; v_other text[]; v_open jsonb; v_answers jsonb;
  v_not_made boolean := coalesce((p_result -> 'not_made')::boolean, false);
begin
  select * into s from private.fin_link_sends x where x.id = p_send;
  if s.id is null then return 'gone'; end if;
  perform private.fin_lock(s.organisation_id);
  select * into b from private.fin_bills x where x.id = s.bill_id for update;
  select * into s from private.fin_link_sends x where x.id = p_send for update;
  select * into l from private.fin_links x where x.id = s.link_id;
  -- that a bill is there counts also when the connection ended or another worker came: it must never be sent again
  if s.external_id is not null or s.state in ('sent', 'removed') or (o not in ('sent', 'same') and (s.state <> 'sending' or l.send_worker is distinct from p_worker)) then return 'gone'; end if;

  if o in ('sent', 'same') and private.fin_send_taken(s.id, s.link_id, t ->> 'id') then
    v_reason := 'twice'; v_detail := jsonb_build_object('candidates', jsonb_build_array(t));
  elsif o = 'sent' or (o = 'same' and (p_result -> 'mine')::boolean) then
    perform private.fin_send_is_there(s.id, t, true, false);
    return 'sent';
  elsif o = 'same' then
    if not private.fin_send_pay_like(l, t) then
      perform private.fin_send_is_there(s.id, t, false, false);
      return 'sent';
    end if;
    v_reason := 'same'; v_detail := jsonb_build_object('candidates', jsonb_build_array(t));
  elsif o = 'ask' then
    -- one that belongs to another bill here is a question only if it says the same as this one
    select coalesce(jsonb_agg(c) filter (where not z.other), '[]'), coalesce(array_agg(c ->> 'id') filter (where z.other), '{}') into v_open, v_other
    from jsonb_array_elements(p_result -> 'candidates') c cross join lateral (select private.fin_send_taken(s.id, s.link_id, c ->> 'id')
      and not coalesce(c ->> 'bill_date' = s.figures ->> 'bill_date' and (c ->> 'total')::bigint = (s.figures ->> 'net')::bigint + (s.figures ->> 'vat')::bigint or lower(btrim(c ->> 'number')) = lower(s.figures ->> 'number'), false) as other) z;
    if v_open = '[]' and cardinality(v_other) > 0 and s.started_at is null then
      v_answers := case when s.answers ->> 'for' = private.fin_send_stamp(b) then s.answers else jsonb_build_object('for', private.fin_send_stamp(b)) end;
      update private.fin_link_sends x set state = 'waiting', tries = greatest(0, x.tries - 1), answers = v_answers || jsonb_build_object('not_same', coalesce(v_answers -> 'not_same', '[]') || to_jsonb(v_other)) where x.id = s.id;
      return 'waiting';
    end if;
    v_open := case when v_open = '[]' then p_result -> 'candidates' else v_open end;
    -- all of them are other bills here: this one was entered twice, or it is another one
    v_reason := case when (select bool_and(private.fin_send_taken(s.id, s.link_id, c ->> 'id')) from jsonb_array_elements(v_open) c) then 'twice' else 'same' end; v_detail := jsonb_build_object('candidates', v_open);
  elsif o = 'stop' then
    v_reason := p_result ->> 'reason'; v_detail := coalesce(p_result -> 'detail', '{}');
  elsif o = 'lost' then
    update private.fin_link_sends x set state = 'waiting', next_at = now() + interval '1 minute' where x.id = s.id;
    return 'waiting';
  elsif o = 'not_there' then
    -- it went, and ten minutes later it still can't be found: whether it goes again is a person's decision
    if s.started_at > now() - interval '10 minutes' then
      update private.fin_link_sends x set state = 'waiting', next_at = now() + interval '2 minutes' where x.id = s.id;
      return 'waiting';
    end if;
    v_reason := 'lost';
  elsif o = 'figures' then
    v_reason := case when (p_result -> 'removed')::boolean then 'figures' else 'figures_left' end;
  elsif o = 'refused' then
    v_reason := 'refused';
    -- the remembered supplier may have been merged or archived there: looked for anew
    delete from private.fin_link_suppliers z where z.link_id = l.id and z.contact_id is not null and z.supplier_key = private.fin_supplier_key(s.figures ->> 'supplier');
  elsif s.tries >= (case when s.started_at is null or v_not_made then 8 else 20 end) then
    v_reason := case when s.started_at is null or v_not_made then 'failed' else 'lost' end;
  else
    -- later: nothing was made (not_made), or the looking itself did not work
    update private.fin_link_sends x set state = 'waiting', next_at = now() + make_interval(mins => least(60, 5 * greatest(s.tries, 1))), started_at = case when not v_not_made then x.started_at end, lost_figures = case when not v_not_made then x.lost_figures end where x.id = s.id;
    return 'waiting';
  end if;
  -- what people wrote on the lines there is for looking only
  if v_detail ? 'candidates' then v_detail := jsonb_build_object('candidates', (select jsonb_agg(c - 'text') from jsonb_array_elements(v_detail -> 'candidates') c)); end if;
  update private.fin_link_sends x set state = 'needs_you', reason = coalesce(v_reason, 'failed'), detail = v_detail, next_at = null, started_at = null,
    -- known not to be there: nothing to look for
    lost_figures = case when not (v_reason in ('figures', 'refused') or v_not_made) then x.lost_figures end, updated_at = clock_timestamp()
  where x.id = s.id;
  return 'needs_you';
end;
$$;

create function public.fin_send_photo(p_send uuid, p_worker text, p_path text, p_state text, p_why text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends;
begin
  select * into s from private.fin_link_sends x where x.id = p_send for update;
  if s.id is null or p_state not in ('sent', 'bad', 'later') or not exists (select 1 from private.fin_links l where l.id = s.link_id and l.send_worker = p_worker) then return false; end if;
  update private.fin_link_sends x set updated_at = clock_timestamp(), next_at = case when p_state = 'later' then now() + interval '10 minutes' else x.next_at end, photos = (
    select jsonb_agg(case when p ->> 'path' is distinct from p_path then p
      when p_state = 'later' and (p ->> 'tries')::int < 5 then p || jsonb_build_object('tries', (p ->> 'tries')::int + 1)
      when p_state = 'sent' then p || '{"state": "sent"}'
      else p || jsonb_build_object('state', 'bad', 'why', case when p_state = 'bad' then coalesce(p_why, 'failed') else 'failed' end) end order by (p ->> 'n')::int)
    from jsonb_array_elements(x.photos) p) where x.id = s.id;
  return true;
end;
$$;

-- p_there: as it is now; none: it is not there. Somebody changed or approved it: it stays, and a person is told.
create function public.fin_send_removed(p_send uuid, p_worker text, p_there jsonb)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends;
begin
  select * into s from private.fin_link_sends x where x.id = p_send for update;
  if s.id is null or s.state <> 'sent' or not exists (select 1 from private.fin_links l where l.id = s.link_id and l.send_worker = p_worker) then return false; end if;
  if p_there is null or jsonb_typeof(p_there) = 'null' or private.fin_send_gone(p_there) then
    update private.fin_link_sends x set state = 'removed', reason = 'void', there = x.there || '{"status": "deleted"}', there_at = now(), next_at = null, updated_at = clock_timestamp() where x.id = s.id;
  else
    update private.fin_link_sends x set removals = 3, there = p_there - 'payments' - 'text', there_at = now(), next_at = null, updated_at = clock_timestamp() where x.id = s.id;
  end if;
  return true;
end;
$$;

-- "day": the calls that Xero allows for a day are used up, so nobody tries for two hours.
create function public.fin_send_close_round(p_link uuid, p_worker text, p_problem text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.fin_link_sends s set state = 'waiting' from private.fin_links l where l.id = p_link and l.send_worker = p_worker and s.link_id = l.id and s.state = 'sending';
  update private.fin_links x set send_worker = null, send_until = case when p_problem = 'day' then now() + interval '2 hours' end, send_problem = case when p_problem = 'day' then 'busy' else p_problem end where x.id = p_link and x.send_worker = p_worker;
  return found;
end;
$$;

-- What comes back ---------------------------------------------------------------------------------------------------------------------------------------------
-- Why a payment there is not one here.
create function private.fin_send_pay_why(s private.fin_link_sends, b private.fin_bills, x private.fin_link_payments)
returns text
language sql stable security definer set search_path = '' as $$
  select case
    when (private.fin_settings_of(b.organisation_id)).payments_from is null then 'off'
    when x.paid_on > private.org_today(b.organisation_id) then 'future'
    when b.voided_at is not null then 'void'
    when private.fin_send_foreign(s.there) then 'currency'
    when x.recorded then 'undone'
    when b.approval in ('waiting', 'sent_back') then 'not_approved'
    when not s.ours and not s.joined_pay and private.fin_send_pay_like(l, s.there) then 'account'
    when (s.there ->> 'total')::bigint is distinct from b.net_pence + b.vat_pence then 'total'
    when (select z.state from private.fin_bill_state(b, (private.fin_settings_of(b.organisation_id)).payments_from, private.org_today(b.organisation_id)) z) = 'before' then 'before'
    when x.amount_pence > private.fin_bill_left(b) then 'more'
  end from private.fin_links l where l.id = s.link_id;
$$;

-- Payments there and here: the same amount is one payment, the nearest day first; what is left becomes a payment here, once.
create function private.fin_send_settle(p_send uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends; b private.fin_bills; x private.fin_link_payments; v_there text; v_here uuid; v_new uuid; v_n integer := 0;
begin
  select * into s from private.fin_link_sends y where y.id = p_send for update;
  select * into b from private.fin_bills y where y.id = s.bill_id for update;
  if b.is_credit or private.fin_send_foreign(s.there) then return; end if;
  -- a payment here that was undone is no longer this one
  update private.fin_link_payments y set payment_id = null from private.fin_bill_payments p where y.send_id = s.id and y.payment_id = p.id and p.reversed_at is not null;
  loop
    select y.external_id, p.id into v_there, v_here from private.fin_link_payments y
    join private.fin_bill_payments p on p.bill_id = b.id and p.reversed_at is null and p.method <> 'credit' and p.in_books is distinct from false and p.amount_pence = y.amount_pence
    where y.send_id = s.id and y.removed_at is null and y.payment_id is null and not exists (select 1 from private.fin_link_payments z where z.payment_id = p.id and z.removed_at is null)
    order by abs(p.paid_on - y.paid_on), y.paid_on, y.external_id, p.paid_on, p.id limit 1;
    exit when not found;
    update private.fin_link_payments y set payment_id = v_here where y.send_id = s.id and y.external_id = v_there;
  end loop;
  for x in select * from private.fin_link_payments y where y.send_id = s.id and y.removed_at is null and y.payment_id is null and not y.recorded order by y.paid_on, y.external_id loop
    continue when private.fin_send_pay_why(s, b, x) is not null;
    insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, in_books) values (b.organisation_id, b.id, x.paid_on, x.amount_pence, 'xero', true) returning id into v_new;
    update private.fin_link_payments y set payment_id = v_new, recorded = true where y.send_id = s.id and y.external_id = x.external_id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    update private.fin_bills y set updated_at = clock_timestamp() where y.id = b.id;
    perform private.fin_audit(b.organisation_id, 'insert', 'fin_bill_payments', b.id, array['paid_on', 'amount_pence', 'method']);
  end if;
end;
$$;

-- All payments of one bill as they are there now. One that came from there and is gone is undone here; one that a person typed stays, and they are told.
create function private.fin_send_take_payments(p_send uuid, p_payments jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.fin_link_sends; v_undone uuid[]; v_list jsonb := case when jsonb_typeof(p_payments) = 'array' then p_payments else '[]' end;
begin
  select * into s from private.fin_link_sends y where y.id = p_send;
  if coalesce((s.sent_figures -> 'credit')::boolean, false) then return; end if;
  insert into private.fin_link_payments as t (send_id, organisation_id, external_id, paid_on, amount_pence)
  select distinct on (y.id) s.id, s.organisation_id, y.id, y."on", y.pence from jsonb_to_recordset(v_list) y(id text, "on" date, pence bigint) where y.pence > 0 order by y.id
  on conflict (send_id, external_id) do update set paid_on = excluded.paid_on, removed_at = null;
  update private.fin_link_payments y set removed_at = now() where y.send_id = s.id and y.removed_at is null and not exists (select 1 from jsonb_array_elements(v_list) z where z ->> 'id' = y.external_id);
  with u as (
    update private.fin_bill_payments p set reversed_at = now(), reversed_reason = 'Removed in Xero' from private.fin_link_payments y
    where y.send_id = s.id and y.removed_at is not null and y.payment_id = p.id and p.method = 'xero' and p.reversed_at is null returning p.id)
  select array_agg(u.id) into v_undone from u;
  if v_undone is not null then
    -- not undone by a person: if it is there again, it counts again
    update private.fin_link_payments y set payment_id = null, recorded = false where y.send_id = s.id and y.payment_id = any (v_undone);
    update private.fin_bills b set updated_at = clock_timestamp() where b.id = s.bill_id;
    perform private.fin_audit(s.organisation_id, 'update', 'fin_bill_payments', s.bill_id, array['reversed_at', 'reversed_reason']);
  end if;
  perform private.fin_send_settle(s.id);
end;
$$;

-- The bills that were sent, as they are now (the nightly reading). A bill that was asked for and is not there comes as {"status": "deleted"}.
create function public.fin_link_save_sent(p_link uuid, p_worker text, p_rows jsonb, p_asked_at timestamptz, p_problem text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; x record;
begin
  select * into l from private.fin_links z where z.id = p_link;
  if l.id is null then return 'gone'; end if;
  perform private.fin_lock(l.organisation_id);
  select * into l from private.fin_links z where z.id = p_link for update;
  if l.status is distinct from 'connected' or l.read_worker is distinct from p_worker or private.fin_link_off(l.organisation_id, l.provider) is not null then return 'gone'; end if;
  if p_problem is not null or jsonb_typeof(p_rows) is distinct from 'array' then
    update private.fin_links z set sent_problem = coalesce(p_problem, 'unreadable') where z.id = l.id;
    return coalesce(p_problem, 'unreadable');
  end if;
  for x in select s.id, r.row as now_there from jsonb_array_elements(p_rows) r(row) join private.fin_link_sends s on s.link_id = l.id and s.external_id = r.row ->> 'id' and s.state = 'sent' order by s.id loop
    update private.fin_link_sends s set there = s.there || (x.now_there - 'payments' - 'text'), there_at = now(),
      approved_on = coalesce(s.approved_on, case when x.now_there ->> 'status' in ('approved', 'paid') then private.org_today(l.organisation_id) end) where s.id = x.id;
    perform private.fin_send_take_payments(x.id, x.now_there -> 'payments');
  end loop;
  -- those that did not change there, and fit now because of something that changed here
  for x in select distinct y.send_id from private.fin_link_payments y join private.fin_link_sends s on s.id = y.send_id where s.link_id = l.id and s.state = 'sent' and y.removed_at is null
    and (y.payment_id is null or exists (select 1 from private.fin_bill_payments p where p.id = y.payment_id and p.reversed_at is not null)) loop
    perform private.fin_send_settle(x.send_id);
  end loop;
  update private.fin_links z set sent_read_at = least(coalesce(p_asked_at, now()), now()), sent_problem = null where z.id = l.id;
  return 'saved';
end;
$$;

-- Where the two disagree, worked out from what is stored. looked: a person has seen exactly these facts. pay: only somebody who sees pay can be told what it says.
create function private.fin_send_problems(p_org uuid, p_bill uuid default null)
returns table (send_id uuid, bill_id uuid, kind text, facts jsonb, stamp text, looked boolean, pay boolean)
language sql stable security definer set search_path = '' as $$
  with cfg as materialized (select (private.fin_settings_of(p_org)).payments_from as pay_from, private.org_today(p_org) as today),
  a as materialized (
    select s, y.b, k.l, s.id as sid, s.there as th, s.sent_figures as f, s.there ->> 'status' as status, private.fin_send_gone(s.there) as gone, private.fin_send_foreign(s.there) as fx, (y.b).voided_at is not null as void, (y.b).net_pence + (y.b).vat_pence as total, nullif(btrim((y.b).reference), '') as number,
      coalesce((s.there ->> 'paid')::bigint, 0) as paid_there, s.ours,
      coalesce((select sum(p.amount_pence) from private.fin_bill_payments p where p.bill_id = (y.b).id and p.reversed_at is null and p.method <> 'credit' and p.in_books is distinct from false), 0)::bigint as paid_here,
      case when (y.b).voided_at is null and cfg.pay_from is not null then (select z.owed from private.fin_bill_state(y.b, cfg.pay_from, cfg.today) z) end as owed_here, cfg.today
    from private.fin_link_sends s cross join lateral (select x as b from private.fin_bills x where x.id = s.bill_id offset 0) y cross join lateral (select x as l from private.fin_links x where x.id = s.link_id offset 0) k cross join cfg
    where s.organisation_id = p_org and (p_bill is null or s.bill_id = p_bill) and s.state = 'sent')
  -- bill by bill: joined as whole lists, 3,000 bills took minutes when the statistics were a day old. "offset 0" keeps each look-up on its own, by its index
  select a.sid, (a.b).id, f.kind, f.facts, md5(f.facts::text), coalesce((a.s).looked -> f.kind ? md5(f.facts::text), false), private.fin_send_pay_like(a.l, a.th)
  from a
  cross join lateral (   -- payments there that are not here
    select jsonb_agg(jsonb_build_object('on', (o.y).paid_on, 'pence', (o.y).amount_pence, 'why', w.why) order by (o.y).paid_on, (o.y).external_id) as list, min(w.why) as why
    from (select y from private.fin_link_payments y where y.send_id = a.sid and y.removed_at is null
            and (y.payment_id is null or exists (select 1 from private.fin_bill_payments p where p.id = y.payment_id and p.reversed_at is not null)) offset 0) o
      cross join lateral (select coalesce(private.fin_send_pay_why(a.s, a.b, o.y), 'soon') as why) w where w.why not in ('future', 'soon', 'off')) m
  cross join lateral (
    select 'removed_there' as kind, jsonb_build_object('status', a.status) as facts where a.gone and not a.void
    union all
    select 'void_here', jsonb_build_object('status', a.status, 'ours', a.ours) where not a.gone and a.void and (not a.ours or (a.s).removals >= 3 or not private.fin_send_can(a.l))
    union all
    select 'differs', jsonb_build_object('fields', q.list) from (
      select jsonb_agg(jsonb_build_object('what', d.what, 'here', d.here, 'there', d.there) order by d.n) as list from (values
        (0, 'currency', '"GBP"'::jsonb, a.th -> 'currency', a.fx),
        (1, 'total', to_jsonb(a.total), a.th -> 'total', not a.fx and (a.th ->> 'total')::bigint is distinct from a.total),
        (2, 'vat', to_jsonb((a.b).vat_pence), a.th -> 'vat', case when a.fx then false when a.ours then (a.b).vat_pence <> (a.f ->> 'vat')::bigint or a.th ->> 'vat' is distinct from a.f ->> 'there_vat' else (a.b).vat_pence is distinct from (a.th ->> 'vat')::bigint end),
        (3, 'number', to_jsonb(a.number), a.th -> 'number', lower(a.number) is distinct from lower(a.th ->> 'number') and (a.ours or a.number is distinct from a.f ->> 'number')),
        (4, 'bill_date', to_jsonb((a.b).bill_date), a.th -> 'bill_date', (a.b).bill_date::text is distinct from a.th ->> 'bill_date' and (a.ours or (a.b).bill_date::text is distinct from a.f ->> 'bill_date')),
        (5, 'supplier', to_jsonb((a.b).supplier_name), a.th -> 'supplier', btrim((a.b).supplier_name) is distinct from a.f ->> 'supplier' or a.th ->> 'supplier' is distinct from a.f ->> 'there_supplier'),
        (6, 'cost', null::jsonb, null::jsonb, (a.b).line is distinct from a.f ->> 'line' or (a.b).area is distinct from a.f ->> 'area'),
        (7, 'place', null, null, (a.b).location_id::text is distinct from a.f ->> 'location'),
        (8, 'kind', null, null, (a.b).is_credit is distinct from (a.f -> 'credit')::boolean),
        -- a page that came later: it doesn't go by itself
        (9, 'photos', null, null, a.ours and exists (select 1 from unnest((a.b).pages) g where not (a.s).photos @> jsonb_build_array(jsonb_build_object('path', g))))
      ) d(n, what, here, there, yes) where d.yes) q where not a.gone and not a.void and q.list is not null
    union all
    select 'paid_there_owed_here', jsonb_build_object('pence', a.owed_here, 'why', case when a.fx then 'currency' when coalesce((a.th ->> 'credited')::bigint, 0) > 0 then 'credit' when (a.th ->> 'total')::bigint < a.total then 'lowered' else coalesce(m.why, 'unknown') end)
      where a.status = 'paid' and a.owed_here > 0 and not (a.b).is_credit
        and not exists (select 1 from private.fin_link_payments y where y.send_id = a.sid and y.removed_at is null and y.paid_on > a.today)
    union all
    select 'payment_missing', jsonb_build_object('payments', m.list, 'why', m.why) where m.list is not null and (a.paid_there > a.paid_here or a.fx) and not (a.status = 'paid' and coalesce(a.owed_here, 0) > 0)
        and not (a.fx and coalesce(a.owed_here, 0) = 0)
    union all
    select 'payment_gone', jsonb_build_object('on', p.paid_on, 'pence', p.amount_pence) from (select y.payment_id from private.fin_link_payments y where y.send_id = a.sid and y.removed_at is not null offset 0) y
      cross join lateral (select x.* from private.fin_bill_payments x where x.id = y.payment_id and x.reversed_at is null offset 0) p
      where not exists (select 1 from private.fin_link_payments z where z.payment_id = p.id and z.removed_at is null offset 0)
    union all
    -- "it is in Xero as well", and a week later it is not
    select 'not_there', jsonb_build_object('on', p.paid_on, 'pence', p.amount_pence) from (select x.* from private.fin_bill_payments x where x.bill_id = (a.b).id offset 0) p
      where p.reversed_at is null and p.in_books and p.method not in ('xero', 'credit') and not a.gone and a.paid_there < a.paid_here and (a.s).there_at > p.recorded_at + interval '7 days' and not exists (select 1 from private.fin_link_payments z where z.payment_id = p.id offset 0)
    union all
    select 'photos', jsonb_build_object('pages', q.list) from (select jsonb_agg(jsonb_build_object('n', p -> 'n', 'why', p -> 'why') order by (p ->> 'n')::int) as list from jsonb_array_elements((a.s).photos) p where p ->> 'state' = 'bad') q
      where q.list is not null and not a.gone and not a.void) f;
$$;

-- A person ------------------------------------------------------------------------------------------------------------------------------------------------------
-- The bill, its company's connection and what was sent, for somebody who may enter bills and sees this one.
create function private.require_fin_send(p_org uuid, p_bill uuid, out b private.fin_bills, out l private.fin_links, out s private.fin_link_sends)
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_lock(p_org);
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', b.location_id);
  select * into l from private.fin_links x where x.organisation_id = p_org and x.company_id = coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) and x.status <> 'disconnected';
  select x.* into s from private.fin_link_sends x where x.bill_id = b.id and x.organisation_id = p_org order by (x.link_id = l.id) desc nulls last, x.created_at desc limit 1 for update of x;
end;
$$;

-- A try that began long ago and was never answered is a question as well, also when nobody looks any more.
create function private.fin_send_lost(s private.fin_link_sends) returns boolean language sql stable set search_path = '' as $$
  select coalesce(s.state = 'needs_you' and s.reason = 'lost' or s.state in ('waiting', 'sending') and s.started_at < now() - interval '30 minutes', false);
$$;

-- "Send to Xero": one bill, or those that were ticked. All of them or none.
create function public.fin_send_bills(p_org uuid, p_bills uuid[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; l private.fin_links; b private.fin_bills; s private.fin_link_sends; v_bill uuid; v_why text; v_n integer := 0;
begin
  if coalesce(cardinality(p_bills), 0) not between 1 and 100 then raise exception 'Choose from 1 to 100 bills.' using errcode = '22023'; end if;
  for v_bill in select distinct y from unnest(p_bills) y order by y loop
    select * into r from private.require_fin_send(p_org, v_bill);
    b := r.b; l := r.l; s := r.s;
    if l.id is null or not l.can_send then raise exception 'Bills are not sent to Xero. Somebody who manages the connection can switch it on in Finance settings.' using errcode = '22023'; end if;
    perform private.fin_link_check_on(p_org, l.provider);
    v_why := private.fin_send_block(b, l, true);
    if v_why is not null then
      raise exception '%', format(case v_why when 'void' then 'The bill from %s was voided.' when 'company' then 'Choose which company the bill from %s belongs to.' else 'The bill from %s is not approved yet. It can go to Xero after that.' end, b.supplier_name) using errcode = '22023';
    end if;
    if s.id is null or s.link_id <> l.id then
      insert into private.fin_link_sends (link_id, organisation_id, bill_id, asked_by, asked) values (l.id, p_org, v_bill, (select auth.uid()), true);
    elsif s.state = 'sent' and not private.fin_send_gone(s.there) then
      raise exception 'The bill from % is in Xero already.', b.supplier_name using errcode = '22023';
    elsif s.state in ('waiting', 'sending') and not private.fin_send_lost(s) then
      update private.fin_link_sends x set asked = true, asked_by = (select auth.uid()), next_at = case when x.started_at is not null then x.next_at end where x.id = s.id;
    else
      -- it looks before it sends, so what is there after all is found
      update private.fin_link_sends x set state = 'waiting', reason = null, detail = '{}', asked = true, asked_by = (select auth.uid()), external_id = null, ours = true, joined_pay = false, started_at = null, sent_figures = null, there = null, there_at = null, approved_on = null, photos = '[]',
        tries = 0, removals = 0, next_at = null, looked = '{}', sent_at = null, updated_at = clock_timestamp() where x.id = s.id;
    end if;
    v_n := v_n + 1;
  end loop;
  perform private.fin_audit(p_org, 'update', 'fin_link_sends', case when v_n = 1 then v_bill end, array['state']);
  return v_n;
end;
$$;
create function public.fin_send_again(p_org uuid, p_bill uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_fin_send(p_org, p_bill);
  return public.fin_send_bills(p_org, array[p_bill]);
end;
$$;

-- The answer to a question. p_seen: the question as it was on the page.
create function public.fin_send_answer(p_org uuid, p_bill uuid, p_seen text, p_answer jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare r record; s private.fin_link_sends; b private.fin_bills; l private.fin_links; v_key text; v_value jsonb; v_there jsonb; v_pay boolean; v_answers jsonb; v_mine jsonb := '{}'; v_bad constant text := 'Choose from the list.';
begin
  select * into r from private.require_fin_send(p_org, p_bill);
  s := r.s; b := r.b; l := r.l;
  if s.id is null or s.state <> 'needs_you' or s.updated_at::text is distinct from p_seen or s.link_id is distinct from l.id then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  perform private.fin_link_check_on(p_org, l.provider);
  if not l.can_send then raise exception 'Bills are not sent to Xero. Somebody who manages the connection can switch it on in Finance settings.' using errcode = '22023'; end if;
  if b.voided_at is not null then raise exception 'This bill was voided.' using errcode = '22023'; end if;
  if jsonb_typeof(p_answer) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_answer)) <> 1 then raise exception '%', v_bad using errcode = '22023'; end if;
  select e.key, e.value into v_key, v_value from jsonb_each(p_answer) e;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  if s.reason in ('same', 'twice') and not v_pay and exists (select 1 from jsonb_array_elements(s.detail -> 'candidates') c where private.fin_send_pay_like(l, c)) then
    raise exception 'Somebody who can see pay has to answer this.' using errcode = '42501';
  end if;
  if v_key = 'same' and s.reason in ('same', 'twice') then
    select c into v_there from jsonb_array_elements(s.detail -> 'candidates') c where c -> 'id' = v_value;
    if v_there is null then raise exception '%', v_bad using errcode = '22023'; end if;
    if private.fin_send_taken(s.id, l.id, v_there ->> 'id') then
      raise exception 'That bill in Xero belongs to another bill here. If this one is here twice, void it.' using errcode = '22023';
    end if;
    update private.fin_link_sends x set figures = private.fin_send_figures(b) where x.id = s.id;
    perform private.fin_send_is_there(s.id, v_there, false, v_pay);
    perform private.fin_audit(p_org, 'update', 'fin_link_sends', b.id, array['joined']);
    return;
  elsif v_key = 'not_same' and v_value = 'true' and s.reason in ('same', 'twice') then
    v_mine := jsonb_build_object('not_same', (select coalesce(case when s.answers ->> 'for' = private.fin_send_stamp(b) then s.answers -> 'not_same' end, '[]') || jsonb_agg(c -> 'id') from jsonb_array_elements(s.detail -> 'candidates') c));
  elsif v_key = 'mixed_vat' and v_value = 'true' and s.reason = 'mixed_vat' then
    v_mine := '{"mixed_vat": true}';
  elsif v_key = 'part' and s.reason = 'which_part' and s.detail -> 'parts' @> jsonb_build_array(jsonb_build_object('id', v_value)) then
    v_mine := jsonb_build_object('part', v_value);
  elsif v_key = 'account' and s.reason = 'which_account' and s.detail -> 'accounts' @> jsonb_build_array(jsonb_build_object('id', v_value)) then
    insert into private.fin_link_accounts (link_id, organisation_id, line, area, location_id, account_key) values (l.id, p_org, b.line, b.area, b.location_id, v_value #>> '{}')
    on conflict on constraint fin_link_accounts_once do update set account_key = excluded.account_key;
  elsif v_key = 'supplier' and s.reason = 'which_supplier' and (v_value = 'null' or s.detail -> 'suppliers' @> jsonb_build_array(jsonb_build_object('id', v_value))) then
    insert into private.fin_link_suppliers (link_id, organisation_id, supplier_key, contact_id) values (l.id, p_org, private.fin_supplier_key(btrim(b.supplier_name)), v_value #>> '{}')
    on conflict (link_id, supplier_key) do update set contact_id = excluded.contact_id;
  elsif v_key = 'no_vat' and s.reason = 'no_vat' and s.detail -> 'choices' @> jsonb_build_array(v_value) then
    insert into private.fin_link_tax (link_id, organisation_id, account_key, tax_type) values (l.id, p_org, s.detail ->> 'account', v_value #>> '{}') on conflict (link_id, account_key) do update set tax_type = excluded.tax_type;
  else raise exception '%', v_bad using errcode = '22023';
  end if;
  v_answers := case when s.answers ->> 'for' = private.fin_send_stamp(b) then s.answers else '{}' end || v_mine || jsonb_build_object('for', private.fin_send_stamp(b));
  update private.fin_link_sends x set state = 'waiting', reason = null, detail = '{}', answers = v_answers,
    -- an answer is not "send it to a second organisation"
    asked = x.asked or private.fin_send_block(b, l, x.asked) is distinct from 'elsewhere', asked_by = (select auth.uid()), tries = 0, next_at = null, updated_at = clock_timestamp() where x.id = s.id;
  perform private.fin_audit(p_org, 'update', 'fin_link_sends', b.id, array['answers']);
end;
$$;

-- "I have added it in Xero myself": nothing goes, and nothing is asked any more.
create function public.fin_send_close(p_org uuid, p_bill uuid, p_seen text)
returns void
language plpgsql security definer set search_path = '' as $$
declare r record; s private.fin_link_sends; k private.fin_links;
begin
  select * into r from private.require_fin_send(p_org, p_bill);
  s := r.s;
  select * into k from private.fin_links x where x.id = s.link_id;
  if s.id is null or s.updated_at::text is distinct from p_seen or not (s.state = 'needs_you' or private.fin_send_lost(s)) then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  if not coalesce(private.fin_sees_pay(p_org), false) and exists (select 1 from jsonb_array_elements(case when s.detail ? 'candidates' then s.detail -> 'candidates' else '[]' end) c where private.fin_send_pay_like(k, c)) then
    raise exception 'Somebody who can see pay has to answer this.' using errcode = '42501';
  end if;
  update private.fin_link_sends x set state = 'removed', reason = 'by_hand', detail = '{}', started_at = null, next_at = null, updated_at = clock_timestamp() where x.id = s.id;
  perform private.fin_audit(p_org, 'update', 'fin_link_sends', p_bill, array['state']);
end;
$$;

create function public.fin_send_looked(p_org uuid, p_bill uuid, p_kind text, p_stamp text)
returns void
language plpgsql security definer set search_path = '' as $$
declare r record; s private.fin_link_sends; x record;
begin
  select * into r from private.require_fin_send(p_org, p_bill);
  s := r.s;
  select * into x from private.fin_send_problems(p_org, p_bill) y where y.send_id = s.id and y.kind = p_kind and y.stamp = p_stamp limit 1;
  if x.send_id is null then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  if x.pay and not coalesce(private.fin_sees_pay(p_org), false) then raise exception 'Somebody who can see pay has to look at this.' using errcode = '42501'; end if;
  -- two payments can have the same question: those that were looked at stay, as long as they are still asked
  update private.fin_link_sends z set looked_by = (select auth.uid()), looked = z.looked || jsonb_build_object(p_kind, (
    select jsonb_agg(distinct y.stamp) from private.fin_send_problems(p_org, p_bill) y where y.send_id = z.id and y.kind = p_kind and (y.looked or y.stamp = p_stamp))) where z.id = s.id;
  perform private.fin_audit(p_org, 'update', 'fin_link_sends', p_bill, array['looked']);
end;
$$;

-- Somebody pressed and waits: which connections have work for these bills.
create function public.fin_send_now(p_org uuid, p_bills uuid[])
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  -- the worker that this opens writes as the service role, which the example's own lock lets through
  if p_org = private.shared_demo() then
    raise exception 'This example business is shared by many visitors, so this can''t be changed here. Ask Taventra Hub for a demo of your own to try it.' using errcode = 'P0001', hint = 'shared_demo';
  end if;
  return (select coalesce(jsonb_agg(distinct jsonb_build_object('link', s.link_id, 'provider', l.provider)), '[]') from private.fin_link_sends s cross join lateral (select y as b from private.fin_bills y where y.id = s.bill_id offset 0) o join private.fin_links l on l.id = s.link_id
    where s.organisation_id = p_org and s.bill_id = any (p_bills) and cardinality(p_bills) <= 100 and s.state = 'waiting' and private.fin_sees_bill(o.b));
end;
$$;

-- Pages -----------------------------------------------------------------------------------------------------------------------------------------------------------
create function private.fin_send_view(b private.fin_bills, l private.fin_links, s private.fin_link_sends, p_pay boolean)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k private.fin_links; v_hidden boolean := false; v_mask boolean := false; v_lost boolean := coalesce(private.fin_send_lost(s), false); v_sent boolean := coalesce(s.state = 'sent', false);
begin
  select * into k from private.fin_links x where x.id = s.link_id;
  if not p_pay then
    v_hidden := s.detail ? 'candidates' and exists (select 1 from jsonb_array_elements(s.detail -> 'candidates') c where private.fin_send_pay_like(k, c));
    v_mask := v_sent and private.fin_send_pay_like(k, s.there);
  end if;
  return jsonb_build_object('bill_id', b.id, 'seen', s.updated_at::text, 'provider', coalesce(k.provider, l.provider), 'name', coalesce(k.external_name, l.external_name),
    'state', case when s.id is null then 'none' when v_lost then 'needs_you' when s.state = 'sending' then 'waiting' else s.state end, 'reason', case when v_lost then 'lost' else s.reason end,
    -- why it is not on its way
    'block', case when s.id is null or s.state = 'waiting' then case when l.id is null or not l.can_send then 'off' else coalesce(private.fin_send_block(b, l, coalesce(s.asked, false)), case when not private.fin_send_can(l) then 'stopped' end) end end,
    'sending_on', coalesce(l.can_send, false), 'pay', coalesce(v_hidden, false),
    'detail', case when s.id is null or v_hidden then '{}'::jsonb when s.detail ? 'candidates' then jsonb_build_object('candidates', (
      select jsonb_agg(jsonb_build_object('id', c -> 'id', 'supplier', c -> 'supplier', 'number', c -> 'number', 'bill_date', c -> 'bill_date', 'total', c -> 'total', 'currency', coalesce(c -> 'currency', '"GBP"'), 'status', c -> 'status')) from jsonb_array_elements(s.detail -> 'candidates') c)) else s.detail end,
    'external_id', case when v_sent and not private.fin_send_gone(s.there) then s.external_id end, 'short_code', k.short_code, 'credit', b.is_credit, 'ours', coalesce(s.ours, true),
    'sent_at', s.sent_at, 'approved_on', s.approved_on, 'status', case when v_sent then s.there ->> 'status' end, 'read_at', s.there_at,
    'total', case when v_sent and not v_mask then s.there -> 'total' end, 'paid', case when v_sent and not v_mask then s.there -> 'paid' end,
    'currency', case when v_sent then coalesce(s.there ->> 'currency', 'GBP') end,
    'paid_on', case when v_sent and not v_mask then (select max(y.paid_on) from private.fin_link_payments y where y.send_id = s.id and y.removed_at is null) end,
    -- nobody reads it any more, and since when
    'unread_since', case when v_sent then case k.status when 'disconnected' then k.ended_at when 'sign_in_again' then k.lost_at end end, 'disconnected', coalesce(k.status = 'disconnected', false),
    'photos_waiting', (select count(*) from jsonb_array_elements(s.photos) p where p ->> 'state' = 'waiting'), 'photos_sent', (select count(*) from jsonb_array_elements(s.photos) p where p ->> 'state' = 'sent'));
end;
$$;

-- "This bill in Xero". None: this company sends nothing and nothing was ever sent.
create function public.fin_bill_sending(p_org uuid, p_bill uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b private.fin_bills; l private.fin_links; s private.fin_link_sends; v_pay boolean; v_may boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org;
  if not private.fin_sees_bill(b) then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  select * into l from private.fin_links x where x.organisation_id = p_org and x.company_id = coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) and x.status <> 'disconnected';
  select x.* into s from private.fin_link_sends x where x.bill_id = b.id order by (x.link_id = l.id) desc nulls last, x.created_at desc limit 1;
  if s.id is null and (l.id is null or not l.can_send) then return null; end if;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_may := coalesce(private.fin_can(p_org, 'finance.bills'), false) and p_org is distinct from private.shared_demo();
  return private.fin_send_view(b, l, s, v_pay) || jsonb_build_object('may', v_may, 'problems', (
    select coalesce(jsonb_agg(jsonb_build_object('kind', y.kind, 'stamp', y.stamp, 'looked', y.looked, 'pay', y.pay and not v_pay, 'facts', case when y.pay and not v_pay then '{}'::jsonb else y.facts end) order by y.looked, y.kind, y.stamp), '[]')
    from private.fin_send_problems(p_org, p_bill) y where y.send_id = s.id));
end;
$$;

-- "Bills and Xero": what needs somebody first, then the newest. to_send: those that go only when a person presses; a wage bill is sent from its own page, never with a list.
create function public.fin_sends(p_org uuid, p_location uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_pay boolean; v_may boolean; v_on boolean; v_places uuid[]; v_lines text[];
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  v_on := exists (select 1 from private.fin_links l where l.organisation_id = p_org and l.status <> 'disconnected' and l.can_send);
  if not v_on and not exists (select 1 from private.fin_link_sends s where s.organisation_id = p_org) then return null; end if;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  -- what fin_sees_bill says, once for all bills
  v_places := array(select * from private.fin_locations(p_org)) || case when private.fin_whole_business(p_org) then p_org end;
  v_lines := array(select f.key from private.fin_lines f where (v_pay or private.fin_line_figure(f.key) is distinct from 'wages') and (f.section <> 'below' or p_org = any (v_places)));
  v_may := coalesce(private.fin_can(p_org, 'finance.bills'), false) and p_org is distinct from private.shared_demo();
  return (
    with op as materialized (select y.send_id, count(*) as n, bool_and(y.pay and not v_pay) as pay, min(y.kind) as kind from private.fin_send_problems(p_org) y where not y.looked group by y.send_id),
    r as materialized (
      select y.b, l, s, k.status as link_status, coalesce(k.ended_at, k.lost_at) as link_over, o.n, o.pay, o.kind, private.fin_send_lost(s) or s.state = 'needs_you' and coalesce(l.can_send, false) or coalesce(o.n, 0) > 0 as needs
      from private.fin_link_sends s cross join lateral (select x.* from private.fin_links x where x.id = s.link_id offset 0) k cross join lateral (select x as b from private.fin_bills x where x.id = s.bill_id offset 0) y left join op o on o.send_id = s.id
      left join private.fin_links l on l.company_id = coalesce((y.b).company_id, private.fin_company_of(p_org, (y.b).location_id)) and l.status <> 'disconnected'
      where s.organisation_id = p_org and (p_location is null or (y.b).location_id = p_location) and ((y.b).voided_at is null or o.n > 0 or s.lost_figures is not null and s.state <> 'removed') and coalesce((y.b).location_id, p_org) = any (v_places) and (y.b).line = any (v_lines)),
    w as materialized (   -- not in the list yet
      select b, private.fin_send_block(b, l, false) as block, private.fin_send_block(b, l, true) as by_hand from private.fin_links l join private.fin_bills b on b.organisation_id = p_org and coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) = l.company_id
      where l.organisation_id = p_org and l.status <> 'disconnected' and l.can_send and b.voided_at is null and b.bill_date >= l.send_from and (p_location is null or b.location_id = p_location)
        and not exists (select 1 from private.fin_link_sends s where s.bill_id = b.id offset 0) and coalesce(b.location_id, p_org) = any (v_places) and b.line = any (v_lines)),
    top as (select r.*, coalesce((r.s).sent_at, (r.s).created_at) as at from r order by r.needs desc, coalesce((r.s).sent_at, (r.s).created_at) desc, (r.s).id limit 50),
    hand as (select w.b from w where v_may and w.by_hand is null and w.block is not null and w.block <> 'wages' order by (w.b).bill_date desc, (w.b).id limit 100)
    select jsonb_build_object('on', v_on, 'may', v_may,
      -- there and not paid there: marking one as paid asks whether that is in the books too
      'in_books', (select coalesce(jsonb_agg((r.b).id), '[]') from r where (r.s).state = 'sent' and not private.fin_send_gone((r.s).there) and r.link_status <> 'disconnected' and not (r.b).is_credit),
      -- what is not finished there, and since when nobody reads it
      'unread', (select jsonb_build_object('since', min(r.link_over), 'bills', count(*), 'disconnected', bool_or(r.link_status = 'disconnected')) from r where (r.s).state = 'sent' and (r.s).there ->> 'status' not in ('paid', 'voided', 'deleted') and r.link_status <> 'connected' having count(*) > 0),
      'rows', (select coalesce(jsonb_agg(private.fin_send_view(x.b, x.l, x.s, v_pay) || jsonb_build_object('needs', x.needs, 'supplier', (x.b).supplier_name, 'number', (x.b).reference, 'bill_date', (x.b).bill_date, 'total_here', (x.b).net_pence + (x.b).vat_pence, 'problem', x.kind, 'problem_pay', coalesce(x.pay, false))
        order by x.needs desc, x.at desc, (x.s).id), '[]') from top x),
      'counts', (select jsonb_build_object('draft', count(*) filter (where (r.s).state = 'sent' and (r.s).there ->> 'status' in ('draft', 'submitted')), 'approved', count(*) filter (where (r.s).state = 'sent' and (r.s).there ->> 'status' = 'approved'),
        'paid', count(*) filter (where (r.s).state = 'sent' and (r.s).there ->> 'status' = 'paid'), 'needs_you', count(*) filter (where r.needs)) from r),
      'not_approved', (select count(*) from w where w.block in ('not_approved', 'sent_back')),
      'on_the_way', (select count(*) from w where w.block is null) + (select count(*) from r where (r.s).state in ('waiting', 'sending') and not r.needs),
      'to_send', (select coalesce(jsonb_agg(jsonb_build_object('bill_id', (h.b).id, 'supplier', (h.b).supplier_name, 'number', (h.b).reference, 'bill_date', (h.b).bill_date, 'total_here', (h.b).net_pence + (h.b).vat_pence, 'credit', (h.b).is_credit) order by (h.b).bill_date desc, (h.b).id), '[]') from hand h)));
end;
$$;

-- My work: bills with something that this person can answer. Of a voided one only that it may be there.
create function private.fin_send_asks(p_org uuid)
returns table (bill_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare v_pay boolean;
begin
  if not exists (select 1 from private.fin_link_sends s where s.organisation_id = p_org) then return; end if;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  -- found first, and whether this person sees them asked only of those: every page with the number in the menu comes here
  with q as materialized (
    select s.bill_id from private.fin_link_sends s join private.fin_links l on l.id = s.link_id cross join lateral (select y.voided_at from private.fin_bills y where y.id = s.bill_id offset 0) x
    where s.organisation_id = p_org and (x.voided_at is null or s.lost_figures is not null) and (private.fin_send_lost(s) or s.state = 'needs_you' and private.fin_send_can(l))
      and (v_pay or not exists (select 1 from jsonb_array_elements(case when s.detail ? 'candidates' then s.detail -> 'candidates' else '[]' end) c where private.fin_send_pay_like(l, c)))
    union select y.bill_id from private.fin_send_problems(p_org) y where not y.looked and (v_pay or not y.pay))
  select (o.b).id, (o.b).location_id from q cross join lateral (select b from private.fin_bills b where b.id = q.bill_id offset 0) o where private.fin_sees_bill(o.b);
end;
$$;

-- A connection that changes -----------------------------------------------------------------------------------------------------------------------------------------
create function private.tg_fin_link_sending()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'disconnected' then new.can_send := false; new.send_worker := null; new.send_until := null; new.send_job_id := null; end if;
  if not new.can_send then new.send_from := null; end if;
  return new;
end;
$$;
create trigger fin_links_rules_of_sending before insert or update on private.fin_links for each row execute function private.tg_fin_link_sending();

create function private.tg_fin_link_sending_after()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    -- switched off: what has not gone doesn't go later by itself either
    if old.can_send and not new.can_send then delete from private.fin_link_sends s where s.link_id = new.id and s.state in ('waiting', 'sending') and s.started_at is null and s.lost_figures is null; end if;
    -- disconnected: a question that nobody can answer any more goes, with what it shows of Xero. One whose bill may be there stays as that
    if new.status = 'disconnected' and old.status <> 'disconnected' then
      delete from private.fin_link_sends s where s.link_id = new.id and s.state = 'needs_you' and s.reason is distinct from 'lost' and s.lost_figures is null;
      update private.fin_link_sends s set reason = 'lost', detail = '{}' where s.link_id = new.id and s.state = 'needs_you' and s.detail <> '{}';
    end if;
    return null;
  end if;
  -- connected again to the same organisation: what was sent, and what people said, goes on
  insert into private.fin_link_suppliers select distinct on (x.supplier_key) new.id, x.organisation_id, x.supplier_key, x.contact_id from private.fin_link_suppliers x join private.fin_links o on o.id = x.link_id
    where o.company_id = new.company_id and o.provider = new.provider and o.external_id = new.external_id and o.status = 'disconnected' order by x.supplier_key, o.ended_at desc;
  insert into private.fin_link_accounts select distinct on (x.line, x.area, x.location_id) new.id, x.organisation_id, x.line, x.area, x.location_id, x.account_key from private.fin_link_accounts x join private.fin_links o on o.id = x.link_id
    where o.company_id = new.company_id and o.provider = new.provider and o.external_id = new.external_id and o.status = 'disconnected' order by x.line, x.area, x.location_id, o.ended_at desc;
  insert into private.fin_link_tax select distinct on (x.account_key) new.id, x.organisation_id, x.account_key, x.tax_type from private.fin_link_tax x join private.fin_links o on o.id = x.link_id
    where o.company_id = new.company_id and o.provider = new.provider and o.external_id = new.external_id and o.status = 'disconnected' order by x.account_key, o.ended_at desc;
  update private.fin_link_sends s set link_id = new.id from private.fin_links o where s.link_id = o.id and o.company_id = new.company_id and o.provider = new.provider and o.external_id = new.external_id and o.status = 'disconnected';
  update private.fin_links n set sent_read_at = o.sent_read_at, short_code = o.short_code, rounding_key = o.rounding_key from (select x.* from private.fin_links x where x.company_id = new.company_id and x.provider = new.provider and x.external_id = new.external_id and x.status = 'disconnected' order by x.ended_at desc limit 1) o where n.id = new.id;
  return null;
end;
$$;
create trigger fin_links_sending_after after insert or update on private.fin_links for each row execute function private.tg_fin_link_sending_after();

-- The practice keeps nothing itself, so it is told what was sent to it. Real connections get nothing from this.
create function public.fin_link_practice_sent(p_link uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when not s.ours then
    -- one of its own that was joined: as it was read then
    jsonb_build_object('id', s.external_id, 'credit', s.sent_figures -> 'credit', 'joined', s.there || jsonb_build_object('payments', (select coalesce(jsonb_agg(jsonb_build_object('id', y.external_id, 'on', y.paid_on, 'pence', y.amount_pence::text) order by y.paid_on, y.external_id), '[]')
      from private.fin_link_payments y where y.send_id = s.id and y.removed_at is null)))
    else jsonb_build_object('id', s.external_id, 'credit', s.sent_figures -> 'credit', 'supplier', s.sent_figures -> 'supplier', 'number', s.sent_figures -> 'number', 'bill_date', s.sent_figures -> 'bill_date', 'due_date', s.sent_figures -> 'due_date',
    'total_pence', ((s.sent_figures ->> 'net')::bigint + (s.sent_figures ->> 'vat')::bigint)::text, 'vat_pence', s.sent_figures ->> 'there_vat', 'accounts', s.there -> 'accounts', 'gone', private.fin_send_gone(s.there),
    'days', private.org_today(s.organisation_id) - (s.sent_at at time zone 'Europe/London')::date, 'today', private.org_today(s.organisation_id)) end order by s.sent_at, s.id), '[]')
  from private.fin_link_sends s join private.fin_links l on l.id = s.link_id where s.link_id = p_link and l.provider = 'mock_xero' and s.external_id is not null and s.sent_figures is not null;
$$;

-- Where a company moved its bills to Xero: those that went there from here, and are not among the bills that are read there. A draft is no bill there yet, and one with a day before
-- the change is not asked for. Deleted there: then it is no bill.
create function private.fin_link_still_here(p_company uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select q.bill_id from private.fin_links k join private.fin_link_sends q on q.link_id = k.id and q.state = 'sent' cross join lateral (select y.voided_at, y.is_credit, y.bill_date from private.fin_bills y where y.id = q.bill_id offset 0) c
  where k.company_id = p_company and k.status <> 'disconnected' and k.bills_in = 'provider' and c.voided_at is null and not c.is_credit and c.bill_date >= k.bills_from and not private.fin_send_gone(q.there)
    and (q.link_id, q.external_id) not in (select z.link_id, z.external_id from private.fin_links y join private.fin_link_bills z on z.link_id = y.id and z.bill_date >= y.bills_from where y.company_id = p_company and y.status <> 'disconnected');
$$;

-- What a company leaves behind there, just before it is deleted here. Runs before fin_links_rules_of_money, so the day is worked out from what is asked.
create function private.tg_fin_link_left()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_to constant date := case when new.status = 'disconnected' or new.bills_in = 'taventra' then 'infinity' else new.bills_from end;
begin
  if v_to <= old.bills_from then return new; end if;
  -- no longer there. Not read, or not since an earlier first day: then what was known stays
  delete from private.fin_link_left x where old.bills_read_at is not null and x.company_id = old.company_id and x.books = old.provider || ':' || old.external_id
    and x.bill_date >= greatest(old.bills_from, date_trunc('month', private.org_today(old.organisation_id)) - interval '6 months')
    and not exists (select 1 from private.fin_link_bills b where b.link_id = old.id and b.external_id = x.external_id);
  -- left_at stays the first time: what was typed here since then was typed for it
  insert into private.fin_link_left (company_id, organisation_id, books, external_id, bill_date, total_pence, supplier_mark, left_at)
  select old.company_id, old.organisation_id, old.provider || ':' || old.external_id, b.external_id, b.bill_date, b.total_pence, md5(old.organisation_id || private.fin_supplier_key(b.supplier_name)), now() from private.fin_link_bills b
  where b.link_id = old.id and b.bill_date >= old.bills_from and b.bill_date < v_to
  on conflict (company_id, books, external_id) do update set bill_date = excluded.bill_date, total_pence = excluded.total_pence, supplier_mark = excluded.supplier_mark;
  return new;
end;
$$;
-- Paid and more than six months back: the reading no longer asks for it ('paid_from'), and its cost is still only there.
create function private.tg_fin_link_bills_left()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.fin_link_left (company_id, organisation_id, books, external_id, bill_date, total_pence, supplier_mark, left_at)
  select l.company_id, l.organisation_id, l.provider || ':' || l.external_id, b.external_id, b.bill_date, b.total_pence, md5(l.organisation_id || private.fin_supplier_key(b.supplier_name)), now() from gone b join private.fin_links l on l.id = b.link_id
  where l.status <> 'disconnected' and l.bills_in = 'provider' and b.bill_date >= l.bills_from and b.bill_date < date_trunc('month', private.org_today(l.organisation_id)) - interval '6 months'
  on conflict (company_id, books, external_id) do nothing;
  return null;
end;
$$;
create trigger fin_link_bills_left after delete on private.fin_link_bills referencing old table as gone for each statement execute function private.tg_fin_link_bills_left();
create trigger fin_links_leave_bills before update on private.fin_links for each row when (old.bills_in = 'provider') execute function private.tg_fin_link_left();

-- Bills that are only in the accounting software, in months whose accounts from there are not used: their costs are in no figure here. By place, for the pages with a profit;
-- none: the bills were not read yet. One that was sent there is a cost here already. Also those that a company left behind there, until they are typed here with the same total and month.
create function public.fin_link_left_out(p_org uuid, p_from date, p_to date)
returns table (location_id uuid, month date, bills integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_mine uuid[]; v_whole boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_mine := array(select private.fin_locations(p_org));
  v_whole := coalesce(private.fin_whole_business(p_org), false);
  return query
  with m as materialized (select g::date as month, (g + interval '1 month')::date as next from generate_series(date_trunc('month', p_from), least(p_to, private.org_today(p_org)), interval '1 month') g),
  k as materialized (select l.*, l.provider || ':' || l.external_id as books from private.fin_links l where l.organisation_id = p_org and l.status <> 'disconnected' and l.bills_in = 'provider'),
  -- there and here: a bill that was sent or joined. Lists are looked up with IN and NOT IN as one hashed list, and compared by sorting, so that it stays quick however few rows the
  -- database thinks there are
  s as materialized (select l.company_id, l.provider || ':' || l.external_id as books, q.external_id, c.id as bill, date_trunc('month', c.bill_date)::date as month, c.pence
    from private.fin_link_sends q join private.fin_links l on l.id = q.link_id cross join lateral (select y.id, y.voided_at, y.bill_date, y.net_pence + y.vat_pence as pence from private.fin_bills y where y.id = q.bill_id offset 0) c
    where q.organisation_id = p_org and q.state = 'sent' and q.external_id is not null and c.voided_at is null),
  b as (
    select r.*, min(r.left_at) over (partition by r.company_id, r.books, r.external_id) as since from (
      select k.company_id, k.books, z.external_id, z.bill_date, z.total_pence as pence, md5(p_org || private.fin_supplier_key(z.supplier_name)) as mark, null::timestamptz as left_at, true as read
      from k join private.fin_link_bills z on z.link_id = k.id and z.bill_date >= k.bills_from where k.bills_read_at is not null
      union all select z.company_id, z.books, z.external_id, z.bill_date, z.total_pence, z.supplier_mark, z.left_at, false from private.fin_link_left z where z.organisation_id = p_org) r),
  -- the month from the bill itself: a join with m, whose size is always guessed as 1,000, makes the list look too large to be hashed
  f as materialized (select b.company_id, date_trunc('month', b.bill_date)::date as month, b.pence, b.mark, b.books, b.since from b
    where b.bill_date >= date_trunc('month', p_from) and b.bill_date < date_trunc('month', least(p_to, private.org_today(p_org))) + interval '1 month' and (b.company_id, b.books, b.external_id) not in (select s.company_id, s.books, s.external_id from s)
      -- kept there (again), in the same books: what is read counts, and the reading has no paid bill of more than six months back
      and (b.read or not exists (select 1 from k where k.company_id = b.company_id and k.books = b.books and b.bill_date >= k.bills_from
        and (b.bill_date >= date_trunc('month', private.org_today(p_org)) - interval '6 months' or (k.id, b.external_id) in (select y.link_id, y.external_id from private.fin_link_bills y where y.organisation_id = p_org))))),
  -- typed here as well: the same total and month, from the same supplier or since it was left there. Each takes one off
  c as materialized (select c.*, (c.company_id, c.month, c.pence, c.mark) in (select f.company_id, f.month, f.pence, f.mark from f) as known
    from (select c.id, coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) as company_id, date_trunc('month', c.bill_date)::date as month, c.net_pence + c.vat_pence as pence, c.created_at, md5(p_org || private.fin_supplier_key(c.supplier_name)) as mark
      from private.fin_bills c where c.organisation_id = p_org and c.voided_at is null and not c.is_credit and exists (select 1 from f)) c
    where c.id not in (select s.bill from s where ((s.company_id, s.month, s.pence, s.books) in (select f.company_id, f.month, f.pence, f.books from f)) is true)),
  n as (
    select k.company_id, m.month, null::bigint as bills from k join m on m.next > k.bills_from where k.bills_read_at is null
    union all
    select x.company_id, x.month, greatest(0, count(*) filter (where not x.typed) - count(*) filter (where x.typed and (x.known or x.created_at >= x.since)))
    from (select u.*, min(u.at) over w as since, bool_or(not u.typed) over w as there from (
        select f.company_id, f.month, f.pence, f.since as at, false as typed, false as known, null::timestamptz as created_at from f
        union all select c.company_id, c.month, c.pence, null, true, c.known, c.created_at from c) u window w as (partition by u.company_id, u.month, u.pence)) x
    where x.there group by x.company_id, x.month, x.pence),
  t as materialized (select n.company_id, n.month, sum(n.bills) as bills from n where n.bills is distinct from 0 group by 1, 2)
  select p.location_id, t.month, sum(t.bills)::integer from t
  -- a company without a property: its costs are the business's
  cross join lateral (select y.location_id from private.fin_cash_places(p_org, t.company_id) y where y.open union all select null where not exists (select 1 from private.fin_cash_places(p_org, t.company_id) y where y.open)) p
  where (p.location_id = any (v_mine) or (p.location_id is null and v_whole))
    and not exists (select 1 from private.fin_imports i join private.fin_links o on o.id = i.link_id where i.organisation_id = p_org and i.month = t.month and i.ended_at is null and o.company_id = t.company_id)
    and not private.fin_has_accounts(p_org, p.location_id, t.month) and not (private.fin_has_accounts(p_org, null, t.month) and not private.fin_accounts_are_part(p_org, null, t.month))
  group by 1, 2 order by 2, 1 nulls last;
end;
$$;

-- What changes in functions that were there: each text once, or it stops ------------------------------------------------------------------------------------------------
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
$q$)) y(n, fn, was, becomes) order by n loop
    s := pg_get_functiondef(x.fn::regprocedure);
    if (length(s) - length(replace(s, x.was, ''))) <> length(x.was) then raise exception '% has changed: read it again (%).', x.fn, x.n; end if;
    execute replace(s, x.was, x.becomes);
  end loop;
end $p$;

do $p$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
    -- by name: fin_send_bill, fin_send_bill_choices and fin_send_back_day are of other parts
    and p.proname in ('fin_send_can', 'fin_send_block', 'fin_send_figures', 'fin_send_stamp', 'fin_send_pay_like', 'fin_send_gone', 'fin_send_foreign', 'fin_send_due', 'fin_send_round', 'fin_send_open', 'fin_send_link', 'fin_send_facts', 'fin_send_next', 'fin_send_start', 'fin_send_taken', 'fin_send_is_there',
      'fin_send_done', 'fin_send_photo', 'fin_send_removed', 'fin_send_close_round', 'fin_send_pay_why', 'fin_send_settle', 'fin_send_take_payments', 'fin_send_problems', 'fin_send_lost', 'fin_send_bills', 'fin_send_again', 'fin_send_answer', 'fin_send_close', 'fin_send_looked', 'fin_send_now',
      'fin_send_view', 'fin_send_asks', 'fin_sends', 'fin_bill_sending', 'fin_link_practice_sent', 'fin_link_save_sent', 'fin_link_still_here', 'fin_link_left_out', 'tg_fin_link_left', 'tg_fin_link_bills_left', 'require_fin_send', 'tg_fin_link_sending', 'tg_fin_link_sending_after') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $p$;
grant execute on function public.fin_send_bills(uuid, uuid[]), public.fin_send_again(uuid, uuid), public.fin_send_answer(uuid, uuid, text, jsonb), public.fin_send_close(uuid, uuid, text), public.fin_send_looked(uuid, uuid, text, text),
  public.fin_send_now(uuid, uuid[]), public.fin_bill_sending(uuid, uuid), public.fin_sends(uuid, uuid), public.fin_link_left_out(uuid, date, date) to authenticated;
grant execute on function public.fin_send_open(text, uuid, uuid), public.fin_send_facts(uuid, text, text, text), public.fin_send_next(uuid, text, uuid[]), public.fin_send_start(uuid, text), public.fin_send_done(uuid, text, jsonb), public.fin_send_photo(uuid, text, text, text, text),
  public.fin_send_removed(uuid, text, jsonb), public.fin_send_close_round(uuid, text, text), public.fin_link_save_sent(uuid, text, jsonb, timestamptz, text), public.fin_link_practice_sent(uuid) to service_role;
