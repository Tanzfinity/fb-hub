-- A correct PIN no longer hides wrong ones on the clock-in tablet (security check 25/12/2026, F2).
-- Each correct PIN set the count back to zero, so somebody who knew one PIN could try others without
-- end by entering their own in between. Now:
--   five wrong PINs in a row pause the tablet, as before (a correct one still ends the row);
--   ten wrong PINs in 15 minutes pause it too, whatever was entered in between;
--   pauses last 2 minutes, then 5, then 15 at most when they follow one another within an hour.
-- A busy shift change is not locked out for a few slips, and attempts during a pause do not extend it.
-- Previous version of kiosk_member: 20261223260000_kiosk_pin_attempts_one_at_a_time.
-- Gives up after three seconds instead of making everybody wait behind a long query; run it again then.
set local lock_timeout = '3s';
alter table public.clock_settings
  add column kiosk_recent_failed integer not null default 0,
  add column kiosk_recent_since timestamptz,
  add column kiosk_pauses integer not null default 0;
comment on column public.clock_settings.kiosk_recent_failed is 'Wrong PINs since kiosk_recent_since, correct ones in between or not.';
comment on column public.clock_settings.kiosk_pauses is 'Pauses that followed one another within an hour; sets how long the next one lasts.';

create or replace function private.kiosk_member(p_settings clock_settings, p_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now public.clock_settings;
  v_member uuid;
  v_failed int;
  v_recent int;
  v_since timestamptz;
  v_pauses int;
  v_pause interval;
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
    -- Wrong PINs older than 15 minutes are forgotten.
    v_since := case when v_now.kiosk_recent_since > now() - interval '15 minutes' then v_now.kiosk_recent_since end;
    v_recent := case when v_since is null then 0 else v_now.kiosk_recent_failed end + 1;
    v_failed := v_now.kiosk_failed + 1;
    if v_failed >= 5 or v_recent >= 10 then
      v_pauses := case when v_now.kiosk_locked_until > now() - interval '1 hour' then v_now.kiosk_pauses else 0 end + 1;
      v_pause := case v_pauses when 1 then interval '2 minutes' when 2 then interval '5 minutes'
                               else interval '15 minutes' end;
      update public.clock_settings
        set kiosk_failed = 0, kiosk_recent_failed = 0, kiosk_recent_since = null,
            kiosk_pauses = least(v_pauses, 3), kiosk_locked_until = now() + v_pause
        where location_id = v_now.location_id;
      return jsonb_build_object('error', 'locked', 'retry_in', extract(epoch from v_pause)::int);
    end if;
    update public.clock_settings
      set kiosk_failed = v_failed, kiosk_recent_failed = v_recent, kiosk_recent_since = coalesce(v_since, now())
      where location_id = v_now.location_id;
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  -- Ends the row of wrong PINs, never the count of the last 15 minutes.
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
$function$;
