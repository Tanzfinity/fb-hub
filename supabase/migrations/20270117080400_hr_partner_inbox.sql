-- Taventra Hub · What companies that HR works with send back (plan "HR: the 7 pillars", task 24).
--
--  * private.hr_partner_inbox: everything that comes in waits here, from a connection or from a file, until a person accepts it. Only
--    "received or refused" is written at once: it is about the sending, not about the person.
--  * hr_partner_take() reads every row, whoever brings it. Fields that aren't allowed are dropped before anything else looks at the row.
--    A row about somebody or something that isn't this business's, or that the reader doesn't reach, is "not known", like one that never
--    was. A company can speak only about people and vacancies that were sent to it.
--  * Accepting goes through the ordinary functions (hr_set_benefit_member, hr_add_applicant), with their checks and logs. From then on
--    an applicant is kept and deleted like every other; one that waits here is deleted after the same time.
--  * What came in is blanked as soon as somebody answers. Accepting something from a practice company changes nothing.
-- Test: supabase/tests/hr_partner_send_test.sql. Rollback: docs/rollback/2027-01-17-hr-connections.sql.
create table private.hr_partner_inbox (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  connection_id uuid references public.integration_connections (id) on delete cascade,      -- none: from a file
  is_practice boolean not null default false,
  kind text not null check (kind in ('payroll', 'pension', 'job_board', 'applicant_system', 'health_scheme')),
  what text not null check (what in ('pay_slip', 'pension', 'health', 'applicant', 'advert')),
  membership_id uuid,
  vacancy_id uuid,
  practice_key text,
  word text check (word in ('joined', 'left', 'opted_out', 'accepted', 'ended', 'live', 'new', 'shortlist', 'interview')),
  on_date date,
  contact jsonb,                                            -- an applicant's {name, email, phone}, until somebody answers
  state text not null default 'waiting' check (state in ('waiting', 'accepted', 'turned_down')),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  came_at timestamptz not null default clock_timestamp(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (vacancy_id, organisation_id) references private.hr_vacancies (id, organisation_id) on delete cascade,
  check (num_nonnulls(membership_id, vacancy_id, practice_key) = 1),
  check (is_practice = (practice_key is not null)),
  check (state = 'waiting' or contact is null),
  check ((state = 'waiting') = (decided_at is null)),
  unique (organisation_id, fingerprint)
);
create index hr_partner_inbox_waiting_idx on private.hr_partner_inbox (organisation_id, came_at) where state = 'waiting';
create index hr_partner_inbox_connection_idx on private.hr_partner_inbox (connection_id);
create index hr_partner_inbox_member_idx on private.hr_partner_inbox (membership_id, organisation_id);
create index hr_partner_inbox_vacancy_idx on private.hr_partner_inbox (vacancy_id, organisation_id);
create index hr_partner_inbox_decided_by_idx on private.hr_partner_inbox (decided_by);
comment on table private.hr_partner_inbox is 'What came in from a company or a file and waits for a person. Blanked when answered.';
alter table private.hr_partner_inbox enable row level security;
revoke all on private.hr_partner_inbox from public, anon, authenticated, service_role;

create function private.hr_uuid(p_text text)
returns uuid
language sql immutable set search_path = '' as $$
  select case when p_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_text::uuid end;
$$;
-- A day as YYYY-MM-DD between 2000 and a year from now, else nothing.
create function private.hr_partner_day(p_text text)
returns date
language plpgsql stable set search_path = '' as $$
declare d date;
begin
  if p_text is null or p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
  begin d := p_text::date; exception when others then return null; end;
  return case when d between date '2000-01-01' and current_date + 366 then d end;
end;
$$;

-- Reads rows. c: the connection they came through (none: a file, read by the person who is signed in). p_batch: the file that a payroll answer is about.
-- Gives {new, known, answered, refused: [{row, code}]}; row counts from 1, code is a fixed word, never what was in the row.
create function private.hr_partner_take(p_org uuid, p_kind text, c public.integration_connections, p_practice boolean, p_batch uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_allowed text[] := private.hr_partner_allowed(p_org, p_kind, c.id, 'in'); v_file boolean := c.id is null;
  x record; j jsonb; v_code text; v_mid uuid; v_vid uuid; v_practice text; v_what text; v_word text; v_on date; v_contact jsonb; k record; v_print text; n integer;
  v_new integer := 0; v_known integer := 0; v_answered integer := 0; v_bad jsonb := '[]'; v_people uuid[]; v_seen text[] := '{}'; v_mark text;
begin
  if v_file then
    select coalesce(array_agg(y), '{}') into v_people from private.rls_hr_people(case p_kind when 'payroll' then 'pay.manage' else 'hr.view' end) y;
  end if;
  for x in select r.value as row, r.ordinality::integer as nr from jsonb_array_elements(p_rows) with ordinality r loop
    v_code := null; v_mid := null; v_vid := null; v_practice := null; v_what := null; v_word := null; v_on := null; v_contact := null;
    if jsonb_typeof(x.row) <> 'object' or pg_column_size(x.row) > 4000 or exists (select 1 from jsonb_each(x.row) e where jsonb_typeof(e.value) not in ('string', 'null') or char_length(e.value #>> '{}') > 300) then
      v_bad := v_bad || jsonb_build_object('row', x.nr, 'code', 'layout'); continue;
    end if;
    j := jsonb_strip_nulls(private.hr_partner_pick(p_kind, 'in', x.row, v_allowed));

    -- Who or what it is about.
    if p_kind in ('payroll', 'pension', 'health_scheme') then
      if p_practice then
        select y.key into v_practice from private.hr_partner_practice(p_kind) y where y.key = j ->> 'person_ref';
      else
        select m.id into v_mid from public.memberships m where m.organisation_id = p_org and m.id = private.hr_uuid(j ->> 'person_ref')
          and case when v_file then m.id = any (v_people)
                   else exists (select 1 from private.hr_partner_outbox o join private.hr_partner_batches b on b.id = o.batch_id where b.connection_id = c.id and o.membership_id = m.id and o.attempt > 0) end;
      end if;
      if num_nonnulls(v_mid, v_practice) = 0 then v_bad := v_bad || jsonb_build_object('row', x.nr, 'code', 'unknown_person'); continue; end if;
    else
      if p_practice then
        select y.key into v_practice from private.hr_partner_practice(p_kind) y where y.key = j ->> 'vacancy_ref';
      else
        select v.id into v_vid from private.hr_vacancies v where v.organisation_id = p_org and v.id = private.hr_uuid(j ->> 'vacancy_ref') and private.hr_part_on(p_org, 'applicants')
          and case when v_file then private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) and not private.hr_applied_myself(v.id)
                   else exists (select 1 from private.hr_partner_outbox o join private.hr_partner_batches b on b.id = o.batch_id where b.connection_id = c.id and o.vacancy_id = v.id and o.attempt > 0) end;
      end if;
      if num_nonnulls(v_vid, v_practice) = 0 then v_bad := v_bad || jsonb_build_object('row', x.nr, 'code', 'unknown_vacancy'); continue; end if;
    end if;

    -- What it says.
    if p_kind = 'payroll' then
      if j ? 'result' then
        if j ->> 'result' not in ('received', 'refused') then v_code := 'word';
        elsif p_batch is null then v_code := 'batch';
        else
          update private.hr_partner_outbox o set state = j ->> 'result', answered_at = now(), answer_code = case when j ->> 'result' = 'refused' then private.hr_partner_code(j ->> 'reason') end
          where o.batch_id = p_batch and (o.membership_id = v_mid or o.practice_key = v_practice) and o.state in ('sent', 'received', 'refused');
          get diagnostics n = row_count;
          if n = 0 then v_code := 'batch'; else v_answered := v_answered + 1; end if;
        end if;
      end if;
      if v_code is null and j ? 'pay_slip_on' then
        v_what := 'pay_slip'; v_on := private.hr_partner_day(j ->> 'pay_slip_on');
        if v_on is null then v_code := 'date'; end if;
      elsif v_code is null and not j ? 'result' then v_code := 'empty'; end if;
    elsif p_kind in ('pension', 'health_scheme') then
      v_what := case p_kind when 'pension' then 'pension' else 'health' end; v_word := j ->> 'state'; v_on := private.hr_partner_day(j ->> 'state_on');
      if v_word is null or v_word <> all (case p_kind when 'pension' then '{joined,left,opted_out}'::text[] else '{accepted,ended}'::text[] end) then v_code := 'word';
      elsif v_on is null then v_code := 'date'; end if;
    elsif p_kind = 'job_board' and j ? 'advert_state' and not j ?| '{name,email,phone}'::text[] then
      v_what := 'advert'; v_word := j ->> 'advert_state'; v_on := private.hr_partner_day(j ->> 'advert_on');
      if v_word not in ('live', 'ended') then v_code := 'word'; elsif v_on is null then v_code := 'date'; end if;
    else
      v_what := 'applicant'; v_word := coalesce(j ->> 'stage', 'new');
      if v_word not in ('new', 'shortlist', 'interview') then v_code := 'word';
      else
        begin
          select * into k from private.hr_contact(j);
          v_contact := jsonb_build_object('name', k.name, 'email', k.email, 'phone', k.phone);
        exception when sqlstate '22023' then v_code := 'contact';
        end;
      end if;
    end if;
    if v_code is not null then v_bad := v_bad || jsonb_build_object('row', x.nr, 'code', v_code); continue; end if;
    v_mark := coalesce(v_what, 'result') || coalesce(v_mid::text, v_vid::text, v_practice) || coalesce(v_contact::text, '');
    if v_mark = any (v_seen) then v_bad := v_bad || jsonb_build_object('row', x.nr, 'code', 'repeated'); continue; end if;
    v_seen := v_seen || v_mark;
    if v_what is null then continue; end if;

    v_print := encode(extensions.digest(concat_ws('|', p_org, p_kind, v_what, coalesce(v_mid::text, v_vid::text, v_practice), v_word, v_on, v_contact), 'sha256'), 'hex');
    -- Already on the list like this: nothing to ask.
    if v_mid is not null and v_what in ('pension', 'health') and exists (
         select 1 from private.hr_benefit_members bm join private.hr_benefits b on b.id = bm.benefit_id and b.kind = v_what and b.ended_at is null
         where bm.membership_id = v_mid and bm.state = private.hr_partner_state(v_word) and bm.on_date = v_on) then
      v_known := v_known + 1; continue;
    end if;
    insert into private.hr_partner_inbox (organisation_id, connection_id, is_practice, kind, what, membership_id, vacancy_id, practice_key, word, on_date, contact, fingerprint)
    values (p_org, c.id, p_practice, p_kind, v_what, v_mid, v_vid, v_practice, v_word, v_on, v_contact, v_print) on conflict do nothing;
    get diagnostics n = row_count;
    if n = 1 then v_new := v_new + 1; else v_known := v_known + 1; end if;
  end loop;
  if p_batch is not null then perform private.hr_partner_count(p_batch); end if;
  return jsonb_build_object('new', v_new, 'known', v_known, 'answered', v_answered, 'refused', v_bad);
end;
$$;
-- Their word as the list of benefits says it. Whoever opted out counts as never joined.
create function private.hr_partner_state(p_word text)
returns text
language sql immutable set search_path = '' as $$
  select case p_word when 'joined' then 'joined' when 'accepted' then 'joined' when 'left' then 'left' when 'ended' then 'left' when 'opted_out' then 'declined' end;
$$;

-- A file that a person brings in. p_business and p_batch: what the file says about itself.
create function public.hr_partner_bring_in(p_org uuid, p_kind text, p_business text, p_batch text, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.integration_connections; b private.hr_partner_batches; v_out jsonb;
begin
  perform private.require_hr_partner(p_org);
  if not private.hr_partner_kind_ok(p_kind) or p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 5000 or octet_length(p_rows::text) > 6000000 then
    raise exception 'This file has nothing in it, or too much.' using errcode = 'P0001';
  end if;
  if private.hr_uuid(p_business) is distinct from p_org then raise exception 'This file is for another business. Nothing was read.' using errcode = 'P0001'; end if;
  if not private.hr_can(p_org, case when p_kind = 'payroll' then 'pay.manage' when p_kind in ('pension', 'health_scheme') then 'hr.view' else 'hr.hire' end) then
    raise exception 'You cannot bring in this file.' using errcode = '42501';
  end if;
  if not private.hr_partner_ready(p_org, p_kind, null, 'in') then raise exception 'Say first which details may come in.' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_batch, '')), '') is not null then
    b := private.hr_partner_batch_for(private.hr_uuid(p_batch));
    -- An answer in a file belongs to a file; what a connection sent is answered by the connection.
    if b.organisation_id <> p_org or b.kind <> p_kind or b.provider is not null then raise exception 'Not found.' using errcode = 'P0002'; end if;
    perform 1 from private.hr_partner_batches where id = b.id for update;
  end if;
  v_out := private.hr_partner_take(p_org, p_kind, c, false, b.id, p_rows);
  perform private.hr_log(p_org, null, 'partner_file_in', jsonb_build_object('kind', p_kind, 'rows', jsonb_array_length(p_rows), 'new', v_out -> 'new'));
  return v_out;
end;
$$;

-- What a claimed run brought back (service role only).
create function public.hr_partner_come_in(p_run uuid, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.integration_sync_runs; c public.integration_connections; p private.integration_providers;
begin
  select * into r from public.integration_sync_runs where id = p_run and status = 'running' and claimed_at > now() - interval '15 minutes';
  select * into c from public.integration_connections where id = r.connection_id;
  select * into p from private.integration_providers where key = c.provider;
  if c.id is null or c.status not in ('active', 'error') or not p.enabled or not private.hr_partner_kind_ok(c.kind) or not private.module_enabled(c.organisation_id, 'hr_pay') then
    raise exception 'This sync run is not open.' using errcode = 'P0001';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'The answer is not valid.' using errcode = '22023'; end if;
  if not private.hr_partner_ready(c.organisation_id, c.kind, c.id, 'in') then return jsonb_build_object('new', 0, 'known', 0, 'answered', 0, 'refused', '[]'::jsonb, 'stop', 'fields'); end if;
  return private.hr_partner_take(c.organisation_id, c.kind, c, p.is_mock, r.hr_batch_id, p_rows);
end;
$$;

-- Whether the caller may see and answer this one.
create function private.hr_partner_item_seen(i private.hr_partner_inbox)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(case when i.is_practice then i.connection_id is null or exists (select 1 from public.integration_connections c where c.id = i.connection_id and (c.location_id is null or private.can_access_location(c.organisation_id, c.location_id)))
    when i.membership_id is not null then private.hr_can_person(i.membership_id, case i.what when 'pay_slip' then 'pay.manage' else 'hr.view' end)
    else private.hr_part_on(i.organisation_id, 'applicants') and not private.hr_applied_myself(i.vacancy_id)
         and exists (select 1 from private.hr_vacancies v where v.id = i.vacancy_id and private.hr_place_ok(v.organisation_id, 'hr.hire', v.location_id, v.department_id)) end, false);
$$;

create function public.hr_partner_inbox(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  perform private.require_hr_partner(p_org);
  with seen as (select i.* from private.hr_partner_inbox i where i.organisation_id = p_org and i.state = 'waiting' and private.hr_partner_item_seen(i) order by i.came_at, i.id limit 500)
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'what', i.what, 'practice', i.is_practice, 'file', i.connection_id is null, 'word', i.word, 'on', i.on_date, 'at', i.came_at,
      'membership_id', i.membership_id,
      'name', coalesce(i.contact ->> 'name', y.data ->> 'name', case when i.membership_id is not null then private.person_name(p.preferred_name, p.full_name) end),
      'email', i.contact ->> 'email', 'phone', i.contact ->> 'phone', 'job', coalesce(j.name, y.data ->> 'title'),
      -- what the list of benefits says today, so that a person sees what would change
      'now', (select jsonb_build_object('state', bm.state, 'on', bm.on_date) from private.hr_benefit_members bm join private.hr_benefits b on b.id = bm.benefit_id and b.ended_at is null
              where bm.membership_id = i.membership_id and b.kind = i.what order by bm.on_date desc, bm.benefit_id limit 1)) order by i.came_at, i.id), '[]') into v_out
  from seen i left join public.memberships m on m.id = i.membership_id left join public.profiles p on p.id = m.user_id
  left join private.hr_vacancies v on v.id = i.vacancy_id left join public.job_positions j on j.id = v.position_id
  left join lateral (select x.data from private.hr_partner_practice(i.kind) x where x.key = i.practice_key) y on true;
  if v_out <> '[]' then perform private.hr_log(p_org, null, 'view_partner_inbox', null); end if;
  return v_out;
end;
$$;

-- Accept or turn down, up to 500 at once. p_benefit: which benefit a pension or health answer is about, when there are several.
-- Gives {done, failed: [{id, why}]}; why is the app's own sentence.
create function public.hr_partner_decide(p_ids uuid[], p_accept boolean, p_benefit uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i private.hr_partner_inbox; v_id uuid; v_done integer := 0; v_failed jsonb := '[]'; g uuid; n integer; o private.hr_benefit_members; a private.hr_applicants; v_applicant uuid;
begin
  if p_ids is null or cardinality(p_ids) not between 1 and 500 or p_accept is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  -- Every one is looked at before any is touched: another business's, one out of reach and one that never was are "Not found."
  foreach v_id in array p_ids loop
    select * into i from private.hr_partner_inbox where id = v_id;
    if i.id is null or not coalesce(private.is_org_member(i.organisation_id), false) then raise exception 'Not found.' using errcode = 'P0002'; end if;
    perform private.require_hr_partner(i.organisation_id);
    if not private.hr_partner_item_seen(i) then raise exception 'Not found.' using errcode = 'P0002'; end if;
  end loop;
  foreach v_id in array (select array_agg(distinct x order by x) from unnest(p_ids) x) loop
    begin
      select * into i from private.hr_partner_inbox where id = v_id for update;
      if i.id is null or i.state <> 'waiting' then raise exception 'This was answered already.' using errcode = 'P0001'; end if;
      if p_accept and not i.is_practice then
        if i.what in ('pension', 'health') then
          select count(*), min(b.id::text)::uuid into n, g from private.hr_benefits b
          where b.organisation_id = i.organisation_id and b.kind = i.what and b.ended_at is null and (p_benefit is null or b.id = p_benefit);
          if n = 0 then raise exception 'Add it under Benefits first, then accept this.' using errcode = 'P0001'; end if;
          if n > 1 then raise exception 'Choose which benefit this is about.' using errcode = 'P0001'; end if;
          select * into o from private.hr_benefit_members where benefit_id = g and membership_id = i.membership_id;
          if o.on_date > i.on_date then raise exception 'The list of benefits has something newer about this person.' using errcode = 'P0001'; end if;
          perform public.hr_set_benefit_member(g, i.membership_id, jsonb_build_object('state', private.hr_partner_state(i.word), 'on_date', i.on_date, 'note', o.note));
        elsif i.what = 'applicant' then
          v_applicant := public.hr_add_applicant(i.vacancy_id, i.contact || jsonb_build_object('source', case i.kind when 'job_board' then 'job_board' else 'other' end));
          select * into a from private.hr_applicants where id = v_applicant;
          if a.stage = 'new' and i.word <> 'new' then perform public.hr_move_applicant(a.id, a.version, i.word); end if;
        elsif i.what = 'pay_slip' then
          perform private.notify(i.organisation_id, m.user_id, 'hr.pay_slip', 'Your pay slip is ready', null, '/me') from public.memberships m where m.id = i.membership_id and m.status = 'active' and m.deleted_at is null;
        end if;
      end if;
      update private.hr_partner_inbox set state = case when p_accept then 'accepted' else 'turned_down' end, contact = null, decided_by = (select auth.uid()), decided_at = now() where id = i.id;
      v_done := v_done + 1;
      perform private.hr_log(i.organisation_id, i.membership_id, 'partner_accept', jsonb_build_object('what', i.what, 'practice', i.is_practice, 'accepted', p_accept));
    exception when sqlstate 'P0001' or sqlstate '42501' then v_failed := v_failed || jsonb_build_object('id', v_id, 'why', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'failed', v_failed);
end;
$$;

-- An applicant that waits is deleted after the time chosen for applicants (HR set-up), anything else after 6 months; answered ones after 3.
do $mig$
declare d text := pg_catalog.pg_get_functiondef('private.integration_purge()'::regprocedure); o constant text := '  delete from private.hr_partner_outbox o using';
begin
  if position(o in d) = 0 or position('hr_partner_inbox' in d) > 0 then raise exception 'integration_purge is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '  delete from private.hr_partner_inbox i where i.state <> ''waiting'' and i.decided_at < now() - interval ''3 months''
    or i.what = ''applicant'' and i.came_at < now() - make_interval(months => private.hr_keep_months(i.organisation_id, ''applicants''))
    or i.what <> ''applicant'' and i.came_at < now() - interval ''6 months'';
' || o);
end;
$mig$;

revoke all on function private.hr_uuid(text) from public, anon, authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ '^(tg_|require_)?hr_partner' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('hr_partner_bring_in', 'hr_partner_come_in', 'hr_partner_inbox', 'hr_partner_decide') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to %s', f, case when f::text ~ '^(public\.)?hr_partner_come_in\(' then 'service_role' else 'authenticated' end);
  end loop;
end;
$$;
