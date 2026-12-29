-- Taventra Hub · The Statement of Trade Union Rights: the official words, the business's own details, and who was given it
-- (plan "HR: the 7 pillars", task 3).
--
-- The words are the government's: "Standardised statement to inform workers of their right to join a trade union", web version,
-- https://www.gov.uk/government/publications/inform-workers-of-their-right-to-join-a-trade-union-standardised-statement
-- (published 16/11/2026, updated 25/11/2026; read 29/12/2026). Made from the published page by a script and compared word by word
-- with the page and with the Word file; the instructions in square brackets are kept in the store and never shown to staff.
-- Contains public sector information licensed under the Open Government Licence v3.0.
-- How and when it is given: "Informing workers of their right to join a trade union", gov.uk, under section 136A of the Trade Union and
-- Labour Relations (Consolidation) Act 1992 and the Statement of Trade Union Rights Regulations 2026:
--   * new workers, from 01/01/2027: directly, with the written statement of employment particulars;
--   * people already employed: between 01/01/2027 and 05/04/2027, then once in every year from 6 April to 5 April;
--   * when the unions or access agreements change: the whole new statement within one calendar month, counted from the day of the change.
-- Nothing here asks which union a person belongs to, or whether they belong to one.
-- Whether giving it in the app counts as "electronic means" is a question for a solicitor. Great Britain only.
-- Test: supabase/tests/hr_statements_test.sql.
insert into private.hr_log_actions (action) values ('save_union_details'), ('give_union_statement'), ('view_union_list') on conflict do nothing;

-- Taventra's own data, the same for every business. A new official text is a new row in a new migration.
create table private.hr_statements (
  version integer primary key,
  source text not null,
  published_on date not null,
  read_on date not null,
  valid_from date not null,
  blocks jsonb not null          -- {t: h2|h3|p|li, text: as published, use?: instruction|employer|unions|access_unions|link, case?: which option it belongs to}
);

-- The statement of one business, as it stands from a day. Never changed: a new one follows it.
create table private.hr_statement_editions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  number integer not null,
  version integer not null references private.hr_statements (version),
  employer text not null check (char_length(employer) between 2 and 160),
  unions jsonb not null,          -- [{name, covers, email, phone, address}]
  access_unions jsonb not null,   -- [{name, email, phone, address}]
  content jsonb not null,         -- what a person reads: [{t, text, url?}]
  changed_on date not null,
  give_again boolean not null,    -- the unions or agreements changed: people who had an earlier one get this one
  confirmed_by uuid references public.profiles (id) on delete set null,
  confirmed_at timestamptz not null default now(),
  unique (organisation_id, number),
  unique (id, organisation_id)
);
create index hr_statement_editions_version_idx on private.hr_statement_editions (version);
create index hr_statement_editions_confirmed_by_idx on private.hr_statement_editions (confirmed_by);

create table private.hr_statement_given (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  edition_id uuid not null,
  how text not null check (how in ('app', 'paper', 'post')),
  given_on date not null,
  opened_at timestamptz,
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (membership_id, edition_id, given_on, how),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (edition_id, organisation_id) references private.hr_statement_editions (id, organisation_id) on delete cascade
);
create index hr_statement_given_member_idx on private.hr_statement_given (membership_id, organisation_id);
create index hr_statement_given_org_idx on private.hr_statement_given (organisation_id);
create index hr_statement_given_edition_idx on private.hr_statement_given (edition_id, organisation_id);
create index hr_statement_given_recorded_by_idx on private.hr_statement_given (recorded_by);

alter table private.hr_statements enable row level security;
alter table private.hr_statement_editions enable row level security;
alter table private.hr_statement_given enable row level security;
revoke all on private.hr_statements, private.hr_statement_editions, private.hr_statement_given from public, anon, authenticated;

create function private.tg_hr_statement_kept()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'hr_statement_given' then
    if (to_jsonb(new) - 'opened_at' - 'recorded_by') = (to_jsonb(old) - 'opened_at' - 'recorded_by') then return new; end if;
  elsif (to_jsonb(new) - 'confirmed_by') = (to_jsonb(old) - 'confirmed_by') then
    return new;
  end if;
  raise exception 'A statement that was given does not change.' using errcode = 'P0001';
end;
$$;
create trigger hr_statements_kept before update on private.hr_statements for each row execute function private.tg_hr_statement_kept();
create trigger hr_statement_editions_kept before update on private.hr_statement_editions for each row execute function private.tg_hr_statement_kept();
create trigger hr_statement_given_kept before update on private.hr_statement_given for each row execute function private.tg_hr_statement_kept();

insert into private.hr_statements (version, source, published_on, read_on, valid_from, blocks) values (1,
  'https://www.gov.uk/government/publications/inform-workers-of-their-right-to-join-a-trade-union-standardised-statement', '2026-11-16', '2026-12-29', '2027-01-01', $official$[
  {"t": "p", "text": "[Instructions and options for employers completing this statement are in square brackets.]", "use": "instruction"},
  {"t": "h2", "text": "Your right to join a trade union"},
  {"t": "p", "text": "You have the right to choose whether to join a trade union.  This right is protected under UK law."},
  {"t": "p", "text": "This statement explains your right to choose whether to join a trade union. It sets out information to help you understand that right and how it may apply in your workplace."},
  {"t": "p", "text": "The statement provides general information about trade unions, their role and activities, and rights in relation to trade union membership. Where there are one or more trade unions which are recognised by, or have a statutory access agreement with, your employer, further information is also provided about those trade unions."},
  {"t": "p", "text": "This statement is not intended to be an exhaustive account of all rights, responsibilities, or circumstances in relation to trade union membership."},
  {"t": "h2", "text": "What is a trade union?"},
  {"t": "p", "text": "Trade unions are organisations made up wholly or mainly of workers. They represent workers and the interests of their members in discussions and negotiations with employers."},
  {"t": "h2", "text": "Trade union activities"},
  {"t": "p", "text": "Trade unions can be involved in a range of activities, which may vary depending on the circumstances. Some activities relate to trade union membership, while others depend on whether a trade union is recognised by an employer."},
  {"t": "h3", "text": "Support provided to members"},
  {"t": "p", "text": "Trade unions provide services to their members. These may include:"},
  {"t": "li", "text": "providing advice or representation in disciplinary and grievance procedures"},
  {"t": "li", "text": "discussing access to training, skills development and career progression"},
  {"t": "li", "text": "raising concerns, providing advice and promoting equality issues at work"},
  {"t": "h3", "text": "Support provided in workplaces with a recognised trade union"},
  {"t": "p", "text": "A recognised trade union is a trade union that the employer has recognised for the purpose of collective bargaining. Collective bargaining is the process by which a recognised trade union negotiates collective agreements with employers on behalf of workers. Recognition may apply only in relation to certain groups of workers, grades or locations."},
  {"t": "p", "text": "When a trade union is recognised by an employer, it may:"},
  {"t": "li", "text": "negotiate collective agreements with employers on matters such as pay, hours, holidays and other working conditions"},
  {"t": "li", "text": "consult with employers about significant workplace changes, such as large-scale restructuring exercises, including redundancy"},
  {"t": "li", "text": "represent workers collectively in discussions about workplace policies and practices"},
  {"t": "li", "text": "engage with employers on health and safety matters"},
  {"t": "p", "text": "Trade unions may charge a membership fee, which may vary depending on income or circumstances."},
  {"t": "h2", "text": "Recognised trade union(s)"},
  {"t": "p", "text": "[Use one of the two following options to tell workers information about trade unions recognised by the employer or to tell workers that the employer does not recognise any trade union:]", "use": "instruction"},
  {"t": "p", "text": "[Either (where the employer recognises at least one trade union):]", "use": "instruction", "case": "recognised"},
  {"t": "p", "text": "Where your employer recognises one or more trade unions, in any part of its organisation, further information is provided below.", "case": "recognised"},
  {"t": "p", "text": "[Insert name of employer] recognises and works with the following trade union(s) for the purposes of collective bargaining:", "use": "employer", "case": "recognised"},
  {"t": "p", "text": "[Insert list of recognised trade union(s).]", "use": "unions", "case": "recognised"},
  {"t": "p", "text": "[For each recognised trade union, specify or summarise which categories of staff and workplaces are covered by each recognition arrangement.]", "use": "instruction", "case": "recognised"},
  {"t": "p", "text": "[For each recognised trade union and if provided by the trade union for this purpose, insert at least two of the following contact details, all such details to be general and not individual: (1) email address; (2) telephone number; (3) physical office location or address.]", "use": "instruction", "case": "recognised"},
  {"t": "p", "text": "[Or (where no trade union is recognised by the employer):]", "use": "instruction", "case": "not_recognised"},
  {"t": "p", "text": "[Insert name of employer] does not currently recognise any trade union for the purposes of collective bargaining.", "use": "employer", "case": "not_recognised"},
  {"t": "h2", "text": "Statutory access agreements"},
  {"t": "p", "text": "[Use one of the two following options to tell workers information about statutory access agreements with trade unions or to tell workers that the employer does not have a statutory access agreement with any trade union:]", "use": "instruction"},
  {"t": "p", "text": "[Either (where the employer has at least one statutory access agreement with a trade union):]", "use": "instruction", "case": "access"},
  {"t": "p", "text": "Statutory access agreements provide for trade union officials to enter a workplace, communicate with workers, or both, for specified purposes.", "case": "access"},
  {"t": "p", "text": "Where your employer has a statutory access agreement with one or more trade unions, in any part of its organisation, further information is provided below.", "case": "access"},
  {"t": "p", "text": "[Insert name of employer] has a statutory access agreement with the following trade union(s):", "use": "employer", "case": "access"},
  {"t": "p", "text": "[Insert list of trade union(s) that are parties to statutory access agreements.]", "use": "access_unions", "case": "access"},
  {"t": "p", "text": "[For each such trade union and if provided by the trade union for this purpose, insert at least two of the following contact details, all such details to be general and not individual: (1) email address; (2) telephone number; (3) physical office location or address.]", "use": "instruction", "case": "access"},
  {"t": "p", "text": "[Or (where the employer has no statutory access agreement with a trade union):]", "use": "instruction", "case": "no_access"},
  {"t": "p", "text": "[Insert name of employer] does not currently have a statutory access agreement with any trade union.", "use": "employer", "case": "no_access"},
  {"t": "h2", "text": "Finding a trade union"},
  {"t": "p", "text": "If you choose to join a trade union, you have the right to apply to join a trade union of your choice. Some trade unions focus on particular sectors, professions or types of work."},
  {"t": "p", "text": "Information about trade unions, including the Certification Officer’s list of trade unions, is publicly available from the Certification Officer, the independent statutory regulator of trade unions."},
  {"t": "h3", "text": "Certification Officer’s list of trade unions:"},
  {"t": "p", "text": "[Use at least one of the two following options to enable workers to see the Certification Officer’s list of trade unions. Where the first option is used, there are two alternatives because the precise text of the statement will be different depending on whether the statement is sent or made available by electronic means or is sent or made available other than by electronic means:]", "use": "instruction"},
  {"t": "p", "text": "[Either (where the employer provides details of the Certification Officer’s webpage containing the list of trade unions):]", "use": "instruction"},
  {"t": "p", "text": "[Where the statement is sent or made available by electronic means: insert hyperlink to, and the following webpage address of, the Certification Officer’s list of trade unions: https://www.gov.uk/certification-officer-list-of-trade-unions.]", "use": "link"},
  {"t": "p", "text": "[Where the statement is sent or made available other than by electronic means: insert the following webpage address of the Certification Officer’s list of trade unions: https://www.gov.uk/certification-officer-list-of-trade-unions.]", "use": "instruction"},
  {"t": "p", "text": "[And / or (where the employer provides the Certification Officer’s list of trade unions alongside the statement):]", "use": "instruction", "case": "list_alongside"},
  {"t": "p", "text": "The Certification Officer’s list of trade unions is provided alongside this statement.", "case": "list_alongside"},
  {"t": "h2", "text": "Trade union membership and your rights"},
  {"t": "p", "text": "Workers have certain employment rights in relation to trade union membership, some of which are briefly summarised here."},
  {"t": "p", "text": "These rights include the right to choose whether to join a trade union and whether to remain a member."},
  {"t": "p", "text": "These rights also include that it is unlawful for an employer to dismiss an employee because they are, or are not, a member of a trade union, or because they take part in trade union activities at an appropriate time. An employer must also not subject a worker to a detriment (that is, treat them unfavourably) because of:"},
  {"t": "li", "text": "trade union membership or non-membership"},
  {"t": "li", "text": "taking part in trade union activities at an appropriate time"},
  {"t": "li", "text": "using trade union services at an appropriate time"},
  {"t": "p", "text": "Further information on joining a trade union and your employment rights in relation to trade union membership is publicly available."}
]$official$);

-- The statement as a person reads it: the published words, the employer's name, the unions, without the instructions.
create function private.hr_statement_text(p_version integer, p_employer text, p_unions jsonb, p_access jsonb)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with b as (
    select x.i, x.b ->> 't' as t, x.b ->> 'text' as txt, x.b ->> 'use' as use, x.b ->> 'case' as c
    from private.hr_statements s cross join lateral jsonb_array_elements(s.blocks) with ordinality x(b, i) where s.version = p_version
  ), kept as (
    select b.i, 0::bigint as j, jsonb_build_object('t', b.t, 'text', replace(b.txt, '[Insert name of employer]', p_employer)) as out
    from b where b.use is distinct from 'instruction' and coalesce(b.use, 'employer') = 'employer'
      and (b.c is null or b.c = case when jsonb_array_length(p_unions) > 0 then 'recognised' else 'not_recognised' end
                       or b.c = case when jsonb_array_length(p_access) > 0 then 'access' else 'no_access' end)
    union all
    select b.i, 0, jsonb_build_object('t', 'link', 'text', 'https://www.gov.uk/certification-officer-list-of-trade-unions') from b where b.use = 'link'
    union all
    select b.i, u.j, jsonb_build_object('t', 'union') || u.u
    from b cross join lateral jsonb_array_elements(case b.use when 'unions' then p_unions else p_access end) with ordinality u(u, j)
    where b.use in ('unions', 'access_unions')
  )
  select coalesce(jsonb_agg(out order by i, j), '[]'::jsonb) from kept;
$$;

create function private.hr_union_rows(p jsonb, p_covers boolean)
returns jsonb
language plpgsql immutable set search_path = '' as $$
declare x jsonb; v_out jsonb := '[]'; r jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 20 then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  for x in select v from jsonb_array_elements(p) with ordinality a(v, i) order by i loop
    if jsonb_typeof(x) <> 'object' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    r := jsonb_build_object('name', btrim(coalesce(x ->> 'name', '')), 'email', btrim(coalesce(x ->> 'email', '')), 'phone', btrim(coalesce(x ->> 'phone', '')),
           'address', btrim(coalesce(x ->> 'address', ''))) || case when p_covers then jsonb_build_object('covers', btrim(coalesce(x ->> 'covers', ''))) else '{}'::jsonb end;
    if char_length(r ->> 'name') not between 2 and 160 then raise exception 'Give the name of each union.' using errcode = 'P0001'; end if;
    if p_covers and char_length(r ->> 'covers') not between 2 and 600 then
      raise exception 'Say which staff and workplaces each recognised union covers.' using errcode = 'P0001';
    end if;
    if (r ->> 'email' <> '' and r ->> 'email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') or char_length(r ->> 'email') > 200
       or char_length(r ->> 'phone') > 40 or char_length(r ->> 'address') > 300 then raise exception 'Please check the contact details of the union.' using errcode = 'P0001'; end if;
    if (r ->> 'email' <> '')::int + (r ->> 'phone' <> '')::int + (r ->> 'address' <> '')::int = 1 then
      raise exception 'Give at least two ways to contact each union, or none if the union gave you none.' using errcode = 'P0001';
    end if;
    v_out := v_out || jsonb_build_array(r);
  end loop;
  return v_out;
end;
$$;

-- Where everybody stands on a day. Leavers and agency workers are left out.
create function private.hr_statement_people(p_org uuid, p_today date)
returns table (membership_id uuid, new_worker boolean, given_on date, how text, opened_at timestamptz, due_on date, needs boolean, can_give boolean)
language sql stable security definer set search_path = '' as $$
  with cyc as (
    select case when p_today <= date '2027-04-05' then date '2027-01-01'
                when to_char(p_today, 'MMDD') >= '0406' then make_date(extract(year from p_today)::int, 4, 6)
                else make_date(extract(year from p_today)::int - 1, 4, 6) end as from_on
  ), c as (
    select from_on, make_date(extract(year from from_on)::int + case when from_on = date '2027-01-01' then 0 else 1 end, 4, 5) as to_on from cyc
  ), again as (
    select e.number, e.changed_on from private.hr_statement_editions e where e.organisation_id = p_org and e.give_again order by e.number desc limit 1
  ), who as (
    select m.id, coalesce(m.starts_on >= date '2027-01-01', false) as is_new, m.starts_on, l.given_on, l.how, l.opened_at, l.number
    from public.memberships m
    left join public.staff_profiles s on s.membership_id = m.id
    left join lateral (
      select g.given_on, g.how, g.opened_at, e.number from private.hr_statement_given g join private.hr_statement_editions e on e.id = g.edition_id
      where g.membership_id = m.id order by g.given_on desc, e.number desc, g.created_at desc limit 1
    ) l on true
    where m.organisation_id = p_org and m.deleted_at is null and (m.ends_on is null or m.ends_on >= p_today) and s.employment_type is distinct from 'agency'
  ), due as (
    select w.*, case
      when w.given_on is null and w.is_new then w.starts_on
      when w.number < (select number from again) then least(((select changed_on from again) + interval '1 month')::date - 1, c.to_on)
      when w.given_on is null or (w.given_on < c.from_on and not (w.is_new and w.starts_on between c.from_on and c.to_on)) then c.to_on
      end as due_on
    from who w cross join c
  )
  select d.id, d.is_new, d.given_on, d.how, d.opened_at, d.due_on, d.due_on is not null, d.is_new or p_today >= date '2027-01-01' from due d;
$$;

create function public.hr_save_union_details(p_org uuid, p_seen integer, p_employer text, p_unions jsonb, p_access jsonb, p_changed_on date default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_last private.hr_statement_editions;
  v_unions jsonb; v_access jsonb; v_version integer; v_day date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change the union statement.' using errcode = '42501';
  end if;
  perform 1 from public.organisations where id = p_org for update;
  select * into v_last from private.hr_statement_editions e where e.organisation_id = p_org order by e.number desc limit 1;
  if coalesce(v_last.number, 0) is distinct from p_seen then
    raise exception 'Somebody else changed this in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_employer, ''))) not between 2 and 160 then raise exception 'Give the name of the employer.' using errcode = 'P0001'; end if;
  v_unions := private.hr_union_rows(p_unions, true);
  v_access := private.hr_union_rows(p_access, false);
  v_day := coalesce(p_changed_on, private.org_today(p_org));
  if v_day > private.org_today(p_org) or v_day < private.org_today(p_org) - 366 then
    raise exception 'The day of the change can''t be in the future or more than a year ago.' using errcode = 'P0001';
  end if;
  select max(s.version) into v_version from private.hr_statements s;
  if v_last.id is not null and (v_last.version, v_last.employer, v_last.unions, v_last.access_unions) = (v_version, btrim(p_employer), v_unions, v_access) then return; end if;
  insert into private.hr_statement_editions (organisation_id, number, version, employer, unions, access_unions, content, changed_on, give_again, confirmed_by)
  values (p_org, coalesce(v_last.number, 0) + 1, v_version, btrim(p_employer), v_unions, v_access,
          private.hr_statement_text(v_version, btrim(p_employer), v_unions, v_access), v_day,
          v_last.id is not null and (v_last.unions, v_last.access_unions) is distinct from (v_unions, v_access), (select auth.uid()));
  perform private.hr_log(p_org, null, 'save_union_details', jsonb_build_object('number', coalesce(v_last.number, 0) + 1));
end;
$$;

create function private.hr_give_statement_to(p_org uuid, p_members uuid[], p_how text, p_on date, p_today date)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_edition private.hr_statement_editions;
  r record;
  n integer := 0;
begin
  select * into v_edition from private.hr_statement_editions e where e.organisation_id = p_org order by e.number desc limit 1;
  if v_edition.id is null then raise exception 'Check the union details first.' using errcode = 'P0001'; end if;
  for r in select p.membership_id, p.new_worker, m.user_id from private.hr_statement_people(p_org, p_today) p
           join public.memberships m on m.id = p.membership_id where p.membership_id = any (p_members) order by p.membership_id loop
    if not r.new_worker and p_on < date '2027-01-01' then
      raise exception 'People who already work for you get the statement from 01/01/2027.' using errcode = 'P0001';
    end if;
    insert into private.hr_statement_given (organisation_id, membership_id, edition_id, how, given_on, recorded_by)
    values (p_org, r.membership_id, v_edition.id, p_how, p_on, (select auth.uid())) on conflict do nothing;
    if found then
      n := n + 1;
      perform private.hr_log(p_org, r.membership_id, 'give_union_statement', jsonb_build_object('how', p_how));
      if p_how = 'app' then
        perform private.notify(p_org, r.user_id, 'hr.union', 'Your right to join a trade union', 'Your employer has given you a statement to read.', '/me/union-statement', true);
      end if;
    end if;
  end loop;
  return n;
end;
$$;

create function public.hr_give_statement(p_org uuid, p_members uuid[], p_how text, p_on date default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_today date; v_on date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot give the union statement.' using errcode = '42501'; end if;
  if p_members is null or cardinality(p_members) not between 1 and 5000 then raise exception 'Choose who gets it.' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(p_members) x where x is null or x not in (select private.rls_manageable_members('hr.view'))
               or not exists (select 1 from public.memberships m where m.id = x and m.organisation_id = p_org)) then
    raise exception 'You cannot give the union statement to all of these people.' using errcode = '42501';
  end if;
  if p_how is null or p_how not in ('app', 'paper', 'post') then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  v_today := private.org_today(p_org);
  v_on := case when p_how = 'app' then v_today else p_on end;
  if v_on is null then raise exception 'Say on which day it was given.' using errcode = 'P0001'; end if;
  if v_on > v_today or v_on < v_today - 400 then raise exception 'The day can''t be in the future or more than a year ago.' using errcode = 'P0001'; end if;
  return private.hr_give_statement_to(p_org, p_members, p_how, v_on, v_today);
end;
$$;

-- With a contract to sign. given; not_ready: the details were never checked; null: this person isn't due one with a contract.
create function private.hr_statement_with_contract(p_org uuid, p_membership uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_today date := private.org_today(p_org);
begin
  if not exists (select 1 from private.hr_statement_people(p_org, v_today) p where p.membership_id = p_membership and p.can_give and p.needs) then return null; end if;
  if not exists (select 1 from private.hr_statement_editions e where e.organisation_id = p_org) then return 'not_ready'; end if;
  perform private.hr_give_statement_to(p_org, array[p_membership], 'app', v_today, v_today);
  return 'given';
end;
$$;

create function public.hr_statement_list(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_today date; v_out jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see the union statement.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  select jsonb_build_object('today', v_today, 'can_edit', private.has_permission(p_org, 'locations.access_all'),
    'official', (select jsonb_build_object('version', s.version, 'source', s.source, 'published_on', s.published_on, 'read_on', s.read_on)
                 from private.hr_statements s order by s.version desc limit 1),
    'edition', (select jsonb_build_object('number', e.number, 'version', e.version, 'employer', e.employer, 'unions', e.unions, 'access_unions', e.access_unions,
                  'content', e.content, 'changed_on', e.changed_on, 'confirmed_at', e.confirmed_at)
                from private.hr_statement_editions e where e.organisation_id = p_org order by e.number desc limit 1),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', x.membership_id, 'name', private.person_name(p.preferred_name, p.full_name),
                  'given_on', x.given_on, 'how', x.how, 'opened', x.opened_at is not null, 'due_on', x.due_on, 'needs', x.needs, 'can_give', x.can_give)
                  order by lower(private.person_name(p.preferred_name, p.full_name)), x.membership_id), '[]'::jsonb)
               from private.hr_statement_people(p_org, v_today) x
               join public.memberships m on m.id = x.membership_id left join public.profiles p on p.id = m.user_id
               where x.membership_id in (select private.rls_manageable_members('hr.view')))) into v_out;
  perform private.hr_log(p_org, null, 'view_union_list', null);
  return v_out;
end;
$$;

-- The person's own: what they were given last. Opening it is remembered. Until something was given, there is nothing.
create function public.hr_my_statement(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_mid uuid := private.my_membership(p_org); v_id uuid; v_out jsonb;
begin
  if v_mid is null or not private.module_member(p_org, 'hr_pay') then return null; end if;
  select g.id, jsonb_build_object('content', e.content, 'given_on', g.given_on, 'how', g.how, 'employer', e.employer) into v_id, v_out
  from private.hr_statement_given g join private.hr_statement_editions e on e.id = g.edition_id
  where g.membership_id = v_mid order by g.given_on desc, e.number desc, g.created_at desc limit 1;
  update private.hr_statement_given set opened_at = now() where id = v_id and opened_at is null and how = 'app';
  return v_out;
end;
$$;

revoke all on function private.tg_hr_statement_kept(), private.hr_statement_text(integer, text, jsonb, jsonb), private.hr_union_rows(jsonb, boolean),
  private.hr_statement_people(uuid, date), private.hr_give_statement_to(uuid, uuid[], text, date, date), private.hr_statement_with_contract(uuid, uuid) from public, anon, authenticated;
revoke all on function public.hr_save_union_details(uuid, integer, text, jsonb, jsonb, date), public.hr_give_statement(uuid, uuid[], text, date),
  public.hr_statement_list(uuid), public.hr_my_statement(uuid) from public, anon;
grant execute on function public.hr_save_union_details(uuid, integer, text, jsonb, jsonb, date), public.hr_give_statement(uuid, uuid[], text, date),
  public.hr_statement_list(uuid), public.hr_my_statement(uuid) to authenticated;
