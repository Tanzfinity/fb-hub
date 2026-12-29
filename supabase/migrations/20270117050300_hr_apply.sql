-- Taventra Hub · Applicants, and how somebody applies (plan "HR: the 7 pillars", task 16).
--
--  * private.hr_applicants: one person at one vacancy. private.hr_applications: what they sent, each time. The same person (same name,
--    and the same email or phone) again for one vacancy stays one applicant with the later answers; the earlier ones stay to be read, so
--    a stranger who types somebody's details can't wipe anything out.
--  * Each sending has a private link of its own (256 random bits, only the hash is kept). Only the first one shows how far the
--    application is; a later one says "we have it" and no more, because whoever typed a known name and email could be anybody.
--  * What a visitor can call: job_public_page, job_public_apply, job_public_status, and the form check that is already public
--    (access_challenge). Limits: a solved check for each sending, 3 sendings a day for an email or phone, the business's limit a day.
--  * The file: one PDF, sent by the browser to the Edge Function applicant-file with a one-time ticket (15 minutes, only the hash is
--    kept). applicant_file_claim and applicant_file_stored are for the service role alone. Nobody has a policy for the bucket until
--    20270117050400 lets a manager read a file that they just opened. It is not scanned for viruses.
--  * keep_months is what the form promised on the day; making the time shorter counts for everybody, longer only for later applicants.
-- Errors: JB404 not open, JB409 the page changed, JB429 too many, 22023 not valid.
-- Test: supabase/tests/hr_apply_test.sql.
create table private.hr_applicants (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  vacancy_id uuid not null,
  version integer not null default 1,
  stage text not null default 'new' check (stage in ('new', 'shortlist', 'interview', 'offer', 'hired', 'not_this_time', 'withdrew')),
  name text not null check (char_length(name) between 1 and 80),
  email text check (char_length(email) <= 200),
  phone text check (char_length(phone) <= 30),
  source text not null check (source in ('job_page', 'job_board', 'told_by_staff', 'college', 'agency', 'walked_in', 'other')),
  source_name text check (char_length(source_name) <= 80),
  applied_on date not null,
  keep_months integer not null check (keep_months between 1 and 24),
  moved_on date not null,
  decided_on date,
  reason text check (char_length(reason) <= 500),        -- why "not this time": for the people who hire
  works_here uuid,                                       -- set by hand, or when the person joins
  not_here uuid[] not null default '{}',                 -- users with the same email or phone who are somebody else
  scores_seen uuid[] not null default '{}',
  offer_on date,
  offer_pay_pence integer check (offer_pay_pence between 1 and 50000000),
  offer_pay_per text check (offer_pay_per in ('hour', 'year')),
  offer_starts_on date,
  invitation_id uuid references public.invitations (id) on delete set null,
  joined_on date,
  check (email is not null or phone is not null),
  check ((stage in ('hired', 'not_this_time', 'withdrew')) = (decided_on is not null)),
  foreign key (vacancy_id, organisation_id) references private.hr_vacancies (id, organisation_id) on delete cascade,
  foreign key (works_here, organisation_id) references public.memberships (id, organisation_id) on delete set null (works_here),
  unique (id, organisation_id)
);
create index hr_applicants_vacancy_idx on private.hr_applicants (vacancy_id, organisation_id);
create index hr_applicants_org_idx on private.hr_applicants (organisation_id);
create index hr_applicants_works_here_idx on private.hr_applicants (works_here, organisation_id);
create index hr_applicants_invitation_idx on private.hr_applicants (invitation_id);

create table private.hr_applications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  applicant_id uuid not null,
  first boolean not null,
  by_hand boolean not null default false,
  sent_at timestamptz not null default clock_timestamp(),
  name text not null,
  email text,
  phone text,
  right_to_work boolean,
  start_on date,
  answers jsonb not null default '[]' check (jsonb_typeof(answers) = 'array'),    -- [{q, a}]: the question as it was asked
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  keep_until date,                                                                 -- "keep me in mind", the person's own choice
  withdrew_on date,
  ticket_hash text unique check (ticket_hash ~ '^[0-9a-f]{64}$'),
  ticket_until timestamptz,
  file_path text unique,
  file_stored boolean not null default false,
  foreign key (applicant_id, organisation_id) references private.hr_applicants (id, organisation_id) on delete cascade
);
create index hr_applications_applicant_idx on private.hr_applications (applicant_id, organisation_id, sent_at desc);
create index hr_applications_org_idx on private.hr_applications (organisation_id, sent_at);
alter table private.hr_applicants enable row level security;
alter table private.hr_applications enable row level security;
revoke all on private.hr_applicants, private.hr_applications from public, anon, authenticated, service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('applicant-files', 'applicant-files', false, 5242880, array['application/pdf']) on conflict (id) do nothing;

-- However a sending goes (nightly clean-up, by hand, with its business), its file goes with it.
create function private.tg_hr_application_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.file_path is not null then
    insert into private.storage_purge_queue (bucket_id, path) values ('applicant-files', old.file_path) on conflict (bucket_id, path) where done_at is null do nothing;
  end if;
  return null;
end;
$$;
create trigger hr_applications_gone after delete on private.hr_applications for each row execute function private.tg_hr_application_gone();
do $$
declare d text := pg_catalog.pg_get_functiondef('public.storage_purge_due(integer)'::regprocedure); o constant text := 'where q.done_at is null';
begin
  if position(o in d) = 0 or position('applicant-files' in d) > 0 then raise exception 'storage_purge_due is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || '
    and not (q.bucket_id = ''applicant-files'' and exists (select 1 from private.hr_applications a where a.file_path = q.path))');
end;
$$;

-- "Keep me in mind" lasts as long as the person last said, whichever link they used.
create function private.hr_keep_until(p_applicant uuid)
returns date
language sql stable security definer set search_path = '' as $$ select max(y.keep_until) from private.hr_applications y where y.applicant_id = p_applicant; $$;

-- Words as people type them: no control characters (line breaks stay where p_lines), and none that turn the reading direction round.
create function private.hr_plain(p_text text, p_lines boolean default false)
returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(replace(coalesce(p_text, ''), E'\r', ''), '[' || chr(8234) || '-' || chr(8238) || chr(8294) || '-' || chr(8297) || ']', '', 'g'),
    case when p_lines then E'[\\x01-\\x09\\x0B-\\x1F\\x7F]' else E'[\\x01-\\x1F\\x7F]' end, ' ', 'g'));
$$;
create function private.hr_digits(p_phone text)
returns text
language sql immutable set search_path = '' as $$ select nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10), ''); $$;

-- Name, email and phone of an applicant, checked. Used by the form and by "Add an applicant".
create function private.hr_contact(p jsonb, out name text, out email text, out phone text)
language plpgsql immutable set search_path = '' as $$
begin
  name := regexp_replace(private.hr_plain(p ->> 'name'), '\s+', ' ', 'g');
  email := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  phone := nullif(btrim(coalesce(p ->> 'phone', '')), '');
  if char_length(name) not between 1 and 80 then raise exception 'Give the name (up to 80 characters).' using errcode = '22023'; end if;
  if email is null and phone is null then raise exception 'Give an email address or a phone number.' using errcode = '22023'; end if;
  if char_length(email) > 200 or email ~ '^\.|\.\.' or email !~ '^[a-z0-9_''+.-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$' then
    raise exception 'The email address does not look right.' using errcode = '22023'; end if;
  if phone !~ '^[0-9+() ]{5,30}$' or char_length(regexp_replace(phone, '\D', '', 'g')) < 7 then raise exception 'The phone number does not look right.' using errcode = '22023'; end if;
end;
$$;

-- Finds the same person at this vacancy or makes a new applicant, and adds what was sent. The caller holds the lock.
create function private.hr_take_application(v private.hr_vacancies, p jsonb, p_answers jsonb, p_start date, p_months integer, p_by_hand boolean, p_token text, p_ticket text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare c record := private.hr_contact(p); a private.hr_applicants; v_today date := private.org_today(v.organisation_id); v_keep date; v_source text := coalesce(p ->> 'source', 'job_page'); v_first boolean;
begin
  if v_source not in ('job_page', 'job_board', 'told_by_staff', 'college', 'agency', 'walked_in', 'other') then raise exception 'Choose where the person heard about the job.' using errcode = '22023'; end if;
  select * into a from private.hr_applicants x where x.vacancy_id = v.id and lower(x.name) = lower(c.name)
    and exists (select 1 from private.hr_applications y where y.applicant_id = x.id and (y.email = c.email or private.hr_digits(y.phone) = private.hr_digits(c.phone)))
  order by x.applied_on, x.id limit 1 for update;
  v_first := a.id is null;
  if (p ->> 'keep')::boolean then v_keep := (v_today + interval '12 months')::date; end if;
  if v_first then
    insert into private.hr_applicants (organisation_id, vacancy_id, name, email, phone, source, source_name, applied_on, keep_months, moved_on)
    values (v.organisation_id, v.id, c.name, c.email, c.phone, v_source, nullif(left(private.hr_plain(p ->> 'source_name'), 80), ''), v_today, p_months, v_today) returning * into a;
  else
    update private.hr_applicants set version = version + 1, email = coalesce(c.email, email), phone = coalesce(c.phone, phone), keep_months = least(keep_months, p_months),
      stage = case when stage = 'withdrew' then 'new' else stage end, decided_on = case when stage = 'withdrew' then null else decided_on end, moved_on = v_today
    where id = a.id;
    -- the first one and the last four are enough
    delete from private.hr_applications y where y.applicant_id = a.id and not y.first
      and y.id not in (select z.id from private.hr_applications z where z.applicant_id = a.id and not z.first order by z.sent_at desc, z.id limit 3);
  end if;
  insert into private.hr_applications (organisation_id, applicant_id, first, by_hand, name, email, phone, right_to_work, start_on, answers, keep_until, token_hash, ticket_hash, ticket_until)
  values (v.organisation_id, a.id, v_first, p_by_hand, c.name, c.email, c.phone, (p ->> 'right_to_work')::boolean, p_start, p_answers, v_keep,
    encode(extensions.digest(p_token, 'sha256'), 'hex'), encode(extensions.digest(p_ticket, 'sha256'), 'hex'), case when p_ticket is not null then now() + interval '15 minutes' end);
  return a.id;
end;
$$;

-- {name, email, phone, right_to_work, start_on, answers: [text], questions: [the ones shown], months: the time shown, source, source_name, keep, file}
create function public.job_public_apply(p_slug text, p_vacancy uuid, p_payload jsonb, p_challenge text, p_signature text, p_solution text)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v private.hr_vacancies; v_org uuid := private.hr_job_org(p_slug); v_limit integer; c record; v_questions jsonb; v_start date; v_months integer; v_answers jsonb;
  v_today date; v_token text; v_ticket text;
begin
  select * into v from private.hr_vacancies x where x.id = p_vacancy and x.organisation_id = v_org and x.state = 'open' and x.on_page;
  if v.id is null then raise exception 'This job is not open.' using errcode = 'JB404'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 40000 then raise exception 'Please check your answers.' using errcode = '22023'; end if;
  c := private.hr_contact(p_payload); v_today := private.org_today(v_org);
  v_questions := (private.hr_settings_of(v_org)).job_page -> 'questions';
  begin
    v_start := nullif(p_payload ->> 'start_on', '')::date; v_months := (p_payload ->> 'months')::integer;
    perform (p_payload ->> 'keep')::boolean, (p_payload ->> 'file')::boolean;
  exception when data_exception then raise exception 'Please check your answers.' using errcode = '22023'; end;
  if v_start < v_today or v_start > v_today + 366 then raise exception 'Choose a first day within a year.' using errcode = '22023'; end if;
  if jsonb_typeof(p_payload -> 'right_to_work') is distinct from 'boolean' then raise exception 'Answer yes or no about the right to work.' using errcode = '22023'; end if;
  if jsonb_typeof(p_payload -> 'answers') is distinct from 'array' or v_months is null
     or exists (select 1 from jsonb_array_elements(p_payload -> 'answers') x where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') > 1000)
     or coalesce(p_payload ->> 'source', '') not in ('job_page', 'job_board', 'told_by_staff', 'college', 'agency', 'walked_in', 'other') then
    raise exception 'Please check your answers. Each can be up to 1,000 characters.' using errcode = '22023'; end if;
  if p_payload -> 'questions' is distinct from v_questions or jsonb_array_length(p_payload -> 'answers') <> jsonb_array_length(v_questions) then
    raise exception 'The questions have changed.' using errcode = 'JB409'; end if;
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits() + 1);

  -- From here a refusal is an answer, {"error": code}: an error would undo the spent form check too.
  begin
    perform pg_advisory_xact_lock(hashtextextended('hr_apply:' || v_org::text, 0));
  exception when lock_not_available then return jsonb_build_object('error', 'JB429'); end;
  select j.daily_limit into v_limit from private.hr_job_pages j where j.organisation_id = v_org;
  if (select count(*) >= v_limit or count(*) filter (where a.email = c.email or private.hr_digits(a.phone) = private.hr_digits(c.phone)) >= 3
      from private.hr_applications a where a.organisation_id = v_org and not a.by_hand and a.sent_at > now() - interval '1 day') then
    return jsonb_build_object('error', 'JB429');
  end if;
  -- closed while this one waited?
  if not exists (select 1 from private.hr_vacancies x where x.id = v.id and x.state = 'open' and x.on_page for share) then return jsonb_build_object('error', 'JB404'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('q', q, 'a', private.hr_plain(p_payload -> 'answers' ->> (i::integer - 1), true)) order by i), '[]') into v_answers
  from jsonb_array_elements_text(v_questions) with ordinality y(q, i);
  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  if (p_payload ->> 'file')::boolean then v_ticket := encode(extensions.gen_random_bytes(24), 'hex'); end if;
  perform private.hr_take_application(v, p_payload, v_answers, v_start, least(greatest(v_months, 1), private.hr_keep_months(v_org, 'applicants')), false, v_token, v_ticket);
  -- at most one notice in 12 hours each, so that a flood of forms isn't a flood of notices; never who applied
  perform private.notify(v_org, u, 'hr.applicant_new', 'Somebody applied for a job', null, '/staff/hiring')
  from private.hr_place_people(v_org, 'hr.hire', v.location_id, v.department_id) u
  where not exists (select 1 from public.notifications n where n.organisation_id = v_org and n.recipient_id = u and n.kind = 'hr.applicant_new' and n.created_at > now() - interval '12 hours');
  return jsonb_build_object('token', v_token, 'ticket', v_ticket);
end;
$$;

-- The person's private link. p_do: withdraw, keep (for 12 months), forget (no longer keep). Null for an unknown code, a deleted application or a closed business.
create function public.job_public_status(p_token text, p_do text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare y private.hr_applications; a private.hr_applicants; v_today date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select x.* into y from private.hr_applications x join public.organisations o on o.id = x.organisation_id and o.archived_at is null and o.suspended_at is null
  where x.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if y.id is null then return null; end if;
  select * into a from private.hr_applicants where id = y.applicant_id for update;
  if a.id is null then return null; end if;
  v_today := private.org_today(a.organisation_id);
  if p_do = 'withdraw' and y.withdrew_on is null and (not y.first or a.stage not in ('hired', 'not_this_time', 'withdrew')) then
    update private.hr_applications set withdrew_on = v_today where id = y.id returning * into y;
    -- only the first link speaks for the application; from a later one the manager sees a line and asks
    if y.first then
      update private.hr_applicants set version = version + 1, stage = 'withdrew', decided_on = v_today, moved_on = v_today where id = a.id returning * into a;
    end if;
  elsif p_do in ('keep', 'forget') then
    update private.hr_applications set keep_until = case when p_do = 'keep' then (v_today + interval '12 months')::date end where id = y.id returning * into y;
  end if;
  return (select jsonb_build_object('business', o.name, 'demo', o.is_demo, 'job', p.name, 'place', l.name, 'sent_on', (y.sent_at at time zone 'Europe/London')::date,
      'state', case when not y.first then case when y.withdrew_on is null then 'received' else 'withdrew' end when a.stage in ('new', 'shortlist') then 'received' else a.stage end,
      'interview', case when y.first and a.stage = 'interview' then private.hr_next_interview(a.id) end,
      'phone', j.phone, 'keep_until', y.keep_until, 'months', least(a.keep_months, private.hr_keep_months(a.organisation_id, 'applicants')))
    from public.organisations o join private.hr_vacancies v on v.id = a.vacancy_id join public.job_positions p on p.id = v.position_id join public.locations l on l.id = v.location_id
    left join private.hr_job_pages j on j.organisation_id = o.id where o.id = a.organisation_id);
end;
$$;
-- The version with interviews comes with 20270117050400.
create function private.hr_next_interview(p_applicant uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$ select null::jsonb; $$;

-- For the Edge Function applicant-file, with the service role: a ticket works once, for 15 minutes.
create function public.applicant_file_claim(p_ticket text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare y private.hr_applications;
begin
  update private.hr_applications set ticket_hash = null, ticket_until = null, file_path = organisation_id || '/' || applicant_id || '/' || id || '.pdf'
  where ticket_hash = encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex') and ticket_until > now() and file_path is null returning * into y;
  return case when y.id is not null then jsonb_build_object('id', y.id, 'path', y.file_path) end;
end;
$$;
create function public.applicant_file_stored(p_id uuid)
returns void
language sql security definer set search_path = '' as $$ update private.hr_applications set file_stored = true where id = p_id and file_path is not null; $$;

revoke all on function private.tg_hr_application_gone(), private.hr_keep_until(uuid), private.hr_plain(text, boolean), private.hr_digits(text), private.hr_contact(jsonb), private.hr_next_interview(uuid),
  private.hr_take_application(private.hr_vacancies, jsonb, jsonb, date, integer, boolean, text, text) from public, anon, authenticated;
revoke all on function public.job_public_apply(text, uuid, jsonb, text, text, text), public.job_public_status(text, text) from public;
grant execute on function public.job_public_apply(text, uuid, jsonb, text, text, text), public.job_public_status(text, text) to anon, authenticated;
revoke all on function public.applicant_file_claim(text), public.applicant_file_stored(uuid) from public, anon, authenticated;
grant execute on function public.applicant_file_claim(text), public.applicant_file_stored(uuid) to service_role;
