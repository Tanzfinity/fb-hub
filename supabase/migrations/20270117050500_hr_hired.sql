-- Taventra Hub · Hired, and a new starter's first papers (plan "HR: the 7 pillars", task 18).
--
--  * hr_hire() runs as the caller: the existing invite_import() decides whether they may invite, with all its own checks. Before it,
--    hr_hire_check() locks the applicant; after it, hr_hire_finish() ties the invitation to them and looks at the plan's number of
--    people. All in one transaction: a refusal leaves nothing. A second press finds the applicant hired and makes nothing.
--  * Nothing is sent: the caller gets a link to give. The contract waits as words on the applicant and becomes a draft on the day the
--    person joins, because a letter belongs to a person on the team. HR sends it, and the union statement goes with it (hr_send_letter).
--  * The plan's number of people is the 'people' limit of public.subscription_entitlements. No row means no limit.
--  * accept_invitation() says who joined. Only name, job, place and first day go over; never answers, notes or scores.
--  * private.hr_starter_papers: pictures the new person sends for their right-to-work check. Only hr.view opens them (and the person).
--    A picture is not a check: HR records the check, and the paper becomes a document on the profile; or it is deleted.
-- Previous accept_invitation, storage_purge_due: read from the database and changed in one place each.
-- Test: supabase/tests/hr_hired_test.sql.
alter table private.hr_applicants add column contract jsonb;                 -- the contract to be, until they join
insert into private.hr_log_actions (action) values ('starter_paper') on conflict do nothing;

create function private.people_room(p_org uuid)
returns integer
language sql stable security definer set search_path = '' as $$
  select (select e.limit_value from public.subscription_entitlements e where e.organisation_id = p_org and e.kind = 'limit' and e.limit_key = 'people'
            and e.valid_from <= now() and (e.valid_to is null or e.valid_to > now()) order by e.valid_from desc limit 1)::integer
    - (select count(*) from public.memberships m where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null)::integer
    - (select count(*) from public.invitations i where i.organisation_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
         and not exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id
                         where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null and lower(u.email) = lower(i.email::text)))::integer;
$$;

create function public.hr_hire_check(p_id uuid, p_seen integer, p_email text, p_again boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_email text := lower(btrim(coalesce(nullif(btrim(p_email), ''), a.email, ''))); v_role uuid;
begin
  select * into v from private.hr_vacancies where id = a.vacancy_id for update;
  if a.stage = 'hired' and (not p_again or a.joined_on is not null) then return jsonb_build_object('done', true); end if;
  if a.stage <> 'hired' then
    if p_seen is distinct from a.version then raise exception 'Somebody else changed this applicant in the meantime. Load the page again.' using errcode = 'P0001'; end if;
    if a.stage <> 'offer' then raise exception 'Write the offer first.' using errcode = 'P0001'; end if;
    if v.state <> 'open' or private.hr_vacancy_hired(v.id) >= v.places then raise exception 'This vacancy has no place left.' using errcode = 'P0001'; end if;
  end if;
  if a.works_here is not null then return jsonb_build_object('inside', true); end if;
  if v_email = '' then raise exception 'Give the email address for the invitation.' using errcode = 'P0001'; end if;
  select i.role_id into v_role from public.invitations i where i.id = a.invitation_id;
  return jsonb_build_object('org', a.organisation_id, 'role_id', v_role, 'row', jsonb_build_object('email', v_email, 'location_id', v.location_id, 'department_id', v.department_id, 'job_position_id', v.position_id,
    'starts_on', a.offer_starts_on, 'full_name', a.name));
end;
$$;

-- Items of a letter that are still empty get what the offer says.
create function private.hr_fill_items(p_content jsonb, p_known jsonb)
returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_set(p_content, '{items}', (select coalesce(jsonb_agg(case when coalesce(x ->> 'value', '') = '' and p_known ? (x ->> 'key') then x || jsonb_build_object('value', p_known ->> (x ->> 'key')) else x end order by i), '[]')
    from jsonb_array_elements(p_content -> 'items') with ordinality y(x, i)));
$$;

create function public.hr_hire_finish(p_id uuid, p_token_hash text, p_contract jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id, true); v private.hr_vacancies; v_inv public.invitations; v_today date := private.org_today(a.organisation_id); v_first boolean := a.stage <> 'hired'; v_words jsonb;
begin
  select * into v from private.hr_vacancies where id = a.vacancy_id for update;
  if a.stage not in ('offer', 'hired') or a.joined_on is not null or v_first and (v.state <> 'open' or private.hr_vacancy_hired(v.id) >= v.places) then raise exception 'This vacancy has no place left.' using errcode = 'P0001'; end if;
  if a.works_here is null then
    select * into v_inv from public.invitations i where i.token_hash = p_token_hash and i.organisation_id = a.organisation_id and i.invited_by = (select auth.uid())
      and i.accepted_at is null and i.revoked_at is null and i.location_id = v.location_id and i.job_position_id = v.position_id;
    if v_inv.id is null then raise exception 'Not found.' using errcode = 'P0002'; end if;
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
$$;

-- "Hired". p_role and p_token_hash as for any invitation; p_again makes a new link for somebody who hasn't joined yet.
create function public.hr_hire(p_id uuid, p_seen integer, p_email text, p_role uuid, p_token_hash text, p_contract jsonb, p_again boolean default false)
returns text
language plpgsql security invoker set search_path = '' as $$
declare r jsonb := public.hr_hire_check(p_id, p_seen, p_email, coalesce(p_again, false));
begin
  if (r ->> 'done') = 'true' then return 'already'; end if;
  if (r ->> 'inside') = 'true' then perform public.hr_hire_finish(p_id, null, null); return 'inside'; end if;
  perform public.invite_import((r ->> 'org')::uuid, jsonb_build_array((r -> 'row') || jsonb_build_object('role_id', coalesce(p_role, (r ->> 'role_id')::uuid), 'token_hash', p_token_hash)));
  perform public.hr_hire_finish(p_id, p_token_hash, p_contract);
  return 'invited';
end;
$$;

-- An offer, or a hire who hasn't joined: the unused invitation and the contract to be go too, and the place is free again.
create function public.hr_take_back_offer(p_id uuid, p_seen integer)
returns void
language plpgsql security definer set search_path = '' as $$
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
    offer_on = null, offer_pay_pence = null, offer_pay_per = null, offer_starts_on = null,
    stage = case when exists (select 1 from private.hr_interviews i where i.applicant_id = a.id and not i.cancelled) then 'interview' else 'shortlist' end
  where id = a.id returning * into a;
  if v_hired then update private.hr_vacancies set version = version + 1, state = 'open', ended_on = null where id = a.vacancy_id and state = 'filled'; end if;
  perform private.hr_step(a, 'taken_back');
end;
$$;

-- Called by accept_invitation() at its end.
create function private.hr_joined(p_invitation uuid, p_membership uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare a private.hr_applicants; v private.hr_vacancies;
begin
  select * into a from private.hr_applicants x where x.invitation_id = p_invitation and x.stage = 'hired' and x.joined_on is null for update;
  if a.id is null then return; end if;
  if a.contract is not null and not exists (select 1 from private.hr_letters l where l.membership_id = p_membership and l.kind = 'contract' and l.state in ('draft', 'sent')) then
    insert into private.hr_letters (organisation_id, membership_id, kind, content, created_by)
    select a.organisation_id, p_membership, 'contract', a.contract, i.invited_by from public.invitations i where i.id = p_invitation;
  end if;
  update private.hr_applicants set version = version + 1, joined_on = private.org_today(organisation_id), works_here = p_membership, contract = null where id = a.id returning * into a;
  perform private.hr_step(a, 'joined');
  select * into v from private.hr_vacancies where id = a.vacancy_id;
  perform private.notify(a.organisation_id, u, 'hr.starter_joined', 'A new starter joined', null, '/staff/' || p_membership) from private.hr_place_people(a.organisation_id, 'hr.view', v.location_id, v.department_id) u;
  perform private.notify(a.organisation_id, (select auth.uid()), 'hr.starter_welcome', 'Your first papers', null, '/me/starter');
end;
$$;
do $$
declare d text := pg_catalog.pg_get_functiondef('public.accept_invitation(text)'::regprocedure); o constant text := 'update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;';
begin
  if position(o in d) = 0 or position('hr_joined' in d) > 0 then raise exception 'accept_invitation is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || E'\n  perform private.hr_joined(v_inv.id, v_membership);');
end;
$$;

-- A new starter's papers -----------------------------------------------------------------------------------------------
create table private.hr_starter_papers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null,
  path text not null unique,
  sent boolean not null default false,
  at timestamptz not null default now(),
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create index hr_starter_papers_member_idx on private.hr_starter_papers (membership_id, organisation_id);
create index hr_starter_papers_org_idx on private.hr_starter_papers (organisation_id);
alter table private.hr_starter_papers enable row level security;
revoke all on private.hr_starter_papers from public, anon, authenticated, service_role;

create function private.tg_hr_starter_paper_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.staff_documents d where d.path = old.path) then
    insert into private.storage_purge_queue (bucket_id, path) values ('staff-docs', old.path) on conflict (bucket_id, path) where done_at is null do nothing;
  end if;
  return null;
end;
$$;
create trigger hr_starter_papers_gone after delete on private.hr_starter_papers for each row execute function private.tg_hr_starter_paper_gone();
do $$
declare d text := pg_catalog.pg_get_functiondef('public.storage_purge_due(integer)'::regprocedure); o constant text := 'where q.done_at is null';
begin
  if position(o in d) = 0 or position('hr_starter_papers' in d) > 0 then raise exception 'storage_purge_due is not the expected version; nothing changed.'; end if;
  execute replace(d, o, o || '
    and not (q.bucket_id = ''staff-docs'' and exists (select 1 from private.hr_starter_papers s where s.path = q.path))');
end;
$$;

-- In the first 90 days, and before the first day.
create function private.hr_is_starter(p_membership uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.id = p_membership and m.status = 'active' and m.deleted_at is null and m.ends_on is null
    and m.starts_on >= private.org_today(m.organisation_id) - 90 and private.hr_part_on(m.organisation_id, 'applicants'));
$$;
create function private.hr_starter_steps(p_membership uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('details', exists (select 1 from private.staff_personal sp where sp.membership_id = p_membership and sp.legal_name is not null and sp.date_of_birth is not null and sp.ni_number_enc is not null
      and sp.address_line1 is not null and sp.emergency_phone is not null),
    'papers', (select count(*) from private.hr_starter_papers s where s.membership_id = p_membership and s.sent),
    'checked', exists (select 1 from private.staff_documents d where d.membership_id = p_membership and d.kind = 'right_to_work' and d.checked_on is not null),
    'contract', (select l.state from private.hr_letters l where l.membership_id = p_membership and l.kind = 'contract' order by l.updated_at desc, l.id limit 1));
$$;

create function public.hr_my_starter(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); r jsonb;
begin
  if v_me is null or not private.module_member(p_org, 'hr_pay') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  if not private.hr_is_starter(v_me) then return jsonb_build_object('open', false); end if;
  r := private.hr_starter_steps(v_me);
  -- a draft is HR's own business until it is sent
  return r || jsonb_build_object('open', true, 'membership_id', v_me, 'contract', nullif(r ->> 'contract', 'draft'));
end;
$$;

-- "Me" shows a line only for a page that has something for this person.
do $$
declare d text := pg_catalog.pg_get_functiondef('public.hr_my_pages(uuid)'::regprocedure); o constant text := '''accidents'', public.hr_my_accidents(p_org));';
begin
  if position(o in d) = 0 or position('hr_is_starter' in d) > 0 then raise exception 'hr_my_pages is not the expected version; nothing changed.'; end if;
  execute replace(d, o, '''accidents'', public.hr_my_accidents(p_org),
    ''interviews'', jsonb_array_length(public.hr_my_interviews(p_org)), ''starter'', private.hr_is_starter(private.my_membership(p_org)));');
end;
$$;

-- Makes the place for one picture or PDF; the storage takes only this path, from this person, for 15 minutes.
create function public.hr_starter_paper_start(p_org uuid, p_ext text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership(p_org); s private.hr_starter_papers;
begin
  if v_me is null or not private.module_member(p_org, 'hr_pay') or not private.hr_is_starter(v_me) then raise exception 'You cannot send papers here.' using errcode = '42501'; end if;
  if p_ext is null or p_ext not in ('pdf', 'jpg', 'png', 'webp') then raise exception 'Choose a PDF or a picture.' using errcode = 'P0001'; end if;
  perform 1 from public.memberships where id = v_me for update;
  delete from private.hr_starter_papers where membership_id = v_me and not sent;
  if (select count(*) from private.hr_starter_papers where membership_id = v_me) >= 6 then raise exception 'You have sent 6 papers. Ask your manager to look at them first.' using errcode = 'P0001'; end if;
  insert into private.hr_starter_papers (organisation_id, membership_id, path) values (p_org, v_me, p_org || '/' || v_me || '/' || gen_random_uuid() || '.' || p_ext) returning * into s;
  return jsonb_build_object('id', s.id, 'path', s.path);
end;
$$;
create function private.rls_starter_paper_paths()
returns setof text
language sql stable security definer set search_path = '' as $$
  select s.path from private.hr_starter_papers s join public.memberships m on m.id = s.membership_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.deleted_at is null
  where not s.sent and s.at > now() - interval '15 minutes';
$$;
create policy "New starters can send the paper they just announced"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-docs' and name in (select private.rls_starter_paper_paths()));

create function public.hr_starter_paper_sent(p_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.hr_starter_papers;
begin
  select x.* into s from private.hr_starter_papers x where x.id = p_id and x.membership_id = private.my_membership(x.organisation_id) for update;
  if s.id is null or not exists (select 1 from storage.objects o where o.bucket_id = 'staff-docs' and o.name = s.path) then raise exception 'Not found.' using errcode = 'P0002'; end if;
  if s.sent then return; end if;
  update private.hr_starter_papers set sent = true where id = s.id;
  perform private.notify(s.organisation_id, m.user_id, 'hr.starter_paper', 'A new starter sent a paper to check', null, '/staff/' || s.membership_id)
  from public.memberships m where m.organisation_id = s.organisation_id and m.user_id <> (select auth.uid()) and m.user_id in (
    select p from public.employee_assignments ea cross join lateral private.hr_place_people(s.organisation_id, 'hr.view', ea.location_id, ea.department_id) p where ea.membership_id = s.membership_id)
    and not exists (select 1 from public.notifications n where n.organisation_id = s.organisation_id and n.recipient_id = m.user_id and n.kind = 'hr.starter_paper' and n.link like '%/staff/' || s.membership_id and n.created_at > now() - interval '12 hours');
end;
$$;

-- For HR -----------------------------------------------------------------------------------------------------------------
create function private.hr_paper_for(p_id uuid)
returns private.hr_starter_papers
language plpgsql security definer set search_path = '' as $$
declare s private.hr_starter_papers;
begin
  select * into s from private.hr_starter_papers where id = p_id and sent for update;
  if s.id is null or not private.hr_can_person(s.membership_id, 'hr.view') then raise exception 'Not found.' using errcode = 'P0002'; end if;
  return s;
end;
$$;
create function public.hr_starter(p_membership uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_membership is null or not private.hr_can_person(p_membership, 'hr.view') then raise exception 'Not found.' using errcode = 'P0002'; end if;
  return private.hr_starter_steps(p_membership) || jsonb_build_object('starter', private.hr_is_starter(p_membership), 'mine', p_membership is not distinct from private.my_membership(private.membership_org(p_membership)),
    'list', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'at', s.at) order by s.at, s.id), '[]') from private.hr_starter_papers s where s.membership_id = p_membership and s.sent));
end;
$$;
create function public.hr_open_starter_paper(p_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare s private.hr_starter_papers := private.hr_paper_for(p_id);
begin
  perform private.hr_log(s.organisation_id, s.membership_id, 'starter_paper', jsonb_build_object('record_id', s.id));
  return s.path;
end;
$$;
-- p_ok: the check was done, on that day and in that way; the paper becomes a document. Otherwise it is deleted, and the person sends another.
create function public.hr_check_starter_paper(p_id uuid, p_ok boolean, p_title text default null, p_checked_on date default null, p_method text default null, p_again_on date default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare s private.hr_starter_papers := private.hr_paper_for(p_id); v_me uuid := private.my_membership(s.organisation_id);
begin
  if s.membership_id = v_me then raise exception 'Somebody else has to check your papers.' using errcode = '42501'; end if;
  if p_ok is null then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
  if p_ok then
    perform public.hr_add_document(s.membership_id, 'right_to_work', p_title, s.path, p_again_on, p_checked_on, p_method, v_me);
  else
    perform private.hr_log(s.organisation_id, s.membership_id, 'starter_paper', jsonb_build_object('record_id', s.id));
    perform private.notify(s.organisation_id, m.user_id, 'hr.starter_paper_again', 'Please send a paper again', null, '/me/starter') from public.memberships m where m.id = s.membership_id;
  end if;
  delete from private.hr_starter_papers where id = s.id;
end;
$$;

-- Papers nobody checked don't stay: 90 days, or when the person leaves.
create or replace function private.hr_purge_right_to_work(p_today date, p_limit integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from private.hr_starter_papers s using public.memberships m
  where m.id = s.membership_id and (s.at < p_today - interval '90 days' or not s.sent and s.at < now() - interval '1 day' or m.deleted_at is not null or m.ends_on < p_today)
    and not private.hr_held(s.organisation_id, 'right_to_work', s.id, s.membership_id);
  get diagnostics n = row_count;
  return n + private.hr_purge_documents('right_to_work', p_today, p_limit);
end;
$$;

-- The hirer's page: whether the caller may invite, and which roles; and for HR, how far the new starter is.
create function public.hr_hire_choices(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a private.hr_applicants := private.hr_applicant_for(p_id); v_can boolean := private.has_permission(a.organisation_id, 'people.manage');
begin
  return jsonb_build_object('can_invite', v_can, 'employer', (select o.name from public.organisations o where o.id = a.organisation_id),
    'invited_until', (select i.expires_at from public.invitations i where i.id = a.invitation_id and i.accepted_at is null and i.revoked_at is null),
    'roles', case when v_can then (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'key', r.key) order by lower(r.name), r.id), '[]') from public.roles r where r.organisation_id = a.organisation_id) else '[]' end,
    'starter', case when a.works_here is not null and a.joined_on is not null and private.hr_can_person(a.works_here, 'hr.view') then private.hr_starter_steps(a.works_here) end);
end;
$$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'private'::regnamespace
           and p.proname in ('people_room', 'hr_fill_items', 'hr_joined', 'tg_hr_starter_paper_gone', 'hr_is_starter', 'hr_starter_steps', 'rls_starter_paper_paths', 'hr_paper_for') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function private.rls_starter_paper_paths() to authenticated;
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('hr_hire', 'hr_hire_check', 'hr_hire_finish', 'hr_take_back_offer', 'hr_my_starter', 'hr_starter_paper_start', 'hr_starter_paper_sent', 'hr_starter', 'hr_open_starter_paper', 'hr_check_starter_paper', 'hr_hire_choices') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
