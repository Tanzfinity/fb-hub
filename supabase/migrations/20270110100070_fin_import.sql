-- Taventra Hub · Finance Part 1 (7/7): accounts from a spreadsheet, from any accounting package (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 9.
--
--  * private.fin_imports: the accounts of one property (or of the whole business, location_id null) for one month. The
--    app reads the file; only its rows are saved: code, name and what each account does to the profit. The file is not
--    kept. A new file for a month ends the earlier import and leaves it on record; the same accounts again change nothing.
--  * private.fin_account_map: which line each account belongs to, for each property and for the whole business on its
--    own. It is read when a month is worked out, so an account matched later counts at once, in open months only.
--    No row: not matched. left_out: somebody said that it is not part of this profit (bank, VAT, money owed).
--  * amount_pence is what the account does to the profit: sales up, costs down. assumed: the file did not say whether
--    the account is income or a cost, so it was read as a cost; on an income line it turns round
--    (private.fin_account_effect, like effectOf() in src/modules/finance/import/match.ts).
--  * A month with accounts comes from them alone (4/7): they are never added to Taventra's own records, and the
--    accounts of the whole business are never added to those of its properties (6/7).
--  * Accounts hold pay. Importing, matching and taking away need finance.manage AND pay access, for that property or the
--    whole business. Somebody without pay access gets no file name, no count and no total, and only the
--    accounts matched to lines that are not pay.
--  * Two people at once: private.fin_lock, and p_seen, a stamp of the place's imports, matches and locked months
--    (private.fin_import_seen). Whoever saves from a page that is out of date is refused. The same accounts again are not.
--  * Thousands of rows can be new since the database last counted its tables, and it then expects a handful and compares every
--    row with every match. The functions that join them therefore run without nested loops (enable_nestloop = off).
--  * people: how many people the wages of an import are for, as somebody who may import says. It alone decides whether
--    somebody with finance.wage_totals sees them (6/7). Empty is hidden. It is not carried over to a new file, and it goes
--    when an account that was matched to wages no longer is: what is left could be one person's pay. A locked month
--    keeps the number that it was locked with (fin_months.pay_people).
--  * The audit log gets no names and no amounts.
-- Tests: supabase/tests/fin_import_test.sql.

create table private.fin_imports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the whole business
  month date not null check (extract(day from month) = 1),
  file_name text not null check (char_length(file_name) between 1 and 120),
  own_pence bigint,                       -- the profit the file itself gives, if it gives one
  people integer check (people between 1 and 100000),   -- how many people its wages are for
  imported_by uuid references public.profiles (id) on delete set null,
  imported_at timestamptz not null default now(),
  ended_at timestamptz,                   -- null: these are the accounts that count
  ended_by uuid references public.profiles (id) on delete set null,
  replaced_by uuid references private.fin_imports (id) on delete set null,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create unique index fin_imports_one_counts_idx on private.fin_imports (organisation_id, location_id, month) nulls not distinct where ended_at is null;
create index fin_imports_org_idx on private.fin_imports (organisation_id, month);
create index fin_imports_location_idx on private.fin_imports (location_id, organisation_id);
create index fin_imports_imported_by_idx on private.fin_imports (imported_by);
create index fin_imports_ended_by_idx on private.fin_imports (ended_by);
create index fin_imports_replaced_by_idx on private.fin_imports (replaced_by);

create table private.fin_import_rows (
  import_id uuid not null references private.fin_imports (id) on delete cascade,
  account_key text not null check (char_length(account_key) between 1 and 450),
  code text not null default '' check (char_length(code) <= 40),
  name text not null check (char_length(name) between 1 and 200),
  amount_pence bigint not null check (amount_pence between -100000000000 and 100000000000),
  assumed boolean not null default false,
  primary key (import_id, account_key)
);

create table private.fin_account_map (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the whole business
  account_key text not null check (char_length(account_key) between 1 and 450),
  line text references private.fin_lines (key),
  area text check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  left_out boolean not null default false,
  matched_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint fin_account_map_once unique nulls not distinct (organisation_id, location_id, account_key),
  constraint fin_account_map_line_check check ((line is null) = left_out and (area is null) = left_out),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_account_map_location_idx on private.fin_account_map (location_id, organisation_id);
create index fin_account_map_line_idx on private.fin_account_map (line);
create index fin_account_map_matched_by_idx on private.fin_account_map (matched_by);

alter table private.fin_imports enable row level security;
alter table private.fin_import_rows enable row level security;
alter table private.fin_account_map enable row level security;
revoke all on private.fin_imports, private.fin_import_rows, private.fin_account_map from public, anon, authenticated;

create function private.fin_account_effect(p_pence bigint, p_assumed boolean, p_line text, p_left_out boolean)
returns bigint
language sql immutable set search_path = '' as $$
  select case when coalesce(p_left_out, false) then 0
              when p_assumed and (p_line like 'sales\_%' or p_line = 'interest_received') then -p_pence else p_pence end;
$$;

create function private.fin_is_pay_line(p_line text)
returns boolean
language sql immutable set search_path = '' as $$ select p_line in ('wages', 'employer_costs', 'agency'); $$;

create or replace function private.fin_has_accounts(p_org uuid, p_location uuid, p_month date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_imports i where i.organisation_id = p_org and i.location_id is not distinct from p_location
                 and i.month = date_trunc('month', p_month)::date and i.ended_at is null);
$$;

create or replace function private.fin_account_people(p_org uuid, p_location uuid, p_month date)
returns integer
language sql stable security definer set search_path = '' as $$
  select i.people from private.fin_imports i where i.organisation_id = p_org and i.location_id is not distinct from p_location
    and i.month = date_trunc('month', p_month)::date and i.ended_at is null;
$$;

-- Whether an account of this import is matched to wages or employer costs now. Agency staff are not counted as people here.
create function private.fin_import_has_wages(p_import uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
                 join private.fin_account_map m on m.organisation_id = i.organisation_id and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
                 where i.id = p_import and m.line in ('wages', 'employer_costs'));
$$;

create function private.fin_check_people(p_people integer)
returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_people not between 1 and 100000 then
    raise exception 'Type a whole number of people, 1 or more, or leave it empty.' using errcode = '22023';
  end if;
end;
$$;

-- The accounts that count in a month, added up by line. Each line in its own way up: sales and costs are both positive.
create or replace function private.fin_account_rows(p_org uuid, p_location uuid, p_month date)
returns setof private.fin_row
language sql stable security definer set search_path = '' set enable_nestloop = 'off' as $$
  select i.location_id, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched'),
         sum(case when m.line like 'sales\_%' or m.line = 'interest_received' then 1 else -1 end
             * private.fin_account_effect(r.amount_pence, r.assumed, m.line, false))::bigint, 'ok', 'accounts'
  from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
  left join private.fin_account_map m on m.organisation_id = i.organisation_id and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
  where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = date_trunc('month', p_month)::date and i.ended_at is null
    and not coalesce(m.left_out, false)
  group by i.location_id, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched');
$$;

create function private.fin_import_seen(p_org uuid, p_location uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select md5(concat_ws('/',
    (select string_agg(concat_ws('=', i.id, i.people), ',' order by i.id) from private.fin_imports i
     where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.ended_at is null),
    (select string_agg(concat_ws('=', m.account_key, m.line, m.area), ',' order by m.account_key) from private.fin_account_map m
     where m.organisation_id = p_org and m.location_id is not distinct from p_location),
    (select string_agg(l.month::text, ',' order by l.month) from private.fin_latest_months(p_org) l
     where l.location_id is not distinct from p_location and l.status = 'locked'),
    'accounts'));
$$;

-- Accounts are pay: see the header.
create function private.fin_require_accounts(p_org uuid, p_location uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.manage', p_location);
  if not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Accounts can hold wages, so only someone who can see pay can import or match them.' using errcode = '42501';
  end if;
end;
$$;

-- p: [{"key", "line", "area"}]: line null takes the match away, 'left_out' leaves the account out of the profit.
-- Returns the matches that are not already saved.
create function private.fin_read_matches(p_org uuid, p_location uuid, p jsonb)
returns table (account_key text, line text, area text, left_out boolean)
language plpgsql stable security definer set search_path = '' set enable_nestloop = 'off' as $$
#variable_conflict use_column
declare
  v_bad text;
  v_key text;
  v_whole boolean := coalesce(private.fin_whole_business(p_org), false);
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 5000 then
    raise exception 'The matches could not be read. Check the file again.' using errcode = '22023';
  end if;
  select case when x.key is null or char_length(x.key) not between 1 and 450 or x.n > 1 then 'The matches could not be read. Check the file again.'
              when x.line is null or x.line = 'left_out' then null
              when l.key is null then 'Choose a line of the profit and loss for each account.'
              when l.key = 'tax' and p_location is not null then 'Company tax belongs to the company, not to one property. Leave it out here, or upload the accounts of the whole business.'
              when l.by_area and l.section <> 'sales' and coalesce(x.area, '') not in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')
                then 'Choose the part of the business for each account that needs one.'
              when l.section = 'below' and not v_whole then 'Only someone who covers the whole business can match an account to depreciation, amortisation, interest or tax.' end,
         left(x.key, 120) into v_bad, v_key
  from (select e ->> 'key' as key, e ->> 'line' as line, e ->> 'area' as area, count(*) over (partition by e ->> 'key') as n from jsonb_array_elements(p) e) x
  left join private.fin_lines l on l.key = x.line and l.section not in ('unmatched', 'memo')
  order by 1 nulls last limit 1;
  if v_bad is not null then
    if v_key is not null then v_bad := v_bad || ' The account is ' || v_key || '.'; end if;
    raise exception '%', v_bad using errcode = '22023';
  end if;
  return query
  select x.key, x.line, x.area, x.left_out
  from (select e ->> 'key' as key, nullif(e ->> 'line', 'left_out') as line, coalesce(e ->> 'line' = 'left_out', false) as left_out,
               case when l.section = 'sales' then substr(l.key, 7) when l.by_area then e ->> 'area' when l.key is not null then 'shared' end as area
        from jsonb_array_elements(p) e left join private.fin_lines l on l.key = e ->> 'line') x
  left join private.fin_account_map m on m.organisation_id = p_org and m.location_id is not distinct from p_location and m.account_key = x.key
  where case when x.line is null and not x.left_out then m.id is not null
             else m.id is null or (m.line, m.area, m.left_out) is distinct from (x.line, x.area, x.left_out) end;
end;
$$;

-- Saves the matches that are new, and marks every month to be worked out again. Returns how many there were.
create function private.fin_save_matches(p_org uuid, p_location uuid, p jsonb)
returns integer
language plpgsql security definer set search_path = '' set enable_nestloop = 'off' as $$
declare n integer; v_import uuid;
begin
  -- an account that is taken away from the wages takes the number of people with it
  for v_import in
    with away as materialized (
      select r.account_key from private.fin_read_matches(p_org, p_location, p) r
      join private.fin_account_map m on m.organisation_id = p_org and m.location_id is not distinct from p_location and m.account_key = r.account_key
      where m.line in ('wages', 'employer_costs') and coalesce(r.line, '') not in ('wages', 'employer_costs'))
    update private.fin_imports i set people = null
    where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.ended_at is null and i.people is not null
      and exists (select 1 from private.fin_import_rows r join away on away.account_key = r.account_key where r.import_id = i.id)
    returning i.id
  loop
    perform private.fin_audit(p_org, 'update', 'fin_imports', v_import, array['people']);
  end loop;
  with x as materialized (
    select r.* from private.fin_read_matches(p_org, p_location, p) r
  ), gone as (
    delete from private.fin_account_map m using x
    where m.organisation_id = p_org and m.location_id is not distinct from p_location and m.account_key = x.account_key and x.line is null and not x.left_out
  ), saved as (
    insert into private.fin_account_map (organisation_id, location_id, account_key, line, area, left_out, matched_by)
    select p_org, p_location, x.account_key, x.line, x.area, x.left_out, (select auth.uid()) from x where x.line is not null or x.left_out
    on conflict (organisation_id, location_id, account_key) do update
      set line = excluded.line, area = excluded.area, left_out = excluded.left_out, matched_by = excluded.matched_by, updated_at = now()
  )
  select count(*) into n from x;
  if n > 0 then
    -- a cost the business pays for a property changes that property's month too
    perform private.fin_mark_stale(p_org, true, null, null, null);
    perform private.fin_audit(p_org, 'update', 'fin_account_map', p_location, array['line']);
  end if;
  return n;
end;
$$;

-- p: [{"key", "code", "name", "assumed", "amounts": {"2026-12-01": pence}}], what each account does to the profit.
create function private.fin_read_accounts(p jsonb)
returns table (month date, account_key text, code text, name text, amount_pence bigint, assumed boolean)
language sql stable set search_path = '' as $$
  select a.key::date, e ->> 'key', coalesce(e ->> 'code', ''), e ->> 'name', a.value::bigint, coalesce((e ->> 'assumed')::boolean, false)
  from jsonb_array_elements(p) e cross join lateral jsonb_each_text(e -> 'amounts') a;
$$;

-- p_check true: nothing is saved. Answers what each month would be ("new", "replaces", "same", "locked", "closed"), the
-- matches the accounts already have, and "seen", which saving needs. The app shows that before anything is confirmed.
-- p_own: the profit the file gives for each month, {"2026-12-01": pence}.
-- p_people: how many people the wages are for; for several months, the smallest number. Null leaves what is saved for the same accounts.
create function public.fin_import(p_org uuid, p_location uuid, p_file_name text, p_accounts jsonb, p_matches jsonb default '[]',
                                  p_seen text default null, p_check boolean default false, p_own jsonb default '{}', p_people integer default null)
returns jsonb
language plpgsql security definer set search_path = '' set enable_nestloop = 'off' as $$
declare
  v_months jsonb;
  v_changed integer;
  v_id uuid;
  v_new uuid;
  v_ids uuid[] := '{}';
  v_today date;
  n integer := 0;
  x record;
begin
  perform private.fin_require_accounts(p_org, p_location);
  perform private.fin_check_people(p_people);
  if p_accounts is null or jsonb_typeof(p_accounts) <> 'array' or jsonb_array_length(p_accounts) > 5000 or jsonb_typeof(coalesce(p_own, '{}')) <> 'object' then
    raise exception 'The accounts could not be read, or there are more than 5,000 of them.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  v_today := private.org_today(p_org);
  if (select coalesce(bool_or(extract(day from a.month) <> 1 or a.month < date '2000-01-01' or a.month > v_today
                or a.account_key is null or a.name is null or a.amount_pence not between -100000000000 and 100000000000
                or char_length(a.account_key) not between 1 and 450 or char_length(a.name) not between 1 and 200 or char_length(a.code) > 40), false)
             or count(*) <> count(distinct (a.month, a.account_key)) or count(distinct a.month) > 24
      from private.fin_read_accounts(p_accounts) a) then
    raise exception 'The accounts could not be read. Check the months and amounts in the file.' using errcode = '22023';
  end if;
  select count(*) into v_changed from private.fin_read_matches(p_org, p_location, p_matches);

  with a as materialized (
    select * from private.fin_read_accounts(p_accounts)
  )
  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'imported_at', i.imported_at, 'state',
      case when exists (select 1 from public.locations l where l.id = p_location and l.archived_at is not null and m.month > l.archived_at::date) then 'closed'
           when private.fin_month_locked(p_org, p_location, m.month, m.month) then 'locked'
           when i.id is null then 'new'
           when (select count(*) from private.fin_import_rows r where r.import_id = i.id) = (select count(*) from a where a.month = m.month)
                and not exists (select 1 from a left join private.fin_import_rows r on r.import_id = i.id and r.account_key = a.account_key
                                where a.month = m.month and (r.amount_pence, r.assumed) is distinct from (a.amount_pence, a.assumed)) then 'same'
           else 'replaces' end) order by m.month), '[]') into v_months
  from (select distinct a.month from a) m
  left join private.fin_imports i on i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = m.month and i.ended_at is null;

  if p_check then
    return jsonb_build_object('months', v_months, 'seen', private.fin_import_seen(p_org, p_location), 'matches',
      (select coalesce(jsonb_agg(jsonb_build_object('key', m.account_key, 'line', case when m.left_out then 'left_out' else m.line end, 'area', coalesce(m.area, 'shared'))), '[]')
       from private.fin_account_map m where m.organisation_id = p_org and m.location_id is not distinct from p_location
         and m.account_key in (select e ->> 'key' from jsonb_array_elements(p_accounts) e)));
  end if;
  if v_months = '[]' then raise exception 'The file has no accounts to import.' using errcode = '22023'; end if;

  -- the same accounts and matches again: there is nothing to do, whatever has happened since
  if v_changed = 0 and not exists (select 1 from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same')
     and (p_people is null or not exists (select 1 from jsonb_array_elements(v_months) m
            where private.fin_account_people(p_org, p_location, (m ->> 'month')::date) is distinct from p_people)) then
    return jsonb_build_object('imported', 0, 'unchanged', jsonb_array_length(v_months), 'matched', 0);
  end if;
  for x in select (m ->> 'month')::date as month from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same' order by 1 loop
    perform private.fin_check_closed(p_org, p_location, x.month);
    perform private.fin_check_open(p_org, p_location, x.month, x.month);
  end loop;
  if p_seen is distinct from private.fin_import_seen(p_org, p_location) then
    raise exception 'Someone changed these accounts, their matches or a locked month after you checked the file. Check it again.' using errcode = '22023';
  end if;

  v_changed := private.fin_save_matches(p_org, p_location, p_matches);
  for x in select (m ->> 'month')::date as month from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same' order by 1 loop
    update private.fin_imports i set ended_at = now(), ended_by = (select auth.uid())
    where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = x.month and i.ended_at is null
    returning i.id into v_id;
    insert into private.fin_imports (organisation_id, location_id, month, file_name, own_pence, imported_by)
    values (p_org, p_location, x.month, left(coalesce(nullif(btrim(p_file_name), ''), 'accounts'), 120), (p_own ->> x.month::text)::bigint, (select auth.uid()))
    returning id into v_new;
    update private.fin_imports i set replaced_by = v_new where i.id = v_id;
    v_ids := v_ids || v_new;
    perform private.fin_mark_stale(p_org, true, null, x.month, x.month);
    perform private.fin_audit(p_org, case when v_id is null then 'insert' else 'update' end, 'fin_imports', v_new, array['accounts']);
    v_id := null;
    n := n + 1;
  end loop;
  -- all months at once: the accounts are read one time, not once for each month
  insert into private.fin_import_rows (import_id, account_key, code, name, amount_pence, assumed)
  select i.id, a.account_key, a.code, a.name, a.amount_pence, a.assumed
  from private.fin_read_accounts(p_accounts) a join private.fin_imports i on i.id = any (v_ids) and i.month = a.month;
  if p_people is not null then
    for x in update private.fin_imports i set people = p_people
             where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.ended_at is null and i.people is distinct from p_people
               and i.month in (select (m ->> 'month')::date from jsonb_array_elements(v_months) m) and private.fin_import_has_wages(i.id)
             returning i.id, i.month loop
      perform private.fin_mark_stale(p_org, true, null, x.month, x.month);
      perform private.fin_audit(p_org, 'update', 'fin_imports', x.id, array['people']);
    end loop;
  end if;
  return jsonb_build_object('imported', n, 'unchanged', jsonb_array_length(v_months) - n, 'matched', v_changed);
exception
  -- a shape or a number that is not one
  when invalid_parameter_value then
    if sqlerrm ~ '^cannot ' then raise exception 'The accounts could not be read. Check the file again.' using errcode = '22023'; end if;
    raise;
  when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception 'The accounts could not be read. Check the file again.' using errcode = '22023';
end;
$$;

-- p_seen: from public.fin_import(..., p_check => true).
create function public.fin_match_accounts(p_org uuid, p_location uuid, p_matches jsonb, p_seen text)
returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.manage', p_location);
  perform private.fin_require_accounts(p_org, p_location);
  perform private.fin_lock(p_org);
  if not exists (select 1 from private.fin_read_matches(p_org, p_location, p_matches)) then return 0; end if;
  if p_seen is distinct from private.fin_import_seen(p_org, p_location) then
    raise exception 'Someone changed these accounts, their matches or a locked month after you opened the page. Look at what is saved now, then save again.' using errcode = '22023';
  end if;
  return private.fin_save_matches(p_org, p_location, p_matches);
end;
$$;

-- How many people the wages of an import are for, without a new upload. p_people null: nobody knows. p_seen: as above.
create function public.fin_set_import_people(p_org uuid, p_import uuid, p_people integer, p_seen text)
returns void
language plpgsql security definer set search_path = '' as $$
declare i private.fin_imports;
begin
  select * into i from private.fin_imports x where x.id = p_import and x.organisation_id = p_org;
  if i.id is null then raise exception 'Those accounts were not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.manage', i.location_id);
  perform private.fin_require_accounts(p_org, i.location_id);
  perform private.fin_check_people(p_people);
  perform private.fin_lock(p_org);
  perform private.fin_check_open(p_org, i.location_id, i.month, i.month);
  if i.ended_at is not null or p_seen is distinct from private.fin_import_seen(p_org, i.location_id) then
    raise exception 'Someone changed these accounts, their matches or a locked month after you opened the page. Look at what is saved now, then save again.' using errcode = '22023';
  end if;
  if not private.fin_import_has_wages(i.id) then
    raise exception 'None of these accounts is matched to wages or employer costs, so there is no number to give.' using errcode = '22023';
  end if;
  update private.fin_imports x set people = p_people where x.id = i.id and x.people is distinct from p_people;
  if found then
    perform private.fin_mark_stale(p_org, true, null, i.month, i.month);
    perform private.fin_audit(p_org, 'update', 'fin_imports', i.id, array['people']);
  end if;
end;
$$;

-- The month goes back to Taventra's own records. The accounts stay on record.
create function public.fin_remove_import(p_org uuid, p_import uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare i private.fin_imports;
begin
  select * into i from private.fin_imports x where x.id = p_import and x.organisation_id = p_org;
  if i.id is null then raise exception 'Those accounts were not found.' using errcode = '22023'; end if;
  perform private.fin_require_accounts(p_org, i.location_id);
  perform private.fin_lock(p_org);
  perform private.fin_check_open(p_org, i.location_id, i.month, i.month);
  update private.fin_imports x set ended_at = now(), ended_by = (select auth.uid()) where x.id = i.id and x.ended_at is null;
  if not found then raise exception 'Those accounts do not count any more. Open the page again.' using errcode = '22023'; end if;
  perform private.fin_mark_stale(p_org, true, null, i.month, i.month);
  perform private.fin_audit(p_org, 'delete', 'fin_imports', i.id, array['accounts']);
end;
$$;

-- What was imported for one property, or for the whole business (p_location null), newest month first.
-- status: 'counts', 'replaced' or 'removed'. Without pay access: hidden, without the file's name, counts or totals.
create function public.fin_imports(p_org uuid, p_location uuid)
returns table (id uuid, month date, status text, month_locked boolean, file_name text, imported_by text, imported_at timestamptz, ended_at timestamptz,
               accounts integer, not_matched integer, total_pence bigint, own_pence bigint, hidden boolean, people integer)
language plpgsql stable security definer set search_path = '' set enable_nestloop = 'off' as $$
#variable_conflict use_column
declare v_pay boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  with t as (
    select r.import_id, count(*)::integer as n, (count(*) filter (where m.id is null))::integer as open,
           coalesce(sum(private.fin_account_effect(r.amount_pence, r.assumed, m.line, m.left_out)), 0)::bigint as total
    from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
    left join private.fin_account_map m on m.organisation_id = p_org and m.location_id is not distinct from p_location and m.account_key = r.account_key
    where v_pay and i.organisation_id = p_org and i.location_id is not distinct from p_location
    group by r.import_id
  )
  select i.id, i.month, case when i.ended_at is null then 'counts' when i.replaced_by is null then 'removed' else 'replaced' end,
         private.fin_month_locked(p_org, p_location, i.month, i.month),
         case when v_pay then i.file_name end, p.full_name, i.imported_at, i.ended_at,
         case when v_pay then coalesce(t.n, 0) end, case when v_pay then coalesce(t.open, 0) end, case when v_pay then coalesce(t.total, 0) end, case when v_pay then i.own_pence end, not v_pay, case when v_pay then i.people end
  from private.fin_imports i
  left join public.profiles p on p.id = i.imported_by
  left join t on t.import_id = i.id
  where i.organisation_id = p_org and i.location_id is not distinct from p_location
  order by i.month desc, i.imported_at desc, i.id;
end;
$$;

-- The accounts of one import, with the line each belongs to now. Without pay access: only those matched to a line that is
-- not pay. The rest could be wages; public.fin_imports() says that something is hidden.
create function public.fin_import_accounts(p_org uuid, p_import uuid)
returns table (account_key text, code text, name text, amount_pence bigint, line text, area text)
language plpgsql stable security definer set search_path = '' set enable_nestloop = 'off' as $$
#variable_conflict use_column
declare i private.fin_imports; v_pay boolean;
begin
  select * into i from private.fin_imports x where x.id = p_import and x.organisation_id = p_org;
  if i.id is null then raise exception 'Those accounts were not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', i.location_id);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  select r.account_key, r.code, r.name, case when coalesce(m.left_out, false) then r.amount_pence else private.fin_account_effect(r.amount_pence, r.assumed, m.line, false) end,
         case when m.left_out then 'left_out' else m.line end, m.area
  from private.fin_import_rows r
  left join private.fin_account_map m on m.organisation_id = p_org and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
  left join private.fin_lines l on l.key = m.line
  where r.import_id = i.id and (v_pay or (m.line is not null and not private.fin_is_pay_line(m.line)))
  order by l.sort nulls first, r.name, r.account_key;
end;
$$;

-- Where a month comes from the accounts: the properties of this person, and null for the business itself. What is typed
-- for such a month is kept and does not count, and the pages for sales and bills say so.
create function public.fin_accounts_places(p_org uuid, p_month date)
returns table (location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_mine uuid[]; v_whole boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  v_mine := array(select private.fin_locations(p_org));
  v_whole := coalesce(private.fin_whole_business(p_org), false);
  return query
  select i.location_id from private.fin_imports i
  where i.organisation_id = p_org and i.month = p_month and i.ended_at is null and (i.location_id = any (v_mine) or (i.location_id is null and v_whole))
  order by 1;
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.proname in ('fin_account_effect', 'fin_is_pay_line', 'fin_account_people', 'fin_import_has_wages', 'fin_check_people', 'fin_set_import_people', 'fin_has_accounts', 'fin_account_rows',
             'fin_import_seen', 'fin_require_accounts', 'fin_read_matches', 'fin_save_matches', 'fin_read_accounts', 'fin_import', 'fin_match_accounts',
             'fin_remove_import', 'fin_imports', 'fin_import_accounts', 'fin_accounts_places') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$g$;
grant execute on function public.fin_import(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, integer), public.fin_match_accounts(uuid, uuid, jsonb, text), public.fin_set_import_people(uuid, uuid, integer, text),
  public.fin_remove_import(uuid, uuid), public.fin_imports(uuid, uuid), public.fin_import_accounts(uuid, uuid),
  public.fin_accounts_places(uuid, date) to authenticated;
