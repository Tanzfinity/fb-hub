-- Taventra Hub · Applicants, interviews and offers (plan "HR: the 7 pillars", task 17).
--
--  * private.hr_applicant_for() is the one check for whoever hires: the vacancy's own check (business, property, department, part on),
--    so an applicant of somebody else and one that never was get the same "Not found." (P0002).
--  * A person moves every applicant. Nothing here moves, refuses, ranks, adds up or recommends: every list is in the order in which
--    people applied, and scores come out as they were given, question by question.
--  * Scores: one sheet an interviewer, given once. Interviewers see the others' after giving theirs; whoever hires but doesn't
--    interview sees them when all are in or the decision is made; once a sheet is in, nobody can be added to that interview.
--  * An interviewer without hr.hire sees that one applicant's answers until the decision: no contact details, file, notes or reason.
--  * Somebody who applied (same email as their account, or marked as this person) can't open that vacancy's hiring. When nobody
--    else could hire there it stays open for them, so a stranger can't shut a business out by typing the owner's email.
--  * hr_purge_applicants(): deleted, with file, scores and notes, after the promised months or the business's present ones, whichever
--    is shorter, or the applicant's own "keep me in mind" date if that is later. The numbers stay (hr_applicant_counts), without names.
-- Test: supabase/tests/hr_applicants_test.sql.
create table private.hr_applicant_steps (
  id bigint primary key generated always as identity,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  applicant_id uuid not null,
  kind text not null check (kind in ('added', 'moved', 'note', 'interview', 'offer', 'hired', 'taken_back', 'joined')),
  stage text,
  body text check (char_length(body) <= 1000),
  by_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default clock_timestamp(),
  foreign key (applicant_id, organisation_id) references private.hr_applicants (id, organisation_id) on delete cascade
);
create index hr_applicant_steps_applicant_idx on private.hr_applicant_steps (applicant_id, organisation_id, id);
create index hr_applicant_steps_org_idx on private.hr_applicant_steps (organisation_id);
create index hr_applicant_steps_by_idx on private.hr_applicant_steps (by_id);

create table private.hr_interviews (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  applicant_id uuid not null,
  version integer not null default 1,
  on_date date not null,
  at_time time not null,
  place text not null default '' check (char_length(place) <= 200),       -- the applicant sees it
  cancelled boolean not null default false,
  foreign key (applicant_id, organisation_id) references private.hr_applicants (id, organisation_id) on delete cascade,
  unique (id, organisation_id)
);
create index hr_interviews_applicant_idx on private.hr_interviews (applicant_id, organisation_id);
create index hr_interviews_org_idx on private.hr_interviews (organisation_id, on_date);

-- One row an interviewer; given_at is empty until they give their sheet.
create table private.hr_scores (
  interview_id uuid not null,
  membership_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  answers jsonb not null default '[]' check (jsonb_typeof(answers) = 'array'),    -- [{q, score 1 to 5 or null, note}]
  note text not null default '' check (char_length(note) <= 1000),
  given_at timestamptz,
  primary key (interview_id, membership_id),
  foreign key (interview_id, organisation_id) references private.hr_interviews (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_scores_interview_idx on private.hr_scores (interview_id, organisation_id);
create index hr_scores_member_idx on private.hr_scores (membership_id, organisation_id);
create index hr_scores_org_idx on private.hr_scores (organisation_id);

-- What stays of deleted applicants: numbers.
create table private.hr_applicant_counts (
  vacancy_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  source text not null,
  applicants integer not null check (applicants > 0),
  hired integer not null check (hired >= 0),
  primary key (vacancy_id, source),
  foreign key (vacancy_id, organisation_id) references private.hr_vacancies (id, organisation_id) on delete cascade
);
create index hr_applicant_counts_vacancy_idx on private.hr_applicant_counts (vacancy_id, organisation_id);
create index hr_applicant_counts_org_idx on private.hr_applicant_counts (organisation_id);

do $$
declare t text;
begin
  foreach t in array array['hr_applicant_steps', 'hr_interviews', 'hr_scores', 'hr_applicant_counts'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated, service_role', t);
  end loop;
end;
$$;
insert into private.hr_log_actions (action) values ('open_applicant'), ('open_applicant_file'), ('change_applicant'), ('delete_applicant'), ('purge_applicants') on conflict do nothing;

create or replace function private.hr_vacancy_hired(p_vacancy uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from private.hr_applicants a where a.vacancy_id = p_vacancy and a.stage = 'hired')::integer
       + coalesce((select sum(c.hired) from private.hr_applicant_counts c where c.vacancy_id = p_vacancy), 0)::integer;
$$;

-- Is this applicant that member of the business? Marked by hand, or the same email as the account and nobody said "somebody else".
create function private.hr_applicant_is(a private.hr_applicants, p_user uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_user <> all (a.not_here) and (
    exists (select 1 from public.memberships m where m.id = a.works_here and m.user_id = p_user)
    or exists (select 1 from auth.users u join private.hr_applications y on y.email = lower(u.email) where u.id = p_user and y.applicant_id = a.id)), false);
$$;

create or replace function private.hr_applied_myself(p_vacancy uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_applicants a where a.vacancy_id = p_vacancy and private.hr_applicant_is(a, (select auth.uid())))
    and exists (select 1 from private.hr_vacancies v cross join lateral private.hr_place_people(v.organisation_id, 'hr.hire', v.location_id, v.department_id) u
                where v.id = p_vacancy and not exists (select 1 from private.hr_applicants a where a.vacancy_id = v.id and private.hr_applicant_is(a, u)));
$$;

create function private.hr_applicant_for(p_id uuid, p_lock boolean default false)
returns private.hr_applicants
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants;
begin
  if p_lock then select * into a from private.hr_applicants where id = p_id for update;
  else select * into a from private.hr_applicants where id = p_id; end if;
  perform private.hr_vacancy_for(a.vacancy_id);           -- none: the same "Not found."
  return a;
end;
$$;

-- When this applicant is deleted: from the decision, or for one never decided from the end of the vacancy; an open one after a year without a step.
create function private.hr_applicant_until(a private.hr_applicants)
returns date
language sql stable security definer set search_path = '' as $$
  select greatest((case when a.decided_on is not null then a.decided_on + make_interval(months => k.months)
                        when v.ended_on is not null then greatest(v.ended_on, a.moved_on) + make_interval(months => k.months)
                        else a.moved_on + make_interval(months => greatest(k.months, 12)) end)::date, private.hr_keep_until(a.id))
  from private.hr_vacancies v cross join lateral (select least(a.keep_months, private.hr_keep_months(a.organisation_id, 'applicants')) as months) k
  where v.id = a.vacancy_id;
$$;

-- Deletes applicants with everything about them and keeps the numbers.
create function private.hr_drop_applicants(p_ids uuid[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into private.hr_applicant_counts as c (vacancy_id, organisation_id, source, applicants, hired)
  select a.vacancy_id, a.organisation_id, a.source, count(*), count(*) filter (where a.stage = 'hired') from private.hr_applicants a where a.id = any (p_ids) group by 1, 2, 3
  on conflict (vacancy_id, source) do update set applicants = c.applicants + excluded.applicants, hired = c.hired + excluded.hired;
  delete from private.hr_applicants where id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end;
$$;
create function private.hr_purge_applicants(p_today date, p_limit integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  select array_agg(x.id) into v_ids from (
    select a.id from private.hr_applicants a
    where private.hr_applicant_until(a) < p_today and not private.hr_held(a.organisation_id, 'applicants', a.id, a.works_here)
    order by a.applied_on, a.id limit greatest(coalesce(p_limit, 500), 1) for update of a skip locked) x;
  if v_ids is null then return 0; end if;
  insert into private.hr_access_log (organisation_id, action, detail)
  select a.organisation_id, 'purge_applicants', jsonb_build_object('count', count(*)) from private.hr_applicants a where a.id = any (v_ids) group by 1;
  return private.hr_drop_applicants(v_ids);
end;
$$;
update private.hr_retention_kinds set purge_fn = 'hr_purge_applicants' where kind = 'applicants';

create or replace function private.hr_next_interview(p_applicant uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', i.on_date, 'at', to_char(i.at_time, 'HH24:MI'), 'place', i.place) from private.hr_interviews i
  where i.applicant_id = p_applicant and not i.cancelled order by i.on_date desc, i.at_time desc limit 1;
$$;

create function private.hr_step(a private.hr_applicants, p_kind text, p_body text default null)
returns void
language sql security definer set search_path = '' as $$
  insert into private.hr_applicant_steps (organisation_id, applicant_id, kind, stage, body, by_id) values (a.organisation_id, a.id, p_kind, a.stage, p_body, (select auth.uid()));
  select private.hr_log(a.organisation_id, null, 'change_applicant', jsonb_build_object('record_id', a.id));
$$;

-- What people do --------------------------------------------------------------------------------------------------------
-- {name, email, phone, source, source_name}: somebody who rang, walked in or came through an agency.
create function public.hr_add_applicant(p_vacancy uuid, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v private.hr_vacancies := private.hr_vacancy_for(p_vacancy); v_id uuid; a private.hr_applicants;
begin
  if v.state not in ('open', 'filled') then raise exception 'This vacancy is not open.' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 4000 or coalesce(p_payload ->> 'source', '') = '' then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr_apply:' || v.organisation_id::text, 0));
  begin
    v_id := private.hr_take_application(v, p_payload - 'keep' - 'right_to_work', '[]', null, private.hr_keep_months(v.organisation_id, 'applicants'), true, null, null);
  exception when sqlstate '22023' then raise exception '%', sqlerrm using errcode = 'P0001'; end;
  select * into a from private.hr_applicants where id = v_id;
  perform private.hr_step(a, 'added');
  return v_id;
end;
$$;

-- "Not this time" needs a short reason; only the people who hire see it. An offer and a hire have functions of their own.
create function public.hr_move_applicant(p_id uuid, p_seen integer, p_stage text, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_reason text := nullif(private.hr_plain(p_reason, true), '');
begin
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if p_stage is null or p_stage not in ('new', 'shortlist', 'interview', 'not_this_time', 'withdrew') then raise exception 'Write the offer first.' using errcode = 'P0001'; end if;
  if a.stage = 'hired' then raise exception 'Take the offer back first.' using errcode = 'P0001'; end if;
  if p_stage = a.stage then return; end if;
  if p_stage = 'not_this_time' and coalesce(char_length(v_reason), 0) not between 3 and 300 then raise exception 'Give a short reason (3 to 300 characters). Only the people who hire here see it.' using errcode = 'P0001'; end if;
  update private.hr_applicants set version = version + 1, stage = p_stage, moved_on = private.org_today(organisation_id), reason = case when p_stage = 'not_this_time' then v_reason end,
    decided_on = case when p_stage in ('not_this_time', 'withdrew') then private.org_today(organisation_id) end,
    offer_on = null, offer_pay_pence = null, offer_pay_per = null, offer_starts_on = null
  where id = a.id returning * into a;
  perform private.hr_step(a, 'moved');
end;
$$;

create function public.hr_note_applicant(p_id uuid, p_text text)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_text text := private.hr_plain(p_text, true);
begin
  if char_length(v_text) not between 1 and 1000 then raise exception 'Write a note of up to 1,000 characters.' using errcode = 'P0001'; end if;
  if (select count(*) from private.hr_applicant_steps s where s.applicant_id = a.id and s.kind = 'note') >= 100 then raise exception 'You can keep up to 100 notes.' using errcode = 'P0001'; end if;
  perform private.hr_step(a, 'note', v_text);
end;
$$;

-- Who can be asked to interview: people who work at the property, or everywhere, and can be seen by the caller. Never the applicant.
create function private.hr_interviewers_for(a private.hr_applicants)
returns table (membership_id uuid, user_id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.user_id, private.person_name(p.preferred_name, p.full_name)
  from private.hr_vacancies v join public.memberships m on m.organisation_id = v.organisation_id and m.status = 'active' and m.deleted_at is null
  join public.profiles p on p.id = m.user_id
  where v.id = a.vacancy_id and not private.hr_applicant_is(a, m.user_id)
    and (exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id and ea.location_id = v.location_id)
         or exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all'));
$$;

-- {on_date, at_time, place, people: [membership], cancel}
create function public.hr_save_interview(p_applicant uuid, p_id uuid, p_seen integer, p_payload jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c_check constant text := 'Please check the details and try again.';
  a private.hr_applicants := private.hr_applicant_for(p_applicant, true); i private.hr_interviews; v_people uuid[]; v_new uuid[]; v_today date := private.org_today(a.organisation_id); v_given boolean;
begin
  if a.decided_on is not null then raise exception 'The decision is made already.' using errcode = 'P0001'; end if;
  if p_id is not null then
    select * into i from private.hr_interviews x where x.id = p_id and x.applicant_id = a.id for update;
    if i.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
    if p_seen is distinct from i.version then raise exception 'Somebody else changed this interview in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  end if;
  v_given := exists (select 1 from private.hr_scores s where s.interview_id = i.id and s.given_at is not null);
  if (p_payload ->> 'cancel') = 'true' and i.id is not null then
    if v_given then raise exception 'Scores are given already.' using errcode = 'P0001'; end if;
    update private.hr_interviews set cancelled = true, version = version + 1 where id = i.id;
    perform private.hr_step(a, 'interview');
    return i.id;
  end if;
  begin
    i.on_date := (p_payload ->> 'on_date')::date; i.at_time := (p_payload ->> 'at_time')::time; i.place := private.hr_plain(p_payload ->> 'place');
    v_people := array(select distinct x::uuid from jsonb_array_elements_text(p_payload -> 'people') x);
  exception when others then raise exception '%', c_check using errcode = 'P0001'; end;
  if i.on_date is null or i.at_time is null or i.on_date not between v_today - 31 and v_today + 366 or char_length(i.place) > 200 then raise exception 'Give the day and time of the interview.' using errcode = 'P0001'; end if;
  if cardinality(v_people) not between 1 and 6 then raise exception 'Choose 1 to 6 people for the interview.' using errcode = 'P0001'; end if;
  v_new := array(select x from unnest(v_people) x where not exists (select 1 from private.hr_scores s where s.interview_id = i.id and s.membership_id = x));
  if exists (select 1 from unnest(v_new) x where x not in (select y.membership_id from private.hr_interviewers_for(a) y)) then raise exception 'Choose people who work at this property.' using errcode = 'P0001'; end if;
  if v_given and cardinality(v_new) > 0 then raise exception 'Scores are given already, so nobody can be added. Plan another interview.' using errcode = 'P0001'; end if;
  if exists (select 1 from private.hr_scores s where s.interview_id = i.id and s.given_at is not null and s.membership_id <> all (v_people)) then raise exception 'Somebody who gave scores stays with the interview.' using errcode = 'P0001'; end if;
  if i.id is null then
    if (select count(*) from private.hr_interviews x where x.applicant_id = a.id) >= 10 then raise exception 'You can plan up to 10 interviews.' using errcode = 'P0001'; end if;
    insert into private.hr_interviews (organisation_id, applicant_id, on_date, at_time, place) values (a.organisation_id, a.id, i.on_date, i.at_time, i.place) returning * into i;
  else
    update private.hr_interviews set on_date = i.on_date, at_time = i.at_time, place = i.place, cancelled = false, version = version + 1 where id = i.id;
    delete from private.hr_scores s where s.interview_id = i.id and s.membership_id <> all (v_people);
  end if;
  insert into private.hr_scores (interview_id, membership_id, organisation_id) select i.id, x, a.organisation_id from unnest(v_new) x;
  if a.stage in ('new', 'shortlist') then
    update private.hr_applicants set version = version + 1, stage = 'interview', moved_on = v_today where id = a.id returning * into a;
  end if;
  perform private.hr_step(a, 'interview');
  perform private.notify(a.organisation_id, m.user_id, 'hr.interview_asked', 'You are asked to hold an interview', null, '/me/interviews')
  from public.memberships m where m.id = any (v_new) and m.user_id <> (select auth.uid());
  return i.id;
end;
$$;

-- An interview that the caller holds. Until the decision; not one's own application.
create function private.hr_interview_for(p_id uuid)
returns private.hr_interviews
language plpgsql stable security definer set search_path = '' as $$
declare i private.hr_interviews;
begin
  select x.* into i from private.hr_interviews x join private.hr_applicants a on a.id = x.applicant_id and a.decided_on is null
  join private.hr_scores s on s.interview_id = x.id and s.membership_id = private.my_membership(x.organisation_id)
  where x.id = p_id and not x.cancelled and private.hr_part_on(x.organisation_id, 'applicants') and private.module_member(x.organisation_id, 'hr_pay') and private.session_is_aal2()
    and not private.hr_applicant_is(a, (select auth.uid()));
  if i.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  return i;
end;
$$;

-- p_answers: [{score, note}] in the order of p_questions, the things to look for as the page showed them.
create function public.hr_give_scores(p_interview uuid, p_questions jsonb, p_answers jsonb, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare i private.hr_interviews := private.hr_interview_for(p_interview); v_questions jsonb; v_answers jsonb;
begin
  if i.on_date > private.org_today(i.organisation_id) then raise exception 'You can give your scores from the day of the interview.' using errcode = 'P0001'; end if;
  select to_jsonb(v.score_questions) into v_questions from private.hr_applicants a join private.hr_vacancies v on v.id = a.vacancy_id where a.id = i.applicant_id;
  if p_questions is distinct from v_questions then raise exception 'What to look for has changed. Load the page again.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) <> jsonb_array_length(v_questions) or char_length(p_note) > 1000
     or exists (select 1 from jsonb_array_elements(p_answers) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'score', '1') !~ '^[1-5]$' or char_length(x ->> 'note') > 500) then
    raise exception 'Give 1 to 5 for each line, or leave it empty.' using errcode = 'P0001'; end if;
  if not exists (select 1 from jsonb_array_elements(p_answers) x where x ->> 'score' is not null) and coalesce(btrim(p_note), '') = '' then raise exception 'Give at least one score or a note.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('q', q, 'score', (p_answers -> (n::integer - 1) ->> 'score')::integer, 'note', private.hr_plain(p_answers -> (n::integer - 1) ->> 'note', true)) order by n), '[]')
  into v_answers from jsonb_array_elements_text(v_questions) with ordinality y(q, n);
  update private.hr_scores set answers = v_answers, note = private.hr_plain(p_note, true), given_at = now()
  where interview_id = i.id and membership_id = private.my_membership(i.organisation_id) and given_at is null;
  if not found then raise exception 'You gave your scores already.' using errcode = 'P0001'; end if;
  perform private.hr_log(i.organisation_id, null, 'change_applicant', jsonb_build_object('record_id', i.applicant_id));
end;
$$;

-- The interview with its sheets, as this caller may see them. Names in order of the alphabet; nothing is added up.
create function private.hr_interview_json(i private.hr_interviews)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'version', i.version, 'on_date', i.on_date, 'at_time', to_char(i.at_time, 'HH24:MI'), 'place', i.place, 'cancelled', i.cancelled,
    'mine', t.mine, 'given', t.given, 'open', t.open,
    'people', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', s.membership_id, 'name', private.hr_case_name(m.user_id), 'given', s.given_at is not null)
                 || case when s.given_at is not null and (t.open or s.membership_id = t.me) then jsonb_build_object('answers', s.answers, 'note', s.note) else '{}' end
                 order by lower(private.hr_case_name(m.user_id)), m.id), '[]')
               from private.hr_scores s join public.memberships m on m.id = s.membership_id where s.interview_id = i.id))
  from (select b.*, case when b.mine then b.given else b.all_in or (select a.decided_on is not null from private.hr_applicants a where a.id = i.applicant_id) end as open
        from (select private.my_membership(i.organisation_id) as me, coalesce(bool_or(s.membership_id = private.my_membership(i.organisation_id)), false) as mine,
                coalesce(bool_or(s.membership_id = private.my_membership(i.organisation_id) and s.given_at is not null), false) as given, coalesce(bool_and(s.given_at is not null), false) as all_in
              from private.hr_scores s where s.interview_id = i.id) b) t;
$$;

create function public.hr_my_interviews(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.module_member(p_org, 'hr_pay') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return '[]'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'on_date', i.on_date, 'at_time', to_char(i.at_time, 'HH24:MI'), 'place', i.place, 'job', j.name,
        'name', case when private.session_is_aal2() then a.name end, 'given', s.given_at is not null) order by i.on_date, i.at_time, i.id), '[]')
    from private.hr_scores s join private.hr_interviews i on i.id = s.interview_id and not i.cancelled
    join private.hr_applicants a on a.id = i.applicant_id and a.decided_on is null join private.hr_vacancies v on v.id = a.vacancy_id join public.job_positions j on j.id = v.position_id
    where s.organisation_id = p_org and s.membership_id = private.my_membership(p_org) and not private.hr_applicant_is(a, (select auth.uid())));
end;
$$;

create function public.hr_my_interview(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i private.hr_interviews := private.hr_interview_for(p_id);
begin
  perform private.hr_log(i.organisation_id, null, 'open_applicant', jsonb_build_object('record_id', i.applicant_id));
  return (select private.hr_interview_json(i) || jsonb_build_object('name', a.name, 'job', j.name, 'questions', to_jsonb(v.score_questions), 'today', private.org_today(i.organisation_id),
      'answers', (select y.answers from private.hr_applications y where y.applicant_id = a.id order by y.sent_at desc, y.id limit 1))
    from private.hr_applicants a join private.hr_vacancies v on v.id = a.vacancy_id join public.job_positions j on j.id = v.position_id where a.id = i.applicant_id);
end;
$$;

-- An offer: pay and first day, on the applicant's page. Taventra sends nothing.
create function public.hr_make_offer(p_id uuid, p_seen integer, p_pay_pence integer, p_pay_per text, p_starts_on date)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_today date := private.org_today(a.organisation_id);
begin
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if a.decided_on is not null then raise exception 'The decision is made already.' using errcode = 'P0001'; end if;
  if p_pay_pence is null or p_pay_pence not between 1 and 50000000 or p_pay_per is null or p_pay_per not in ('hour', 'year') then raise exception 'Give the pay that you offer.' using errcode = 'P0001'; end if;
  if p_starts_on is null or p_starts_on not between v_today and v_today + 366 then raise exception 'Choose a first day within a year.' using errcode = 'P0001'; end if;
  update private.hr_applicants set version = version + 1, stage = 'offer', moved_on = v_today, offer_on = coalesce(offer_on, v_today), offer_pay_pence = p_pay_pence, offer_pay_per = p_pay_per, offer_starts_on = p_starts_on
  where id = a.id returning * into a;
  perform private.hr_step(a, 'offer');
end;
$$;

-- "This is our colleague" (p_same) or "somebody else with the same email".
create function public.hr_applicant_works_here(p_id uuid, p_membership uuid, p_same boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_user uuid;
begin
  select m.user_id into v_user from public.memberships m where m.id = p_membership and m.organisation_id = a.organisation_id and m.deleted_at is null and p_same is not null
    and (private.hr_applicant_is(a, m.user_id) or p_membership in (select y.membership_id from private.hr_interviewers_for(a) y));
  if v_user is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
  -- nobody clears themselves
  if v_user = (select auth.uid()) then raise exception 'Somebody else has to answer this about you.' using errcode = '42501'; end if;
  update private.hr_applicants set version = version + 1, works_here = case when p_same then p_membership when works_here = p_membership then null else works_here end,
    not_here = case when p_same then array_remove(not_here, v_user) else array_append(array_remove(not_here, v_user), v_user) end where id = a.id returning * into a;
  perform private.hr_log(a.organisation_id, null, 'change_applicant', jsonb_build_object('record_id', a.id));
end;
$$;

-- Keep for a claim (a reason) or end that (none).
create function public.hr_hold_applicant(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.hr_can(a.organisation_id, 'hr.view') then raise exception 'Only HR can do this.' using errcode = '42501'; end if;
  if v_reason = '' then
    update private.hr_holds set released_at = now(), released_by = (select auth.uid()) where organisation_id = a.organisation_id and kind = 'applicants' and record_id = a.id and released_at is null;
    perform private.hr_log(a.organisation_id, null, 'release_hold', jsonb_build_object('record_id', a.id));
    return;
  end if;
  if char_length(v_reason) not between 3 and 300 then raise exception 'Say in a few words why these records are kept (3 to 300 characters).' using errcode = 'P0001'; end if;
  if private.hr_held(a.organisation_id, 'applicants', a.id, null) then raise exception 'These records are being kept already.' using errcode = 'P0001'; end if;
  insert into private.hr_holds (organisation_id, kind, record_id, reason, held_by) values (a.organisation_id, 'applicants', a.id, v_reason, (select auth.uid()));
  perform private.hr_log(a.organisation_id, null, 'hold_records', jsonb_build_object('record_id', a.id));
end;
$$;

-- Somebody asks to be deleted now.
create function public.hr_delete_applicant(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true);
begin
  if not private.hr_can(a.organisation_id, 'hr.view') then raise exception 'Only HR can do this.' using errcode = '42501'; end if;
  if private.hr_held(a.organisation_id, 'applicants', a.id, a.works_here) then raise exception 'These records are being kept for a reason. End that first.' using errcode = 'P0001'; end if;
  if a.stage = 'hired' and a.joined_on is null then raise exception 'Take the offer back first.' using errcode = 'P0001'; end if;
  perform private.hr_drop_applicants(array[a.id]);
  perform private.hr_log(a.organisation_id, null, 'delete_applicant', jsonb_build_object('record_id', a.id));
end;
$$;

-- Their file: written down first, then the storage lets this person read that one path for 2 minutes. It is downloaded, never shown.
create function public.hr_open_applicant_file(p_application uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare y private.hr_applications; a private.hr_applicants;
begin
  select * into y from private.hr_applications where id = p_application;
  a := private.hr_applicant_for(y.applicant_id);
  if not y.file_stored then raise exception 'Not found.' using errcode = 'P0002'; end if;
  perform private.hr_log(a.organisation_id, null, 'open_applicant_file', jsonb_build_object('record_id', y.id));
  return y.file_path;
end;
$$;
create function private.rls_applicant_files_opened()
returns setof text
language sql stable security definer set search_path = '' as $$
  select y.file_path from private.hr_access_log g join private.hr_applications y on y.id = private.try_uuid(g.detail ->> 'record_id') and y.file_stored and y.organisation_id = g.organisation_id
  join private.hr_applicants a on a.id = y.applicant_id join private.hr_vacancies v on v.id = a.vacancy_id
  where g.actor_id = (select auth.uid()) and g.action = 'open_applicant_file' and g.created_at > now() - interval '2 minutes'
    and private.hr_place_ok(v.organisation_id, 'hr.hire', v.location_id, v.department_id) and private.hr_part_on(v.organisation_id, 'applicants');
$$;
create policy "People who hire can read an applicant's file they just opened"
  on storage.objects for select to authenticated
  using (bucket_id = 'applicant-files' and name in (select private.rls_applicant_files_opened()));

-- What people see ------------------------------------------------------------------------------------------------------
-- Everybody at one vacancy, or at all in reach, in the order in which they applied. No scores and no reasons.
create function public.hr_applicants_board(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot see applicants.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'today', private.org_today(p_org), 'months', private.hr_keep_months(p_org, 'applicants'), 'applicants', (
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'version', a.version, 'vacancy_id', a.vacancy_id, 'name', a.name, 'stage', a.stage, 'source', a.source, 'source_name', a.source_name,
        'applied_on', a.applied_on, 'offer_on', a.offer_on, 'starts_on', a.offer_starts_on, 'decided_on', a.decided_on, 'joined_on', a.joined_on, 'interview', private.hr_next_interview(a.id),
        'interviewers', case when a.stage = 'interview' then (select jsonb_agg(private.hr_case_name(m.user_id) order by lower(private.hr_case_name(m.user_id)))
          from private.hr_scores s join public.memberships m on m.id = s.membership_id
          where s.interview_id = (select i.id from private.hr_interviews i where i.applicant_id = a.id and not i.cancelled order by i.on_date desc, i.at_time desc limit 1)) end)
      order by a.applied_on, a.id), '[]')
    from (select v.id from private.hr_vacancies v where v.organisation_id = p_org and private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) and not private.hr_applied_myself(v.id)) w
    join private.hr_applicants a on a.vacancy_id = w.id));
end;
$$;

create function public.hr_applicant(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id); v_hr boolean := private.hr_can(a.organisation_id, 'hr.view');
begin
  perform private.hr_log(a.organisation_id, null, 'open_applicant', jsonb_build_object('record_id', a.id));
  return (select jsonb_build_object('id', a.id, 'org', a.organisation_id, 'version', a.version, 'vacancy_id', v.id, 'job', j.name, 'location', l.name, 'department', d.name, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'stage', a.stage, 'reason', a.reason, 'source', a.source, 'source_name', a.source_name, 'applied_on', a.applied_on, 'decided_on', a.decided_on, 'keep_until', private.hr_keep_until(a.id),
      'delete_on', private.hr_applicant_until(a), 'hold', (select h.reason from private.hr_holds h where h.organisation_id = a.organisation_id and h.kind = 'applicants' and h.record_id = a.id and h.released_at is null limit 1),
      'can_hr', v_hr, 'today', private.org_today(a.organisation_id), 'questions', to_jsonb(v.score_questions), 'pay_from_pence', v.pay_from_pence, 'pay_to_pence', v.pay_to_pence, 'pay_per', v.pay_per,
      'offer', case when a.offer_on is not null then jsonb_build_object('on', a.offer_on, 'pay_pence', a.offer_pay_pence, 'pay_per', a.offer_pay_per, 'starts_on', a.offer_starts_on) end,
      'joined_on', a.joined_on, 'works_here', (select jsonb_build_object('id', m.id, 'name', private.hr_case_name(m.user_id)) from public.memberships m where m.id = a.works_here),
      'maybe', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', private.hr_case_name(m.user_id))), '[]') from public.memberships m
                where m.organisation_id = a.organisation_id and m.deleted_at is null and m.id is distinct from a.works_here and private.hr_applicant_is(a, m.user_id)),
      'applications', (select jsonb_agg(jsonb_build_object('id', y.id, 'sent_at', y.sent_at, 'first', y.first, 'by_hand', y.by_hand, 'name', y.name, 'email', y.email, 'phone', y.phone, 'right_to_work', y.right_to_work,
          'start_on', y.start_on, 'answers', y.answers, 'withdrew_on', y.withdrew_on, 'file', y.file_stored) order by y.sent_at desc, y.id) from private.hr_applications y where y.applicant_id = a.id),
      'interviews', (select coalesce(jsonb_agg(private.hr_interview_json(i) order by i.on_date, i.at_time, i.id), '[]') from private.hr_interviews i where i.applicant_id = a.id),
      'steps', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'stage', s.stage, 'body', s.body, 'by', case when s.by_id is not null then private.hr_case_name(s.by_id) end, 'at', s.at) order by s.id desc), '[]')
                from private.hr_applicant_steps s where s.applicant_id = a.id),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', y.membership_id, 'name', y.name) order by lower(y.name), y.membership_id), '[]') from private.hr_interviewers_for(a) y))
    from private.hr_vacancies v join public.job_positions j on j.id = v.position_id join public.locations l on l.id = v.location_id left join public.departments d on d.id = v.department_id where v.id = a.vacancy_id);
end;
$$;

-- Where applicants came from and how long it took, for vacancies opened in the last 12 months. Numbers only.
create function public.hr_hiring_results(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot see applicants.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return (
    with w as (select v.*, j.name as job from private.hr_vacancies v join public.job_positions j on j.id = v.position_id where v.organisation_id = p_org and v.opened_on > private.org_today(p_org) - interval '12 months'
                 and private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) and not private.hr_applied_myself(v.id)),
    s as (select x.source, sum(x.n) as n, sum(x.h) as h from (
            select a.source, count(*) as n, count(*) filter (where a.stage = 'hired') as h from private.hr_applicants a where a.vacancy_id in (select id from w) group by 1
            union all select c.source, c.applicants, c.hired from private.hr_applicant_counts c where c.vacancy_id in (select id from w)) x group by 1)
    select jsonb_build_object('on', true, 'months', private.hr_keep_months(p_org, 'applicants'),
      'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', s.source, 'applicants', s.n, 'hired', s.h) order by s.source), '[]') from s),
      'filled', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'job', w.job, 'places', w.places, 'days', w.ended_on - w.opened_on, 'ended_on', w.ended_on) order by w.ended_on desc, w.id), '[]') from w where w.state = 'filled')));
end;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname in ('hr_applicant_is', 'hr_applicant_for', 'hr_applicant_until', 'hr_drop_applicants', 'hr_purge_applicants', 'hr_step', 'hr_interviewers_for', 'hr_interview_for', 'hr_interview_json', 'rls_applicant_files_opened') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function private.rls_applicant_files_opened() to authenticated;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('hr_add_applicant', 'hr_move_applicant', 'hr_note_applicant', 'hr_save_interview', 'hr_give_scores', 'hr_my_interviews', 'hr_my_interview', 'hr_make_offer', 'hr_applicant_works_here',
             'hr_hold_applicant', 'hr_delete_applicant', 'hr_open_applicant_file', 'hr_applicants_board', 'hr_applicant', 'hr_hiring_results') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
