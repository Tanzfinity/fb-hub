-- Taventra Hub · Speak up (plan "HR: the 7 pillars", task 6; owner's decision 1: reports without a name are allowed).
--
--  * Any member of the business may send, whatever their role. Named people are never offered as readers, also when their name was
--    typed. Nobody left to read it: nothing is stored, and the page shows the person outside and the Acas help line.
--  * Without a name: no user, device or time is kept anywhere, only the day. So there is no audit entry, no notice at that moment
--    (handlers are told, and see it, the next morning), no per-person limit, and no line saying who tried a code. The code is given
--    once; only its hash is kept. It comes from the form's own random id, so sending the same form twice gives the same code.
--  * What nobody can prevent and the page says: the wording can give somebody away; the hosting companies keep technical logs for a time.
--  * The person who reported sees their messages, the state and the name of the reader they chose. No notes, steps or other names.
--  * Errors are caught, so a refused row never puts the text of a report in the database's log.
-- Test: supabase/tests/hr_speak_up_test.sql.
create table private.hr_case_tries (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  day date not null,
  wrong integer not null,          -- wrong codes on that day, for the whole business: never who
  primary key (organisation_id, day)
);
alter table private.hr_case_tries enable row level security;
revoke all on private.hr_case_tries from public, anon, authenticated, service_role;

create function private.hr_speak_code(p_client_id uuid)
returns text
language sql immutable set search_path = '' as $$
  select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', (get_byte(b, i) & 31) + 1, 1) || case when i in (3, 7, 11) then '-' else '' end, '' order by i)
  from (select sha256(convert_to('code:' || p_client_id, 'UTF8')) as b) x, generate_series(0, 15) i;
$$;
create function private.hr_speak_hash(p_text text)
returns text
language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p_text, 'UTF8')), 'hex'); $$;
create function private.hr_speak_code_hash(p_code text)
returns text
language sql immutable set search_path = '' as $$
  select private.hr_speak_hash('code:' || regexp_replace(upper(left(coalesce(p_code, ''), 60)), '[^A-Z0-9]', '', 'g'));
$$;

-- People who can be asked to read: chosen in HR set-up, may handle cases, reach this property, not the person asking, not named.
create function private.hr_speak_readers(p_org uuid, p_about uuid[], p_location uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from private.hr_report_readers(p_org) r join public.memberships m on m.id = r
  where private.hr_part_on(p_org, 'speak_up')
    and m.user_id in (select private.hr_case_able(p_org, p_location))
    and m.user_id is distinct from (select auth.uid()) and m.user_id <> all (coalesce(p_about, '{}'));
$$;

create function public.hr_speak_up_readers(p_org uuid, p_about uuid[], p_location uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.hr_settings;
begin
  if p_org is null or not private.is_org_member(p_org) then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  s := private.hr_settings_of(p_org);
  return jsonb_build_object(
    'on', private.hr_part_on(p_org, 'speak_up'),
    'nameless', private.hr_part_on(p_org, 'nameless'),
    'readers', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', private.hr_case_name(m.user_id), 'role', r.name) order by private.hr_case_name(m.user_id), m.user_id), '[]')
                from public.memberships m join public.roles r on r.id = m.role_id
                where m.organisation_id = p_org and m.user_id in (select private.hr_speak_readers(p_org, p_about, p_location))),
    'outside_name', s.outside_name, 'outside_phone', s.outside_phone);
end;
$$;

-- payload: kind, location_id, about [{user_id} or {name}], reader, text, nameless. Answer: {sent, code} or {sent: false, why}.
create function public.hr_speak_up(p_org uuid, p_payload jsonb, p_client_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c private.hr_cases;
  v_nameless boolean;
  v_reader uuid;
  v_loc uuid;
  v_today date;
  v_from date;
  v_form text;
  v_about uuid[] := '{}';
  v_text text;
  x jsonb;
begin
  if p_org is null or not private.is_org_member(p_org) then
    raise exception 'You cannot send this.' using errcode = '42501';
  end if;
  if p_client_id is null or p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 60000
     or p_payload ->> 'kind' is null or p_payload ->> 'kind' not in ('harassment', 'grievance', 'whistleblowing', 'other')
     or jsonb_typeof(coalesce(p_payload -> 'nameless', 'false')) <> 'boolean'
     or jsonb_typeof(coalesce(p_payload -> 'about', '[]')) <> 'array' or jsonb_array_length(coalesce(p_payload -> 'about', '[]')) > 10
     or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_payload -> 'about') = 'array' then p_payload -> 'about' else '[]' end) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  v_nameless := coalesce((p_payload ->> 'nameless')::boolean, false);
  v_text := private.hr_case_clean_text(p_payload ->> 'text', 8000);
  v_reader := private.try_uuid(p_payload ->> 'reader');
  select l.id into v_loc from public.locations l where l.id = private.try_uuid(p_payload ->> 'location_id') and l.organisation_id = p_org;
  if v_loc is null then raise exception 'Choose the property.' using errcode = 'P0001'; end if;
  v_today := private.org_today(p_org);
  v_form := private.hr_speak_hash('form:' || p_org || ':' || p_client_id);

  -- the same form again (a second press, a lost answer)
  if exists (select 1 from private.hr_cases where form_hash = v_form) then
    return jsonb_build_object('sent', true) || case when v_nameless then jsonb_build_object('code', private.hr_speak_code(p_client_id)) else '{}' end;
  end if;

  if not private.hr_part_on(p_org, 'speak_up') then return jsonb_build_object('sent', false, 'why', 'off'); end if;
  if v_nameless and not private.hr_part_on(p_org, 'nameless') then return jsonb_build_object('sent', false, 'why', 'nameless'); end if;

  for x in select * from jsonb_array_elements(coalesce(p_payload -> 'about', '[]')) loop
    if x ->> 'user_id' is not null then v_about := v_about || private.try_uuid(x ->> 'user_id');
    else v_about := v_about || array(select private.hr_case_by_name(p_org, x ->> 'name')); end if;
  end loop;
  if (select auth.uid()) = any (v_about) then raise exception 'You put your own name there. Take it out and try again.' using errcode = 'P0001'; end if;
  if v_reader is null or v_reader not in (select private.hr_speak_readers(p_org, v_about, v_loc)) then
    return jsonb_build_object('sent', false, 'why', 'reader');       -- nothing is stored
  end if;
  -- Enough for real use. Without a name the count is for the whole business, because nobody is known.
  if v_nameless and (select count(*) from private.hr_cases k where k.organisation_id = p_org and k.nameless and k.opened_on = v_today) >= 50
     or not v_nameless and (select count(*) from private.hr_cases k join private.hr_case_people q on q.case_id = k.id and q.role = 'raised_by' and q.user_id = (select auth.uid())
                            where k.organisation_id = p_org and k.origin = 'report' and k.opened_on = v_today) >= 10 then
    return jsonb_build_object('sent', false, 'why', 'limit');
  end if;

  v_from := v_today + case when v_nameless then 1 else 0 end;
  begin
    insert into private.hr_cases (organisation_id, location_id, kind, origin, nameless, opened_on, reader_id, form_hash, code_hash, tell_on)
    values (p_org, v_loc, p_payload ->> 'kind', 'report', v_nameless, v_today, v_reader, v_form,
            case when v_nameless then private.hr_speak_code_hash(private.hr_speak_code(p_client_id)) end, case when v_nameless then v_from end)
    returning * into c;
    insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from)
    values (c.id, p_org, v_reader, private.hr_case_name(v_reader), 'handles', v_today, v_from);
    for x in select * from jsonb_array_elements(coalesce(p_payload -> 'about', '[]')) loop
      perform private.hr_case_put_person(c, 'about', x);
    end loop;
    if not v_nameless then perform private.hr_case_put_person(c, 'raised_by', jsonb_build_object('user_id', (select auth.uid()))); end if;
    perform private.hr_case_need_handler(c);
    insert into private.hr_case_messages (case_id, organisation_id, from_reporter, body, on_day, shown_from) values (c.id, p_org, true, v_text, v_today, v_from);
    perform private.hr_case_first_steps(c);
    insert into private.hr_case_log (case_id, organisation_id, action, on_day) values (c.id, p_org, 'report_received', v_today);
    if not v_nameless then perform private.notify(p_org, v_reader, 'reading.new', 'Something new for you to read', null, '/staff/cases'); end if;
  exception
    when unique_violation then null;                                 -- the same form at the same moment: made once
    when raise_exception then raise exception '%', sqlerrm using errcode = 'P0001';
    when others then raise exception 'It was not sent. Try again.' using errcode = 'P0001';     -- never the row itself
  end;
  return jsonb_build_object('sent', true) || case when v_nameless then jsonb_build_object('code', private.hr_speak_code(p_client_id)) else '{}' end;
end;
$$;

-- The caller's own report by its id, or a report by its code. Nothing found: null, and a wrong code is counted for the business.
-- Somebody named in it gets the same answer as for a wrong code.
create function private.hr_report_find(p_org uuid, p_report uuid, p_code text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_today date;
begin
  if p_org is null or not private.is_org_member(p_org) or not private.module_enabled(p_org, 'hr_pay') then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  if p_report is not null then
    select c.id into v_id from private.hr_cases c
    where c.id = p_report and c.organisation_id = p_org and c.origin = 'report'
      and exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.role = 'raised_by' and p.user_id = (select auth.uid()));
    return v_id;
  end if;
  v_today := private.org_today(p_org);
  if coalesce((select t.wrong from private.hr_case_tries t where t.organisation_id = p_org and t.day = v_today), 0) >= 500 then return null; end if;
  select c.id into v_id from private.hr_cases c
  where c.code_hash = private.hr_speak_code_hash(p_code) and c.organisation_id = p_org
    and not exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.role = 'about' and p.user_id = (select auth.uid()));
  if v_id is null then
    insert into private.hr_case_tries as t (organisation_id, day, wrong) values (p_org, v_today, 1)
    on conflict (organisation_id, day) do update set wrong = t.wrong + 1;
  end if;
  return v_id;
end;
$$;

create function private.hr_report_read_now(c private.hr_cases)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_case_handlers h where h.case_id = c.id and h.removed_on is null
                 and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id)));
$$;

create function private.hr_report_view(c private.hr_cases)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', case when not c.nameless then c.id end, 'kind', c.kind, 'sent_on', c.opened_on, 'nameless', c.nameless,
    'state', case when c.state = 'closed' then 'closed'
                  when exists (select 1 from private.hr_case_log g where g.case_id = c.id and g.action = 'opened') then 'reading' else 'sent' end,
    'reader', private.hr_case_name(c.reader_id),
    'reader_reads', exists (select 1 from private.hr_case_handlers h where h.case_id = c.id and h.user_id = c.reader_id and h.removed_on is null
                            and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))),
    'read_by_nobody', c.state = 'open' and not private.hr_report_read_now(c),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('mine', g.from_reporter, 'by', case when g.by_user = c.reader_id then g.by_name end, 'text', g.body, 'on', g.on_day) order by g.id), '[]')
                 from private.hr_case_messages g where g.case_id = c.id));
$$;

create function public.hr_my_reports(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.is_org_member(p_org) or not private.module_enabled(p_org, 'hr_pay') then
    raise exception 'You cannot see this.' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(private.hr_report_view(c) order by c.opened_on desc, c.id), '[]'::jsonb) from private.hr_cases c
          where c.organisation_id = p_org and c.origin = 'report'
            and exists (select 1 from private.hr_case_people p where p.case_id = c.id and p.role = 'raised_by' and p.user_id = (select auth.uid())));
end;
$$;

create function public.hr_report_by_code(p_org uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := private.hr_report_find(p_org, null, p_code); c private.hr_cases;
begin
  if v_id is null then return jsonb_build_object('found', false); end if;
  select * into c from private.hr_cases where id = v_id;
  return jsonb_build_object('found', true) || private.hr_report_view(c);
end;
$$;

create function public.hr_report_reply(p_org uuid, p_report uuid, p_code text, p_text text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := private.hr_report_find(p_org, p_report, p_code);
  c private.hr_cases;
  v_text text := private.hr_case_clean_text(p_text, 8000);
  v_today date := private.org_today(p_org);
  v_from date;
begin
  select * into c from private.hr_cases where id = v_id for update;
  if c.id is null then return jsonb_build_object('sent', false, 'why', 'not_found'); end if;
  if c.state = 'closed' then return jsonb_build_object('sent', false, 'why', 'closed'); end if;
  if (select count(*) from private.hr_case_messages where case_id = c.id) >= 500
     or (select count(*) from private.hr_case_messages where case_id = c.id and from_reporter and on_day = v_today) >= 30 then
    return jsonb_build_object('sent', false, 'why', 'limit');
  end if;
  -- the same words twice on one day: a second press
  if v_text = (select g.body from private.hr_case_messages g where g.case_id = c.id and g.from_reporter and g.on_day = v_today order by g.id desc limit 1) then
    return jsonb_build_object('sent', true);
  end if;
  v_from := v_today + case when c.nameless then 1 else 0 end;
  begin
    insert into private.hr_case_messages (case_id, organisation_id, from_reporter, body, on_day, shown_from) values (c.id, p_org, true, v_text, v_today, v_from);
    insert into private.hr_case_log (case_id, organisation_id, action, on_day) values (c.id, p_org, 'message_received', v_today);
  exception when others then raise exception 'It was not sent. Try again.' using errcode = 'P0001';
  end;
  if c.nameless then update private.hr_cases set tell_on = v_from where id = c.id;
  else perform private.hr_case_tell(c.id); end if;
  return jsonb_build_object('sent', true);
end;
$$;

-- Nobody can read it any more (they left, or were named): the person who reported chooses somebody else. The app never chooses,
-- because whoever is named could have changed who the readers are.
create function public.hr_report_choose_reader(p_org uuid, p_report uuid, p_code text, p_reader uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := private.hr_report_find(p_org, p_report, p_code);
  c private.hr_cases;
  v_today date := private.org_today(p_org);
  v_from date;
begin
  select * into c from private.hr_cases where id = v_id for update;
  if c.id is null then return jsonb_build_object('sent', false, 'why', 'not_found'); end if;
  if c.state = 'closed' or private.hr_report_read_now(c) then return jsonb_build_object('sent', false, 'why', 'closed'); end if;
  if p_reader is null or p_reader not in (select private.hr_speak_readers(p_org, array(select p.user_id from private.hr_case_people p where p.case_id = c.id and p.role = 'about' and p.user_id is not null), c.location_id)) then
    return jsonb_build_object('sent', false, 'why', 'reader');
  end if;
  v_from := v_today + case when c.nameless then 1 else 0 end;
  update private.hr_case_handlers set removed_on = v_today where case_id = c.id and removed_on is null;      -- no longer able; not back by a later change of role
  insert into private.hr_case_handlers (case_id, organisation_id, user_id, name, does, added_on, shown_from)
  values (c.id, p_org, p_reader, private.hr_case_name(p_reader), 'handles', v_today, v_from);
  update private.hr_cases set reader_id = p_reader, told_nobody_reads = false, tell_on = case when c.nameless then v_from end where id = c.id;
  insert into private.hr_case_log (case_id, organisation_id, action, detail, on_day) values (c.id, p_org, 'reader_chosen', private.hr_case_name(p_reader), v_today);
  if not c.nameless then perform private.notify(p_org, p_reader, 'reading.new', 'Something new for you to read', null, '/staff/cases'); end if;
  return jsonb_build_object('sent', true);
end;
$$;

-- Every morning, at a fixed time: what came in without a name, dates of tomorrow, and reports nobody can read any more.
create function private.hr_case_morning(p_today date default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_today date := coalesce(p_today, (now() at time zone 'Europe/London')::date); r record; n integer := 0;
begin
  for r in
    select distinct c.organisation_id, h.user_id, '/staff/cases' as link
    from private.hr_cases c join private.hr_case_handlers h on h.case_id = c.id and h.removed_on is null and h.shown_from <= v_today
    where c.state = 'open' and h.user_id in (select private.hr_case_able(c.organisation_id, c.location_id))
      and (c.tell_on <= v_today or exists (select 1 from private.hr_case_steps s where s.case_id = c.id and not s.done and s.on_date = v_today + 1))
    union
    select c.organisation_id, p.user_id, '/me/speak-up'
    from private.hr_cases c join private.hr_case_people p on p.case_id = c.id and p.role = 'raised_by' and p.user_id is not null
    where c.state = 'open' and c.origin = 'report' and not c.told_nobody_reads and not private.hr_report_read_now(c)
  loop
    perform private.notify(r.organisation_id, r.user_id, 'reading.new', 'Something new for you to read', null, r.link, true);
    n := n + 1;
  end loop;
  update private.hr_cases c set told_nobody_reads = true where c.state = 'open' and c.origin = 'report' and not c.told_nobody_reads and not private.hr_report_read_now(c);
  update private.hr_cases set tell_on = null where tell_on <= v_today;
  delete from private.hr_case_tries where day < v_today - 7;
  return n;
end;
$$;

revoke all on function private.hr_speak_code(uuid), private.hr_speak_hash(text), private.hr_speak_code_hash(text), private.hr_speak_readers(uuid, uuid[], uuid),
  private.hr_report_find(uuid, uuid, text), private.hr_report_read_now(private.hr_cases), private.hr_report_view(private.hr_cases), private.hr_case_morning(date) from public, anon, authenticated;
revoke all on function public.hr_speak_up_readers(uuid, uuid[], uuid), public.hr_speak_up(uuid, jsonb, uuid), public.hr_my_reports(uuid), public.hr_report_by_code(uuid, text),
  public.hr_report_reply(uuid, uuid, text, text), public.hr_report_choose_reader(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.hr_speak_up_readers(uuid, uuid[], uuid), public.hr_speak_up(uuid, jsonb, uuid), public.hr_my_reports(uuid), public.hr_report_by_code(uuid, text),
  public.hr_report_reply(uuid, uuid, text, text), public.hr_report_choose_reader(uuid, uuid, text, uuid) to authenticated;

select cron.schedule('hr-case-morning', '34 6 * * *', 'select private.hr_case_morning()');
