-- Roll back 20270211100020_fin_link_reads.sql. Roll back the later parts of Finance Part 5 first.
-- Accounts that came from a link stop counting and are deleted: what Taventra Hub recorded itself, or nothing, counts again in those months. A spreadsheet that they
-- replaced has to be uploaded again. Closed months keep their figures. Matches stay. Links and their keys are not touched.
do $p$
declare s text; v text; x record;
begin
  for x in select distinct i.organisation_id, i.month from private.fin_imports i where i.source = 'link' and i.ended_at is null loop
    perform private.fin_mark_stale(x.organisation_id, true, null, x.month, x.month);
  end loop;
  delete from private.fin_imports i where i.source = 'link';
  for x in select * from (values
    ('private.fin_account_rows(uuid,uuid,date)', $q$'ok', 'accounts'$q$, $q$'ok', case when i.part then 'accounts_part' else 'accounts' end$q$),
    ('private.fin_account_rows(uuid,uuid,date)', $q$group by i.location_id, i.month,$q$, $q$group by i.location_id, i.month, i.part,$q$),
    ('private.fin_work_out_month(uuid,uuid,date)', E'  if v_accounts and p_location is null then\n', E'  if v_accounts and p_location is null and not private.fin_accounts_are_part(p_org, null, m0) then\n'),
    ('private.fin_work_out_month(uuid,uuid,date)', E'    if v_accounts then\n      update private.fin_month_rows r set status = ''choose_source''', E'    if v_accounts and not private.fin_accounts_are_part(p_org, p_location, m0) then\n      update private.fin_month_rows r set status = ''choose_source'''),
    ('private.fin_budget_records(uuid,uuid,date)', $q$a.source ~ '^accounts'$q$, $q$a.source ~ '^accounts(?!_part$)'$q$),
    ('private.fin_cash_records(uuid,uuid,date,date)', $q$(a.r).source ~ '^accounts'$q$, $q$(a.r).source ~ '^accounts(?!_part$)'$q$),
    ('private.fin_cash_wages(uuid,uuid,date,date)', $q$a.source ~ '^accounts' and a.location_id is null$q$, $q$a.source ~ '^accounts(?!_part$)' and a.location_id is null$q$),
    ('public.fin_gross_profit(uuid,uuid,date)', $q$a.source ~ '^accounts'$q$, $q$a.source ~ '^accounts(?!_part$)'$q$),
    ('public.fin_profit_and_loss(uuid,uuid,date,date)', $q$a.source ~ '^accounts'$q$, $q$a.source ~ '^accounts(?!_part$)'$q$),
    ('public.fin_unentered(uuid,uuid,date,date)', $q$k.source ~ '^accounts'$q$, $q$k.source ~ '^accounts(?!_part$)'$q$),
    ('public.fin_accounts_places(uuid,date)', 'select i.location_id from private.fin_imports i', 'select distinct i.location_id from private.fin_imports i')) y(f, a, b) loop
    s := pg_get_functiondef(x.f::regprocedure);
    v := replace(s, x.b, x.a);
    if v = s then raise exception '% has changed: read it again.', x.f; end if;
    execute v;
  end loop;
end $p$;

CREATE OR REPLACE FUNCTION private.fin_account_people(p_org uuid, p_location uuid, p_month date)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select i.people from private.fin_imports i where i.organisation_id = p_org and i.location_id is not distinct from p_location
    and i.month = date_trunc('month', p_month)::date and i.ended_at is null;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_import(p_org uuid, p_location uuid, p_file_name text, p_accounts jsonb, p_matches jsonb DEFAULT '[]'::jsonb, p_seen text DEFAULT NULL::text, p_check boolean DEFAULT false, p_own jsonb DEFAULT '{}'::jsonb, p_people integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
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
    raise exception 'Someone changed these accounts, their matches or a closed month after you checked the file. Check it again.' using errcode = '22023';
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
$function$
;
CREATE OR REPLACE FUNCTION public.fin_remove_import(p_org uuid, p_import uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

drop function public.fin_use_read(uuid, uuid, text, jsonb, jsonb), public.fin_link_waiting(uuid), public.fin_link_read_accounts(uuid, uuid), public.fin_link_places(uuid, date), public.fin_link_split(uuid, uuid, text, jsonb),
  public.fin_link_read_now(uuid, uuid), public.fin_link_claim(text, uuid, uuid), public.fin_link_save_read(uuid, text, date, jsonb, bigint, text), public.fin_link_read_done(uuid, text, text);
drop function private.fin_link_night(), private.fin_link_due(private.fin_links), private.fin_link_use_alone(uuid), private.fin_link_apply(uuid, jsonb, jsonb), private.fin_link_seen(uuid), private.fin_link_blocked(uuid), private.fin_link_parts(uuid, date), private.fin_link_read_every(),
  private.fin_import_run(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, integer, uuid, boolean, date), private.fin_accounts_are_part(uuid, uuid, date), private.fin_import_current(uuid, uuid, uuid, boolean);
drop trigger fin_links_reads_gone on private.fin_links;
drop function private.tg_fin_link_reads_gone();
drop table private.fin_link_reads, private.fin_link_splits;
drop index private.fin_imports_one_counts_idx;
alter table private.fin_imports drop column part, drop column link_id, drop column source;      -- their checks and indexes go with them
create unique index fin_imports_one_counts_idx on private.fin_imports using btree (organisation_id, location_id, month) nulls not distinct where ended_at is null;
alter table private.fin_links drop column split_id, drop column split_name, drop column all_at, drop column used_at, drop column asked_at, drop column read_at, drop column read_on, drop column tried_on, drop column tries,
  drop column job_id, drop column job_at, drop column read_worker, drop column reading_until, drop column read_problem;
