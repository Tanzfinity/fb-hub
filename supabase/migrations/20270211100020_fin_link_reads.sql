-- Taventra Hub · Finance Part 5 (2/5): a company's accounts are read each night, and a person uses them.
-- Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, task 4; faults of the first build: 2027-01-01-finance-part-5-rebuild-notes.md.
--
--  * private.fin_link_reads: what the accounting software says about one month of one company. One line for a month: the same figures again change only
--    "read at". Nothing in it counts. It goes when the company is disconnected or its split is changed.
--  * Used figures are accounts like those of a spreadsheet: private.fin_imports and its rows, source "link". The body of public.fin_import() is now
--    private.fin_import_run(), for both, so matches, versions, closed months, pay and the people behind a wage total keep one set of rules.
--  * Where the figures go is chosen for each link: split between properties (private.fin_link_splits), all to one property (fin_links.all_at), or the
--    whole business. What a split gives to no property stays with the business as a part: fin_imports.part. Unlike the accounts of the whole business it is
--    added to the properties, so every place together is the net profit of the accounting software. Source of such a row: accounts_part.
--    Costs that another company typed for the business stay beside it (accounts_part_and_costs); one that no company is said to pay counts and is asked about.
--  * In a business with several companies no accounts are "the whole business" while another company has accounts or costs of its own, and all accounts are at
--    one property only while the company has no other: otherwise the month is blocked, with the reason (private.fin_link_blocked).
--  * A read whose parts do not add up is not kept; the difference is. A month without accounts is empty and never £0.
--  * A closed month is read and compared, never changed. By themselves figures are used only when the business chose that, after a person has used some,
--    for months that have ended, and never over a spreadsheet or a closed month, after a person took accounts away, or when a
--    place that had accounts would have none.
--  * Accounts can hold wages: months, rows, totals, counts and differences are only for people who can see pay. Others see when it was last read.
--  * The night, as for the hotel systems: private.fin_link_night() leaves a job with an id of its own on each company that is due and sends the Edge Function
--    fin-accounts only that id. fin_link_claim (service role) takes it once and within 5 minutes. Nothing secret is sent. Nothing is scheduled here (ACTIVATION §9).

alter table private.fin_links
  add column split_id text check (char_length(split_id) between 1 and 200),
  add column split_name text check (char_length(split_name) between 1 and 200),
  add column all_at uuid,                    -- the one property that all of it belongs to
  add column all_at_name text check (char_length(all_at_name) between 1 and 200),      -- and its name: with no property beside it, that is no longer there
  add column used_at timestamptz,            -- a person has used figures since the split was chosen
  add column asked_at timestamptz,           -- "Read now"
  add column asks_on date,                   -- how often that was pressed on this day in London
  add column asks integer not null default 0 check (asks >= 0),
  add column round_at timestamptz,           -- a reading of all months that has not got to its end: the next one goes on with what is left
  add column read_at timestamptz,            -- the last reading that got to its end
  add column read_on date,                   -- and its day in London
  add column tried_on date,
  add column tries integer not null default 0 check (tries >= 0),
  add column job_id uuid,                    -- the night's job that waits to be taken, once
  add column job_at timestamptz,
  add column read_worker text,
  add column reading_until timestamptz,
  add column read_problem text check (read_problem in ('busy', 'failed', 'not_set_up', 'split_gone', 'currency', 'sign_in_again', 'stopped')),
  add constraint fin_links_all_at_fkey foreign key (all_at, organisation_id) references public.locations (id, organisation_id) on delete set null (all_at),
  add constraint fin_links_split_or_one check (split_id is null or all_at_name is null),
  add constraint fin_links_all_at_named check (all_at is null or all_at_name is not null),
  add constraint fin_links_job_dated check (job_id is null or job_at is not null),
  add constraint fin_links_split_named check ((split_id is null) = (split_name is null));
create index fin_links_all_at_idx on private.fin_links (all_at, organisation_id);

create table private.fin_link_splits (
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  option_id text not null check (char_length(option_id) between 1 and 200),
  option_name text not null check (char_length(option_name) between 1 and 200),
  location_id uuid,                                     -- none: that property is no longer there, and the split has to be chosen again
  primary key (link_id, option_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id)
);
comment on table private.fin_link_splits is 'Which property each option of the split in the accounting software belongs to. An option that is not here stays with the business.';
create index fin_link_splits_org_idx on private.fin_link_splits (organisation_id);
create index fin_link_splits_location_idx on private.fin_link_splits (location_id, organisation_id);

create table private.fin_link_reads (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  rows jsonb check (jsonb_typeof(rows) = 'array'),      -- place, key, name, section, pence (what it does to the profit). None: never read whole
  stamp text,                                           -- of places, keys and amounts: a new name is no new figure
  own_pence bigint,                                     -- the net profit as the accounting software counts it
  read_at timestamptz,
  changed_at timestamptz,
  tried_at timestamptz,                                 -- the last answer, whole or not
  problem text check (problem in ('does_not_add_up', 'unreadable')),      -- of the last try; the figures before it stay
  difference_pence bigint,
  constraint fin_link_reads_once unique (link_id, month),
  constraint fin_link_reads_whole check ((rows is null) = (own_pence is null) and (rows is null) = (stamp is null)),
  constraint fin_link_reads_difference check ((problem is not distinct from 'does_not_add_up') = (difference_pence is not null))
);
comment on table private.fin_link_reads is 'What the accounting software says about a month of a company. It counts only after fin_use_read(). Accounts can hold wages.';
create index fin_link_reads_org_idx on private.fin_link_reads (organisation_id);

alter table private.fin_link_splits enable row level security;
alter table private.fin_link_reads enable row level security;
revoke all on private.fin_link_splits, private.fin_link_reads from public, anon, authenticated, service_role;
create trigger aa_shared_demo before insert or update or delete on private.fin_link_splits for each row execute function private.shared_demo_read_only();
create trigger aa_shared_demo before insert or update or delete on private.fin_link_reads for each row execute function private.shared_demo_read_only();

-- A company that is disconnected: what was read and not used goes. Used figures are accounts and stay.
create function private.tg_fin_link_reads_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.fin_link_reads r where r.link_id = new.id;
  return null;
end;
$$;
create trigger fin_links_reads_gone after update of status on private.fin_links for each row when (new.status = 'disconnected' and old.status <> 'disconnected') execute function private.tg_fin_link_reads_gone();

-- Accounts that came from a link -------------------------------------------------------------------------------------------------------------------

alter table private.fin_imports
  add column source text not null default 'file' check (source in ('file', 'link')),
  add column link_id uuid references private.fin_links (id) on delete set null,
  add column part boolean not null default false,      -- of the business: only what is not split between its properties, so it is added to them
  add constraint fin_imports_link_or_file check (source = 'link' or (link_id is null and not part)),
  add constraint fin_imports_part_of_business check (not part or location_id is null);
create index fin_imports_link_idx on private.fin_imports (link_id);
-- One for a place and month. Parts of the business: one for each link; two links of one company never count together (private.fin_import_current).
drop index private.fin_imports_one_counts_idx;
create unique index fin_imports_one_counts_idx on private.fin_imports (organisation_id, location_id, month) nulls not distinct where ended_at is null and not part;
create unique index fin_imports_one_part_idx on private.fin_imports (organisation_id, month, link_id) where ended_at is null and part and link_id is not null;

-- What counts at a place and would end if these accounts came in. Only the part of another company stays beside a part.
create function private.fin_import_current(p_org uuid, p_location uuid, p_link uuid, p_part boolean)
returns setof private.fin_imports
language sql stable security definer set search_path = '' as $$
  select i.* from private.fin_imports i
  where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.ended_at is null
    and (not p_part or not i.part or exists (select 1 from private.fin_links k join private.fin_links l on l.company_id = k.company_id where k.id = i.link_id and l.id = p_link));
$$;

-- Whether the accounts of this place are one part of a split: then no other place holds the same money.
create function private.fin_accounts_are_part(p_org uuid, p_location uuid, p_month date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_imports i where i.organisation_id = p_org and i.location_id is null and i.month = p_month and i.ended_at is null and i.part)
    and (p_location is null or exists (select 1 from private.fin_imports i where i.organisation_id = p_org and i.location_id = p_location and i.month = p_month and i.ended_at is null and i.source = 'link'));
$$;

-- The companies whose accounts of a month are divided. What they typed for the business is in their accounts; what another company typed is not.
create function private.fin_part_companies(p_org uuid, p_month date)
returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct z.company) filter (where z.company is not null), '{}')
  from (select coalesce(l.company_id, private.fin_company_of(p_org, null)) as company from private.fin_imports i left join private.fin_links l on l.id = i.link_id
        where i.organisation_id = p_org and i.location_id is null and i.month = p_month and i.ended_at is null and i.part) z;
$$;

-- What is not split in the accounts of one company, as rows of the business.
create function private.fin_part_rows(p_org uuid, p_company uuid, p_from date, p_to date)
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$
  select null::uuid, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched'),
         sum(case when m.line like 'sales\_%' or m.line in ('interest_received', 'asset_sales') then 1 else -1 end * private.fin_account_effect(r.amount_pence, r.assumed, m.line, false))::bigint, 'ok', 'accounts_part'
  from private.fin_imports i join private.fin_links l on l.id = i.link_id and l.company_id = p_company join private.fin_import_rows r on r.import_id = i.id
  left join private.fin_account_map m on m.organisation_id = p_org and m.location_id is null and m.account_key = r.account_key
  where i.organisation_id = p_org and i.location_id is null and i.part and i.ended_at is null and i.month between date_trunc('month', p_from)::date and p_to and not coalesce(m.left_out, false)
  group by i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched');
$$;

-- Was the body of public.fin_import(). p_link: the accounts come from this link. p_part: see fin_imports.part. p_month: this month too when it has no accounts.
-- Who may do it is asked by the functions that call it.
create function private.fin_import_run(p_org uuid, p_location uuid, p_file_name text, p_accounts jsonb, p_matches jsonb, p_seen text, p_check boolean, p_own jsonb, p_people integer,
  p_link uuid default null, p_part boolean default false, p_month date default null)
returns jsonb
language plpgsql security definer set search_path = '' set enable_nestloop = off as $$
declare
  v_months jsonb;
  v_changed integer;
  v_old uuid[];
  v_new uuid;
  v_ids uuid[] := '{}';
  v_today date;
  n integer := 0;
  x record;
begin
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
  ), m as materialized (
    select a.month from a union select p_month where p_month is not null
  ), i as materialized (
    -- alike: of the same kind, so that the rows can be compared
    select c.month, count(*) as n, (array_agg(c.id))[1] as id, max(c.imported_at) as imported_at, bool_and((c.source = 'link') = (p_link is not null) and c.part = p_part) as alike
    from private.fin_import_current(p_org, p_location, p_link, p_part) c group by c.month
  )
  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'imported_at', i.imported_at, 'state',
      case when exists (select 1 from public.locations l where l.id = p_location and l.archived_at is not null and m.month > l.archived_at::date) then 'closed'
           when private.fin_month_locked(p_org, p_location, m.month, m.month) then 'locked'
           when i.id is null then 'new'
           when i.n = 1 and i.alike and (select count(*) from private.fin_import_rows r where r.import_id = i.id) = (select count(*) from a where a.month = m.month)
                and not exists (select 1 from a left join private.fin_import_rows r on r.import_id = i.id and r.account_key = a.account_key
                                where a.month = m.month and (r.amount_pence, r.assumed) is distinct from (a.amount_pence, a.assumed)) then 'same'
           else 'replaces' end) order by m.month), '[]') into v_months
  from m left join i on i.month = m.month;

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
            where (select max(c.people) from private.fin_import_current(p_org, p_location, p_link, p_part) c where c.month = (m ->> 'month')::date) is distinct from p_people)) then
    return jsonb_build_object('imported', 0, 'unchanged', jsonb_array_length(v_months), 'matched', 0);
  end if;
  for x in select (m ->> 'month')::date as month from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same' order by 1 loop
    perform private.fin_check_closed(p_org, p_location, x.month);
    perform private.fin_check_open(p_org, p_location, x.month, x.month);
  end loop;
  if p_seen is distinct from private.fin_import_seen(p_org, p_location) then
    raise exception 'Someone changed these accounts, their matches or a closed month after you checked the file. Check it again.' using errcode = '22023';
  end if;

  v_changed := private.fin_save_matches(p_org, p_location, p_matches);
  for x in select (m ->> 'month')::date as month from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same' order by 1 loop
    v_old := array(select c.id from private.fin_import_current(p_org, p_location, p_link, p_part) c where c.month = x.month);
    update private.fin_imports i set ended_at = now(), ended_by = (select auth.uid()) where i.id = any (v_old);
    insert into private.fin_imports (organisation_id, location_id, month, file_name, own_pence, imported_by, source, link_id, part)
    values (p_org, p_location, x.month, left(coalesce(nullif(btrim(p_file_name), ''), 'accounts'), 120), (p_own ->> x.month::text)::bigint, (select auth.uid()),
            case when p_link is null then 'file' else 'link' end, p_link, p_part)
    returning id into v_new;
    update private.fin_imports i set replaced_by = v_new where i.id = any (v_old);
    v_ids := v_ids || v_new;
    perform private.fin_mark_stale(p_org, true, null, x.month, x.month);
    perform private.fin_audit(p_org, case when v_old = '{}' then 'insert' else 'update' end, 'fin_imports', v_new, array['accounts']);
    n := n + 1;
  end loop;
  -- all months at once: the accounts are read one time, not once for each month
  insert into private.fin_import_rows (import_id, account_key, code, name, amount_pence, assumed)
  select i.id, a.account_key, a.code, a.name, a.amount_pence, a.assumed
  from private.fin_read_accounts(p_accounts) a join private.fin_imports i on i.id = any (v_ids) and i.month = a.month;
  if p_people is not null then
    for x in update private.fin_imports i set people = p_people
             where i.id in (select c.id from private.fin_import_current(p_org, p_location, p_link, p_part) c) and i.people is distinct from p_people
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

create or replace function public.fin_import(p_org uuid, p_location uuid, p_file_name text, p_accounts jsonb, p_matches jsonb default '[]', p_seen text default null, p_check boolean default false, p_own jsonb default '{}', p_people integer default null)
returns jsonb
language plpgsql security definer set search_path = '' set enable_nestloop = off as $$
begin
  perform private.fin_require_accounts(p_org, p_location);
  return private.fin_import_run(p_org, p_location, p_file_name, p_accounts, p_matches, p_seen, p_check, p_own, p_people);
end;
$$;

-- Accounts of a link go together: with one place taken away the others would no longer be the net profit of the accounting software.
create or replace function public.fin_remove_import(p_org uuid, p_import uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare i private.fin_imports; v_all uuid[]; v_one record;
begin
  select * into i from private.fin_imports x where x.id = p_import and x.organisation_id = p_org;
  if i.id is null then raise exception 'Those accounts were not found.' using errcode = '22023'; end if;
  perform private.fin_require_accounts(p_org, i.location_id);
  if i.source = 'link' then perform private.fin_require_accounts(p_org, null); end if;
  perform private.fin_lock(p_org);
  v_all := array(select o.id from private.fin_imports o where o.organisation_id = p_org and o.month = i.month and o.ended_at is null 
    and (o.id = i.id or exists (select 1 from private.fin_links k join private.fin_links l on l.company_id = k.company_id where k.id = o.link_id and l.id = i.link_id)));
  for v_one in select o.location_id from private.fin_imports o where o.id = any (v_all || i.id) loop
    perform private.fin_check_open(p_org, v_one.location_id, i.month, i.month);
  end loop;
  update private.fin_imports x set ended_at = now(), ended_by = (select auth.uid()) where x.id = i.id and x.ended_at is null;
  if not found then raise exception 'Those accounts do not count any more. Open the page again.' using errcode = '22023'; end if;
  update private.fin_imports x set ended_at = now(), ended_by = (select auth.uid()) where x.id = any (v_all) and x.ended_at is null;
  perform private.fin_mark_stale(p_org, true, null, i.month, i.month);
  for v_one in select u as id from unnest(v_all) u loop
    perform private.fin_audit(p_org, 'delete', 'fin_imports', v_one.id, array['accounts']);
  end loop;
end;
$$;

-- Costs that were typed, without those of the business that belong to the companies in p_but. A cost of the business that no company is said to pay stays, and its source
-- says so (_no_company): it counts, and the month asks which company pays it.
-- "The accounts of the whole business are the whole business": not when they are only what is not split.
do $p$
declare s text; v text; x record;
begin
  for x in select * from (values
    ('private.fin_asset_rows(uuid,uuid,date)', 'p_location uuid, p_month date)', $q$p_location uuid, p_month date, p_but uuid[] DEFAULT '{}'::uuid[])$q$),
    ('private.fin_cost_rows(uuid,uuid,date)', 'p_location uuid, p_month date)', $q$p_location uuid, p_month date, p_but uuid[] DEFAULT '{}'::uuid[])$q$)) y(f, a, b) loop
    s := pg_get_functiondef(x.f::regprocedure);
    v := replace(s, x.a, x.b);
    if (length(s) - length(replace(s, x.a, ''))) <> length(x.a) then raise exception '% has changed: read it again.', x.f; end if;
    execute 'drop function ' || x.f;
    execute v;
  end loop;
  -- What was typed and counts: of the business, not what the accounts of a company hold.
  create function private.fin_counting_costs(p_org uuid, p_location uuid, p_month date)
  returns table (line text, area text, pence bigint, source text, one_off_pence bigint, credit_pence bigint, bills integer)
  language sql stable security definer set search_path = '' as $f$
    select * from private.fin_cost_rows(p_org, p_location, p_month, case when p_location is null then private.fin_part_companies(p_org, p_month) else '{}' end);
  $f$;
  -- a function with all its changes at once
  for x in select y.f, array_agg(y.a order by y.n) as a, array_agg(y.b order by y.n) as b from (values
    (1, 'private.fin_asset_rows(uuid,uuid,date,uuid[])', $q$where x.organisation_id = p_org)$q$, $q$where x.organisation_id = p_org and (coalesce(x.company_id, private.fin_company_of(p_org, null)) = any (p_but) and x.location_id is null) is not true)$q$),
    (2, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$'bills' as kind, b.one_off, b.is_credit$q$, $q$'bills' as kind, b.one_off, b.is_credit, coalesce(b.company_id, k.sole) as company$q$),
    (3, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$    where not coalesce(j.whole$q$, $q$    cross join k where not coalesce(j.whole$q$),
    (4, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$c.net_pence, 'regular', false, false
    from private.fin_regular_costs c$q$, $q$c.net_pence, 'regular', false, false, coalesce(c.company_id, k.sole)
    from private.fin_regular_costs c cross join k$q$),
    (5, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$  parts as ($q$, $q$  k as materialized (select case when p_but <> '{}' then private.fin_company_of(p_org, null) end as sole),
  parts as ($q$),
    (6, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$    select x.* from parts x cross join listed l where not ($q$, $q$    select x.line, x.area, x.pence, x.kind, x.one_off, x.is_credit, x.company is null as unsaid from parts x cross join listed l where (x.company = any (p_but)) is not true and not ($q$),
    (7, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$'assets', false, false from listed l cross join lateral private.fin_asset_rows(p_org, p_location, p_month) r$q$,
      $q$'assets', false, false, k.sole is null and exists (select 1 from private.fin_assets a where a.organisation_id = p_org and a.location_id is null and a.company_id is null)
    from listed l cross join k cross join lateral private.fin_asset_rows(p_org, p_location, p_month, p_but) r$q$),
    (8, 'private.fin_cost_rows(uuid,uuid,date,uuid[])', $q$else min(x.kind) end,$q$, $q$else min(x.kind) end || case when p_but <> '{}' and bool_or(x.unsaid) then '_no_company' else '' end,$q$),
    (9, 'private.fin_typed_people(uuid,uuid,date)', $q$b.voided_at is null and not b.is_capital$q$, $q$b.voided_at is null and not b.is_capital and (p_location is null and coalesce(b.company_id, private.fin_company_of(p_org, null)) = any ((select private.fin_part_companies(p_org, p_month))::uuid[])) is not true$q$),
    (10, 'private.fin_typed_people(uuid,uuid,date)', $q$c.location_id is not distinct from p_location$q$, $q$c.location_id is not distinct from p_location and (p_location is null and coalesce(c.company_id, private.fin_company_of(p_org, null)) = any ((select private.fin_part_companies(p_org, p_month))::uuid[])) is not true$q$),
    (11, 'private.fin_covered(uuid,uuid,text,date)', $q$from private.fin_account_rows(p_org, null, p_month) a where a.line = p_line)$q$, $q$from private.fin_account_rows(p_org, null, p_month) a where a.line = p_line)
        or private.fin_accounts_are_part(p_org, null, p_month) and exists (select 1 from private.fin_counting_costs(p_org, null, p_month) c where c.line = p_line)$q$),
    (12, 'private.fin_bill_stock_rows(uuid,uuid,date)', 'private.fin_cost_rows(', 'private.fin_counting_costs('),
    (13, 'private.fin_work_out_month(uuid,uuid,date)', E'  v_accounts boolean;\n', E'  v_accounts boolean;\n  v_part boolean;\n'),
    (14, 'private.fin_work_out_month(uuid,uuid,date)', E'  if v_accounts then\n    insert into', E'  v_part := p_location is null and private.fin_accounts_are_part(p_org, null, m0);\n  if v_accounts then\n    insert into'),
    (15, 'private.fin_work_out_month(uuid,uuid,date)', E'  else\n  if p_location is null then\n', E'  end if;\n  -- beside what is not split, the companies without accounts keep what was typed\n  if not v_accounts or v_part then\n  if p_location is null then\n'),
    (16, 'private.fin_work_out_month(uuid,uuid,date)', $q$where private.fin_line_state(p_org, r.location_id, k.line, m0) not in ('both', 'business_wide'));$q$, $q$where private.fin_line_state(p_org, r.location_id, k.line, m0) not in ('both', 'business_wide') and not (v_part and private.fin_accounts_are_part(p_org, r.location_id, m0)));$q$),
    (17, 'private.fin_work_out_month(uuid,uuid,date)', E'  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)\n  select p_org, r.location_id, r.month, r.area, r.line, case', E'  insert into private.fin_month_rows as t (organisation_id, location_id, month, area, line, amount_pence, status, source)\n  select p_org, r.location_id, r.month, r.area, r.line, case'),
    (18, 'private.fin_work_out_month(uuid,uuid,date)', $q$else 'business_and_accounts' end from unnest(v_out) r;$q$, $q$else 'business_and_accounts' end from unnest(v_out) r
  on conflict (organisation_id, location_id, month, area, line) do update set amount_pence = t.amount_pence + excluded.amount_pence, status = excluded.status,
    source = case when excluded.amount_pence is null then excluded.source else t.source || '_and_costs' || case when excluded.source ~ '_no_company$' then '_no_company' else '' end end;$q$),
    (19, 'public.fin_set_month_status(uuid,uuid,date,text,text,boolean,text,boolean)', $q$or r.line = 'accounts_not_matched';$q$, $q$or r.line = 'accounts_not_matched' or r.source ~ '_no_company$';$q$),
    (20, 'private.fin_account_rows(uuid,uuid,date)', $q$group by i.location_id, i.month,$q$, $q$group by i.location_id, i.month, i.part,$q$),
    (21, 'private.fin_account_rows(uuid,uuid,date)', $q$'ok', 'accounts'$q$, $q$'ok', case when i.part then 'accounts_part' else 'accounts' end$q$),
    (22, 'private.fin_work_out_month(uuid,uuid,date)', E'  if v_accounts and p_location is null then\n', E'  if v_accounts and p_location is null and not v_part then\n'),
    (23, 'private.fin_work_out_month(uuid,uuid,date)', E'    if v_accounts then\n      update private.fin_month_rows r set status = ''choose_source''', E'    if v_accounts and not private.fin_accounts_are_part(p_org, p_location, m0) then\n      update private.fin_month_rows r set status = ''choose_source'''),
    (24, 'private.fin_budget_records(uuid,uuid,date)', $q$a.source ~ '^accounts'$q$, $q$a.source ~ '^accounts(?!_part)'$q$),
    (25, 'private.fin_cash_records(uuid,uuid,date,date)', $q$(a.r).source ~ '^accounts'$q$, $q$(a.r).source ~ '^accounts(?!_part)'$q$),
    -- and what is not split belongs to a company, also when it is one of several
    (26, 'private.fin_cash_records(uuid,uuid,date,date)', $q$  select (r.r).* from r
$q$, $q$  select * from private.fin_part_rows(p_org, p_company, p_from, p_to) where not exists (select 1 from private.fin_cash_places(p_org, p_company) p where p.location_id is null)
  union all
  select (r.r).* from r
$q$),
    -- pay that the business typed is in the accounts of its company
    (27, 'private.fin_cash_wages(uuid,uuid,date,date)', 'cross join lateral private.fin_cost_rows(', 'cross join lateral private.fin_counting_costs('),
    (28, 'private.fin_cash_wages(uuid,uuid,date,date)', 'cross join lateral private.fin_cash_own(p_org, p_company, g.month) q)', 'cross join lateral private.fin_cash_own(p_org, p_company, g.month) q where p_company <> all (private.fin_part_companies(p_org, g.month)))'),
    (29, 'private.fin_cash_wages(uuid,uuid,date,date)', $q$a.source ~ '^accounts' and a.location_id is null$q$, $q$a.source ~ '^accounts(?!_part)' and a.location_id is null$q$),
    (30, 'public.fin_gross_profit(uuid,uuid,date)', $q$a.source ~ '^accounts'$q$, $q$a.source ~ '^accounts(?!_part)'$q$),
    (31, 'public.fin_profit_and_loss(uuid,uuid,date,date)', $q$a.source ~ '^accounts'$q$, $q$a.source ~ '^accounts(?!_part)'$q$),
    (32, 'public.fin_unentered(uuid,uuid,date,date)', $q$k.source ~ '^accounts'$q$, $q$k.source ~ '^accounts(?!_part)'$q$),
    (33, 'public.fin_accounts_places(uuid,date)', 'select i.location_id from private.fin_imports i', 'select distinct i.location_id from private.fin_imports i')) y(n, f, a, b) group by y.f order by min(y.n) loop
    v := pg_get_functiondef(x.f::regprocedure);
    for i in 1..cardinality(x.a) loop
      s := v;
      v := replace(s, x.a[i], x.b[i]);
      if (length(s) - length(replace(s, x.a[i], ''))) <> length(x.a[i]) then raise exception '% has changed: read it again (%).', x.f, x.a[i]; end if;
    end loop;
    execute v;
  end loop;
  -- in these every one
  s := pg_get_functiondef('private.fin_work_out_month(uuid,uuid,date)'::regprocedure);
  execute replace(s, 'private.fin_cost_rows(', 'private.fin_counting_costs(');
end $p$;

-- The list of imports says where the accounts of each came from, also of those that no longer count: 'file' or 'link'. It holds no amount and no name, so without
-- pay access too.
do $p$
declare s text := pg_get_functiondef('public.fin_imports(uuid,uuid)'::regprocedure); a constant text[] := array['hidden boolean, people integer)', 'then i.people end
  from private.fin_imports i']; b constant text[] := array['hidden boolean, people integer, source text)', 'then i.people end, i.source
  from private.fin_imports i'];
begin
  for i in 1..2 loop
    if (length(s) - length(replace(s, a[i], ''))) <> length(a[i]) then raise exception 'public.fin_imports has changed: read it again.'; end if;
    s := replace(s, a[i], b[i]);
  end loop;
  drop function public.fin_imports(uuid, uuid);
  execute s;
end $p$;
revoke all on function public.fin_imports(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fin_imports(uuid, uuid) to authenticated;

-- The parts of two companies count together: their wages are told as one sum, for at least as many people as the larger of the two has. So does pay that a company
-- without accounts typed for the business: then both have to be known.
create or replace function private.fin_account_people(p_org uuid, p_location uuid, p_month date)
returns integer
language sql stable security definer set search_path = '' as $$
  select case when k.part and exists (select 1 from private.fin_counting_costs(p_org, p_location, date_trunc('month', p_month)::date) c where private.fin_line_figure(c.line) = 'wages')
              then case when k.people is not null and y.typed is not null then greatest(k.people, y.typed) end else k.people end
  from (select case when count(*) = 1 or bool_and(i.people is not null or not private.fin_import_has_wages(i.id)) then max(i.people) end as people, coalesce(bool_or(i.part), false) as part
        from private.fin_imports i where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = date_trunc('month', p_month)::date and i.ended_at is null) k
  cross join lateral (select case when k.part then private.fin_typed_people(p_org, p_location, date_trunc('month', p_month)::date) end as typed) y;
$$;

-- Comparing ----------------------------------------------------------------------------------------------------------------------------------------

-- Each month that was read, place by place, beside what counts there now. The accounts are unpacked once, for all months together.
-- state: same, new (nothing counts there yet), replaces, ends (the accounts of this link that count there are no longer in a part), closed (the property was closed
-- before), locked (the month is closed and differs). Only for functions that have asked for pay access.
create function private.fin_link_parts(p_link uuid, p_month date default null)
returns table (read_id uuid, month date, location_id uuid, part boolean, wanted boolean, accounts integer, not_matched integer, pence bigint, left_out integer, left_out_pence bigint, state text, now_source text, now_pence bigint, now_people integer)
language plpgsql stable security definer set search_path = '' set enable_nestloop = off as $$
#variable_conflict use_column
declare l private.fin_links; v_divided boolean;
begin
  select * into l from private.fin_links x where x.id = p_link;
  -- at the business only what no property has, which is nothing when one property has all
  v_divided := l.split_id is not null or l.all_at_name is not null;
  return query
  with r as materialized (
    select x.id, x.month, x.rows from private.fin_link_reads x where x.link_id = l.id and x.rows is not null and (p_month is null or x.month = p_month)
  ), a as materialized (
    select r.id, r.month, x.place, x.key, x.pence from r cross join lateral jsonb_to_recordset(r.rows) x(place uuid, key text, pence bigint)
  ), t as materialized (
    select a.id, a.month, a.place, count(*)::integer as n, (count(*) filter (where m.id is null))::integer as open, sum(a.pence)::bigint as pence,
      (count(*) filter (where m.left_out))::integer as out, coalesce(sum(a.pence) filter (where m.left_out), 0)::bigint as out_pence, md5(string_agg(a.key || '=' || a.pence, ',' order by a.key collate "C")) as stamp
    from a left join private.fin_account_map m on m.organisation_id = l.organisation_id and m.location_id is not distinct from a.place and m.account_key = a.key
    group by a.id, a.month, a.place
  ), k as materialized (
    select z.location_id, z.month, (select sum(case when b.line like 'memo%' then 0 when b.line like 'sales\_%' or b.line in ('interest_received', 'asset_sales') then b.amount_pence else -b.amount_pence end)
                                    from jsonb_populate_recordset(null::private.fin_row, z.rows) b)::bigint as pence
    from private.fin_latest_months(l.organisation_id) z where z.status = 'locked' and z.month in (select r.month from r)
  ), c as materialized (
    select i.*, i.source = 'link' and exists (select 1 from private.fin_links o where o.id = i.link_id and o.company_id = l.company_id) as mine
    from private.fin_imports i where i.organisation_id = l.organisation_id and i.ended_at is null and i.month in (select r.month from r)
  ), cr as materialized (
    select c.id, coalesce(sum(private.fin_account_effect(x.amount_pence, x.assumed, m.line, false)) filter (where not coalesce(m.left_out, false)), 0)::bigint as pence, md5(string_agg(x.account_key || '=' || x.amount_pence, ',' order by x.account_key collate "C")) as stamp
    from c join private.fin_import_rows x on x.import_id = c.id
    left join private.fin_account_map m on m.organisation_id = l.organisation_id and m.location_id is not distinct from c.location_id and m.account_key = x.account_key
    group by c.id
  ), w as materialized (
    select t.id, t.month, t.place from t
    -- divided: every property of it and the rest, also when nothing is there. "Nothing" is then missing, and nothing else counts beside it
    union select t.id, t.month, null::uuid from t where v_divided
    union select t.id, t.month, s.location_id from t join private.fin_link_splits s on s.link_id = l.id join public.locations y on y.id = s.location_id and (y.archived_at is null or t.month <= y.archived_at::date)
  ), p as materialized (
    select w.id, w.month, w.place, true as wanted from w
    union all
    select distinct r.id, r.month, c.location_id, false from r join c on c.month = r.month and c.mine
    where not exists (select 1 from w where w.id = r.id and w.place is not distinct from c.location_id)
  ), n as materialized (
    select p.id, p.place, count(*) as n, min(c.source) as source, bool_or(c.mine) as mine, bool_or(c.part) as part, max(c.people) as people, sum(coalesce(cr.pence, 0))::bigint as pence, min(coalesce(cr.stamp, '')) as stamp
    from p join c on c.month = p.month and c.location_id is not distinct from p.place and (p.place is not null or not v_divided or not c.part or c.mine)
    left join cr on cr.id = c.id
    group by p.id, p.place
  )
  select p.id, p.month, p.place, p.place is null and v_divided, p.wanted, coalesce(t.n, 0), coalesce(t.open, 0), coalesce(t.pence, 0), coalesce(t.out, 0), coalesce(t.out_pence, 0),
    case when p.wanted and n.n = 1 and n.source = 'link' and n.part = (p.place is null and v_divided) and n.stamp = coalesce(t.stamp, '') then case when t.out > 0 then 'left_out' else 'same' end
         when k.month is not null then 'locked'
         when p.place is not null and y.id is null or p.month > y.archived_at::date then 'closed'
         when not p.wanted then 'ends' when n.n is null then 'new' else 'replaces' end,
    case when n.source = 'file' or n.mine then n.source end, coalesce(n.pence, k.pence), n.people      -- of another company: not what was used from this one
  from p
  left join t on t.id = p.id and t.place is not distinct from p.place
  left join n on n.id = p.id and n.place is not distinct from p.place
  left join k on k.month = p.month and k.location_id is not distinct from p.place
  left join public.locations y on y.id = p.place;
end;
$$;

-- Why figures of this link can't be used as its accounts are divided now; null: they can. With a month also what only that month says.
create function private.fin_link_blocked(p_link uuid, p_month date default null)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare l private.fin_links; v_name text; v_company text; v_whole boolean; v_gone timestamptz; v_also text;
begin
  select * into l from private.fin_links x where x.id = p_link;
  select c.name into v_company from private.fin_companies c where c.id = l.company_id;
  v_whole := l.split_id is null and l.all_at_name is null;
  if l.all_at_name is not null and l.all_at is null then return format('%s is no longer there. Choose again how the accounts of %s are split.', l.all_at_name, v_company); end if;
  select min(s.option_name) into v_name from private.fin_link_splits s where s.link_id = l.id and s.location_id is null;
  if v_name is not null then return format('A property of the split (%s) is no longer there. Choose again how the accounts of %s are split.', v_name, v_company); end if;
  select min(y.name) into v_name from public.locations y
  where y.organisation_id = l.organisation_id and private.fin_company_of(l.organisation_id, y.id) is distinct from l.company_id
    and case when v_whole then y.archived_at is null else y.id = l.all_at or y.id in (select s.location_id from private.fin_link_splits s where s.link_id = l.id) end;
  if v_name is not null then
    return case when v_whole then format('%s does not belong to %s, so the accounts of %s are not the whole business. Choose how they are split, or the one property they belong to.', v_name, v_company, v_company)
                else format('%s no longer belongs to %s. Choose again how the accounts of %s are split.', v_name, v_company, v_company) end;
  end if;
  if l.all_at is not null then
    -- another property of the company: its figures would be in the accounts of this one
    select y.name, case when y.archived_at is null then 'belongs' else 'belonged' end into v_name, v_also from public.locations y
    where y.organisation_id = l.organisation_id and y.id <> l.all_at and private.fin_company_of(l.organisation_id, y.id) = l.company_id and (y.archived_at is null or p_month <= y.archived_at::date)
    order by y.archived_at desc nulls first, y.name, y.id limit 1;
    if v_name is not null then
      return format('%s %s to %s too%s, so the accounts of %s are not only those of %s. Choose how they are split.', v_name, v_also, v_company, case when v_also = 'belonged' then ' in this month' else '' end, v_company, l.all_at_name);
    end if;
    select y.archived_at into v_gone from public.locations y where y.id = l.all_at;
    if p_month > v_gone::date then return format('%s closed in %s, so these accounts are not those of %s. Choose again how the accounts of %s are split.', l.all_at_name, to_char(v_gone at time zone 'Europe/London', 'FMMonth YYYY'), l.all_at_name, v_company); end if;
  end if;
  if p_month is null then return null; end if;
  -- two companies in one business: one of them is never the whole
  select min(c.name) into v_name from private.fin_imports i join private.fin_links o on o.id = i.link_id join private.fin_companies c on c.id = o.company_id
  where i.organisation_id = l.organisation_id and i.month = p_month and i.ended_at is null and o.company_id <> l.company_id and i.location_id is null and not i.part;
  if v_name is not null then return format('The accounts of %s count for the whole business in this month, and those of %s would be lost beside them. First choose how the accounts of %s are split, and use them.', v_name, v_company, v_name); end if;
  if not v_whole then return null; end if;
  select min(c.name) into v_name from private.fin_imports i join private.fin_links o on o.id = i.link_id join private.fin_companies c on c.id = o.company_id
  where i.organisation_id = l.organisation_id and i.month = p_month and i.ended_at is null and o.company_id <> l.company_id;
  if v_name is not null then return format('The accounts of %s count too in this month, so those of %s are not the whole business. Choose how they are split.', v_name, v_company); end if;
  select z.name, z.also into v_name, v_also from (
    select c.name, x.also from (
      select coalesce(b.company_id, private.fin_company_of(l.organisation_id, null)) as company, b.supplier_name as also from private.fin_bills b
      where b.organisation_id = l.organisation_id and b.location_id is null and b.voided_at is null and not b.is_capital and p_month between b.from_month and b.to_month
      union all select coalesce(b.company_id, private.fin_company_of(l.organisation_id, null)), b.name from private.fin_regular_costs b
      where b.organisation_id = l.organisation_id and b.location_id is null and p_month >= b.from_month and (b.to_month is null or p_month <= b.to_month)
      union all select coalesce(b.company_id, private.fin_company_of(l.organisation_id, null)), b.name from private.fin_assets b
      where b.organisation_id = l.organisation_id and b.location_id is null and private.fin_asset_month(b, p_month) <> 0) x
    left join private.fin_companies c on c.id = x.company where x.company is distinct from l.company_id) z order by z.name nulls last, z.also limit 1;
  if v_name is not null then return format('%s has costs of its own in this month, so the accounts of %s are not the whole business. Choose how they are split.', v_name, v_company); end if;
  if v_also is not null then return format('Nobody has said which company pays "%s", which is entered for the business. Choose the company there first, or how the accounts of %s are split.', v_also, v_company); end if;
  return null;
end;
$$;

-- What a person looked at: these figures, and what counts, is matched and is closed at each of their places.
create function private.fin_link_seen(p_link uuid)
returns table (read_id uuid, seen text)
language sql stable security definer set search_path = '' as $$
  with p as materialized (select x.read_id, x.location_id from private.fin_link_parts(p_link) x),
  s as materialized (select d.location_id, private.fin_import_seen(l.organisation_id, d.location_id) as seen from private.fin_links l cross join (select distinct p.location_id from p) d where l.id = p_link)
  select r.id, md5(concat_ws('/', r.id, r.stamp, r.problem, (select string_agg(s.seen, '/' order by s.location_id nulls first) from p join s on s.location_id is not distinct from p.location_id where p.read_id = r.id)))
  from private.fin_link_reads r where r.link_id = p_link;
$$;

-- Using --------------------------------------------------------------------------------------------------------------------------------------------

-- All parts of a month or none. The people behind a wage total stay only while nothing that is pay, or could be, has changed.
create function private.fin_link_apply(p_read uuid, p_matches jsonb, p_people jsonb)
returns jsonb
language plpgsql security definer set search_path = '' set enable_nestloop = off as $$
declare r private.fin_link_reads; l private.fin_links; x record; i private.fin_imports; v_name text; v_accounts jsonb; v_matches jsonb; v_people integer; v_said boolean; j jsonb;
  v_done integer := 0; v_same integer := 0; v_ended integer := 0; v_matched integer := 0; v_parts jsonb;
begin
  select * into strict r from private.fin_link_reads z where z.id = p_read;
  select * into strict l from private.fin_links z where z.id = r.link_id;
  select jsonb_agg(to_jsonb(z) order by z.location_id nulls first) into v_parts from private.fin_link_parts(l.id, r.month) z;
  if v_parts is null then raise exception 'There are no accounts for this month.' using errcode = '22023'; end if;
  select coalesce(y.name, 'The whole business') into v_name from jsonb_to_recordset(v_parts) z(location_id uuid, state text) left join public.locations y on y.id = z.location_id where z.state = 'locked' limit 1;
  if v_name is not null then raise exception '%: this month is closed there, and the accounts are different since. Open the month again first.', v_name using errcode = '22023'; end if;
  for x in select * from jsonb_to_recordset(v_parts) z(location_id uuid, part boolean, wanted boolean, state text) loop
    select coalesce(jsonb_agg(m - 'location'), '[]') into v_matches from jsonb_array_elements(p_matches) m where (m ->> 'location')::uuid is not distinct from x.location_id;
    v_said := p_people ? coalesce(x.location_id::text, 'business');
    v_people := (p_people ->> coalesce(x.location_id::text, 'business'))::integer;
    if x.state in ('same', 'left_out') and v_matches = '[]' and v_people is null then v_same := v_same + 1; continue; end if;
    select * into i from private.fin_import_current(r.organisation_id, x.location_id, l.id, x.part) z where z.month = r.month order by z.imported_at desc limit 1;
    if not x.wanted then
      update private.fin_imports z set ended_at = now(), ended_by = (select auth.uid()) where z.id = i.id;
      perform private.fin_mark_stale(r.organisation_id, true, null, r.month, r.month);
      perform private.fin_audit(r.organisation_id, 'delete', 'fin_imports', i.id, array['accounts']);
      v_ended := v_ended + 1;
      continue;
    end if;
    if not v_said and i.source = 'link' and i.people is not null and v_matches = '[]' and not exists (
      select 1 from (select b.account_key as key, b.amount_pence as pence from private.fin_import_rows b where b.import_id = i.id) o
      full join (select a.key, a.pence from jsonb_to_recordset(r.rows) a(place uuid, key text, pence bigint) where a.place is not distinct from x.location_id) n on n.key = o.key
      left join private.fin_account_map m on m.organisation_id = r.organisation_id and m.location_id is not distinct from x.location_id and m.account_key = coalesce(n.key, o.key)
      where n.pence is distinct from o.pence and (m.id is null or m.line in ('wages', 'employer_costs'))) then
      v_people := i.people;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('key', a.key, 'name', a.name, 'amounts', jsonb_build_object(r.month, a.pence))), '[]') into v_accounts
    from jsonb_to_recordset(r.rows) a(place uuid, key text, name text, pence bigint) where a.place is not distinct from x.location_id;
    j := private.fin_import_run(r.organisation_id, x.location_id, l.external_name, v_accounts, v_matches, private.fin_import_seen(r.organisation_id, x.location_id), false,
      jsonb_build_object(r.month, case when l.split_id is null and not x.part then r.own_pence end), v_people, l.id, x.part, r.month);
    v_done := v_done + (j ->> 'imported')::integer; v_same := v_same + (j ->> 'unchanged')::integer; v_matched := v_matched + (j ->> 'matched')::integer;
  end loop;
  return jsonb_build_object('imported', v_done, 'unchanged', v_same, 'ended', v_ended, 'matched', v_matched);
end;
$$;

-- "Use these figures". p_matches: [{location (none: the business), key, line, area}]; p_people: {"<property or business>": people behind its wages}.
create function public.fin_use_read(p_org uuid, p_read uuid, p_seen text, p_matches jsonb default '[]', p_people jsonb default '{}')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r private.fin_link_reads; l private.fin_links; v_why text; j jsonb;
begin
  perform private.fin_require_accounts(p_org, null);
  perform private.fin_lock(p_org);
  -- the company first and then what was read, as everything else does
  select x.link_id into r.link_id from private.fin_link_reads x where x.id = p_read and x.organisation_id = p_org;
  select * into l from private.fin_links x where x.id = r.link_id for update;
  select * into r from private.fin_link_reads x where x.id = p_read and x.organisation_id = p_org for update;
  if r.id is null then raise exception 'Those figures were not found. Look at the page again.' using errcode = '22023'; end if;
  if r.problem is not null or r.rows is null then raise exception 'This month could not be read whole the last time, so it can''t be used. Read it again.' using errcode = '22023'; end if;
  v_why := private.fin_link_blocked(l.id, r.month);
  if v_why is not null then raise exception '%', v_why using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_matches, '[]')) <> 'array' or jsonb_typeof(coalesce(p_people, '{}')) <> 'object' then raise exception 'The matches could not be read. Look at the page again.' using errcode = '22023'; end if;
  if p_seen is distinct from (select s.seen from private.fin_link_seen(l.id) s where s.read_id = r.id) then
    raise exception 'These figures, their matches or a closed month changed after you opened the page. Look at them again.' using errcode = '22023', hint = 'fin_read_changed';
  end if;
  if exists (select 1 from (select m ->> 'location' as place from jsonb_array_elements(coalesce(p_matches, '[]')) m union select nullif(k, 'business') from jsonb_object_keys(coalesce(p_people, '{}')) k) z
             where not exists (select 1 from private.fin_link_parts(l.id, r.month) p where p.wanted and p.location_id::text is not distinct from z.place)) then
    raise exception 'The matches could not be read. Look at the page again.' using errcode = '22023';
  end if;
  j := private.fin_link_apply(r.id, coalesce(p_matches, '[]'), coalesce(p_people, '{}'));
  update private.fin_links x set used_at = coalesce(x.used_at, now()) where x.id = l.id;
  perform private.fin_audit(p_org, 'update', 'fin_link_reads', r.id, array['used']);
  return j;
exception
  -- "The account is …" says nothing here: the keys of a link are ids
  when invalid_parameter_value then
    if sqlerrm ~ ' The account is ' then raise exception '%', regexp_replace(sqlerrm, ' The account is .*$', '') using errcode = '22023'; end if;
    raise;
  when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'The matches could not be read. Look at the page again.' using errcode = '22023';
end;
$$;

-- By themselves, after a new reading: see the top of this file.
create function private.fin_link_use_alone(p_read uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare r private.fin_link_reads; l private.fin_links;
begin
  select * into r from private.fin_link_reads x where x.id = p_read;
  select * into l from private.fin_links x where x.id = r.link_id;
  if l.use_figures <> 'open_months' or l.used_at is null or r.problem is not null or r.rows is null or r.rows = '[]' or r.month >= date_trunc('month', private.org_today(r.organisation_id))
    or private.fin_link_blocked(l.id, r.month) is not null then return false; end if;
  -- nothing to do, a spreadsheet, a closed month or property, or a place that had accounts and would have none
  if (select coalesce(bool_and(p.state in ('same', 'left_out')) or bool_or(coalesce(p.now_source, '') = 'file' or p.state in ('locked', 'closed', 'ends')
        or p.accounts = 0 and exists (select 1 from private.fin_import_current(r.organisation_id, p.location_id, l.id, p.part) i join private.fin_import_rows b on b.import_id = i.id where i.month = r.month)), true)
      from private.fin_link_parts(l.id, r.month) p) then return false; end if;
  -- a spreadsheet of the business stands for its properties too
  if exists (select 1 from private.fin_imports i where i.organisation_id = r.organisation_id and i.month = r.month and i.ended_at is null and i.location_id is null and i.source = 'file') then return false; end if;
  -- taken away by a person, from a link or a spreadsheet, and nothing came after it: at one of its places or at the business
  if exists (select 1 from (select p.location_id from private.fin_link_parts(l.id, r.month) p union select null) p cross join lateral (
      select i.ended_by, i.replaced_by from private.fin_imports i left join private.fin_links k on k.id = i.link_id
      where i.organisation_id = r.organisation_id and i.month = r.month and i.location_id is not distinct from p.location_id and (not i.part or k.company_id = l.company_id)
      order by i.ended_at desc nulls first, i.replaced_by is not null, i.imported_at desc limit 1) o where o.ended_by is not null and o.replaced_by is null) then return false; end if;
  perform private.fin_link_apply(r.id, '[]', '{}');
  return true;
end;
$$;

-- For the pages ------------------------------------------------------------------------------------------------------------------------------------

-- Each company's reading, and for people who can see pay its months. Without pay access: when it was last read and how it is split, and that the rest is hidden.
create function public.fin_link_waiting(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_pay boolean;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return jsonb_build_object('hidden', not v_pay, 'links', (
    select coalesce(jsonb_agg(jsonb_build_object('link', l.id, 'company', l.company_id, 'company_name', c.name, 'provider', l.provider, 'external_name', l.external_name, 'status', l.status, 'use_figures', l.use_figures, 'used', l.used_at is not null,
        'read_at', l.read_at, 'reading', l.read_worker is not null and l.reading_until > now(), 'read_again_at', l.asked_at + private.fin_link_read_every(), 'problem', l.read_problem, 'blocked', private.fin_link_blocked(l.id), 'off', private.fin_link_off(p_org, l.provider),
        'split', case when l.split_id is not null then jsonb_build_object('id', l.split_id, 'name', l.split_name, 'options', (
                   select coalesce(jsonb_agg(jsonb_build_object('id', s.option_id, 'name', s.option_name, 'location', s.location_id) order by s.option_name, s.option_id), '[]') from private.fin_link_splits s where s.link_id = l.id)) end,
        'all_at', l.all_at, 'all_at_name', l.all_at_name)
      || case when v_pay then jsonb_build_object('months', (
        select coalesce(jsonb_agg(jsonb_build_object('read', r.id, 'month', r.month, 'read_at', r.read_at, 'changed_at', r.changed_at, 'seen', n.seen, 'own_pence', r.own_pence, 'problem', r.problem, 'difference_pence', r.difference_pence, 'blocked', private.fin_link_blocked(l.id, r.month),
            'state', case when r.rows is null then 'not_read' when p.parts is null then 'empty' when p.same then case when p.left_out then 'left_out' else 'same' end when p.locked then 'locked' else 'waiting' end, 'parts', coalesce(p.parts, '[]')) order by r.month desc), '[]')
        from private.fin_link_reads r left join private.fin_link_seen(l.id) n on n.read_id = r.id
        left join (select x.read_id, bool_and(x.state in ('same', 'left_out')) as same, bool_or(x.state = 'left_out') as left_out, bool_or(x.state = 'locked') as locked,
            jsonb_agg(jsonb_build_object('location', x.location_id, 'part', x.part, 'state', x.state, 'accounts', x.accounts, 'not_matched', x.not_matched, 'pence', case when x.accounts > 0 then x.pence end, 'left_out', x.left_out, 'left_out_pence', x.left_out_pence,
              'now_source', x.now_source, 'now_pence', x.now_pence, 'now_people', x.now_people, 'difference_pence', x.pence - x.left_out_pence - x.now_pence) order by x.location_id nulls last) as parts
          from private.fin_link_parts(l.id) x group by x.read_id) p on p.read_id = r.id
        where r.link_id = l.id)) else '{}' end order by c.created_at, c.name, l.id), '[]')
    from private.fin_links l join private.fin_companies c on c.id = l.company_id where l.organisation_id = p_org and l.status <> 'disconnected' and c.archived_at is null));
end;
$$;

-- The accounts of one month that was read, with their match at their place.
create function public.fin_link_read_accounts(p_org uuid, p_read uuid)
returns table (location_id uuid, account_key text, name text, section text, amount_pence bigint, line text, area text)
language plpgsql stable security definer set search_path = '' set enable_nestloop = off as $$
#variable_conflict use_column
begin
  perform private.fin_require_accounts(p_org, null);
  return query
  select a.place, a.key, a.name, a.section, a.pence, case when m.left_out then 'left_out' else m.line end, m.area
  from private.fin_link_reads r cross join lateral jsonb_to_recordset(r.rows) a(place uuid, key text, name text, section text, pence bigint)
  left join private.fin_account_map m on m.organisation_id = p_org and m.location_id is not distinct from a.place and m.account_key = a.key
  where r.id = p_read and r.organisation_id = p_org
  order by a.place nulls last, array_position(array['income', 'cost_of_sales', 'other_income', 'expenses'], a.section), a.name, a.key;
end;
$$;

-- Where accounts that count came from a link, and whether they are still kept up to date. No amount, no count: everybody who sees the figures may know.
create function public.fin_link_places(p_org uuid, p_month date default null)
returns table (import_id uuid, location_id uuid, month date, provider text, read_at timestamptz, live boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_mine uuid[]; v_whole boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  v_mine := array(select private.fin_locations(p_org));
  v_whole := coalesce(private.fin_whole_business(p_org), false);
  return query
  select i.id, i.location_id, i.month, k.provider, coalesce(r.read_at, i.imported_at), l.id is not null
  from private.fin_imports i left join private.fin_links k on k.id = i.link_id
  -- connected again to the same organisation: the same accounts go on
  left join private.fin_links l on l.company_id = k.company_id and l.external_id = k.external_id and l.status = 'connected'
  left join private.fin_link_reads r on r.link_id = l.id and r.month = i.month
  where i.organisation_id = p_org and i.source = 'link' and i.ended_at is null and (p_month is null or i.month = p_month) and (i.location_id = any (v_mine) or (i.location_id is null and v_whole))
  order by i.month desc, i.location_id nulls last, i.id;
end;
$$;

-- How the accounts of a company are divided: {"id", "name", "options": [{"id", "name", "location"}]}, {"location"} for one property, or {} for the whole business.
-- What was read for the old split goes; figures in use stay until a person uses new ones.
create function public.fin_link_split(p_org uuid, p_link uuid, p_seen text, p_split jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links := private.require_fin_link(p_org, p_link); v_options jsonb := coalesce(p_split -> 'options', '[]'); v_name text;
begin
  perform private.fin_link_check_on(p_org, l.provider);
  if l.status = 'disconnected' then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  if jsonb_typeof(p_split) is distinct from 'object' or jsonb_typeof(v_options) <> 'array' or jsonb_array_length(v_options) > 200 or (p_split ? 'id' and p_split ? 'location') or (p_split ? 'id') <> (p_split ? 'options')
    or exists (select 1 from jsonb_array_elements(v_options) o where coalesce(char_length(o ->> 'id'), 0) not between 1 and 200 or coalesce(btrim(o ->> 'name'), '') = '') then
    raise exception 'Choose from the list.' using errcode = '22023';
  end if;
  if p_split ? 'id' and not exists (select 1 from jsonb_array_elements(v_options) o where o ->> 'location' is not null) then raise exception 'Choose a property for at least one of them, or choose that the accounts are not split.' using errcode = '22023'; end if;
  if l.updated_at::text is distinct from p_seen then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  if exists (select 1 from (select (o ->> 'location')::uuid as place from jsonb_array_elements(v_options) o union select (p_split ->> 'location')::uuid) z
             where z.place is not null and not exists (select 1 from public.locations y where y.id = z.place and y.organisation_id = p_org)) or (p_split ? 'location' and p_split ->> 'location' is null) then
    raise exception 'Choose from the list.' using errcode = '22023';
  end if;
  delete from private.fin_link_splits s where s.link_id = l.id;
  insert into private.fin_link_splits (link_id, organisation_id, option_id, option_name, location_id)
  select l.id, p_org, o ->> 'id', left(btrim(o ->> 'name'), 200), (o ->> 'location')::uuid from jsonb_array_elements(v_options) o where o ->> 'location' is not null;
  delete from private.fin_link_reads r where r.link_id = l.id;
  update private.fin_links x set split_id = p_split ->> 'id', split_name = case when p_split ? 'id' then left(coalesce(nullif(btrim(p_split ->> 'name'), ''), 'Split'), 200) end, all_at = (p_split ->> 'location')::uuid,
    all_at_name = (select left(y.name, 200) from public.locations y where y.id = (p_split ->> 'location')::uuid), round_at = null, used_at = null, read_on = null, tries = 0, asked_at = null, read_worker = null, reading_until = null, read_problem = null, updated_at = clock_timestamp() where x.id = l.id returning * into l;
  v_name := private.fin_link_blocked(l.id);
  if v_name is not null and (l.split_id is not null or l.all_at is not null) then raise exception '%', replace(v_name, ' no longer belongs to ', ' does not belong to ') using errcode = '22023'; end if;
  perform private.fin_audit(p_org, 'update', 'fin_links', l.id, array['split']);
  return l.updated_at::text;
exception
  when unique_violation or invalid_text_representation or check_violation then raise exception 'Choose from the list.' using errcode = '22023';
end;
$$;

create function private.fin_link_asks_a_day() returns integer language sql immutable set search_path = '' as $$ select 10; $$;
create function private.fin_link_read_every() returns interval language sql immutable set search_path = '' as $$ select interval '10 minutes'; $$;

-- "Read now": counted here, read by the Edge Function afterwards. Shows nothing, so pay access is not asked. 10 times a day.
create function public.fin_link_read_now(p_org uuid, p_link uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; v_name text; v_closed boolean; v_today date := (now() at time zone 'Europe/London')::date;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  select * into l from private.fin_links x where x.id = p_link and x.organisation_id = p_org and x.status <> 'disconnected' for update;
  if l.id is null then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  perform private.fin_link_check_on(p_org, l.provider);
  if l.status = 'sign_in_again' then raise exception 'Sign in again first. Until then there is nothing to read.' using errcode = '22023'; end if;
  select c.name, c.archived_at is not null into v_name, v_closed from private.fin_companies c where c.id = l.company_id;
  if v_closed then raise exception '% is closed, so its accounts are not read any more.', v_name using errcode = '22023'; end if;
  if l.read_worker is not null and l.reading_until > now() then
    raise exception 'The accounts are being read at this moment. Look at the page again in a few minutes.' using errcode = '22023', hint = 'fin_link_read_now';
  end if;
  if l.asked_at > now() - private.fin_link_read_every() then
    raise exception 'The accounts were read a moment ago. You can read them again at %.', to_char((l.asked_at + private.fin_link_read_every()) at time zone 'Europe/London', 'HH24:MI') using errcode = '22023', hint = 'fin_link_read_now';
  end if;
  if l.asks_on = v_today and l.asks >= private.fin_link_asks_a_day() then
    raise exception 'The accounts of % were read % times today, which is the most for one day. They are read again tonight.', v_name, l.asks using errcode = '22023', hint = 'fin_link_read_now';
  end if;
  update private.fin_links x set asked_at = now(), asks = case when x.asks_on = v_today then x.asks else 0 end + 1, asks_on = v_today where x.id = l.id;
end;
$$;

-- For the Edge Function only -----------------------------------------------------------------------------------------------------------------------

-- Whether the night may read this company: once, and after a fault again later, three times at most.
create function private.fin_link_due(l private.fin_links)
returns boolean
language sql stable security definer set search_path = '' as $$
  select l.status = 'connected' and l.read_on is distinct from d.today and (l.reading_until is null or l.reading_until <= now()) and (l.tried_on is distinct from d.today or l.tries < 3)
    and not exists (select 1 from private.fin_companies c where c.id = l.company_id and c.archived_at is not null) and private.fin_link_off(l.organisation_id, l.provider) is null
  from (select (now() at time zone 'Europe/London')::date as today) d;
$$;

-- For the schedule: a job for each company that is due, 20 at most, and one call for each job with its id and nothing else. Returns how many.
create function private.fin_link_night()
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url'); v_job uuid; v_n integer := 0; x record;
begin
  if v_url is null then return 0; end if;
  for x in
    select l.id from private.fin_links l where (l.job_id is null or l.job_at <= now() - interval '5 minutes') and private.fin_link_due(l)
    order by l.read_at nulls first, l.id limit 20 for update of l skip locked
  loop
    update private.fin_links l set job_id = gen_random_uuid(), job_at = now() where l.id = x.id returning l.job_id into v_job;
    perform net.http_post(url := v_url || '/fin-accounts', body := jsonb_build_object('action', 'nightly', 'job', v_job), headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 5000);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- A company to read: this one (a person asked), or the one of a job of the night, which is then used. null: there is none. One worker, for 10 minutes.
-- Months: the last 14, closed ones last (they are only compared), then those that were read longest ago. When a reading did not get to its end, only those that it had
-- not asked for yet: it goes on for two days, and when a person asks for an hour. "months" is then maybe empty, and the company is read.
-- options: the parts of the split that belong to a property. One that is no longer in the accounting software must not become "not split" by itself.
create function public.fin_link_claim(p_worker text, p_link uuid default null, p_job uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; v_today date := (now() at time zone 'Europe/London')::date; v_month date := date_trunc('month', now() at time zone 'Europe/London')::date;
begin
  if coalesce(char_length(p_worker), 0) not between 1 and 200 then raise exception 'A worker has a name.' using errcode = '22023'; end if;
  if (p_link is null) = (p_job is null) then return null; end if;
  if p_job is not null then
    update private.fin_links x set job_id = null where x.job_id = p_job and x.job_at > now() - interval '5 minutes' returning x.* into l;
    if l.id is null or not private.fin_link_due(l) then return null; end if;
  else
    select x.* into l from private.fin_links x join private.fin_companies c on c.id = x.company_id
    where x.id = p_link and x.status = 'connected' and c.archived_at is null and private.fin_link_off(x.organisation_id, x.provider) is null and (x.read_worker is null or x.reading_until <= now())
    for update of x skip locked;
  end if;
  if l.id is null then return null; end if;
  update private.fin_links x set read_worker = p_worker, reading_until = now() + interval '10 minutes', tries = case when x.tried_on = v_today then x.tries else 0 end + 1, tried_on = v_today,
    round_at = case when x.round_at > clock_timestamp() - case when p_job is null then interval '1 hour' else interval '2 days' end then x.round_at else clock_timestamp() end where x.id = l.id returning * into l;
  return jsonb_build_object('link', l.id, 'provider', l.provider, 'split', l.split_id, 'months', (
    select coalesce(jsonb_agg(to_char(g.m, 'YYYY-MM') order by g.closed, r.read_at nulls first, g.m desc), '[]')
    from (select d::date as m, not exists (
            select 1 from (select null::uuid as place union select l.all_at union select s.location_id from private.fin_link_splits s where s.link_id = l.id) p
            where not exists (select 1 from private.fin_latest_months(l.organisation_id) k where k.location_id is not distinct from p.place and k.month = d::date and k.status = 'locked')) as closed
          from generate_series(v_month - interval '13 months', v_month, interval '1 month') d) g
    left join private.fin_link_reads r on r.link_id = l.id and r.month = g.m where r.tried_at is null or r.tried_at < l.round_at),
    'options', (select coalesce(jsonb_agg(s.option_id order by s.option_id), '[]') from private.fin_link_splits s where s.link_id = l.id));
end;
$$;

-- One month. p_rows: [{id, name, section, option, pence}] as the report shows them; p_own_pence: its net profit, asked for without the split. Or p_problem.
-- gone: stop (ended, switched off, split changed, or another worker). Otherwise empty, same, changed, used or the problem.
create function public.fin_link_save_read(p_link uuid, p_worker text, p_month date, p_rows jsonb, p_own_pence bigint, p_problem text default null)
returns text
language plpgsql security definer set search_path = '' set enable_nestloop = off as $$
declare l private.fin_links; r private.fin_link_reads; v_rows jsonb; v_sum numeric; v_stamp text; v_bad boolean; v_problem text := p_problem;
begin
  select * into l from private.fin_links x where x.id = p_link;
  if l.id is null then return 'gone'; end if;
  perform private.fin_lock(l.organisation_id);
  select * into l from private.fin_links x where x.id = p_link for update;
  if l.status is distinct from 'connected' or l.read_worker is distinct from p_worker or private.fin_link_off(l.organisation_id, l.provider) is not null then return 'gone'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'That is not a month.' using errcode = '22023'; end if;
  if v_problem is null then
    begin
      with a as materialized (
        -- the currency line has one and the same id in every organisation of Xero
        select s.location_id, l.all_at, case when x.id = 'FXGROUPID' then x.id || '/' || l.external_id else x.id end as id, x.name, x.section, x.option, x.pence, case when x.section in ('income', 'other_income') then x.pence else -x.pence end as effect
        from jsonb_to_recordset(p_rows) x(id text, name text, section text, option text, pence bigint)
        left join private.fin_link_splits s on s.link_id = l.id and l.split_id is not null and s.option_id = x.option
      ), g as materialized (
        -- a split shows every account in every column: 0.00 there says nothing about that property
        select coalesce(a.location_id, a.all_at) as place, a.id, min(a.name) as name, min(a.section) as section, sum(a.effect) as pence, count(distinct (a.name, a.section)) as kinds
        from a where l.split_id is null or a.pence <> 0 group by 1, 2
      )
      select coalesce((select jsonb_agg(jsonb_build_object('place', g.place, 'key', g.id, 'name', left(g.name, 200), 'section', g.section, 'pence', g.pence::bigint) order by g.place nulls first, g.id collate "C") from g), '[]'),
        coalesce((select sum(g.pence) from g), 0), (select md5(string_agg(concat_ws('=', g.place, g.id, g.pence), ',' order by g.place nulls first, g.id collate "C")) from g),
        jsonb_typeof(p_rows) is distinct from 'array' or p_own_pence is null
          or exists (select 1 from a where a.id is null or a.name is null or a.pence is null or char_length(a.id) not between 1 and 450 or a.name = '' or a.section is null or a.section not in ('income', 'cost_of_sales', 'other_income', 'expenses')
                     or (l.split_id is null and a.option is not null))
          or exists (select 1 from g where g.kinds > 1 or g.pence not between -100000000000 and 100000000000) or (select count(*) from g) > 5000
          or (l.split_id is null and (select count(*) from a) <> (select count(*) from g))
      into v_rows, v_sum, v_stamp, v_bad;
      if v_bad then v_problem := 'unreadable'; end if;
    exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range then v_problem := 'unreadable';
    end;
  end if;
  if v_problem is null and v_sum <> p_own_pence then v_problem := 'does_not_add_up'; end if;
  insert into private.fin_link_reads (link_id, organisation_id, month, tried_at) values (l.id, l.organisation_id, p_month, clock_timestamp()) on conflict (link_id, month) do update set tried_at = excluded.tried_at;
  select * into r from private.fin_link_reads x where x.link_id = l.id and x.month = p_month for update;
  if v_problem is not null then
    update private.fin_link_reads x set problem = v_problem, difference_pence = case when v_problem = 'does_not_add_up' then v_sum - p_own_pence end where x.id = r.id;
    return v_problem;
  end if;
  v_stamp := coalesce(v_stamp, '');
  update private.fin_link_reads x set rows = v_rows, own_pence = p_own_pence, stamp = v_stamp, read_at = now(), changed_at = case when x.stamp = v_stamp then x.changed_at else now() end, problem = null, difference_pence = null where x.id = r.id;
  if private.fin_link_use_alone(r.id) then return 'used'; end if;
  return case when r.stamp = v_stamp then 'same' when v_rows = '[]' then 'empty' else 'changed' end;
end;
$$;

-- The end of a reading, whole or not. After a fault nobody tries for half an hour, except a person. Switched off or ended meanwhile: that is no reading.
create function public.fin_link_read_done(p_link uuid, p_worker text, p_problem text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; v_problem text := p_problem;
begin
  select * into l from private.fin_links x where x.id = p_link and x.read_worker = p_worker for update;
  if l.id is null then return false; end if;
  if v_problem is null and (l.status <> 'connected' or private.fin_link_off(l.organisation_id, l.provider) is not null) then v_problem := 'stopped'; end if;
  update private.fin_links x set read_worker = null, read_problem = v_problem, reading_until = case when v_problem is not null then now() + interval '30 minutes' end,
    round_at = case when v_problem is not null then x.round_at end, read_at = case when v_problem is null then now() else x.read_at end,
    read_on = case when v_problem is null then (now() at time zone 'Europe/London')::date else x.read_on end
  where x.id = l.id;
  return true;
end;
$$;

revoke all on function private.tg_fin_link_reads_gone(), private.fin_import_current(uuid, uuid, uuid, boolean), private.fin_accounts_are_part(uuid, uuid, date), private.fin_part_companies(uuid, date), private.fin_part_rows(uuid, uuid, date, date),
  private.fin_asset_rows(uuid, uuid, date, uuid[]), private.fin_cost_rows(uuid, uuid, date, uuid[]), private.fin_counting_costs(uuid, uuid, date), private.fin_import_run(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, integer, uuid, boolean, date), private.fin_link_parts(uuid, date), private.fin_link_blocked(uuid, date), private.fin_link_seen(uuid),
  private.fin_link_apply(uuid, jsonb, jsonb), private.fin_link_use_alone(uuid), private.fin_link_read_every(), private.fin_link_asks_a_day(), private.fin_link_due(private.fin_links), private.fin_link_night() from public, anon, authenticated, service_role;
revoke all on function public.fin_use_read(uuid, uuid, text, jsonb, jsonb), public.fin_link_waiting(uuid), public.fin_link_read_accounts(uuid, uuid), public.fin_link_places(uuid, date), public.fin_link_split(uuid, uuid, text, jsonb),
  public.fin_link_read_now(uuid, uuid) from public, anon, service_role;
grant execute on function public.fin_use_read(uuid, uuid, text, jsonb, jsonb), public.fin_link_waiting(uuid), public.fin_link_read_accounts(uuid, uuid), public.fin_link_places(uuid, date), public.fin_link_split(uuid, uuid, text, jsonb),
  public.fin_link_read_now(uuid, uuid) to authenticated;
revoke all on function public.fin_link_claim(text, uuid, uuid), public.fin_link_save_read(uuid, text, date, jsonb, bigint, text), public.fin_link_read_done(uuid, text, text) from public, anon, authenticated;
grant execute on function public.fin_link_claim(text, uuid, uuid), public.fin_link_save_read(uuid, text, date, jsonb, bigint, text), public.fin_link_read_done(uuid, text, text) to service_role;
