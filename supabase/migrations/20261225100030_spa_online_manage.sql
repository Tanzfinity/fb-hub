-- Taventra Hub · Spa online booking 4/6: the guest's private link, to see and cancel their booking.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-booking.md. Tests: supabase/tests/spa_online_test.sql (O15–O18).
--  * The link holds 32 random bytes; the database keeps only their SHA-256, so a link cannot be found again or guessed.
--  * It stops working once the last appointment has ended.
--  * spa_set_booking_status: accepting a request the guest has just cancelled is refused.

alter table public.spa_bookings add column guest_cancelled_at timestamptz;
grant select (guest_cancelled_at) on public.spa_bookings to authenticated;

create function private.spa_booking_by_token(p_token text)
returns table (booking_id uuid, first_start timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, min(a.starts_at)
  from public.spa_bookings b join public.spa_appointments a on a.booking_id = b.id
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and b.cancel_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  group by b.id
  having max(a.ends_at) > now();
$$;
revoke all on function private.spa_booking_by_token(text) from public, anon, authenticated;

-- No name, email or phone: a link that is passed on shows what was booked, not by whom.
create function public.spa_public_view(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('spa', l.name, 'phone', s.online_contact_phone, 'policy', s.online_policy_text,
    'accent', s.online_accent, 'theme', s.online_theme, 'demo', o.is_demo, 'ref', b.ref, 'status', b.status,
    'party', b.party_size, 'total_pence', b.total_pence,
    'items', (select jsonb_agg(jsonb_build_object('name', x.name, 'starts_at', x.starts_at, 'minutes', x.minutes) order by x.starts_at, x.name)
              from (select distinct coalesce(t.name, 'Treatment') as name, a.starts_at,
                           (extract(epoch from a.ends_at - a.starts_at) / 60)::integer as minutes
                    from public.spa_appointments a left join public.spa_treatments t on t.id = a.treatment_id
                    where a.booking_id = b.id and (b.status = 'cancelled' or a.status <> 'cancelled')) x),
    'cancel_by', d.cancel_by,
    'can_cancel', b.status in ('requested', 'confirmed') and now() < d.cancel_by
      and not exists (select 1 from public.spa_appointments a where a.booking_id = b.id and a.status not in ('booked', 'cancelled')),
    'cancelled_by', case when b.status = 'cancelled' then case when b.guest_cancelled_at is null then 'spa' else 'guest' end end)
  from private.spa_booking_by_token(p_token) f
  join public.spa_bookings b on b.id = f.booking_id
  join public.locations l on l.id = b.location_id
  join public.organisations o on o.id = b.organisation_id
  left join public.spa_settings s on s.location_id = b.location_id
  cross join lateral (select f.first_start - make_interval(hours => coalesce(s.online_cancel_hours, 24)) as cancel_by) d;
$$;
revoke all on function public.spa_public_view(text) from public;
grant execute on function public.spa_public_view(text) to anon, authenticated;

create function public.spa_public_cancel(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_booking uuid;
  v_location uuid;
  r record;
begin
  select f.booking_id, b.location_id into v_booking, v_location
  from private.spa_booking_by_token(p_token) f join public.spa_bookings b on b.id = f.booking_id;
  if v_booking is null then
    raise exception 'That booking was not found.' using errcode = 'SP404';
  end if;
  begin
    perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || v_location::text, 0));
  exception when lock_not_available then
    raise exception 'The spa is busy just now.' using errcode = 'SP429';
  end;
  perform 1 from public.spa_bookings b where b.id = v_booking for update;
  -- read after the locks: staff may have checked the guest in or moved the booking
  if not coalesce((public.spa_public_view(p_token) ->> 'can_cancel')::boolean, false) then
    raise exception 'It is too late to cancel online.' using errcode = 'SP409';
  end if;
  update public.spa_bookings set guest_cancelled_at = now(), updated_at = now() where id = v_booking;
  for r in select a.id from public.spa_appointments a where a.booking_id = v_booking and a.status = 'booked'
           order by a.starts_at, a.id loop
    perform private.spa_apply_status(r.id, 'cancelled', null);
  end loop;
end;
$$;
revoke all on function public.spa_public_cancel(text) from public;
grant execute on function public.spa_public_cancel(text) to anon, authenticated;

-- As 20261223230000, with the check above.
CREATE OR REPLACE FUNCTION public.spa_set_booking_status(p_org uuid, p_booking uuid, p_status text, p_seen_arrived integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b public.spa_bookings;
  r record;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book'), false) then
    raise exception 'You cannot change this booking.' using errcode = '42501';
  end if;
  if coalesce(p_status, '') not in ('confirmed', 'checked_in', 'completed', 'cancelled', 'no_show') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  if p_status = 'confirmed' then
    -- the guest may cancel from their link at the same moment, so the status is checked again as it is written
    update public.spa_bookings set status = 'confirmed', updated_at = now()
    where id = p_booking and status = 'requested';
    if not found then
      raise exception 'That change is not allowed.' using errcode = '22023';
    end if;
    return;
  end if;
  if b.source = 'import' and p_status not in ('checked_in', 'completed', 'no_show') then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  if p_status = 'cancelled' and p_seen_arrived is not null then
    perform 1 from public.spa_appointments a where a.booking_id = p_booking order by a.starts_at, a.id for update;
    if (select count(*) from public.spa_appointments a where a.booking_id = p_booking and a.status = 'checked_in')
       > p_seen_arrived then
      raise exception 'This guest has been checked in since you opened the page. Nothing was changed.'
        using errcode = 'SP409';
    end if;
  end if;
  for r in select a.id from public.spa_appointments a
           where a.booking_id = p_booking and a.status in ('booked', 'checked_in') and a.status <> p_status
           order by a.starts_at, a.id loop
    perform private.spa_apply_status(r.id, p_status, (select auth.uid()));
  end loop;
end;
$function$;
