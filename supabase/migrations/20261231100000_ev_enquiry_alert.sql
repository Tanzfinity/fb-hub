-- Taventra Hub · Events online enquiries: tell the managers when one arrives (owner approved 25/12/2026).
-- Before this an enquiry only showed under Enquiries, then in My work after 24 hours.
--  * private.ev_enquiry_recipients: the people for whom private.ev_can(org, property, 'events.manage') would be true.
--    ev_can answers for the signed-in person only, and a visitor is nobody. Change the two together (Q18 compares them).
--  * public.ev_public_enquire: as in 20261230100010, with the alert after the enquiry is stored. Not a table trigger:
--    the demo puts its enquiries straight into the table and must alert nobody.
-- The alert never says who asked: a push shows its title on a locked phone, and a notification outlives the enquiry.
-- Tests: supabase/tests/events_enquiries_test.sql (Q15–Q20).

create function private.ev_enquiry_recipients(p_org uuid, p_location uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id and o.archived_at is null and o.suspended_at is null
  join public.locations l on l.id = p_location and l.organisation_id = m.organisation_id
  where m.organisation_id = p_org
    and m.status = 'active'
    and exists (select 1 from public.role_permissions rp
                where rp.role_id = m.role_id and rp.permission_key = 'events.manage')
    and private.module_enabled(p_org, 'events')
    and private.person_module_ok(p_org, m.user_id, 'events')
    and (
      exists (select 1 from public.role_permissions rp
              where rp.role_id = m.role_id and rp.permission_key = 'locations.access_all')
      -- assigned to the property: to all of it, to the events team, with access to every department, or
      -- anywhere in it when no events team serves the property
      or exists (
        select 1
        from public.employee_assignments ea
        left join public.departments d on d.id = ea.department_id
        where ea.membership_id = m.id and ea.location_id = p_location
          and (ea.department_id is null
               or (d.kind = 'events' and d.archived_at is null)
               or exists (select 1 from public.role_permissions rp
                          where rp.role_id = m.role_id and rp.permission_key = 'departments.access_all')
               or not exists (select 1 from public.departments t
                              where t.organisation_id = p_org and t.kind = 'events' and t.archived_at is null
                                and (t.location_id is null or t.location_id = p_location))))
    );
$$;
revoke all on function private.ev_enquiry_recipients(uuid, uuid) from public, anon, authenticated;

create or replace function public.ev_public_enquire(p_slug text, p_payload jsonb, p_challenge text, p_signature text, p_solution text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  s public.ev_online_settings;
  v_type text := p_payload ->> 'event_type';
  v_on date;
  v_flexible boolean;
  v_time time;
  v_guests integer;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_payload ->> 'email', '')));
  v_phone text := btrim(coalesce(p_payload ->> 'phone', ''));
  v_company text := nullif(btrim(coalesce(p_payload ->> 'company', '')), '');
  v_message text := nullif(btrim(replace(coalesce(p_payload ->> 'message', ''), E'\r', '')), '');
  v_today date := (now() at time zone 'Europe/London')::date;
  v_ref text;
begin
  select x.* into s from public.ev_online_settings x join private.ev_online_location(p_slug) l on l.location_id = x.location_id;
  if s.location_id is null then
    raise exception 'Online enquiries are not open.' using errcode = 'EV404';
  end if;
  begin
    v_on := (p_payload ->> 'wanted_on')::date;
    v_flexible := coalesce((p_payload ->> 'flexible')::boolean, false);
    v_time := nullif(p_payload ->> 'start_time', '')::time;
    v_guests := (p_payload ->> 'guests')::integer;
  exception when data_exception then
    raise exception 'Check the date, the time and the number of guests.' using errcode = '22023';
  end;
  if v_type is null or v_type not in ('wedding', 'private_dining', 'party', 'conference', 'meeting', 'funeral', 'christmas', 'other') then
    raise exception 'Choose the type of event.' using errcode = '22023';
  end if;
  if v_on is null or v_on < v_today or v_on > v_today + 1096 then
    raise exception 'Choose a date in the next three years.' using errcode = '22023';
  end if;
  if v_guests is null or v_guests not between 1 and 10000 then
    raise exception 'Give the number of guests.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Give your name (up to 80 characters).' using errcode = '22023';
  end if;
  -- the same addresses as the booking form takes, so that an enquiry can always become a booking
  if char_length(v_email) > 200 or v_email ~ '^\.|\.\.' or v_email ~ '[[:cntrl:]]'
     or v_email !~ '^[a-z0-9_''+.-]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$' then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9+() ]{5,30}$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 7 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_company, '')) > 120 or coalesce(v_company, '') ~ '[[:cntrl:]]' then
    raise exception 'The company name is up to 120 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_message, '')) > 1500 then
    raise exception 'The message is up to 1,500 characters.' using errcode = '22023';
  end if;
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits() + 1);

  -- From here a refusal is an answer, {"error": code}, and not an error: an error would undo the spent form check too.
  begin
    perform pg_advisory_xact_lock(hashtextextended('ev_enquiries:' || s.location_id::text, 0));
  exception when lock_not_available then
    return jsonb_build_object('error', 'EV429');
  end;
  if (select count(*) >= s.daily_limit or count(*) filter (where e.email = v_email) >= 3
      from public.ev_enquiries e where e.location_id = s.location_id and e.created_at > now() - interval '1 day') then
    return jsonb_build_object('error', 'EV429');
  end if;
  v_ref := private.ev_new_ref(s.organisation_id);
  -- only what is listed here is stored: anything else in the form is dropped
  insert into public.ev_enquiries (organisation_id, location_id, ref, event_type, wanted_on, date_flexible, start_time,
    guests, name, email, phone, company, message)
  values (s.organisation_id, s.location_id, v_ref, v_type, v_on, v_flexible, v_time, v_guests, v_name, v_email, v_phone,
    v_company, v_message);

  -- Tell the people who may answer it: what is asked for and where, never who asked. The enquiry matters more than the
  -- alert, so a failure here is only noted, without its message, which could repeat what was sent.
  begin
    perform private.notify(s.organisation_id, p.user_id, 'events.enquiry',
      -- the type and the date are in the title, so that several alerts can be told apart in a list
      'New event enquiry: ' || case v_type
        when 'wedding' then 'Wedding' when 'private_dining' then 'Private dining' when 'party' then 'Party'
        when 'conference' then 'Conference' when 'meeting' then 'Meeting' when 'funeral' then 'Funeral or wake'
        when 'christmas' then 'Christmas party' else 'Other event'
      end || ', ' || to_char(v_on, 'DD/MM/YYYY'),
      v_guests || case v_guests when 1 then ' guest' else ' guests' end
        || ', ' || l.name,
      '/events/enquiries?at=' || s.location_id,
      true)  -- also the manager who tries the form while signed in
    from private.ev_enquiry_recipients(s.organisation_id, s.location_id) p(user_id)
    join public.locations l on l.id = s.location_id;
  exception when others then
    raise warning 'ev_public_enquire: alert not sent (%)', sqlstate;
  end;
  return jsonb_build_object('ref', v_ref);
end;
$$;
revoke all on function public.ev_public_enquire(text, jsonb, text, text, text) from public;
grant execute on function public.ev_public_enquire(text, jsonb, text, text, text) to anon, authenticated;
