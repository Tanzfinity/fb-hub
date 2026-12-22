-- Taventra Hub · Clock-in tablet: PIN attempts are checked one at a time
--
-- The pause after five wrong PINs was decided from a copy of the tablet's settings read before
-- the attempt. Attempts sent at the same moment all held a copy from before the pause, so each
-- one was tried: a burst of 40 tried 27 or more PINs instead of five. The tablet's row is now
-- locked first and the pause read from it, so parallel attempts queue and see each other's count.
-- Unchanged: five wrong PINs in a row, a two-minute pause, a good PIN clears the count, every
-- answer the tablet gets, and who may call it.

create or replace function private.kiosk_member(p_settings public.clock_settings, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now public.clock_settings;
  v_member uuid;
  v_failed int;
begin
  -- Held until this attempt commits. p_settings may be older than another attempt's count.
  select * into v_now from public.clock_settings
  where location_id = p_settings.location_id
  for no key update;
  if not found then
    return jsonb_build_object('error', 'no_kiosk');
  end if;
  if v_now.kiosk_locked_until is not null and v_now.kiosk_locked_until > now() then
    return jsonb_build_object('error', 'locked',
      'retry_in', ceil(extract(epoch from v_now.kiosk_locked_until - now()))::int);
  end if;
  if coalesce(p_pin, '') ~ '^\d{4}$' then
    select c.membership_id into v_member from public.clock_pins c
    where c.organisation_id = v_now.organisation_id
      and c.pin_lookup = private.clock_pin_lookup(v_now.organisation_id, p_pin);
  end if;
  if v_member is null then
    update public.clock_settings
      set kiosk_failed = case when kiosk_failed + 1 >= 5 then 0 else kiosk_failed + 1 end,
          kiosk_locked_until = case when kiosk_failed + 1 >= 5 then now() + interval '2 minutes' else kiosk_locked_until end
      where location_id = v_now.location_id
      returning kiosk_failed into v_failed;
    if v_failed = 0 then
      return jsonb_build_object('error', 'locked', 'retry_in', 120);
    end if;
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  if v_now.kiosk_failed <> 0 then
    update public.clock_settings set kiosk_failed = 0 where location_id = v_now.location_id;
  end if;
  if not exists (select 1 from public.memberships m where m.id = v_member and m.status = 'active')
     or not private.member_at_location(v_member, v_now.location_id)
     or not exists (select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id
                    where m.id = v_member and rp.permission_key = 'time.clock') then
    return jsonb_build_object('error', 'not_here');
  end if;
  return jsonb_build_object('membership_id', v_member);
end;
$$;
revoke all on function private.kiosk_member(public.clock_settings, text) from public, anon, authenticated;
