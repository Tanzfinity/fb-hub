-- Taventra Hub · Events invoices 2/5: invoice details, drafts, the sums, numbers and issued invoices.
-- Plan: docs/superpowers/plans/2026-12-25-events-invoices.md. Tests: supabase/tests/events_invoices_test.sql (V2–V9, V17, V20–V22).
--  * public.ev_invoice_settings: who a property's invoices are from, how to pay, and its number series.
--  * public.ev_invoice_drafts: one working copy per booking and kind. A draft has no number.
--  * public.ev_invoices: issued invoices and credit notes. They never change and are never deleted.
--  * private.ev_invoice_build: the one place where an invoice's money and VAT are worked out.
-- Lock order everywhere: the booking first, then the property's invoice details (the number series).
-- Everything here needs events.invoices; amounts, names and bank details stay out of the audit log.

create table public.ev_invoice_settings (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  legal_name text not null check (char_length(legal_name) between 1 and 160),
  address text not null check (char_length(address) between 1 and 400),
  phone text not null check (phone ~ '^[0-9+() ]{5,30}$'),
  email text check (char_length(email) <= 200 and email ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+\.[^[:space:]@<>"]+$'),
  company_number text check (company_number ~ '^[A-Z0-9]{6,10}$'),
  -- null: not VAT registered, and then no VAT is shown at all
  vat_number text check (vat_number ~ '^(GB|XI)?([0-9]{9}|[0-9]{12})$'),
  payment_days integer not null default 14 check (payment_days between 0 and 120),
  payment_note text check (char_length(payment_note) <= 500),
  bank_name text check (char_length(bank_name) <= 120),
  sort_code text check (sort_code ~ '^[0-9]{2}-[0-9]{2}-[0-9]{2}$'),
  account_number text check (account_number ~ '^[0-9]{8}$'),
  prefix text not null check (prefix ~ '^[A-Z0-9]{1,6}$'),
  first_number integer not null default 1 check (first_number between 1 and 900000),
  -- the audit log says that the bank details changed, and when; never what they are
  bank_changed_at timestamptz,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- two properties of one business may be one company: their numbers must never be the same
  constraint ev_invoice_settings_prefix_key unique (organisation_id, prefix),
  check (num_nulls(bank_name, sort_code, account_number) in (0, 3)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index ev_invoice_settings_location_idx on public.ev_invoice_settings (location_id, organisation_id);
create index ev_invoice_settings_updated_by_idx on public.ev_invoice_settings (updated_by);
create trigger ev_invoice_settings_audit after insert or update on public.ev_invoice_settings
  for each row execute function private.audit_row_change('organisation_id', 'bank_name', 'sort_code', 'account_number');

create table public.ev_invoice_drafts (
  event_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('deposit', 'interim', 'final', 'credit')),
  content jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (event_id, kind),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade
);
create index ev_invoice_drafts_event_idx on public.ev_invoice_drafts (event_id, organisation_id);
create index ev_invoice_drafts_org_idx on public.ev_invoice_drafts (organisation_id);
create index ev_invoice_drafts_updated_by_idx on public.ev_invoice_drafts (updated_by);

create table public.ev_invoices (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  -- the property whose series the number is from: it stays when the booking moves
  location_id uuid not null,
  event_id uuid not null,
  kind text not null check (kind in ('deposit', 'interim', 'final', 'credit')),
  seq integer not null check (seq >= 1),
  number text not null,
  content jsonb not null,
  total_pence integer not null check (total_pence between 1 and 100000000),
  issued_on date not null,
  due_on date,
  credits_id uuid,
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz not null default now(),
  unique (location_id, seq),
  unique (organisation_id, number),
  unique (id, organisation_id),
  check ((kind = 'credit') = (credits_id is not null)),
  check ((kind = 'credit') = (due_on is null)),
  -- no cascade from the booking or the property: neither can be deleted while it has invoices
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id),
  foreign key (credits_id, organisation_id) references public.ev_invoices (id, organisation_id)
);
create index ev_invoices_event_idx on public.ev_invoices (event_id, organisation_id);
create index ev_invoices_location_idx on public.ev_invoices (location_id, organisation_id, issued_on);
create index ev_invoices_credits_idx on public.ev_invoices (credits_id, organisation_id);
create index ev_invoices_due_idx on public.ev_invoices (organisation_id, due_on);
create index ev_invoices_issued_by_idx on public.ev_invoices (issued_by);
create trigger ev_invoices_fixed before update on public.ev_invoices
  for each row execute function private.ev_keep_as_written();
create trigger ev_invoices_audit after insert or update or delete on public.ev_invoices
  for each row execute function private.audit_row_change('organisation_id', 'content', 'total_pence');

alter table public.ev_invoice_settings enable row level security;
alter table public.ev_invoice_drafts enable row level security;
alter table public.ev_invoices enable row level security;
revoke all on public.ev_invoice_settings, public.ev_invoice_drafts, public.ev_invoices from anon, authenticated;
grant select on public.ev_invoice_settings, public.ev_invoice_drafts, public.ev_invoices to authenticated;
create policy "Invoice holders can view invoice details"
  on public.ev_invoice_settings for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );
create policy "Invoice holders can view invoices"
  on public.ev_invoices for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );
create policy "Invoice holders can view invoice drafts"
  on public.ev_invoice_drafts for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('events.invoices')), false)
    and event_id in (select e.id from public.ev_events e
                     where (e.organisation_id, e.location_id) in
                           (select k.organisation_id, k.location_id
                            from private.rls_department_kind_or_absent_locations('events') k))
  );

create function public.ev_save_invoice_settings(p_org uuid, p_location uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ev_invoice_settings;
  n public.ev_invoice_settings;
  v_sort text := regexp_replace(coalesce(p_payload ->> 'sort_code', ''), '[ -]', '', 'g');
begin
  perform private.ev_require_invoices(p_org, p_location);
  select * into o from public.ev_invoice_settings s where s.location_id = p_location for update;
  n.legal_name := private.ev_json_text(p_payload -> 'legal_name', 'The legal name', 160);
  n.address := private.ev_json_text(p_payload -> 'address', 'The address', 400, true);
  n.phone := private.ev_json_text(p_payload -> 'phone', 'The phone number', 30);
  n.email := private.ev_json_text(p_payload -> 'email', 'The email address', 200);
  n.company_number := nullif(upper(regexp_replace(coalesce(p_payload ->> 'company_number', ''), '\s', '', 'g')), '');
  n.vat_number := nullif(upper(regexp_replace(coalesce(p_payload ->> 'vat_number', ''), '\s', '', 'g')), '');
  n.payment_days := private.ev_json_int(p_payload -> 'payment_days', 'The number of days to pay', 0, 120);
  n.payment_note := private.ev_json_text(p_payload -> 'payment_note', 'The payment note', 500, true);
  n.bank_name := private.ev_json_text(p_payload -> 'bank_name', 'The account name', 120);
  n.sort_code := case when v_sort ~ '^[0-9]{6}$' then regexp_replace(v_sort, '(..)(..)(..)', '\1-\2-\3') else nullif(v_sort, '') end;
  n.account_number := nullif(regexp_replace(coalesce(p_payload ->> 'account_number', ''), '\s', '', 'g'), '');
  n.prefix := upper(btrim(coalesce(p_payload ->> 'prefix', '')));
  n.first_number := coalesce(private.ev_json_int(p_payload -> 'first_number', 'The first number', 1, 900000), 1);
  if (n.prefix, n.first_number) is distinct from (o.prefix, o.first_number)
     and exists (select 1 from public.ev_invoices i where i.location_id = p_location) then
    raise exception 'Invoices have been issued from this property, so the prefix and first number stay as they are.' using errcode = 'P0001';
  end if;
  insert into public.ev_invoice_settings as s (location_id, organisation_id, legal_name, address, phone, email, company_number,
    vat_number, payment_days, payment_note, bank_name, sort_code, account_number, prefix, first_number, bank_changed_at, updated_by)
  values (p_location, p_org, n.legal_name, n.address, n.phone, n.email, n.company_number, n.vat_number, n.payment_days, n.payment_note,
    n.bank_name, n.sort_code, n.account_number, n.prefix, n.first_number, case when n.account_number is not null then now() end,
    (select auth.uid()))
  on conflict (location_id) do update
    set legal_name = excluded.legal_name, address = excluded.address, phone = excluded.phone, email = excluded.email,
        company_number = excluded.company_number, vat_number = excluded.vat_number, payment_days = excluded.payment_days,
        payment_note = excluded.payment_note, bank_name = excluded.bank_name, sort_code = excluded.sort_code,
        account_number = excluded.account_number, prefix = excluded.prefix, first_number = excluded.first_number,
        bank_changed_at = case when (s.bank_name, s.sort_code, s.account_number)
                                 is distinct from (excluded.bank_name, excluded.sort_code, excluded.account_number)
                               then now() else s.bank_changed_at end,
        updated_by = excluded.updated_by, updated_at = now();
exception
  when unique_violation then
    raise exception 'Another property of this business uses this prefix. Choose a different one, so that no number is used twice.' using errcode = '22023';
  when check_violation or not_null_violation then
    raise exception 'Check the details: legal name, address, phone, prefix (up to 6 letters or numbers), VAT number, and all three bank details or none.' using errcode = '22023';
end;
$$;
revoke all on function public.ev_save_invoice_settings(uuid, uuid, jsonb) from public, anon;
grant execute on function public.ev_save_invoice_settings(uuid, uuid, jsonb) to authenticated;

-- What a draft may hold, and nothing else. Being complete is checked when it is issued, not here.
-- A line's vat_bp: hundredths of a per cent, null for exempt or no VAT, -1 when nobody has chosen a rate yet.
create function private.ev_invoice_clean(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  x jsonb;
  v_lines jsonb := '[]';
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'The invoice is not valid.' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p -> 'lines', '[]')) <> 'array' or jsonb_array_length(coalesce(p -> 'lines', '[]')) > 60 then
    raise exception 'An invoice can have up to 60 lines.' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p -> 'credits'), 'null') <> 'null'
     and coalesce(p ->> 'credits', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose the invoice to credit.' using errcode = '22023';
  end if;
  for x in select v from jsonb_array_elements(coalesce(p -> 'lines', '[]')) with ordinality a(v, ord) order by ord loop
    if jsonb_typeof(x) <> 'object' or private.ev_json_text(x -> 'name', 'The name of a line', 120) is null
       or private.ev_json_int(x -> 'price_pence', 'A price', -100000000, 100000000) is null
       or private.ev_json_int(x -> 'quantity', 'A quantity', 1, 10000) is null then
      raise exception 'Every line needs a name, a price and a quantity.' using errcode = '22023';
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'name', private.ev_json_text(x -> 'name', 'The name of a line', 120),
      'note', private.ev_json_text(x -> 'note', 'The note on a line', 300),
      'quantity', private.ev_json_int(x -> 'quantity', 'A quantity', 1, 10000),
      'price_pence', private.ev_json_int(x -> 'price_pence', 'A price', -100000000, 100000000),
      'vat_bp', private.ev_json_int(x -> 'vat_bp', 'A VAT rate', -1, 10000)));
  end loop;
  return jsonb_build_object(
    'client_name', private.ev_json_text(p -> 'client_name', 'The customer''s name', 120),
    'client_company', private.ev_json_text(p -> 'client_company', 'The company', 120),
    'client_address', private.ev_json_text(p -> 'client_address', 'The customer''s address', 400, true),
    'reference', private.ev_json_text(p -> 'reference', 'The reference', 60),
    'supply_on', private.ev_json_date(p -> 'supply_on', 'The VAT date'),
    'due_on', private.ev_json_date(p -> 'due_on', 'The date to pay by'),
    'notes', private.ev_json_text(p -> 'notes', 'The notes', 2000, true),
    'credits', lower(p ->> 'credits'), 'lines', v_lines);
end;
$$;
revoke all on function private.ev_invoice_clean(jsonb) from public, anon, authenticated;

-- What is left of an invoice at each VAT rate, after its credit notes. All zero: credited in full.
create function private.ev_invoice_left(p_invoice uuid)
returns table (vat_bp integer, gross_pence bigint, vat_pence bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select x.bp, sum(x.sign * x.gross)::bigint, sum(x.sign * x.vat)::bigint
  from (
    select case when i.kind = 'credit' then -1 else 1 end as sign, (r ->> 'vat_bp')::integer as bp,
      (r ->> 'gross_pence')::bigint as gross, (r ->> 'vat_pence')::bigint as vat
    from public.ev_invoices i cross join lateral jsonb_array_elements(i.content -> 'rates') r
    where i.id = p_invoice or i.credits_id = p_invoice
  ) x
  group by x.bp;
$$;
revoke all on function private.ev_invoice_left(uuid) from public, anon, authenticated;

-- An invoice of this kind that stands: not credited in full.
create function private.ev_standing(p_event uuid, p_kind text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from public.ev_invoices i
  where i.event_id = p_event and i.kind = p_kind
    and i.total_pence > coalesce((select sum(c.total_pence) from public.ev_invoices c where c.credits_id = i.id), 0)
  limit 1;
$$;
revoke all on function private.ev_standing(uuid, text) from public, anon, authenticated;

-- The property whose series a document belongs to: a credit note goes with the invoice it credits.
create function private.ev_invoice_location(e public.ev_events, p_kind text, c jsonb)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select i.location_id from public.ev_invoices i
                   where p_kind = 'credit' and i.id = (c ->> 'credits')::uuid and i.event_id = e.id), e.location_id);
$$;
revoke all on function private.ev_invoice_location(public.ev_events, text, jsonb) from public, anon, authenticated;

-- The invoice as the customer will see it, with "missing" (what stops it) and "warnings" (what to look at).
-- Prices include VAT. For each rate: gross = the sum of its lines, VAT = gross x rate / (100% + rate), rounded once.
-- A rate that comes to nothing is left out, and rounding never takes the VAT of a rate below zero or above its gross.
-- Final: less what deposits and interim invoices still charge at that rate, with the VAT they charged.
-- Credit note: it has the VAT, and the VAT number, of the invoice it corrects. Crediting all that is left at a rate also gives back exactly the VAT that is left.
create function private.ev_invoice_build(e public.ev_events, p_kind text, c jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_location uuid := private.ev_invoice_location(e, p_kind, c);
  s public.ev_invoice_settings;
  t public.ev_invoices;
  v_vat boolean;
  v_lines jsonb;
  v_taken jsonb := '[]';
  v_rates jsonb;
  v_lines_total bigint;
  v_total bigint;
  v_vat_total bigint;
  v_low boolean;
  v_unchosen boolean;
  v_missing text[] := '{}';
  v_warnings text[] := '{}';
  v_today date := private.org_today(e.organisation_id);
  v_supply date := coalesce((c ->> 'supply_on')::date, private.org_today(e.organisation_id));
  v_due date;
begin
  select * into s from public.ev_invoice_settings x where x.location_id = v_location;
  v_due := case when p_kind <> 'credit' then coalesce((c ->> 'due_on')::date, v_today + coalesce(s.payment_days, 0)) end;
  if p_kind = 'credit' then
    select * into t from public.ev_invoices i where i.id = (c ->> 'credits')::uuid and i.event_id = e.id and i.kind <> 'credit';
  end if;
  v_vat := case when t.id is not null then t.content -> 'vat' <> 'null' else s.vat_number is not null end;
  v_unchosen := v_vat and exists (select 1 from jsonb_array_elements(c -> 'lines') x where x ->> 'vat_bp' = '-1');
  if p_kind = 'final' then
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind, 'issued_on', i.issued_on,
             'gross_pence', l.gross, 'vat_pence', l.vat, 'rates', l.rates) order by i.seq), '[]')
    into v_taken
    from public.ev_invoices i
    cross join lateral (select sum(x.gross_pence) as gross, sum(x.vat_pence) as vat, jsonb_agg(to_jsonb(x)) as rates
                        from private.ev_invoice_left(i.id) x) l
    where i.event_id = e.id and i.kind in ('deposit', 'interim') and l.gross > 0;
  end if;

  with l as (
    select a.ord, a.v, (a.v ->> 'quantity')::bigint as qty, (a.v ->> 'price_pence')::bigint as price,
      case when v_vat then nullif((a.v ->> 'vat_bp')::integer, -1) end as bp
    from jsonb_array_elements(c -> 'lines') with ordinality a(v, ord)
  ), g as (
    select l.bp, sum(l.price * l.qty) as gross from l group by l.bp
  ), charged as (
    select g.bp, g.gross,
      case when f.vat_pence is not null and f.gross_pence = g.gross then f.vat_pence
           when g.bp is null then 0
           -- a credit note leaves no more VAT on the invoice than money, and takes no more than there is
           when f.gross_pence > g.gross then least(f.vat_pence, greatest(f.vat_pence - (f.gross_pence - g.gross), v.vat))
           else v.vat end as vat
    from g cross join lateral (select round(g.gross * coalesce(g.bp, 0)::numeric / (10000 + coalesce(g.bp, 0)))::bigint as vat) v
    left join private.ev_invoice_left(t.id) f on f.vat_bp is not distinct from g.bp
  ), off as (
    select (r ->> 'vat_bp')::integer as bp, sum((r ->> 'gross_pence')::bigint) as gross, sum((r ->> 'vat_pence')::bigint) as vat
    from jsonb_array_elements(v_taken) k cross join lateral jsonb_array_elements(k -> 'rates') r group by 1
  ), r as (
    select x.bp, x.gross, case when x.gross > 0 then least(greatest(x.vat, 0), x.gross) else x.vat end as vat
    from (select u.bp, sum(u.gross)::bigint as gross, sum(u.vat)::bigint as vat
          from (select bp, gross, vat from charged union all select bp, -gross, -vat from off) u group by u.bp) x
    where x.gross <> 0
  )
  select coalesce((select jsonb_agg(l.v || jsonb_build_object('vat_bp', l.bp, 'total_pence', l.price * l.qty) order by l.ord) from l), '[]'),
    coalesce((select jsonb_agg(jsonb_build_object('vat_bp', r.bp, 'gross_pence', r.gross, 'net_pence', r.gross - r.vat, 'vat_pence', r.vat)
                               order by r.bp desc nulls last) from r), '[]'),
    coalesce((select sum(l.price * l.qty) from l), 0), coalesce((select sum(r.gross) from r), 0), coalesce((select sum(r.vat) from r), 0),
    exists (select 1 from g where g.gross < 0) or exists (select 1 from r where r.gross < 0)
  into v_lines, v_rates, v_lines_total, v_total, v_vat_total, v_low;

  if s.location_id is null then
    v_missing := v_missing || 'settings'::text;
  elsif p_kind <> 'credit' and exists (select 1 from public.ev_sales_settings x where x.location_id = v_location and x.vat_registered <> v_vat) then
    v_missing := v_missing || 'vat'::text;
  end if;
  if coalesce(c ->> 'client_name', c ->> 'client_company') is null or c ->> 'client_address' is null then
    v_missing := v_missing || 'client'::text;
  end if;
  if jsonb_array_length(v_lines) = 0 then
    v_missing := v_missing || 'lines'::text;
  elsif v_unchosen then
    v_missing := v_missing || 'rate'::text;
  elsif p_kind = 'credit' and t.id is not null
        and exists (select 1 from jsonb_array_elements(v_rates) r
                    where (r ->> 'gross_pence')::bigint > coalesce((select f.gross_pence from private.ev_invoice_left(t.id) f
                      where f.vat_bp is not distinct from (r ->> 'vat_bp')::integer), 0)) then
    v_missing := v_missing || 'over'::text;
  elsif p_kind = 'final' and v_taken <> '[]' and v_total = 0 and not v_low then
    v_missing := v_missing || 'covered'::text;
  elsif v_low or v_total < 1 or v_total > 100000000 then
    v_missing := v_missing || (case when p_kind = 'final' and v_taken <> '[]' then 'taken_off' else 'total' end)::text;
  end if;
  if v_supply > v_today then v_missing := v_missing || 'supply'::text; end if;
  if v_due < v_today then v_missing := v_missing || 'due'::text; end if;
  if p_kind = 'credit' then
    if t.id is null then v_missing := v_missing || 'credits'::text; end if;
    if c ->> 'notes' is null then v_missing := v_missing || 'reason'::text; end if;
    if t.kind in ('deposit', 'interim') and private.ev_standing(e.id, 'final') is not null then
      v_missing := v_missing || 'final_first'::text;
    end if;
  elsif private.ev_standing(e.id, 'final') is not null then
    v_missing := v_missing || 'final_stands'::text;
  end if;
  if p_kind = 'final' and exists (select 1 from jsonb_array_elements(v_taken) k join public.ev_invoices i on i.id = (k ->> 'id')::uuid
                                  where i.location_id <> v_location) then
    v_missing := v_missing || 'moved'::text;
  end if;
  if p_kind = 'final' and v_taken = '[]'
     and exists (select 1 from public.ev_event_details d where d.event_id = e.id and d.deposit_paid_on is not null) then
    v_warnings := v_warnings || 'deposit_not_invoiced'::text;
  end if;
  if p_kind = 'deposit' and private.ev_standing(e.id, 'deposit') is not null then
    v_warnings := v_warnings || 'another_deposit'::text;
  end if;
  -- VAT is usually due on the day of the event when the invoice comes more than 14 days after it
  if p_kind <> 'credit' and v_vat and c ->> 'supply_on' is null
     and (e.ends_at at time zone 'Europe/London')::date < v_today - 14 then
    v_warnings := v_warnings || 'late_supply'::text;
  end if;
  if p_kind <> 'credit' and s.location_id is not null and s.account_number is null then
    v_warnings := v_warnings || 'no_bank'::text;
  end if;

  return jsonb_build_object(
    'kind', p_kind,
    'demo', (select o.is_demo from public.organisations o where o.id = e.organisation_id),
    'seller', case when s.location_id is not null then jsonb_build_object('name', s.legal_name, 'address', s.address, 'phone', s.phone,
      'email', s.email, 'company_number', s.company_number, 'vat_number', case when t.id is not null then t.content #>> '{seller,vat_number}' else s.vat_number end) end,
    'client', jsonb_build_object('name', c ->> 'client_name', 'company', c ->> 'client_company', 'address', c ->> 'client_address'),
    'event', jsonb_build_object('title', e.title, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
      'venue', (select l.name from public.locations l where l.id = e.location_id)),
    'reference', c -> 'reference', 'notes', c -> 'notes',
    'issued_on', v_today, 'supply_on', v_supply, 'due_on', v_due,
    'credits', case when t.id is not null then jsonb_build_object('id', t.id, 'number', t.number, 'issued_on', t.issued_on) end,
    'lines', v_lines, 'lines_total_pence', v_lines_total,
    'taken_off', (select coalesce(jsonb_agg((k - 'rates') order by ord), '[]') from jsonb_array_elements(v_taken) with ordinality a(k, ord)),
    'total_pence', v_total, 'rates', v_rates,
    'vat', case when v_vat then jsonb_build_object('net_pence', v_total - v_vat_total, 'vat_pence', v_vat_total) end,
    'payment', case when p_kind <> 'credit' and s.location_id is not null then jsonb_build_object('note', s.payment_note,
      'bank', case when s.account_number is not null then jsonb_build_object('name', s.bank_name, 'sort_code', s.sort_code,
        'account_number', s.account_number) end) end,
    'missing', to_jsonb(v_missing), 'warnings', to_jsonb(v_warnings));
end;
$$;
revoke all on function private.ev_invoice_build(public.ev_events, text, jsonb) from public, anon, authenticated;

-- The booking, locked, after checking that the caller may work with invoices at its property.
create function private.ev_event_for_invoices(p_org uuid, p_event uuid)
returns public.ev_events
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  perform private.ev_require_invoices(p_org, e.location_id);
  select * into e from public.ev_events where id = p_event and organisation_id = p_org for update;
  -- it may have moved to another property between the check and the lock
  perform private.ev_require_invoices(p_org, e.location_id);
  return e;
end;
$$;
revoke all on function private.ev_event_for_invoices(uuid, uuid) from public, anon, authenticated;

create function private.ev_invoice_kind(p_kind text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind is null or p_kind not in ('deposit', 'interim', 'final', 'credit') then
    raise exception 'Choose a deposit, interim or final invoice, or a credit note.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.ev_invoice_kind(text) from public, anon, authenticated;

-- p_seen: when the draft on the page was saved, or null for a new one. A colleague's later work is never overwritten,
-- and a page left open does not bring back a draft that has been issued or discarded.
create function public.ev_save_invoice_draft(p_org uuid, p_event uuid, p_kind text, p_content jsonb, p_seen timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events := private.ev_event_for_invoices(p_org, p_event);
begin
  perform private.ev_invoice_kind(p_kind);
  if exists (select 1 from public.ev_invoice_drafts d where d.event_id = e.id and d.kind = p_kind
             and d.updated_at is distinct from p_seen and d.updated_by is distinct from (select auth.uid())) then
    raise exception 'A colleague changed this since you opened the page. Copy what you need, then open the page again.' using errcode = 'P0001';
  end if;
  if p_seen is not null and not exists (select 1 from public.ev_invoice_drafts d where d.event_id = e.id and d.kind = p_kind) then
    raise exception 'This has been issued or discarded since you opened the page. Look at the booking''s invoices.' using errcode = 'P0001';
  end if;
  insert into public.ev_invoice_drafts as d (event_id, organisation_id, kind, content, updated_by)
  values (e.id, p_org, p_kind, private.ev_invoice_clean(p_content), (select auth.uid()))
  on conflict (event_id, kind) do update
    set content = excluded.content, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke all on function public.ev_save_invoice_draft(uuid, uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.ev_save_invoice_draft(uuid, uuid, text, jsonb, timestamptz) to authenticated;

-- A draft has no number, so throwing it away leaves no gap.
create function public.ev_discard_invoice_draft(p_org uuid, p_event uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events := private.ev_event_for_invoices(p_org, p_event);
begin
  delete from public.ev_invoice_drafts d where d.event_id = e.id and d.kind = p_kind;
end;
$$;
revoke all on function public.ev_discard_invoice_draft(uuid, uuid, text) from public, anon;
grant execute on function public.ev_discard_invoice_draft(uuid, uuid, text) to authenticated;

-- The draft as it would be issued, with the code to issue it by (check), or null when nothing is saved yet.
create function public.ev_preview_invoice(p_org uuid, p_event uuid, p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  c jsonb;
  v jsonb;
begin
  select * into e from public.ev_events where id = p_event and organisation_id = p_org;
  perform private.ev_require_invoices(p_org, e.location_id);
  select d.content into c from public.ev_invoice_drafts d where d.event_id = e.id and d.kind = p_kind;
  if c is null then
    return null;
  end if;
  perform private.ev_require_invoices(p_org, private.ev_invoice_location(e, p_kind, c));
  v := private.ev_invoice_build(e, p_kind, c);
  return v || jsonb_build_object('check', private.ev_document_check(v));
end;
$$;
revoke all on function public.ev_preview_invoice(uuid, uuid, text) from public, anon;
grant execute on function public.ev_preview_invoice(uuid, uuid, text) to authenticated;

-- p_check: the code of what the person read (ev_preview_invoice). The number is taken and used in one transaction,
-- under a lock on the property's series: if anything fails, no number has been used.
create function public.ev_issue_invoice(p_org uuid, p_event uuid, p_kind text, p_check text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events := private.ev_event_for_invoices(p_org, p_event);
  s public.ev_invoice_settings;
  c jsonb;
  v jsonb;
  v_location uuid;
  v_seq integer;
  v_number text;
  v_id uuid;
  v_paid_on date := private.ev_deposit_paid_on(p_event);
begin
  perform private.ev_invoice_kind(p_kind);
  select d.content into c from public.ev_invoice_drafts d where d.event_id = e.id and d.kind = p_kind;
  if c is null then
    raise exception 'There is nothing to issue. It may have been issued already: look at the list.' using errcode = 'P0001';
  end if;
  v_location := private.ev_invoice_location(e, p_kind, c);
  perform private.ev_require_invoices(p_org, v_location);
  select * into s from public.ev_invoice_settings x where x.location_id = v_location for update;
  v := private.ev_invoice_build(e, p_kind, c);
  if v -> 'missing' <> '[]' then
    raise exception 'This is not complete yet. Save it and see what is missing.' using errcode = 'P0001';
  end if;
  if private.ev_document_check(v) is distinct from p_check then
    raise exception 'This was changed since you opened the page. Refresh the page, read it again, then issue it.' using errcode = 'P0001';
  end if;
  select coalesce(max(i.seq) + 1, s.first_number) into v_seq from public.ev_invoices i where i.location_id = v_location;
  v_number := s.prefix || '-' || case when v_seq < 10000 then lpad(v_seq::text, 4, '0') else v_seq::text end;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on,
    credits_id, issued_by)
  values (p_org, v_location, e.id, p_kind, v_seq, v_number, (v - 'missing' - 'warnings') || jsonb_build_object('number', v_number),
    (v ->> 'total_pence')::integer, (v ->> 'issued_on')::date, (v ->> 'due_on')::date, (v #>> '{credits,id}')::uuid, (select auth.uid()))
  returning id into v_id;
  perform private.ev_refresh_deposit_paid(e.id, v_paid_on);
  delete from public.ev_invoice_drafts d where d.event_id = e.id and d.kind = p_kind;
  return jsonb_build_object('id', v_id, 'number', v_number);
end;
$$;
revoke all on function public.ev_issue_invoice(uuid, uuid, text, text) from public, anon;
grant execute on function public.ev_issue_invoice(uuid, uuid, text, text) to authenticated;

-- Runs every night (ev-documents-purge). Issued invoices are never touched.
create or replace function private.ev_documents_purge()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.ev_document_drafts d using public.ev_events e
  where e.id = d.event_id and e.ends_at < now() - interval '12 months';
  delete from public.ev_invoice_drafts d using public.ev_events e
  where e.id = d.event_id and e.ends_at < now() - interval '12 months' and d.updated_at < now() - interval '1 month';
  delete from public.ev_documents d using public.ev_events e
  where e.id = d.event_id and e.ends_at < now() - interval '12 months' and d.accepted_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.ev_documents_purge() from public, anon, authenticated;
