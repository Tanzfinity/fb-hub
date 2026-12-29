-- Taventra Hub · Roll back of the review of HR pay (20270117042510 to 20270117042540).
-- Put the app back to its earlier version first: the screens call pay_file_overlap() and pay_make_run() with p_sure.
-- Run from the top: the last migration comes off first. Nothing is lost; the day a tips record is due moves back to 28 days after asking.

-- 20270117042540_pay_who_may_know
CREATE OR REPLACE FUNCTION public.hr_save_setup(p_org uuid, p_seen integer, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_allowed constant text[] := '{report_readers,outside_name,outside_phone,reports_without_name,dpia,parts,vacancy_approval,job_page,pay_second_person,tips_by,tips_way,one_to_one_every_weeks,share_one_to_ones,service_reminder,service_reminder_days,key_figures,thanks_seen_by,survey_min_answers,survey_written,help_lines,retention}';
  c_parts constant text[] := '{cases,accidents,surveys,applicants}';
  c_figures constant text[] := '{checks_on_time,procedures_read,certificates_in_date,issues_on_time,bookings_served,rooms_finished}';
  c_check constant text := 'Please check the details and try again.';
  v_uid constant uuid := (select auth.uid());
  s private.hr_settings;
  o private.hr_settings;
  k text; v jsonb; e record; r record; n integer; v_day date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot change HR set-up.' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 60000 then raise exception '%', c_check using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p_payload) loop
    if k <> all (c_allowed) then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  insert into private.hr_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.hr_settings where organisation_id = p_org for update;
  if p_seen is distinct from s.version then
    raise exception 'Somebody else changed HR set-up in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  o := s;

  -- yes or no
  foreach k in array '{reports_without_name,vacancy_approval,pay_second_person,share_one_to_ones,service_reminder,survey_written}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;
  -- whole numbers
  foreach k in array '{one_to_one_every_weeks,service_reminder_days,survey_min_answers}'::text[] loop
    if p_payload ? k and not (jsonb_typeof(p_payload -> k) = 'number' and p_payload ->> k ~ '^[0-9]{1,3}$')
       and not (k = 'one_to_one_every_weeks' and jsonb_typeof(p_payload -> k) = 'null') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
  end loop;
  -- words
  foreach k in array '{outside_name,outside_phone,tips_by,tips_way,thanks_seen_by}'::text[] loop
    if p_payload ? k and jsonb_typeof(p_payload -> k) not in ('string', 'null') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end loop;

  if p_payload ? 'reports_without_name' then s.reports_without_name := (p_payload ->> 'reports_without_name')::boolean; end if;
  if p_payload ? 'vacancy_approval' then s.vacancy_approval := (p_payload ->> 'vacancy_approval')::boolean; end if;
  if p_payload ? 'pay_second_person' then s.pay_second_person := (p_payload ->> 'pay_second_person')::boolean; end if;
  if (o.vacancy_approval and not s.vacancy_approval or o.pay_second_person and not s.pay_second_person)
     and not private.has_permission(p_org, 'hr.approve') then
    raise exception 'Only somebody who may approve can switch an approval off.' using errcode = '42501';
  end if;
  if p_payload ? 'service_reminder' then s.service_reminder := (p_payload ->> 'service_reminder')::boolean; end if;
  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
  if p_payload ? 'survey_written' then s.survey_written := (p_payload ->> 'survey_written')::boolean; end if;
  if p_payload ? 'one_to_one_every_weeks' then
    s.one_to_one_every_weeks := (p_payload ->> 'one_to_one_every_weeks')::integer;
    if s.one_to_one_every_weeks not between 1 and 52 then raise exception 'Choose 1 to 52 weeks between one-to-ones.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'service_reminder_days' then
    s.service_reminder_days := (p_payload ->> 'service_reminder_days')::integer;
    if s.service_reminder_days not between 1 and 150 then raise exception 'Choose 1 to 150 days for the six-month reminder.' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'survey_min_answers' then
    s.survey_min_answers := (p_payload ->> 'survey_min_answers')::integer;
    if s.survey_min_answers not between 5 and 50 then raise exception 'Survey results need at least 5 answers (50 at most).' using errcode = 'P0001'; end if;
  end if;
  if p_payload ? 'thanks_seen_by' then
    s.thanks_seen_by := p_payload ->> 'thanks_seen_by';
    if s.thanks_seen_by is null or s.thanks_seen_by not in ('person', 'team') then raise exception '%', c_check using errcode = 'P0001'; end if;
  end if;

  if p_payload ? 'tips_by' then s.tips_by := nullif(p_payload ->> 'tips_by', ''); end if;
  if p_payload ? 'tips_way' then s.tips_way := nullif(p_payload ->> 'tips_way', ''); end if;
  if s.tips_by not in ('we', 'tronc') or s.tips_way not in ('hours', 'equal', 'points') then raise exception '%', c_check using errcode = 'P0001'; end if;
  if s.tips_way is not null and s.tips_by is distinct from 'we' then
    if p_payload ->> 'tips_way' is not null then
      raise exception 'With an independent tronc operator, the operator decides how tips are shared.' using errcode = 'P0001';
    end if;
    s.tips_way := null;
  end if;

  if p_payload ? 'outside_name' then s.outside_name := nullif(btrim(p_payload ->> 'outside_name'), ''); end if;
  if p_payload ? 'outside_phone' then s.outside_phone := nullif(btrim(p_payload ->> 'outside_phone'), ''); end if;
  if num_nonnulls(s.outside_name, s.outside_phone) = 1 or char_length(s.outside_name) not between 2 and 80 or s.outside_phone !~ '^[0-9+() ]{3,30}$' then
    raise exception 'Give the name and the phone number of the person outside the business.' using errcode = 'P0001';
  end if;

  if p_payload ? 'report_readers' then
    v := p_payload -> 'report_readers';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 20 then raise exception '%', c_check using errcode = 'P0001'; end if;
    select coalesce(array_agg(distinct m.id), '{}') into s.report_readers
    from jsonb_array_elements_text(v) x
    join public.memberships m on m.id = private.try_uuid(x) and m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'hr.cases';
    if cardinality(s.report_readers) <> jsonb_array_length(v) then
      raise exception 'Choose people who are allowed to handle cases, each one once.' using errcode = 'P0001';
    end if;
    if cardinality(s.report_readers) = 1 then
      raise exception 'Choose at least two people to receive confidential reports.' using errcode = 'P0001';
    end if;
  end if;

  -- the dates first, then the switches, so both can come together
  if p_payload ? 'dpia' then
    v := p_payload -> 'dpia';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each_text(v) loop
      if e.key <> all (c_parts) then raise exception '%', c_check using errcode = 'P0001'; end if;
      if nullif(e.value, '') is null then
        s.dpia := s.dpia - e.key;
      else
        begin v_day := e.value::date; exception when others then raise exception '%', c_check using errcode = 'P0001'; end;
        if v_day > private.org_today(p_org) or v_day < date '2018-05-25' then
          raise exception 'The date your DPIA was signed can''t be in the future.' using errcode = 'P0001';
        end if;
        if s.dpia -> e.key ->> 'on' is distinct from v_day::text then
          s.dpia := s.dpia || jsonb_build_object(e.key, jsonb_build_object('on', v_day, 'by', v_uid, 'recorded_at', now()));
        end if;
      end if;
    end loop;
  end if;
  if p_payload ? 'parts' then
    v := p_payload -> 'parts';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      if e.key <> all (c_parts) or jsonb_typeof(e.value) <> 'boolean' then raise exception '%', c_check using errcode = 'P0001'; end if;
      s.parts_on := array_remove(s.parts_on, e.key);
      if e.value::boolean then s.parts_on := s.parts_on || e.key; end if;
    end loop;
  end if;
  foreach k in array s.parts_on loop
    if s.dpia -> k ->> 'on' is null then
      raise exception 'Record the date of your DPIA first. This part stays off without it.' using errcode = 'P0001';
    end if;
  end loop;

  if p_payload ? 'job_page' then
    v := p_payload -> 'job_page';
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'on') is distinct from 'boolean'
       or jsonb_typeof(coalesce(v -> 'text', '""')) <> 'string' or char_length(coalesce(v ->> 'text', '')) > 2000
       or jsonb_typeof(coalesce(v -> 'questions', '[]')) <> 'array' or jsonb_typeof(coalesce(v -> 'pictures', '[]')) <> 'array' then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(v -> 'questions', '[]')) > 5 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'questions', '[]')) q
         where jsonb_typeof(q) <> 'string' or char_length(btrim(q #>> '{}')) not between 3 and 200) then
      raise exception 'Up to 5 questions of your own, 3 to 200 characters each.' using errcode = 'P0001';
    end if;
    -- pictures: only files of this business with a made-up name; the store for them comes with the job page
    if jsonb_array_length(coalesce(v -> 'pictures', '[]')) > 6 or exists (
         select 1 from jsonb_array_elements(coalesce(v -> 'pictures', '[]')) q
         where jsonb_typeof(q) <> 'string' or q #>> '{}' !~ ('^' || p_org || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$')) then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if (v ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
      raise exception 'Switch on applicants first, with the date of your DPIA. The job page needs it.' using errcode = 'P0001';
    end if;
    s.job_page := jsonb_build_object('on', v -> 'on', 'text', btrim(coalesce(v ->> 'text', '')), 'pictures', coalesce(v -> 'pictures', '[]'),
      'questions', (select coalesce(jsonb_agg(btrim(q) order by i), '[]') from jsonb_array_elements_text(coalesce(v -> 'questions', '[]')) with ordinality x(q, i)));
  elsif (s.job_page ->> 'on')::boolean and not ('applicants' = any (s.parts_on)) then
    s.job_page := s.job_page || '{"on": false}';
  end if;

  if p_payload ? 'key_figures' then
    v := p_payload -> 'key_figures';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    s.key_figures := '{}';
    for e in select * from jsonb_each(v) loop
      if jsonb_typeof(e.value) <> 'array' or exists (select 1 from jsonb_array_elements(e.value) f where f #>> '{}' <> all (c_figures))
         or not exists (select 1 from public.job_positions j where j.id = private.try_uuid(e.key) and j.organisation_id = p_org) then
        raise exception '%', c_check using errcode = 'P0001';
      end if;
      if jsonb_array_length(e.value) > 0 then
        s.key_figures := s.key_figures || jsonb_build_object(e.key, (select jsonb_agg(distinct f) from jsonb_array_elements(e.value) f));
      end if;
    end loop;
  end if;

  if p_payload ? 'help_lines' then
    v := p_payload -> 'help_lines';
    if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 10 or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'object') then
      raise exception '%', c_check using errcode = 'P0001';
    end if;
    if exists (select 1 from jsonb_array_elements(v) x
               where char_length(btrim(coalesce(x ->> 'name', ''))) not between 2 and 80
                  or coalesce(btrim(x ->> 'phone'), '') = '' and coalesce(btrim(x ->> 'web'), '') = ''
                  or coalesce(btrim(x ->> 'phone'), '') !~ '^[0-9+() ]{0,30}$'
                  or coalesce(btrim(x ->> 'web'), '') !~ '^(https://[^[:space:]<>"]+)?$'
                  or char_length(coalesce(x ->> 'web', '')) > 300) then
      raise exception 'Each help line needs a name, and a phone number or a web address that starts with https://' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('name', btrim(x ->> 'name'), 'phone', coalesce(btrim(x ->> 'phone'), ''), 'web', coalesce(btrim(x ->> 'web'), '')) order by i), '[]')
      into s.help_lines from jsonb_array_elements(v) with ordinality y(x, i);
  end if;

  if p_payload ? 'retention' then
    v := p_payload -> 'retention';
    if jsonb_typeof(v) <> 'object' then raise exception '%', c_check using errcode = 'P0001'; end if;
    for e in select * from jsonb_each(v) loop
      select * into r from private.hr_retention_kinds x where x.kind = e.key;
      if not found or jsonb_typeof(e.value) <> 'number' or e.value #>> '{}' !~ '^[0-9]{1,3}$' then raise exception '%', c_check using errcode = 'P0001'; end if;
      n := (e.value #>> '{}')::integer;
      if n < r.min_months then
        raise exception '% can''t be kept for less than %.%', r.name, private.hr_months_words(r.min_months),
          case when r.law_line is null then '' else ' This follows ' || r.law_line || '.' end using errcode = 'P0001';
      elsif n > r.max_months then
        raise exception '% can''t be kept for longer than %.', r.name, private.hr_months_words(r.max_months) using errcode = 'P0001';
      end if;
      insert into private.hr_retention (organisation_id, kind, months) values (p_org, e.key, n)
      on conflict (organisation_id, kind) do update set months = excluded.months;
    end loop;
  end if;

  s.version := o.version + 1; s.updated_by := v_uid; s.updated_at := now();
  update private.hr_settings x set
    version = s.version, report_readers = s.report_readers, outside_name = s.outside_name, outside_phone = s.outside_phone,
    reports_without_name = s.reports_without_name, dpia = s.dpia, parts_on = s.parts_on, vacancy_approval = s.vacancy_approval,
    job_page = s.job_page, pay_second_person = s.pay_second_person, tips_by = s.tips_by, tips_way = s.tips_way,
    one_to_one_every_weeks = s.one_to_one_every_weeks, share_one_to_ones = s.share_one_to_ones, service_reminder = s.service_reminder, service_reminder_days = s.service_reminder_days,
    key_figures = s.key_figures, thanks_seen_by = s.thanks_seen_by, survey_min_answers = s.survey_min_answers,
    survey_written = s.survey_written, help_lines = s.help_lines, updated_by = s.updated_by, updated_at = s.updated_at
  where x.organisation_id = p_org;
  -- which choices, never what they were set to
  perform private.hr_log(p_org, null, 'save_setup', jsonb_build_object('changed', (select jsonb_agg(x order by x) from jsonb_object_keys(p_payload) x)));
  return jsonb_build_object('version', s.version);
end;
$function$;
CREATE OR REPLACE FUNCTION public.hr_set_benefit_member(p_benefit uuid, p_membership uuid, p_payload jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b private.hr_benefits; o private.hr_benefit_members; v_on date; v_state text := p_payload ->> 'state'; v_note text := nullif(btrim(coalesce(p_payload ->> 'note', '')), '');
begin
  select * into b from private.hr_benefits where id = p_benefit;
  if b.id is null or not private.is_org_member(b.organisation_id) then raise exception 'Benefit not found.' using errcode = 'P0002'; end if;
  if private.membership_org(p_membership) is distinct from b.organisation_id then raise exception 'Person not found.' using errcode = 'P0002'; end if;
  if not private.hr_can_person(p_membership, 'hr.view') then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if p_payload ? 'amount_pence' and (not private.hr_can_person(p_membership, 'pay.manage') or private.my_membership(b.organisation_id) = p_membership) then
    raise exception 'You cannot change this amount.' using errcode = '42501';
  end if;
  begin v_on := (p_payload ->> 'on_date')::date; exception when others then v_on := null; end;
  if v_state is null or v_state not in ('offered', 'joined', 'left', 'declined') or v_on is null or v_on not between date '1980-01-01' and private.org_today(b.organisation_id) + 366
     or coalesce(p_payload ->> 'shares', '1') !~ '^[0-9]{1,9}$' or coalesce(p_payload ->> 'amount_pence', '0') !~ '^[0-9]{1,8}$' or char_length(v_note) not between 2 and 300 then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if v_note is not null and b.kind = 'health' then raise exception 'Nothing is written about a person''s health cover, only whether they joined.' using errcode = 'P0001'; end if;
  perform 1 from public.memberships where id = p_membership for update;
  select * into o from private.hr_benefit_members where benefit_id = b.id and membership_id = p_membership;
  insert into private.hr_benefit_members (benefit_id, membership_id, organisation_id, kind, state, on_date, joined_on, shares, note, amount_pence, amount_every, updated_by)
  values (b.id, p_membership, b.organisation_id, b.kind, v_state, v_on, case v_state when 'joined' then v_on when 'left' then o.joined_on end, case when b.kind = 'shares' then nullif((p_payload ->> 'shares')::integer, 0) end, v_note,
    case when p_payload ? 'amount_pence' then (p_payload ->> 'amount_pence')::integer else o.amount_pence end,
    case when p_payload ? 'amount_pence' then case when p_payload ->> 'amount_pence' is null then null else coalesce(p_payload ->> 'amount_every', 'month') end else o.amount_every end, (select auth.uid()))
  on conflict (benefit_id, membership_id) do update set state = excluded.state, on_date = excluded.on_date, joined_on = excluded.joined_on, shares = excluded.shares, note = excluded.note,
    amount_pence = excluded.amount_pence, amount_every = excluded.amount_every, updated_by = excluded.updated_by, updated_at = clock_timestamp();
  perform private.hr_log(b.organisation_id, p_membership, 'save_benefit', jsonb_build_object('benefit_id', b.id));
end;
$function$;
CREATE OR REPLACE FUNCTION public.hr_access_log_list(p_org uuid, p_limit integer DEFAULT 100)
 RETURNS TABLE(created_at timestamp with time zone, actor_name text, member_name text, action text, detail jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'audit.view') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select l.created_at, coalesce(ap.full_name, ''), coalesce(mp.full_name, ''), l.action, l.detail
    from private.hr_access_log l
    left join public.profiles ap on ap.id = l.actor_id
    left join public.memberships m on m.id = l.membership_id
    left join public.profiles mp on mp.id = m.user_id
    where l.organisation_id = p_org
      -- Someone limited to certain properties: lines about the people they cover, and what they did themselves.
      and (private.has_permission(p_org, 'locations.access_all')
           or l.actor_id = (select auth.uid())
           or l.membership_id in (select private.rls_hr_people('audit.view')))
    order by l.created_at desc
    limit least(greatest(p_limit, 1), 500);
end;
$function$;

-- 20270117042530_tip_record_rules
CREATE OR REPLACE FUNCTION public.pay_answer_tip_request(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r private.tip_requests;
begin
  select * into r from private.tip_requests where id = p_id for update;
  if r.id is null or not private.is_org_member(r.organisation_id) then raise exception 'Request not found.' using errcode = 'P0002'; end if;
  if not private.hr_can_person(r.membership_id, 'pay.manage') then raise exception 'You cannot do this for this person.' using errcode = '42501'; end if;
  if r.answered_at is null then
    update private.tip_requests set answered_at = now(), answered_by = (select auth.uid()), record = private.tip_record(r.membership_id, r.from_month, r.to_month) where id = r.id returning * into r;
    perform private.hr_log(r.organisation_id, r.membership_id, 'answer_tip_request', jsonb_build_object('request_id', r.id));
    perform private.notify(r.organisation_id, m.user_id, 'hr.tips', 'The tips record you asked for is ready', 'Open Me, My tips.', '/me/tips') from public.memberships m where m.id = r.membership_id and m.status = 'active';
  end if;
  return r.record;
end;
$function$;
CREATE OR REPLACE FUNCTION private.tip_request_put(p_membership uuid, p_from date, p_to date, p_asked_on date, p_written_by uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.memberships; v_id uuid; v_from date := date_trunc('month', p_from)::date; v_to date := date_trunc('month', p_to)::date; v_last date;
begin
  select * into m from public.memberships where id = p_membership for update;
  if v_from is null or v_to is null or v_to < v_from or v_to > private.org_today(m.organisation_id) or v_from < date_trunc('month', p_asked_on - interval '3 years')::date then
    raise exception 'Choose months of the last three years.' using errcode = 'P0001';
  end if;
  if m.starts_on is not null and v_from < date_trunc('month', m.starts_on)::date then raise exception 'The months can''t start before the first month of work here.' using errcode = 'P0001'; end if;
  select max(r.asked_on) into v_last from private.tip_requests r where r.membership_id = m.id;
  if v_last is not null and p_asked_on < (v_last + interval '3 months')::date then raise exception 'The record can be asked for once in three months.' using errcode = 'P0001'; end if;
  insert into private.tip_requests (organisation_id, membership_id, from_month, to_month, asked_on, written_by) values (m.organisation_id, m.id, v_from, v_to, p_asked_on, p_written_by) returning id into v_id;
  return v_id;
end;
$function$;
CREATE OR REPLACE FUNCTION private.tip_record(p_membership uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('month', x.month, 'place', x.place, 'total_pence', x.total, 'own_pence', x.own) order by x.month desc, x.place), '[]') from (
    select t.month, t.place, t.location_id, sum(t.pence) as total, sum(coalesce(s.pence, 0)) as own
    from private.tip_periods t left join private.tip_shares s on s.period_id = t.id and s.membership_id = p_membership
    where t.state = 'confirmed' and t.month between p_from and p_to and t.organisation_id = private.membership_org(p_membership)
      and exists (select 1 from private.tip_periods n join private.tip_shares z on z.period_id = n.id and z.membership_id = p_membership
                  where n.state = 'confirmed' and n.organisation_id = t.organisation_id and n.month = t.month and n.place = t.place and n.location_id is not distinct from t.location_id)
    group by 1, 2, 3) x;
$function$;
drop function private.tip_concerns(uuid, private.tip_periods);
alter table private.tip_requests drop column due_on;
alter table private.tip_requests add column due_on date not null generated always as (asked_on + 28) stored;

-- 20270117042520_pay_never_twice
drop function public.pay_make_run(uuid, date, date, uuid, uuid, boolean), public.pay_file_overlap(uuid, date, date, uuid);
CREATE OR REPLACE FUNCTION public.pay_make_run(p_org uuid, p_from date, p_to date, p_location uuid, p_seen uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_scope text; r private.pay_runs; v_rows jsonb; v_members uuid[]; v_id uuid; v_items jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance')
     or p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'You cannot make a payroll file.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  v_scope := private.pay_scope(p_org, p_location);
  perform private.pay_lock(p_org);
  select * into r from private.pay_runs x where x.organisation_id = p_org and x.from_on = p_from and x.to_on = p_to and x.scope = v_scope and x.state = 'made';
  if r.id is distinct from p_seen then
    -- somebody pressed at the same moment: their file is the answer
    if r.id is not null and r.replaces_id is not distinct from p_seen and r.made_at > now() - interval '2 minutes' and private.pay_run_reach(r) then return r.id; end if;
    raise exception 'Somebody else made or took back this payroll file in the meantime. Load the page again.' using errcode = 'P0001';
  end if;
  if r.id is not null and not private.pay_run_reach(r) then
    raise exception 'The payroll file of this period has people you do not cover. Somebody with every property has to make it again.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payroll_checks(p_org, p_from, p_to, p_location) c where c.severity = 'block') then
    raise exception 'Something still has to be put right before the payroll file can be made. Look at the checks.' using errcode = 'P0001';
  end if;

  -- what was in the file before, and what is agreed and in no file
  select coalesce(jsonb_agg(to_jsonb(d)), '[]') into v_items from (
    select e.source, e.source_id, e.membership_id, e.pence from private.pay_extras_due(p_org, 'infinity', null) e
     where r.id is not null and exists (select 1 from private.pay_run_items i where i.run_id = r.id and i.live and i.source = e.source and i.source_id = e.source_id)
    union
    select e.source, e.source_id, e.membership_id, e.pence from private.pay_extras_due(p_org, p_to, p_location) e
     where e.membership_id in (select private.rls_hr_people('pay.manage')) and not private.pay_in_file(e.source, e.source_id)) d;
  if r.id is not null and (select count(*) from private.pay_run_items i where i.run_id = r.id and i.live)
       > (select count(*) from jsonb_array_elements(v_items) x join private.pay_run_items i on i.run_id = r.id and i.live and i.source = x ->> 'source' and i.source_id = (x ->> 'source_id')::uuid) then
    raise exception 'A bonus or tips share of the last file could not be found, so no new file was made.' using errcode = 'P0001';
  end if;

  with e as (select to_jsonb(x) as j, x.membership_id as mid from public.payroll_export(p_org, p_from, p_to, p_location) x),
  b as (select (x ->> 'membership_id')::uuid as mid, coalesce(sum((x ->> 'pence')::bigint) filter (where x ->> 'source' = 'bonus'), 0) as bonus,
               coalesce(sum((x ->> 'pence')::bigint) filter (where x ->> 'source' = 'tips'), 0) as tips
        from jsonb_array_elements(v_items) x group by 1),
  -- somebody with a bonus or tips and no hours in the period, a leaver for example
  more as (
    select b.mid, jsonb_build_object('membership_id', m.id, 'full_name', coalesce(p.full_name, ''), 'payroll_id', sp.payroll_id, 'pay_type', rt.pay_type,
      'paid_minutes', 0, 'unapproved_entries', 0, 'rate_pence', case when rt.pay_type = 'hourly' then rt.amount_pence end, 'gross_pence', 0, 'rota_minutes', 0,
      'contracted_hours', null, 'leave_minutes', 0, 'leave_pence', 0, 'training_minutes', 0, 'training_pence', 0, 'holiday_basis', private.holiday_basis(m.id, p_to),
      'rolled_up_pence', 0, 'sick_days', 0, 'ssp_days', 0, 'ssp_estimate_pence', null, 'ssp_notes', '[]'::jsonb, 'salary_period_pence', 0,
      'holiday_rate_pence', null, 'holiday_weeks', null, 'holiday_pence', 0) as j
    from b join public.memberships m on m.id = b.mid left join public.profiles p on p.id = m.user_id left join private.staff_personal sp on sp.membership_id = m.id
    left join lateral private.rate_on(m.id, p_to) rt on true
    where not exists (select 1 from e where e.mid = b.mid)
  ), a as (
    select z.mid, z.j || jsonb_build_object('bonus_pence', coalesce(b.bonus, 0), 'tips_pence', coalesce(b.tips, 0)) as j
    from (select e.j, e.mid from e union all select more.j, more.mid from more) z left join b on b.mid = z.mid
  )
  select jsonb_agg(a.j order by a.j ->> 'full_name', a.mid), array_agg(a.mid) into v_rows, v_members from a;
  if v_rows is null then raise exception 'There is nothing to pay in this period.' using errcode = 'P0001'; end if;
  if (select coalesce(sum((x ->> 'bonus_pence')::bigint + (x ->> 'tips_pence')::bigint), 0) from jsonb_array_elements(v_rows) x)
     <> (select coalesce(sum((x ->> 'pence')::bigint), 0) from jsonb_array_elements(v_items) x) then
    raise exception 'The bonuses and tips do not add up, so no file was made.' using errcode = 'P0001';
  end if;

  if r.id is not null then
    update private.pay_runs set state = 'replaced', closed_at = now(), closed_by = (select auth.uid()) where id = r.id;
    update private.pay_run_items set live = false where run_id = r.id;
  end if;
  insert into private.pay_runs (organisation_id, from_on, to_on, location_id, scope, rows, members, made_by, replaces_id)
  values (p_org, p_from, p_to, p_location, v_scope, v_rows, v_members, (select auth.uid()), r.id) returning id into v_id;
  insert into private.pay_run_items (organisation_id, run_id, source, source_id, pence)
  select p_org, v_id, x ->> 'source', (x ->> 'source_id')::uuid, (x ->> 'pence')::bigint from jsonb_array_elements(v_items) x;
  perform private.hr_log(p_org, null, 'make_pay_run', jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location, 'run_id', v_id));
  return v_id;
end;
$function$;
revoke all on function public.pay_make_run(uuid, date, date, uuid, uuid) from public, anon;
grant execute on function public.pay_make_run(uuid, date, date, uuid, uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.pay_runs(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_scope text := private.pay_scope(p_org, null);
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') then raise exception 'You cannot see payroll files.' using errcode = '42501'; end if;
  return (
    with seen as materialized (
      select r.id, r.from_on, r.to_on, r.location_id, r.scope, r.members, r.made_by, r.made_at, r.state, r.closed_at, r.downloaded_at
      from private.pay_runs r where r.organisation_id = p_org
        and (private.has_permission(p_org, 'locations.access_all') or r.members <@ (select coalesce(array_agg(x), '{}') from private.rls_hr_people('pay.manage') x))
      order by r.made_at desc limit 200)
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'from', s.from_on, 'to', s.to_on, 'location_id', s.location_id, 'location', l.name,
        'mine', s.scope like 'mine:%', 'yours', s.location_id is not null or s.scope = v_scope, 'state', s.state, 'people', cardinality(s.members), 'made_at', s.made_at,
        'made_by', private.person_name(p.preferred_name, p.full_name), 'closed_at', s.closed_at, 'downloaded_at', s.downloaded_at,
        'bonus_pence', (select coalesce(sum(i.pence), 0) from private.pay_run_items i where i.run_id = s.id and i.source = 'bonus'),
        'tips_pence', (select coalesce(sum(i.pence), 0) from private.pay_run_items i where i.run_id = s.id and i.source = 'tips'),
        -- somebody would be paid twice for the same days
        'overlaps', s.state = 'made' and exists (select 1 from private.pay_runs o where o.organisation_id = p_org and o.id <> s.id and o.state = 'made'
                                                   and o.from_on <= s.to_on and o.to_on >= s.from_on and o.members && s.members))
      order by s.made_at desc, s.id), '[]'::jsonb)
    from seen s left join public.locations l on l.id = s.location_id left join public.profiles p on p.id = s.made_by);
end;
$function$;
drop function private.pay_same_days(uuid, date, date, text, uuid[], uuid);

-- 20270117042510_pay_home_property
CREATE OR REPLACE FUNCTION public.payroll_export(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(membership_id uuid, full_name text, payroll_id text, pay_type text, paid_minutes integer, unapproved_entries integer, rate_pence integer, gross_pence bigint, rota_minutes integer, contracted_hours numeric, leave_minutes integer, leave_pence bigint, training_minutes integer, training_pence bigint, holiday_basis text, rolled_up_pence bigint, sick_days integer, ssp_days integer, ssp_estimate_pence bigint, ssp_notes text[], salary_period_pence bigint, holiday_rate_pence integer, holiday_weeks integer, holiday_pence bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  perform private.hr_log(p_org, null, 'export_payroll',
    jsonb_build_object('from', p_from, 'to', p_to, 'location', p_location));
  return query
  with entries as (
    select te.membership_id,
      (te.clock_in_at at time zone 'Europe/London')::date as work_date,
      te.status,
      coalesce(sh.is_training, false) as tr,
      -- Review C (I5): rolled-up holiday pay as it applied on the day worked.
      (private.rolled_up_on(p_org, (te.clock_in_at at time zone 'Europe/London')::date)
       and private.holiday_basis(te.membership_id, (te.clock_in_at at time zone 'Europe/London')::date) = 'irregular') as rolled,
      greatest(0,
        round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org
      and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  worked as (
    select e.membership_id,
      max(r.pay_type) as rtype,
      coalesce(sum(e.mins) filter (where e.status = 'approved'), 0)::int as mins,
      count(*) filter (where e.status <> 'approved')::int as unapproved,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and r.pay_type = 'hourly'), 0)::bigint as gross,
      coalesce(sum(e.mins) filter (where e.status = 'approved' and e.tr), 0)::int as tmins,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.tr and r.pay_type = 'hourly'), 0)::bigint as tpence,
      coalesce(sum(round(e.mins * r.amount_pence / 60.0))
        filter (where e.status = 'approved' and e.rolled and r.pay_type = 'hourly'), 0)::bigint as rgross
    from entries e
    left join lateral private.rate_on(e.membership_id, e.work_date) r on true
    group by e.membership_id
  ),
  rota as (
    select s.membership_id,
      sum(greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60)::int - s.break_minutes))::int as mins
    from public.shifts s
    where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
      and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or s.location_id = p_location)
    group by s.membership_id
  ),
  lv as (
    select l.membership_id,
      sum(l.minutes)::int as mins,
      coalesce(sum(round(l.minutes * r.amount_pence * l.multiplier / 60.0))
        filter (where r.pay_type = 'hourly'), 0)::bigint as pence,
      max(r.pay_type) as rtype,
      max(r.amount_pence) filter (where r.pay_type = 'hourly') as rate,
      -- Irregular-hours staff paid by the hour and not on rolled-up holiday pay that day: their
      -- paid leave is priced at the 52-week average (minutes × multiplier).
      coalesce(sum(l.minutes * l.multiplier) filter (where r.pay_type = 'hourly'
        and private.holiday_basis(l.membership_id, l.leave_date) = 'irregular'
        and not private.rolled_up_on(p_org, l.leave_date)), 0) as hmins
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where p_location is null or private.member_at_location(l.membership_id, p_location)
    group by l.membership_id
  ),
  sick as (
    select x.membership_id, x.sick_days, x.ssp_days, x.ssp_pence, x.notes
    from private.ssp_estimate(p_org, p_from, p_to) x
    where p_location is null or private.member_at_location(x.membership_id, p_location)
  ),
  -- The 52-week rate only for the people with leave to price: the planner ran it for everybody.
  hol as materialized (
    select l.membership_id, h.rate_pence, h.weeks
    from lv l cross join lateral private.holiday_rate(l.membership_id, p_from) h
    where l.hmins > 0
  ),
  people as (
    select w.membership_id from worked w
    union select r.membership_id from rota r
    union select l.membership_id from lv l
    union select k.membership_id from sick k
  )
  select m.id,
    coalesce(p.full_name, '')::text,
    sp.payroll_id,
    coalesce(w.rtype, l.rtype, (select r.pay_type from private.rate_on(m.id, p_to) r)),
    coalesce(w.mins, 0),
    coalesce(w.unapproved, 0),
    coalesce(w.rate, l.rate),
    coalesce(w.gross, 0),
    coalesce(ro.mins, 0),
    rp.contracted_hours,
    coalesce(l.mins, 0),
    coalesce(l.pence, 0),
    coalesce(w.tmins, 0),
    coalesce(w.tpence, 0),
    private.holiday_basis(m.id, p_to),
    round(coalesce(w.rgross, 0) * 0.1207)::bigint,
    coalesce(k.sick_days, 0),
    coalesce(k.ssp_days, 0),
    k.ssp_pence,
    coalesce(k.notes, '{}'::text[]),
    coalesce((select round(r.amount_pence / case st.period when 'weekly' then 52.0 else 12.0 end)::bigint
              from private.rate_on(m.id, p_to) r where r.pay_type = 'salary'), 0),
    case when coalesce(l.hmins, 0) > 0 then round(hr.rate_pence)::int end,
    case when coalesce(l.hmins, 0) > 0 then hr.weeks end,
    case when coalesce(l.hmins, 0) > 0 and hr.rate_pence is not null
         then round(l.hmins * hr.rate_pence / 60.0)::bigint else 0 end
  from people x
  cross join (select coalesce((select s.holiday_pay_period from public.rota_settings s
                               where s.organisation_id = p_org), 'monthly') as period) st
  join public.memberships m on m.id = x.membership_id and m.organisation_id = p_org
  join public.profiles p on p.id = m.user_id
  left join worked w on w.membership_id = m.id
  left join rota ro on ro.membership_id = m.id
  left join lv l on l.membership_id = m.id
  left join sick k on k.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  left join private.staff_personal sp on sp.membership_id = m.id
  left join hol hr on hr.membership_id = m.id
  where m.id in (select private.rls_hr_people('pay.manage'))
  order by p.full_name;
end;
$function$;
CREATE OR REPLACE FUNCTION public.payroll_checks(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS TABLE(severity text, check_key text, membership_id uuid, full_name text, work_date date, detail integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is not null and not coalesce(private.can_access_location(p_org, p_location), false) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.*, (te.clock_in_at at time zone 'Europe/London')::date as d,
      coalesce(te.break_minutes_override,
        (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
         from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null)) as brk
    from public.time_entries te
    where te.organisation_id = p_org
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  pl as materialized (
    select l.membership_id, l.leave_date from private.paid_leave_days(p_org, p_from, p_to) l
     where p_location is null or private.member_at_location(l.membership_id, p_location)
  ),
  -- Minimum wage: each paid day (the same days as the pay-rate check) with the hourly rate
  -- in force and the minimum for the person's age that day (under-16s have no row).
  mw as (
    select x.mid, x.day, r.amount_pence as rate, sp.date_of_birth as dob,
           w.min_pence, w.adult_pence, w.band_pence, w.certain
    from (
      select e.membership_id as mid, e.d as day from e where e.status = 'approved'
      union
      select l.membership_id, l.leave_date from pl l
    ) x
    cross join lateral private.rate_on(x.mid, x.day) r
    left join private.staff_personal sp on sp.membership_id = x.mid
    left join public.staff_profiles pf on pf.membership_id = x.mid
    cross join lateral private.minimum_wage_on(sp.date_of_birth, coalesce(pf.employment_type = 'apprentice', false),
                                               pf.apprenticeship_start, x.day) w
    where r.pay_type = 'hourly'
  ),
  issues as (
    -- Still clocked in.
    select 'block'::text as sev, 'not_clocked_out'::text as k, e.membership_id as mid, e.d as day, null::int as n
      from e where e.clock_out_at is null
    union all
    -- Finished but not approved (one line per person).
    select 'block', 'unapproved', e.membership_id, null, count(*)::int
      from e where e.status = 'completed' group by e.membership_id
    union all
    -- Approved hours or paid leave but no pay rate on the day.
    select 'block', 'no_rate', x.mid, min(x.day), count(*)::int from (
      select e.membership_id as mid, e.d as day from e where e.status = 'approved'
      union all
      select l.membership_id, l.leave_date from pl l
    ) x
    where not exists (select 1 from private.rate_on(x.mid, x.day) r where r.membership_id is not null)
    group by x.mid
    union all
    -- Worked time differs from the shift by more than 30 minutes.
    select 'warn', 'variance', e.membership_id, e.d,
      ((round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int - e.brk)
       - (round(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes))::int
      from e join public.shifts s on s.id = e.shift_id
      where e.clock_out_at is not null
        and abs((round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int - e.brk)
                - (round(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes)) > 30
    union all
    -- The same minutes in two entries (the later one is named; the other may be at another property or
    -- in another period). New ones are refused; these are from before 29/12/2026.
    select 'warn', 'overlap', e.membership_id, e.d,
      (extract(epoch from least(date_trunc('minute', e.clock_out_at), date_trunc('minute', o.clock_out_at))
                          - greatest(date_trunc('minute', e.clock_in_at), date_trunc('minute', o.clock_in_at))) / 60)::int
      from e join public.time_entries o on o.membership_id = e.membership_id and o.id <> e.id
        -- (no entry lasts over 24 hours)
        and o.clock_in_at between e.clock_in_at - interval '24 hours' and e.clock_out_at
      where e.clock_out_at is not null and o.clock_out_at is not null
        and tstzrange(date_trunc('minute', e.clock_in_at), date_trunc('minute', e.clock_out_at))
            && tstzrange(date_trunc('minute', o.clock_in_at), date_trunc('minute', o.clock_out_at))
        and ((o.clock_in_at, o.id) < (e.clock_in_at, e.id) or not exists (select 1 from e x where x.id = o.id))
    union all
    -- Time worked without a shift on the rota.
    select 'warn', 'not_on_rota', e.membership_id, e.d, null from e where e.shift_id is null and e.method <> 'manager'
    union all
    -- More than 6 hours with under 20 minutes' break (Working Time Regulations).
    select 'warn', 'short_break', e.membership_id, e.d, e.brk
      from e where e.clock_out_at is not null
        and extract(epoch from e.clock_out_at - e.clock_in_at) > 6 * 3600 and e.brk < 20
    union all
    -- A finished published shift with no time and no approved leave that day.
    select 'warn', 'no_timesheet', s.membership_id, (s.starts_at at time zone 'Europe/London')::date, null
      from public.shifts s
      where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
        and s.ends_at < now()
        and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
        and (p_location is null or s.location_id = p_location)
        and not exists (select 1 from public.time_entries t where t.membership_id = s.membership_id
                        and (t.shift_id = s.id
                               or t.clock_in_at < s.ends_at and coalesce(t.clock_out_at, 'infinity') > s.starts_at
                                  and private.time_entry_range(t) && tstzrange(s.starts_at, s.ends_at)))
        and not exists (select 1 from public.leave_requests lr where lr.membership_id = s.membership_id
                        and lr.status = 'approved'
                        and (s.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on)
    union all
    -- Paid below the minimum wage for their age (certain: known age and apprenticeship year).
    select 'block', 'below_minimum', w.mid, min(w.day), ((array_agg(w.min_pence order by w.day))[1])::int
      from mw w where w.min_pence is not null and w.rate < w.min_pence group by w.mid
    union all
    -- No date of birth, and below the 21-and-over rate: the age band cannot be told.
    select 'warn', 'min_wage_no_dob', w.mid, min(w.day), ((array_agg(w.adult_pence order by w.day))[1])::int
      from mw w where w.dob is null and w.rate < w.adult_pence group by w.mid
    union all
    -- Apprentice aged 19 or over with no start date, paid the apprentice rate or more but below
    -- their age band: fine only in the first year of the apprenticeship.
    select 'warn', 'apprentice_year', w.mid, min(w.day), ((array_agg(w.band_pence order by w.day))[1])::int
      from mw w where not w.certain and w.dob is not null
        and w.rate >= w.min_pence and w.rate < w.band_pence group by w.mid
  )
  select i.sev, i.k, i.mid, coalesce(p.full_name, '')::text, i.day, i.n
  from issues i
  join public.memberships m on m.id = i.mid
  join public.profiles p on p.id = m.user_id
  where m.id in (select private.rls_hr_people('pay.manage'))
  order by case i.sev when 'block' then 0 else 1 end, p.full_name, i.day nulls first;
end;
$function$;
drop function private.pay_file_notes(uuid, date, date, uuid), private.pay_home(uuid);
