-- Taventra Hub · An offer above the pay approved for the vacancy needs approval again (owner decision of 30/12/2026).
-- Somebody else who may approve pay at that place decides, before anybody can be invited or hired with it, and before the
-- applicant sees that there is an offer. At or below what was approved: nothing new. An hour against a year is compared with the
-- vacancy's hours a week x 52; without one clear number of hours it can't be compared, so it needs approval. The rule follows the
-- approval of vacancies (HR set-up): where a business has none and nobody approved the vacancy, there is no approved pay.
-- Roll back: docs/rollback/2027-01-18-owner-decisions.sql

alter table private.hr_applicants
  add column offer_state text check (offer_state in ('waiting', 'refused', 'approved')),      -- null: no approval needed
  add column offer_by uuid[] not null default '{}',                                           -- who wrote it: none of them can approve it
  add constraint hr_applicants_offer_ok check (stage <> 'hired' or coalesce(offer_state, 'approved') = 'approved');
alter table private.hr_applicant_steps drop constraint hr_applicant_steps_kind_check;
alter table private.hr_applicant_steps add constraint hr_applicant_steps_kind_check
  check (kind in ('added', 'moved', 'note', 'interview', 'offer', 'offer_asked', 'offer_approved', 'offer_refused', 'hired', 'taken_back', 'joined'));

-- One clear number of hours a week, from the words on the vacancy; anything else is null.
create function private.hr_week_hours(p_words text) returns numeric
language sql immutable set search_path = ''
as $function$
  select case when x.h > 0 and x.h <= 60 then x.h end
  from (select (regexp_match(lower(btrim(p_words)), '^(?:(?:full|part)[- ]time[,:]? +)?([0-9]{1,2}(?:\.[0-9]{1,2})?) *(?:(?:hours?|hrs?|h)(?: *(?:a|per|each|/) *week| weekly)?)?(?:,? *(?:full|part)[- ]time)?\.?$'))[1]::numeric as h) x;
$function$;

-- The pay that somebody approved for a vacancy: null when nobody did, or when no pay was given.
create function private.hr_offer_approved(v private.hr_vacancies) returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select case when v.state in ('open', 'filled') and v.decided_by is not null and v.pay_from_pence is not null
    then jsonb_build_object('from', v.pay_from_pence, 'to', v.pay_to_pence, 'per', v.pay_per) end;
$function$;

create function private.hr_offer_above(v private.hr_vacancies, p_pence integer, p_per text) returns boolean
language sql stable security definer set search_path = ''
as $function$
  select case
    when v.decided_by is null and v.state in ('open', 'filled', 'closed') and not (private.hr_settings_of(v.organisation_id)).vacancy_approval then false
    when private.hr_offer_approved(v) is null then true
    when p_per = v.pay_per then p_pence > coalesce(v.pay_to_pence, v.pay_from_pence)
    else coalesce(case p_per when 'year' then p_pence > coalesce(v.pay_to_pence, v.pay_from_pence) * private.hr_week_hours(v.hours) * 52
                             else p_pence * private.hr_week_hours(v.hours) * 52 > coalesce(v.pay_to_pence, v.pay_from_pence) end, true) end;
$function$;

-- Who can approve this offer: may approve pay there, did not write it, and did not apply for the job.
create function private.hr_offer_people(a private.hr_applicants, v private.hr_vacancies) returns setof uuid
language sql stable security definer set search_path = ''
as $function$
  select u from private.hr_place_people(v.organisation_id, 'hr.approve', v.location_id, v.department_id) u
  where u <> all (a.offer_by) and not exists (select 1 from private.hr_applicants x where x.vacancy_id = v.id and private.hr_applicant_is(x, u));
$function$;
revoke all on function private.hr_week_hours(text), private.hr_offer_approved(private.hr_vacancies), private.hr_offer_above(private.hr_vacancies, integer, text),
  private.hr_offer_people(private.hr_applicants, private.hr_vacancies) from public, anon, authenticated, service_role;

create function public.hr_decide_offer(p_id uuid, p_seen integer, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare a private.hr_applicants; v_note text := nullif(private.hr_plain(p_note, true), '');
begin
  select * into a from private.hr_applicants where id = p_id for update;
  perform private.hr_vacancy_for(a.vacancy_id, 'hr.approve');                                  -- none: the same "Not found."
  if a.stage <> 'offer' or a.offer_state is distinct from 'waiting' then raise exception 'This offer was answered already.' using errcode = 'P0001'; end if;
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this offer in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if (select auth.uid()) = any (a.offer_by) then raise exception 'Somebody else has to approve an offer that you wrote.' using errcode = '42501'; end if;
  if p_approve is null or char_length(v_note) > 500 then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if not p_approve and coalesce(char_length(v_note), 0) < 3 then raise exception 'Say in a few words what should change.' using errcode = 'P0001'; end if;
  update private.hr_applicants set version = version + 1, offer_state = case when p_approve then 'approved' else 'refused' end where id = a.id returning * into a;
  perform private.hr_step(a, case when p_approve then 'offer_approved' else 'offer_refused' end, v_note);
  perform private.notify(a.organisation_id, u, 'hr.offer_decided', case when p_approve then 'An offer you wrote is approved' else 'An offer you wrote was sent back' end, null, '/staff/hiring') from unnest(a.offer_by) u;
end;
$function$;
revoke all on function public.hr_decide_offer(uuid, integer, boolean, text) from public, anon;
grant execute on function public.hr_decide_offer(uuid, integer, boolean, text) to authenticated;

CREATE OR REPLACE FUNCTION public.hr_make_offer(p_id uuid, p_seen integer, p_pay_pence integer, p_pay_per text, p_starts_on date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_today date := private.org_today(a.organisation_id); v_state text; v_was text := a.offer_state;
begin
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if a.decided_on is not null then raise exception 'The decision is made already.' using errcode = 'P0001'; end if;
  if p_pay_pence is null or p_pay_pence not between 1 and 50000000 or p_pay_per is null or p_pay_per not in ('hour', 'year') then raise exception 'Give the pay that you offer.' using errcode = 'P0001'; end if;
  if p_starts_on is null or p_starts_on not between v_today and v_today + 366 then raise exception 'Choose a first day within a year.' using errcode = 'P0001'; end if;
  select * into v from private.hr_vacancies where id = a.vacancy_id for share;
  -- approved for this amount: another first day, or less, stays approved
  v_state := case when a.stage = 'offer' and a.offer_state = 'approved' and a.offer_pay_per = p_pay_per and p_pay_pence <= a.offer_pay_pence then 'approved'
                  when private.hr_offer_above(v, p_pay_pence, p_pay_per) then 'waiting' end;
  update private.hr_applicants set version = version + 1, stage = 'offer', moved_on = v_today, offer_on = coalesce(offer_on, v_today), offer_pay_pence = p_pay_pence, offer_pay_per = p_pay_per, offer_starts_on = p_starts_on,
    offer_state = v_state, offer_by = case when a.stage = 'offer' and a.offer_state in ('waiting', 'refused') then array(select distinct u from unnest(a.offer_by || (select auth.uid())) u) else array[(select auth.uid())] end
  where id = a.id returning * into a;
  perform private.hr_step(a, case when v_state = 'waiting' then 'offer_asked' else 'offer' end);
  if v_state = 'waiting' and v_was is distinct from 'waiting' then
    perform private.notify(a.organisation_id, u, 'hr.offer_asked', 'An offer waits for your answer', 'Its pay is above what was approved for the job.', '/staff/hiring/vacancies') from private.hr_offer_people(a, v) u;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_hire_check(p_id uuid, p_seen integer, p_email text, p_again boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_email text := lower(btrim(coalesce(nullif(btrim(p_email), ''), a.email, ''))); v_role uuid;
begin
  select * into v from private.hr_vacancies where id = a.vacancy_id for update;
  if a.stage = 'hired' and (not p_again or a.joined_on is not null) then return jsonb_build_object('done', true); end if;
  if a.stage <> 'hired' then
    if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
    if a.stage <> 'offer' then raise exception 'Write the offer first.' using errcode = 'P0001'; end if;
    if a.offer_state in ('waiting', 'refused') then raise exception 'This offer waits: its pay is above what was approved, so somebody else has to approve it first.' using errcode = 'P0001'; end if;
    if v.state <> 'open' or private.hr_vacancy_hired(v.id) >= v.places then raise exception 'This vacancy has no place left.' using errcode = 'P0001'; end if;
  end if;
  if a.works_here is not null then return jsonb_build_object('inside', true); end if;
  if v_email = '' then raise exception 'Give the email address for the invitation.' using errcode = 'P0001'; end if;
  select i.role_id into v_role from public.invitations i where i.id = a.invitation_id;
  return jsonb_build_object('org', a.organisation_id, 'role_id', v_role, 'row', jsonb_build_object('email', v_email, 'location_id', v.location_id, 'department_id', v.department_id, 'job_position_id', v.position_id,
    'starts_on', a.offer_starts_on, 'full_name', a.name));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_hire_finish(p_id uuid, p_token_hash text, p_contract jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_inv public.invitations; v_today date := private.org_today(a.organisation_id); v_first boolean := a.stage <> 'hired'; v_words jsonb;
begin
  select * into v from private.hr_vacancies where id = a.vacancy_id for update;
  if a.offer_state in ('waiting', 'refused') then raise exception 'This offer waits: its pay is above what was approved, so somebody else has to approve it first.' using errcode = 'P0001'; end if;
  if a.stage not in ('offer', 'hired') or a.joined_on is not null or v_first and (v.state <> 'open' or private.hr_vacancy_hired(v.id) >= v.places) then raise exception 'This vacancy has no place left.' using errcode = 'P0001'; end if;
  if a.works_here is null then
    select * into v_inv from public.invitations i where i.token_hash = p_token_hash and i.organisation_id = a.organisation_id and i.invited_by = (select auth.uid())
      and i.accepted_at is null and i.revoked_at is null and i.location_id = v.location_id and i.job_position_id = v.position_id;
    if v_inv.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
    update public.invitations set revoked_at = now() where id = a.invitation_id and id <> v_inv.id and accepted_at is null and revoked_at is null;
    perform 1 from public.organisations where id = a.organisation_id for update;            -- two hires at once can't both take the last place
    if private.people_room(a.organisation_id) < 0 then raise exception 'Your plan has no room for another person. Nothing was made.' using errcode = 'P0001'; end if;
    select t.content into v_words from private.hr_letter_templates t where t.organisation_id = a.organisation_id and t.kind = 'contract' order by t.created_at desc, t.version desc limit 1;
    v_words := private.hr_fill_items(coalesce(v_words, private.hr_letter_clean(p_contract)), jsonb_strip_nulls(jsonb_build_object(
      'job', (select j.name from public.job_positions j where j.id = v.position_id), 'first_day', to_char(a.offer_starts_on, 'DD/MM/YYYY'), 'hours', nullif(v.hours, ''),
      'place', (select l.name from public.locations l where l.id = v.location_id),
      'pay', '£' || case when a.offer_pay_per = 'hour' then to_char(a.offer_pay_pence / 100.0, 'FM999,990.00') || ' an hour' else to_char(a.offer_pay_pence / 100.0, 'FM9,999,990.00') || ' a year' end)));
  end if;
  update private.hr_applicants set version = version + 1, stage = 'hired', moved_on = v_today, decided_on = coalesce(decided_on, v_today), reason = null, contract = v_words,
    invitation_id = v_inv.id, email = coalesce(lower(v_inv.email::text), email), joined_on = case when works_here is not null then v_today end where id = a.id returning * into a;
  if v_first then
    perform private.hr_step(a, 'hired');
    if private.hr_vacancy_hired(v.id) >= v.places then update private.hr_vacancies set version = version + 1, state = 'filled', ended_on = v_today where id = v.id; end if;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_take_back_offer(p_id uuid, p_seen integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id); v_hired boolean;
begin
  -- the invitation first, in the order in which accept_invitation takes them
  perform 1 from public.invitations i where i.id = a.invitation_id for update;
  a := private.hr_applicant_for(p_id, true);
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if a.stage not in ('offer', 'hired') then raise exception 'There is no offer to take back.' using errcode = 'P0001'; end if;
  if a.joined_on is not null then raise exception 'This person has joined already.' using errcode = 'P0001'; end if;
  v_hired := a.stage = 'hired';
  update public.invitations set revoked_at = now() where id = a.invitation_id and accepted_at is null and revoked_at is null;
  update private.hr_applicants set version = version + 1, decided_on = null, moved_on = private.org_today(organisation_id), contract = null, invitation_id = null,
    offer_on = null, offer_pay_pence = null, offer_pay_per = null, offer_starts_on = null, offer_state = null, offer_by = '{}',
    stage = case when exists (select 1 from private.hr_interviews i where i.applicant_id = a.id and not i.cancelled) then 'interview' else 'shortlist' end
  where id = a.id returning * into a;
  if v_hired then update private.hr_vacancies set version = version + 1, state = 'open', ended_on = null where id = a.vacancy_id and state = 'filled'; end if;
  perform private.hr_step(a, 'taken_back');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_move_applicant(p_id uuid, p_seen integer, p_stage text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v_reason text := nullif(private.hr_plain(p_reason, true), '');
begin
  if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  if p_stage is null or p_stage not in ('new', 'shortlist', 'interview', 'not_this_time', 'withdrew') then raise exception 'Write the offer first.' using errcode = 'P0001'; end if;
  if a.stage = 'hired' then raise exception 'Take the offer back first.' using errcode = 'P0001'; end if;
  if p_stage = a.stage then return; end if;
  if p_stage = 'not_this_time' and coalesce(char_length(v_reason), 0) not between 3 and 300 then raise exception 'Give a short reason (3 to 300 characters). Only the people who hire here see it.' using errcode = 'P0001'; end if;
  update private.hr_applicants set version = version + 1, stage = p_stage, moved_on = private.org_today(organisation_id), reason = case when p_stage = 'not_this_time' then v_reason end,
    decided_on = case when p_stage in ('not_this_time', 'withdrew') then private.org_today(organisation_id) end,
    offer_on = null, offer_pay_pence = null, offer_pay_per = null, offer_starts_on = null, offer_state = null, offer_by = '{}'
  where id = a.id returning * into a;
  perform private.hr_step(a, 'moved');
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_applicant(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a private.hr_applicants := private.hr_applicant_for(p_id); v_hr boolean := private.hr_can(a.organisation_id, 'hr.view');
begin
  perform private.hr_log(a.organisation_id, null, 'open_applicant', jsonb_build_object('record_id', a.id));
  return (select jsonb_build_object('id', a.id, 'org', a.organisation_id, 'version', a.version, 'vacancy_id', v.id, 'job', j.name, 'location', l.name, 'department', d.name, 'name', a.name, 'email', a.email, 'phone', a.phone,
      'stage', a.stage, 'reason', a.reason, 'source', a.source, 'source_name', a.source_name, 'applied_on', a.applied_on, 'decided_on', a.decided_on, 'keep_until', private.hr_keep_until(a.id),
      'delete_on', private.hr_applicant_until(a), 'hold', (select h.reason from private.hr_holds h where h.organisation_id = a.organisation_id and h.kind = 'applicants' and h.record_id = a.id and h.released_at is null limit 1),
      'can_hr', v_hr, 'today', private.org_today(a.organisation_id), 'questions', to_jsonb(v.score_questions), 'pay_from_pence', v.pay_from_pence, 'pay_to_pence', v.pay_to_pence, 'pay_per', v.pay_per,
      'offer', case when a.offer_on is not null then jsonb_build_object('on', a.offer_on, 'pay_pence', a.offer_pay_pence, 'pay_per', a.offer_pay_per, 'starts_on', a.offer_starts_on, 'state', a.offer_state,
          'hours', case when v.pay_per <> a.offer_pay_per then private.hr_week_hours(v.hours) end,
          'who', case when a.offer_state = 'waiting' then (select string_agg(private.hr_case_name(u), ', ' order by private.hr_case_name(u)) from private.hr_offer_people(a, v) u) end) end,
      'approved_pay', private.hr_offer_approved(v),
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
$function$;

CREATE OR REPLACE FUNCTION public.hr_applicants_board(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot see applicants.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'today', private.org_today(p_org), 'months', private.hr_keep_months(p_org, 'applicants'), 'applicants', (
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'version', a.version, 'vacancy_id', a.vacancy_id, 'name', a.name, 'stage', a.stage, 'source', a.source, 'source_name', a.source_name,
        'applied_on', a.applied_on, 'offer_on', a.offer_on, 'offer_state', a.offer_state, 'starts_on', a.offer_starts_on, 'decided_on', a.decided_on, 'joined_on', a.joined_on, 'interview', private.hr_next_interview(a.id),
        'interviewers', case when a.stage = 'interview' then (select jsonb_agg(private.hr_case_name(m.user_id) order by lower(private.hr_case_name(m.user_id)))
          from private.hr_scores s join public.memberships m on m.id = s.membership_id
          where s.interview_id = (select i.id from private.hr_interviews i where i.applicant_id = a.id and not i.cancelled order by i.on_date desc, i.at_time desc limit 1)) end)
      order by a.applied_on, a.id), '[]')
    from (select v.id from private.hr_vacancies v where v.organisation_id = p_org and private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) and not private.hr_applied_myself(v.id)) w
    join private.hr_applicants a on a.vacancy_id = w.id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_vacancies_list(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid constant uuid := (select auth.uid());
begin
  if p_org is null or not private.hr_can_hire(p_org) then raise exception 'You cannot see vacancies.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then return jsonb_build_object('on', false); end if;
  return jsonb_build_object('on', true, 'approval', (private.hr_settings_of(p_org)).vacancy_approval, 'can_hire', private.hr_can(p_org, 'hr.hire'),
    'vacancies', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'job', j.name, 'position_id', v.position_id, 'location_id', v.location_id, 'location', l.name,
          'department_id', v.department_id, 'department', d.name, 'places', v.places, 'hired', private.hr_vacancy_hired(v.id), 'hours', v.hours, 'pay_from_pence', v.pay_from_pence,
          'pay_to_pence', v.pay_to_pence, 'pay_per', v.pay_per, 'show_pay', v.show_pay, 'about', v.about, 'why', v.why, 'replaces_id', v.replaces_id,
          'replaces', (select private.person_name(p.preferred_name, p.full_name) from public.memberships m join public.profiles p on p.id = m.user_id where m.id = v.replaces_id),
          'note', v.note, 'score_questions', to_jsonb(v.score_questions), 'on_page', v.on_page, 'state', v.state, 'opened_on', v.opened_on, 'ended_on', v.ended_on,
          'decided_by', case when v.decided_by is not null then private.hr_case_name(v.decided_by) end, 'decided_at', v.decided_at, 'decision_note', v.decision_note,
          'asked_by', (select string_agg(private.hr_case_name(a), ', ') from unnest(v.authors) a), 'mine', v_uid = any (v.authors),
          'can_edit', x.hires, 'can_decide', v.state = 'asked' and x.approves and v_uid <> all (v.authors), 'applied_myself', x.applied,
          -- offers above the approved pay that wait, for whoever may approve pay here; no name of the applicant
          'offers', case when x.approves and not x.applied then (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'version', a.version, 'pay_pence', a.offer_pay_pence, 'pay_per', a.offer_pay_per,
              'starts_on', a.offer_starts_on, 'asked_by', (select string_agg(private.hr_case_name(u), ', ') from unnest(a.offer_by) u), 'approved', private.hr_offer_approved(v),
              'hours', case when v.pay_per <> a.offer_pay_per then private.hr_week_hours(v.hours) end, 'can_decide', v_uid <> all (a.offer_by)) order by a.moved_on, a.id), '[]')
            from private.hr_applicants a where a.vacancy_id = v.id and a.stage = 'offer' and a.offer_state = 'waiting') else '[]'::jsonb end)
        order by array_position('{asked,sent_back,open,filled,closed}'::text[], v.state), lower(j.name), v.created_at, v.id), '[]')
      from private.hr_vacancies v
      cross join lateral (select private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) as hires,
                                 private.hr_place_ok(p_org, 'hr.approve', v.location_id, v.department_id) as approves, private.hr_applied_myself(v.id) as applied) x
      join public.job_positions j on j.id = v.position_id
      join public.locations l on l.id = v.location_id
      left join public.departments d on d.id = v.department_id
      where v.organisation_id = p_org and (x.hires or x.approves)),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'name', j.name) order by lower(j.name), j.id), '[]') from public.job_positions j where j.organisation_id = p_org and j.archived_at is null),
    'locations', (
      select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'whole', private.hr_place_ok(p_org, 'hr.hire', l.id, null), 'departments', y.list) order by lower(l.name), l.id), '[]')
      from public.locations l
      cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by lower(d.name), d.id), '[]') as list from public.departments d
                          where d.location_id = l.id and d.archived_at is null and private.hr_place_ok(p_org, 'hr.hire', l.id, d.id)) y
      where l.organisation_id = p_org and l.archived_at is null and (y.list <> '[]' or private.hr_place_ok(p_org, 'hr.hire', l.id, null))));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hr_ask_vacancy(p_org uuid, p_id uuid, p_seen integer, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_check constant text := 'Please check the details and try again.';
  c_keys constant text[] := '{position_id,location_id,department_id,places,hours,pay_from_pence,pay_to_pence,pay_per,show_pay,about,why,replaces_id,note,score_questions,on_page}';
  v_uid constant uuid := (select auth.uid());
  o private.hr_vacancies; v private.hr_vacancies;
  v_approval boolean; v_again boolean; v_hired integer;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.hire') then raise exception 'You cannot ask for vacancies.' using errcode = '42501'; end if;
  if not private.hr_part_on(p_org, 'applicants') then raise exception 'Hiring isn''t set up yet.' using errcode = 'P0001'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 40000
     or exists (select 1 from jsonb_object_keys(p_payload) k where k <> all (c_keys)) then raise exception '%', c_check using errcode = 'P0001'; end if;
  if p_id is not null then
    o := private.hr_vacancy_for(p_id, 'hr.hire', true);
    if o.organisation_id <> p_org then raise exception 'Not found.' using errcode = 'P0002'; end if;
    if p_seen is distinct from o.version then raise exception 'Somebody else changed this vacancy in the meantime. Load the page again.' using errcode = 'P0001'; end if;
  end if;
  v := o;
  begin
    v.position_id := (p_payload ->> 'position_id')::uuid; v.location_id := (p_payload ->> 'location_id')::uuid;
    v.department_id := nullif(p_payload ->> 'department_id', '')::uuid; v.places := (p_payload ->> 'places')::integer;
    v.pay_from_pence := (p_payload ->> 'pay_from_pence')::integer; v.pay_to_pence := (p_payload ->> 'pay_to_pence')::integer;
    v.show_pay := coalesce((p_payload ->> 'show_pay')::boolean, false); v.on_page := coalesce((p_payload ->> 'on_page')::boolean, false);
    v.replaces_id := nullif(p_payload ->> 'replaces_id', '')::uuid;
    v.score_questions := array(select btrim(x) from jsonb_array_elements_text(coalesce(p_payload -> 'score_questions', '[]')) with ordinality y(x, i) where btrim(x) <> '' order by i);
  exception when others then raise exception '%', c_check using errcode = 'P0001';
  end;
  v.pay_per := coalesce(p_payload ->> 'pay_per', 'hour'); v.why := p_payload ->> 'why';
  v.hours := btrim(coalesce(p_payload ->> 'hours', '')); v.about := btrim(replace(coalesce(p_payload ->> 'about', ''), E'\r', '')); v.note := btrim(coalesce(p_payload ->> 'note', ''));
  if v.why is distinct from 'replaces' then v.replaces_id := null; end if;

  if v.location_id is null or not exists (select 1 from public.locations l where l.id = v.location_id and l.organisation_id = p_org and l.archived_at is null)
     or v.department_id is not null and not exists (select 1 from public.departments d where d.id = v.department_id and d.organisation_id = p_org and d.location_id = v.location_id and d.archived_at is null)
     or not private.hr_place_ok(p_org, 'hr.hire', v.location_id, v.department_id) then
    raise exception 'Choose a property and department that you run.' using errcode = 'P0001';
  end if;
  if v.position_id is null or v.position_id is distinct from o.position_id
     and not exists (select 1 from public.job_positions j where j.id = v.position_id and j.organisation_id = p_org and j.archived_at is null) then
    raise exception 'Choose the job.' using errcode = 'P0001'; end if;
  if v.places is null or v.places not between 1 and 50 then raise exception 'Give 1 to 50 places.' using errcode = 'P0001'; end if;
  if v.pay_per not in ('hour', 'year') or v.pay_from_pence not between 1 and 50000000 or v.pay_to_pence not between 1 and 50000000
     or v.pay_to_pence is not null and v.pay_from_pence is null or v.pay_to_pence < v.pay_from_pence then
    raise exception 'Check the pay: the second amount can''t be lower than the first.' using errcode = 'P0001'; end if;
  if v.why is null or v.why not in ('new', 'replaces') or char_length(v.hours) > 200 or char_length(v.about) > 4000 or char_length(v.note) > 500
     or v.replaces_id is not null and v.replaces_id is distinct from o.replaces_id
        and not exists (select 1 from public.memberships m where m.id = v.replaces_id and m.organisation_id = p_org and private.can_view_member(m.id, 'hr.hire')) then
    raise exception '%', c_check using errcode = 'P0001'; end if;
  if cardinality(v.score_questions) > 8 or exists (select 1 from unnest(v.score_questions) q where char_length(q) not between 3 and 200) then
    raise exception 'Up to 8 things to look for, 3 to 200 characters each.' using errcode = 'P0001'; end if;

  v_approval := (private.hr_settings_of(p_org)).vacancy_approval;
  if o.id is null then
    insert into private.hr_vacancies (organisation_id, position_id, location_id, department_id, places, hours, pay_from_pence, pay_to_pence, pay_per, show_pay, about, why,
      replaces_id, note, score_questions, on_page, state, authors, opened_on)
    values (p_org, v.position_id, v.location_id, v.department_id, v.places, v.hours, v.pay_from_pence, v.pay_to_pence, v.pay_per, v.show_pay, v.about, v.why,
      v.replaces_id, v.note, v.score_questions, v.on_page, case when v_approval then 'asked' else 'open' end, array[v_uid], case when v_approval then null else private.org_today(p_org) end)
    returning * into v;
  else
    v_hired := private.hr_vacancy_hired(o.id);
    if v.places < v_hired then raise exception 'People are hired for more places than that.' using errcode = 'P0001'; end if;
    v_again := o.state <> 'open' and not (o.state = 'filled' and v.places = o.places)
      or v.places > o.places or v.position_id <> o.position_id or v.location_id <> o.location_id or v.department_id is distinct from o.department_id
      or v.pay_per <> o.pay_per or coalesce(v.pay_to_pence, v.pay_from_pence, 0) > coalesce(o.pay_to_pence, o.pay_from_pence, 0)
      or v.pay_from_pence is null and o.pay_from_pence is not null;                     -- "no pay given" is not lower pay
    v.state := case when v_again and v_approval then 'asked' when v_hired >= v.places then 'filled' else 'open' end;
    update private.hr_vacancies x set version = o.version + 1, position_id = v.position_id, location_id = v.location_id, department_id = v.department_id, places = v.places, hours = v.hours,
      pay_from_pence = v.pay_from_pence, pay_to_pence = v.pay_to_pence, pay_per = v.pay_per, show_pay = v.show_pay, about = v.about, why = v.why, replaces_id = v.replaces_id, note = v.note,
      score_questions = v.score_questions, on_page = v.on_page, state = v.state,
      -- a new round of approval starts with whoever asks now; earlier authors of a request still waiting stay
      authors = case when v_again and o.state in ('asked', 'sent_back') then array(select distinct a from unnest(o.authors || v_uid) a) when v_again then array[v_uid] else o.authors end,
      -- asked again, or changed that much while nobody has to approve: the old approval is not for this
      decided_by = case when v.state = 'asked' or v_again then null else o.decided_by end, decided_at = case when v.state = 'asked' or v_again then null else o.decided_at end,
      decision_note = case when v.state = 'asked' then null else o.decision_note end,
      opened_on = case when v.state = 'open' then coalesce(o.opened_on, private.org_today(p_org)) else o.opened_on end,
      ended_on = case when v.state = 'filled' then coalesce(o.ended_on, private.org_today(p_org)) end
    where x.id = o.id returning * into v;
  end if;
  if v.state = 'asked' and (o.id is null or o.state <> 'asked') then perform private.hr_ask_approvers(v); end if;
  perform private.hr_log(p_org, null, 'save_vacancy', jsonb_build_object('record_id', v.id));
  return v.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.job_public_status(p_token text, p_do text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare y private.hr_applications; a private.hr_applicants; v_today date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select x.* into y from private.hr_applications x join public.organisations o on o.id = x.organisation_id and o.archived_at is null and o.suspended_at is null
  where x.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if y.id is null then return null; end if;
  select * into a from private.hr_applicants where id = y.applicant_id for update;
  if a.id is null then return null; end if;
  v_today := private.org_today(a.organisation_id);
  if p_do = 'withdraw' and (y.first and a.stage not in ('hired', 'not_this_time', 'withdrew') or not y.first and y.withdrew_on is null) then
    update private.hr_applications set withdrew_on = v_today where id = y.id returning * into y;
    -- only the first link speaks for the application; from a later one the manager sees a line and asks
    if y.first then
      update private.hr_applicants set version = version + 1, stage = 'withdrew', decided_on = v_today, moved_on = v_today where id = a.id returning * into a;
    end if;
  elsif p_do in ('keep', 'forget') then
    update private.hr_applications set keep_until = case when p_do = 'keep' then (v_today + interval '12 months')::date end where id = y.id returning * into y;
    if p_do = 'forget' and y.first then update private.hr_applications set keep_until = null where applicant_id = a.id and keep_until is not null; end if;
  end if;
  return (select jsonb_build_object('business', o.name, 'demo', o.is_demo, 'job', p.name, 'place', l.name, 'sent_on', (y.sent_at at time zone 'Europe/London')::date,
      'state', case when not y.first then case when y.withdrew_on is null then 'received' else 'withdrew' end when a.stage in ('new', 'shortlist') then case when y.withdrew_on is null then 'received' else 'withdrew' end
        -- an offer that somebody still has to approve is not an offer yet
        when a.stage = 'offer' and a.offer_state in ('waiting', 'refused') then case when private.hr_next_interview(a.id) is not null then 'interview' else 'received' end else a.stage end,
      'interview', case when y.first and (a.stage = 'interview' or a.stage = 'offer' and a.offer_state in ('waiting', 'refused')) then private.hr_next_interview(a.id) end,
      'phone', j.phone, 'keep_until', y.keep_until, 'months', least(case when y.first then a.keep_months end, private.hr_keep_months(a.organisation_id, 'applicants')))
    from public.organisations o join private.hr_vacancies v on v.id = a.vacancy_id join public.job_positions p on p.id = v.position_id join public.locations l on l.id = v.location_id
    left join private.hr_job_pages j on j.organisation_id = o.id where o.id = a.organisation_id);
end;
$function$;
