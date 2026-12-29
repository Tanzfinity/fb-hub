-- Taventra Hub · Surveys without names (plan docs/superpowers/plans/2026-12-29-hr-seven-pillars.md, task 19; owner's approval 29/12/2026).
--
-- "Your name is not kept with your answers." What that rests on:
--  * private.hr_survey_done says who was asked and whether they answered (so that nobody answers twice): no time, no answer.
--    private.hr_survey_answers is ONE row for a whole survey: numbers of each choice, and the written answers in mixed order.
--    There is no row for one person's answers, so there is no id, order or time to match, and somebody recognised by their
--    words does not give away their other answers.
--  * Every answer writes that row and every row of the list again, so the database's own marks (xmin, ctid) are the same for all.
--  * HR sees how many had answered by the last night, never who and never the moment. Results come the day after the last day,
--    also when it was ended early, once, and never change: nobody can stop at the answer they choose, or look twice.
--  * Fewer answers than the business's least number (5 or more, fixed when the survey is sent): nothing is shown, and they are deleted.
--  * One way of grouping for each survey, chosen by the app when it is sent. A group with too few people asked is never kept
--    apart; one with too few answers goes to "other teams" that night, with the next smallest when it would give the first away.
--  * Nobody is asked again within 14 days, so two surveys can't be taken from each other. Somebody who may read results is not
--    asked, because they could take their own answers away.
--  * Not prevented, and said on the page: the writer's own words; everybody answering the same; the hosting companies' technical
--    logs; somebody who runs the database, or keeps its backups, comparing it before and after an answer.
--  * Errors are caught, so a refused row never puts an answer in the database's log.
-- Test: supabase/tests/hr_surveys_test.sql. Rollback: docs/rollback/2027-01-17-hr-listening.sql.
insert into private.hr_log_actions (action) values ('send_survey'), ('end_survey'), ('take_back_survey') on conflict do nothing;

create table private.hr_surveys (
  id uuid primary key,                                      -- the form's own id: the same form twice makes one
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text not null check (title = btrim(title) and char_length(title) between 2 and 80),
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 5),   -- [{text, kind}]; never changed
  location_id uuid,                                         -- empty: the whole business
  whole boolean not null,                                   -- also after a property is deleted
  place text,                                               -- "Kitchen, Oakmere House", as it was
  sent_on date not null,
  ends_on date not null,
  min_answers integer not null check (min_answers >= 5),
  asked integer not null,
  counted integer not null default 0,                       -- answers by the last night
  groups jsonb not null default '{}',                       -- {g1: name}
  finished boolean not null default false,
  trimmed boolean not null default false,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete set null (location_id),
  check (ends_on >= sent_on)
);
create index hr_surveys_org_idx on private.hr_surveys (organisation_id);
create index hr_surveys_location_idx on private.hr_surveys (location_id, organisation_id);

create table private.hr_survey_done (
  survey_id uuid not null references private.hr_surveys (id) on delete cascade,
  membership_id uuid not null,
  organisation_id uuid not null,
  grp text not null,
  done boolean,                                             -- emptied when the survey is over
  primary key (survey_id, membership_id),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_survey_done_member_idx on private.hr_survey_done (membership_id, organisation_id);

create table private.hr_survey_answers (
  survey_id uuid primary key references private.hr_surveys (id) on delete cascade,
  counts jsonb not null,                                    -- {group: {n, q: [[left empty, no, a little, mostly, yes], …]}}
  words jsonb not null default '{}'                         -- {question: [text, …]}
);
alter table private.hr_surveys enable row level security;
alter table private.hr_survey_done enable row level security;
alter table private.hr_survey_answers enable row level security;
revoke all on private.hr_surveys, private.hr_survey_done, private.hr_survey_answers from public, anon, authenticated, service_role;
comment on table private.hr_survey_answers is 'One row a survey: numbers and mixed words. Never a row, id or time for one person''s answers.';

-- Who is asked: people at work who can open the page, by their main place, without those who may read results.
create function private.hr_survey_people(p_org uuid, p_location uuid, p_department uuid)
returns table (membership_id uuid, user_id uuid, location_id uuid, department_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.id, m.user_id, w.location_id, w.department_id
  from public.memberships m
  left join lateral (select ea.location_id, ea.department_id from public.employee_assignments ea where ea.membership_id = m.id
                     order by ea.added_from_elsewhere, ea.is_primary desc, ea.is_main_department desc, ea.created_at, ea.id limit 1) w on true
  where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null and (m.ends_on is null or m.ends_on >= private.org_today(p_org))
    and (p_location is null or w.location_id = p_location) and (p_department is null or w.department_id = p_department)
    and not exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'hr.view')
    and private.person_module_ok(p_org, m.user_id, 'hr_pay');
$$;

-- HR with two-step sign-in, for a property of theirs; a survey of the whole business needs every property.
create function private.can_reach_hr_place(p_org uuid, p_location uuid, p_whole boolean)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.hr_can(p_org, 'hr.view')
    and (private.has_permission(p_org, 'locations.access_all') or not p_whole and p_location is not null and private.can_access_location(p_org, p_location)), false);
$$;

create function private.require_survey(p_survey uuid)
returns private.hr_surveys
language plpgsql security definer set search_path = '' as $$
declare s private.hr_surveys;
begin
  select * into s from private.hr_surveys where id = p_survey;
  if s.id is null or not private.can_reach_hr_place(s.organisation_id, s.location_id, s.whole) then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  return s;
end;
$$;

-- Two groups made one.
create function private.hr_survey_merge(p_counts jsonb, p_from text, p_to text)
returns jsonb
language sql immutable set search_path = '' as $$
  select (p_counts - p_from) || jsonb_build_object(p_to, case when p_counts -> p_to is null then p_counts -> p_from else jsonb_build_object(
    'n', (p_counts -> p_from ->> 'n')::int + (p_counts -> p_to ->> 'n')::int,
    'q', (select jsonb_agg((select jsonb_agg(x.v::int + (p_counts -> p_to -> 'q' -> (q.i - 1)::int ->> (x.j - 1)::int)::int order by x.j) from jsonb_array_elements_text(q.v) with ordinality x(v, j)) order by q.i)
          from jsonb_array_elements(p_counts -> p_from -> 'q') with ordinality q(v, i))) end);
$$;

-- The survey is over: too few answers are deleted, small groups joined, and who answered forgotten. Runs once.
create function private.hr_survey_finish(p_survey uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.hr_surveys; c jsonb; g text; v_other int; v_all int;
begin
  select * into s from private.hr_surveys where id = p_survey for update;
  if s.id is null or s.finished or s.ends_on >= private.org_today(s.organisation_id) then return; end if;
  select a.counts into c from private.hr_survey_answers a where a.survey_id = s.id;
  select coalesce(sum((e.value ->> 'n')::int), 0) into v_all from jsonb_each(c) e;
  if v_all < s.min_answers then
    delete from private.hr_survey_answers where survey_id = s.id;
    c := '{}';
  else
    loop
      v_other := coalesce((c -> 'other' ->> 'n')::int, 0);
      select e.key into g from jsonb_each(c) e where e.key <> 'other' and ((e.value ->> 'n')::int < s.min_answers or v_other between 1 and s.min_answers - 1)
      order by (e.value ->> 'n')::int, e.key limit 1;
      exit when g is null;
      c := private.hr_survey_merge(c, g, 'other');
    end loop;
    if v_other = 0 then
      c := c - 'other';
      -- one group is everybody
      if (select count(*) from jsonb_object_keys(c)) = 1 then c := private.hr_survey_merge(c, (select k from jsonb_object_keys(c) k), 'other'); end if;
    end if;
    update private.hr_survey_answers set counts = c where survey_id = s.id;
  end if;
  update private.hr_survey_done set done = null where survey_id = s.id;
  update private.hr_surveys set finished = true, counted = v_all,
    groups = (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(s.groups) e where c ? e.key) where id = s.id;
end;
$$;

-- p_payload: title, questions [{text, kind: choice or words}], location_id, department_id, ends_on.
create function public.hr_send_survey(p_org uuid, p_payload jsonb, p_client_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c_check constant text := 'Please check the details and try again.';
  v_loc uuid := private.try_uuid(p_payload ->> 'location_id'); v_dep uuid := private.try_uuid(p_payload ->> 'department_id');
  v_today date := private.org_today(p_org); v_ends date; v_title text := btrim(coalesce(p_payload ->> 'title', ''));
  v_place text; v_q jsonb := '[]'; x jsonb; v_least int; v_n int; v_wait date; v_by text; v_groups jsonb := '{}'; v_zero jsonb; s private.hr_settings;
begin
  if p_org is null or not private.can_reach_hr_place(p_org, v_loc, p_payload ->> 'location_id' is null) then raise exception 'You cannot do this.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'surveys') then raise exception 'Surveys are off. Switch them on in HR set-up, with the date of your DPIA.' using errcode = 'P0001'; end if;
  if p_client_id is null or p_payload is null or pg_column_size(p_payload) > 20000 or v_dep is null and p_payload ->> 'department_id' is not null or v_dep is not null and v_loc is null
     or jsonb_typeof(p_payload -> 'questions') is distinct from 'array' then raise exception '%', c_check using errcode = 'P0001'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hr_survey:' || p_org, 0));
  if exists (select 1 from private.hr_surveys z where z.id = p_client_id and z.organisation_id = p_org) then return p_client_id; end if;
  if char_length(v_title) not between 2 and 80 then raise exception 'Give it a name of 2 to 80 characters.' using errcode = 'P0001'; end if;
  s := private.hr_settings_of(p_org);
  v_least := greatest(s.survey_min_answers, 5);
  for x in select e from jsonb_array_elements(p_payload -> 'questions') e loop
    if jsonb_typeof(x) <> 'object' or char_length(btrim(coalesce(x ->> 'text', ''))) not between 3 and 200 then raise exception 'Write each question in 3 to 200 characters.' using errcode = 'P0001'; end if;
    if coalesce(x ->> 'kind', '') not in ('choice', 'words') then raise exception '%', c_check using errcode = 'P0001'; end if;
    if x ->> 'kind' = 'words' and not s.survey_written then raise exception 'Written answers are off in HR set-up.' using errcode = 'P0001'; end if;
    v_q := v_q || jsonb_build_object('text', btrim(x ->> 'text'), 'kind', x ->> 'kind');
  end loop;
  if jsonb_array_length(v_q) not between 1 and 5 then raise exception 'Ask 1 to 5 questions.' using errcode = 'P0001'; end if;
  begin v_ends := (p_payload ->> 'ends_on')::date; exception when others then v_ends := null; end;
  if v_ends is null or v_ends < v_today + 2 or v_ends > v_today + 60 then raise exception 'Choose a last day 2 to 60 days from today.' using errcode = 'P0001'; end if;
  if v_loc is not null then
    select concat_ws(', ', (select d.name from public.departments d where d.id = v_dep), l.name) into v_place from public.locations l
    where l.id = v_loc and l.organisation_id = p_org and l.archived_at is null
      and (v_dep is null or exists (select 1 from public.departments d where d.id = v_dep and d.organisation_id = p_org and d.archived_at is null and (d.location_id is null or d.location_id = v_loc)));
    if v_place is null then raise exception '%', c_check using errcode = 'P0001'; end if;
  end if;
  select count(*) into v_n from private.hr_survey_people(p_org, v_loc, v_dep);
  if v_n < v_least then
    raise exception 'A survey needs at least % people to ask, so that nobody is recognised. People who can read the results are not counted.', v_least using errcode = 'P0001';
  end if;
  select max(z.ends_on) + 15 into v_wait from private.hr_surveys z
  where z.organisation_id = p_org and z.ends_on > v_today - 15
    and exists (select 1 from private.hr_survey_done y where y.survey_id = z.id and y.membership_id in (select p.membership_id from private.hr_survey_people(p_org, v_loc, v_dep) p));
  if v_wait is not null then
    raise exception 'Some of these people were asked less than 14 days ago. Two surveys close together could show what one person said. Send it from %.', to_char(v_wait, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;

  -- one way of grouping: properties, or the departments of one property
  v_by := case when v_dep is not null then null
               when v_loc is null and (select count(distinct p.location_id) from private.hr_survey_people(p_org, null, null) p) > 1 then 'property' else 'department' end;
  insert into private.hr_surveys (id, organisation_id, title, questions, location_id, whole, place, sent_on, ends_on, min_answers, asked)
  values (p_client_id, p_org, v_title, v_q, v_loc, v_loc is null, v_place, v_today, v_ends, v_least, v_n);
  with people as materialized (
    select p.membership_id, case v_by when 'property' then p.location_id when 'department' then p.department_id end as g from private.hr_survey_people(p_org, v_loc, v_dep) p
  ), big as (
    select b.g, 'g' || row_number() over (order by b.name, b.g) as key, b.name
    from (select p.g, coalesce((select l.name from public.locations l where l.id = p.g), (select d.name from public.departments d where d.id = p.g)) as name
          from people p where p.g is not null group by p.g having count(*) >= v_least) b
  ), listed as (
    insert into private.hr_survey_done (survey_id, membership_id, organisation_id, grp, done)
    select p_client_id, p.membership_id, p_org, coalesce(b.key, 'other'), false from people p left join big b on b.g = p.g order by p.membership_id
  )
  select coalesce(jsonb_object_agg(b.key, b.name), '{}') into v_groups from big b;
  update private.hr_surveys set groups = v_groups where id = p_client_id;
  v_zero := jsonb_build_object('n', 0, 'q', (select jsonb_agg('[0, 0, 0, 0, 0]'::jsonb) from jsonb_array_elements(v_q)));
  insert into private.hr_survey_answers (survey_id, counts)
  select p_client_id, jsonb_build_object('other', v_zero) || coalesce((select jsonb_object_agg(k, v_zero) from jsonb_object_keys(v_groups) k), '{}');
  perform private.hr_log(p_org, null, 'send_survey', null);
  perform private.notify(p_org, p.user_id, 'hr.survey', 'A short survey for you', 'It takes one minute. Your name is not kept with your answers.', '/me/survey/' || p_client_id)
  from private.hr_survey_people(p_org, v_loc, v_dep) p;
  return p_client_id;
end;
$$;

-- For somebody who was asked: the questions, or that they answered, or that it is over.
create function public.hr_survey(p_survey uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.hr_surveys; d private.hr_survey_done;
begin
  select * into s from private.hr_surveys where id = p_survey;
  select * into d from private.hr_survey_done x where x.survey_id = s.id and x.membership_id = private.my_membership(s.organisation_id);
  if d.survey_id is null or not private.module_member(s.organisation_id, 'hr_pay') then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', s.id, 'title', s.title, 'ends_on', s.ends_on, 'least', s.min_answers,
    'state', case when s.finished or s.ends_on < private.org_today(s.organisation_id) or not private.hr_part_on(s.organisation_id, 'surveys') then 'ended' when d.done then 'done' else 'open' end,
    'questions', s.questions);
end;
$$;

-- p_answers: one for each question, in order. A choice is 1 (No) to 4 (Yes), words are text; null leaves it empty.
create function public.hr_survey_answer(p_survey uuid, p_answers jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_shape constant text := 'Please check your answers and try again.';
  s private.hr_surveys; d private.hr_survey_done; a private.hr_survey_answers; v jsonb; i int; v_said int := 0; v_choice int; v_text text; c jsonb; w jsonb;
begin
  -- one at a time for each survey
  select * into s from private.hr_surveys where id = p_survey for update;
  select * into d from private.hr_survey_done x where x.survey_id = s.id and x.membership_id = private.my_membership(s.organisation_id);
  if d.survey_id is null or not private.module_member(s.organisation_id, 'hr_pay') then raise exception 'This was not found.' using errcode = 'P0002'; end if;
  if s.finished or s.ends_on < private.org_today(s.organisation_id) or not private.hr_part_on(s.organisation_id, 'surveys') then return jsonb_build_object('sent', false, 'why', 'ended'); end if;
  if d.done then return jsonb_build_object('sent', false, 'why', 'done'); end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' then raise exception '%', c_shape using errcode = 'P0001'; end if;
  if jsonb_array_length(p_answers) <> jsonb_array_length(s.questions) then raise exception '%', c_shape using errcode = 'P0001'; end if;

  select * into a from private.hr_survey_answers where survey_id = s.id;
  c := jsonb_set(a.counts, array[d.grp, 'n'], to_jsonb((a.counts -> d.grp ->> 'n')::int + 1));
  w := a.words;
  for i in 0 .. jsonb_array_length(s.questions) - 1 loop
    v := p_answers -> i;
    if s.questions -> i ->> 'kind' = 'choice' then
      if jsonb_typeof(v) = 'null' then v_choice := 0;
      elsif jsonb_typeof(v) = 'number' and v::text in ('1', '2', '3', '4') then v_choice := v::text::int; v_said := v_said + 1;
      else raise exception '%', c_shape using errcode = 'P0001'; end if;
      c := jsonb_set(c, array[d.grp, 'q', i::text, v_choice::text], to_jsonb((c -> d.grp -> 'q' -> i ->> v_choice)::int + 1));
    else
      if jsonb_typeof(v) not in ('null', 'string') then raise exception '%', c_shape using errcode = 'P0001'; end if;
      v_text := btrim(coalesce(v #>> '{}', ''));
      if char_length(v_text) > 1000 then raise exception 'Write up to 1,000 characters.' using errcode = 'P0001'; end if;
      if v_text <> '' then
        v_said := v_said + 1;
        w := jsonb_set(w, array[i::text], coalesce(w -> i::text, '[]') || to_jsonb(v_text));
      end if;
    end if;
  end loop;
  if v_said = 0 then raise exception 'Answer at least one question.' using errcode = 'P0001'; end if;
  begin
    update private.hr_survey_answers set counts = c,
      words = (select coalesce(jsonb_object_agg(e.key, (select jsonb_agg(z.t order by extensions.gen_random_bytes(16)) from jsonb_array_elements(e.value) z(t))), '{}') from jsonb_each(w) e)
    where survey_id = s.id;
    -- every row, not only this person's: see the top
    update private.hr_survey_done x set done = x.done or x.membership_id = d.membership_id where x.survey_id = s.id;
  exception when others then raise exception 'It was not sent. Try again.' using errcode = 'P0001';     -- never the row itself
  end;
  return jsonb_build_object('sent', true);
end;
$$;

-- For HR: the surveys of their properties, and the places a new one can go to with how many people would be asked.
create function public.hr_surveys(p_org uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_all boolean := private.has_permission(p_org, 'locations.access_all'); s private.hr_settings;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  perform private.hr_survey_finish(z.id) from private.hr_surveys z where z.organisation_id = p_org and not z.finished and z.ends_on < private.org_today(p_org);
  s := private.hr_settings_of(p_org);
  return jsonb_build_object(
    'on', private.hr_part_on(p_org, 'surveys'), 'written', s.survey_written, 'least', greatest(s.survey_min_answers, 5),
    'surveys', (select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'title', z.title, 'place', z.place, 'sent_on', z.sent_on, 'ends_on', z.ends_on, 'asked', z.asked,
                  'answered', z.counted, 'finished', z.finished, 'enough', z.counted >= z.min_answers) order by z.finished, z.ends_on desc, z.id), '[]')
                from private.hr_surveys z where z.organisation_id = p_org and private.can_reach_hr_place(p_org, z.location_id, z.whole)),
    'places', (
      with people as materialized (select * from private.hr_survey_people(p_org, null, null)), reach as materialized (
        select l.id, l.name from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id))
      select coalesce(jsonb_agg(jsonb_build_object('location_id', x.loc, 'department_id', x.dep, 'name', x.name, 'people', x.n) order by x.place nulls first, x.dep is not null, x.name), '[]')
      from (select null::uuid as loc, null::uuid as dep, null::text as place, null::text as name, (select count(*) from people) as n where v_all
            union all select l.id, null, l.name, l.name, (select count(*) from people p where p.location_id = l.id) from reach l
            union all select l.id, d.id, l.name, d.name || ', ' || l.name, (select count(*) from people p where p.location_id = l.id and p.department_id = d.id)
              from reach l join public.departments d on d.organisation_id = p_org and d.archived_at is null and (d.location_id is null or d.location_id = l.id)) x));
end;
$$;

create function public.hr_survey_results(p_survey uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s private.hr_surveys := private.require_survey(p_survey); a private.hr_survey_answers;
begin
  perform private.hr_survey_finish(s.id);
  select * into s from private.hr_surveys where id = s.id;
  if not s.finished then raise exception 'Results come the day after the last day.' using errcode = 'P0001'; end if;
  select * into a from private.hr_survey_answers where survey_id = s.id;
  return jsonb_build_object('id', s.id, 'title', s.title, 'place', s.place, 'sent_on', s.sent_on, 'ends_on', s.ends_on, 'asked', s.asked, 'answered', s.counted,
      'enough', a.survey_id is not null, 'least', s.min_answers, 'trimmed', s.trimmed)
    || case when a.survey_id is null then '{}' else jsonb_build_object(
      'questions', (select jsonb_agg(jsonb_build_object('text', q.v ->> 'text', 'kind', q.v ->> 'kind')
                      || case when q.v ->> 'kind' = 'words' then jsonb_build_object('words', coalesce(a.words -> (q.i - 1)::text, '[]'))
                              else jsonb_build_object('counts', (select jsonb_agg(t.n order by t.j) from (select x.j, sum(x.v::int) as n from jsonb_each(a.counts) e,
                                jsonb_array_elements_text(e.value -> 'q' -> (q.i - 1)::int) with ordinality x(v, j) group by x.j) t)) end order by q.i)
                    from jsonb_array_elements(s.questions) with ordinality q(v, i)),
      -- "other teams" has no name; nothing when everybody is one group
      'groups', (select coalesce(jsonb_agg(jsonb_build_object('name', s.groups ->> e.key, 'answered', (e.value ->> 'n')::int, 'counts', e.value -> 'q') order by e.key = 'other', s.groups ->> e.key), '[]')
                 from jsonb_each(a.counts) e where s.groups <> '{}')) end;
end;
$$;

-- Today becomes the last day. Results still wait for tomorrow.
create function public.hr_end_survey(p_survey uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.hr_surveys := private.require_survey(p_survey); v_today date := private.org_today(s.organisation_id);
begin
  update private.hr_surveys set ends_on = v_today where id = s.id and not finished and ends_on > v_today;
  if not found then raise exception 'This survey is already in its last day or over.' using errcode = 'P0001'; end if;
  perform private.hr_log(s.organisation_id, null, 'end_survey', null);
end;
$$;

-- Sent by mistake: gone with its answers, which nobody has seen.
create function public.hr_take_back_survey(p_survey uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.hr_surveys := private.require_survey(p_survey);
begin
  delete from private.hr_surveys where id = s.id and not finished and ends_on >= private.org_today(s.organisation_id);
  if not found then raise exception 'This survey is over. It can''t be taken back.' using errcode = 'P0001'; end if;
  perform private.hr_log(s.organisation_id, null, 'take_back_survey', null);
end;
$$;

-- Every night: finish what is over, count what came in, and forget who was asked 14 days after the last day.
create function private.hr_survey_night(p_today date default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hr_survey_finish(z.id) from private.hr_surveys z where not z.finished;
  update private.hr_surveys z set counted = (select count(*) from private.hr_survey_done d where d.survey_id = z.id and d.done) where not z.finished;
  delete from private.hr_survey_done d using private.hr_surveys z where z.id = d.survey_id and z.finished and z.ends_on < coalesce(p_today, private.org_today(z.organisation_id)) - 14;
end;
$$;

-- After the keeping time: the written answers and the groups go, the totals stay.
create function private.hr_purge_surveys(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare s record; c jsonb; g text; n integer := 0;
begin
  for s in select z.id from private.hr_surveys z where z.finished and not z.trimmed and z.ends_on + make_interval(months => private.hr_keep_months(z.organisation_id, 'surveys')) < p_today
             and not private.hr_held(z.organisation_id, 'surveys', z.id, null) order by z.ends_on, z.id limit greatest(coalesce(p_limit, 500), 1) for update loop
    select a.counts into c from private.hr_survey_answers a where a.survey_id = s.id;
    if c is not null then
      for g in select k from jsonb_object_keys(c) k where k <> 'other' loop c := private.hr_survey_merge(c, g, 'other'); end loop;
      update private.hr_survey_answers set counts = c, words = '{}' where survey_id = s.id;
    end if;
    update private.hr_surveys set trimmed = true, groups = '{}' where id = s.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_surveys' where kind = 'surveys';

revoke all on function private.hr_survey_people(uuid, uuid, uuid), private.can_reach_hr_place(uuid, uuid, boolean), private.require_survey(uuid), private.hr_survey_merge(jsonb, text, text),
  private.hr_survey_finish(uuid), private.hr_survey_night(date), private.hr_purge_surveys(date, integer) from public, anon, authenticated;
revoke all on function public.hr_send_survey(uuid, jsonb, uuid), public.hr_survey(uuid), public.hr_survey_answer(uuid, jsonb), public.hr_surveys(uuid), public.hr_survey_results(uuid),
  public.hr_end_survey(uuid), public.hr_take_back_survey(uuid) from public, anon;
grant execute on function public.hr_send_survey(uuid, jsonb, uuid), public.hr_survey(uuid), public.hr_survey_answer(uuid, jsonb), public.hr_surveys(uuid), public.hr_survey_results(uuid),
  public.hr_end_survey(uuid), public.hr_take_back_survey(uuid) to authenticated;

select cron.schedule('hr-survey-night', '19 5 * * *', 'select private.hr_survey_night()');
