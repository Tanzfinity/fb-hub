-- Taventra Hub · Clock-in tablet: system-issued PINs, PIN-first tablet and clock photos
-- Spec: docs/superpowers/specs/2026-12-09-kiosk-pin-photos-design.md (approved 09/12/2026).
--
--  * Every active person gets a 4-digit PIN from the system, unique in their business and never an
--    easy one (same digit four times, or a run up or down). Stored twice: a keyed lookup hash
--    (unique per business) and a Vault-keyed encrypted copy so the person and their time managers
--    can read it. Self-chosen PINs (set_clock_pin) are withdrawn; existing PINs are replaced.
--  * The tablet shows no names: kiosk_identify(token, pin) answers with the person's first name and
--    state; kiosk_clock(token, pin, action, …) records the event. Five wrong PINs pause that tablet
--    for two minutes.
--  * Each tablet event gets a clock_photos record: either a one-time ticket (2 minutes, single use)
--    that the clock-photo Edge Function exchanges for an upload to the private bucket
--    clock-photos, or a "no photo" reason. Photos are deleted after 60 days.

-- The PIN key (random, generated here; it never appears in the repository) -----------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'clock_pin_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'clock_pin_key',
      'Taventra Hub: keys and encrypts clock-in PINs (public.clock_pins)');
  end if;
end $$;

create or replace function private.clock_pin_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = 'clock_pin_key';
$$;
revoke all on function private.clock_pin_key() from public, anon, authenticated;

create or replace function private.clock_pin_lookup(p_org uuid, p_pin text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(extensions.hmac(p_org::text || ':' || p_pin, private.clock_pin_key(), 'sha256'), 'hex');
$$;
revoke all on function private.clock_pin_lookup(uuid, text) from public, anon, authenticated;

-- Easy PINs are never issued: 1111, 0123 … 6789, 9876 … 3210.
create or replace function private.clock_pin_is_weak(p_pin text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_pin ~ '^(\d)\1{3}$'
      or position(p_pin in '0123456789') > 0
      or position(p_pin in '9876543210') > 0;
$$;
revoke all on function private.clock_pin_is_weak(text) from public, anon, authenticated;

-- PIN storage: replace the self-chosen bcrypt PINs ------------------------------------------
delete from public.clock_pins;
alter table public.clock_pins
  drop column pin_hash,
  drop column failed_attempts,
  drop column locked_until,
  add column pin_lookup text not null,
  add column pin_enc bytea not null,
  add column issued_at timestamptz not null default now();
create unique index clock_pins_lookup_idx on public.clock_pins (organisation_id, pin_lookup);
comment on table public.clock_pins is
  'System-issued clock-in PINs: keyed lookup hash (unique per business) + Vault-keyed encrypted copy. No client access; functions only.';

-- Issues (or re-issues) a person's PIN and returns it.
create or replace function private.clock_pin_issue(p_membership uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_old text;
  v_pin text;
  v_lookup text;
  v_bytes bytea;
begin
  select organisation_id into v_org from public.memberships where id = p_membership;
  if v_org is null then
    raise exception 'Person not found.' using errcode = 'P0001';
  end if;
  select pin_lookup into v_old from public.clock_pins where membership_id = p_membership;
  for i in 1..300 loop
    v_bytes := extensions.gen_random_bytes(3);
    v_pin := lpad(((get_byte(v_bytes, 0) * 65536 + get_byte(v_bytes, 1) * 256 + get_byte(v_bytes, 2)) % 10000)::text, 4, '0');
    continue when private.clock_pin_is_weak(v_pin);
    v_lookup := private.clock_pin_lookup(v_org, v_pin);
    continue when v_lookup = v_old;
    begin
      insert into public.clock_pins (membership_id, organisation_id, pin_lookup, pin_enc, issued_at, updated_at)
      values (p_membership, v_org, v_lookup, extensions.pgp_sym_encrypt(v_pin, private.clock_pin_key()), now(), now())
      on conflict (membership_id) do update
        set pin_lookup = excluded.pin_lookup, pin_enc = excluded.pin_enc, issued_at = now(), updated_at = now();
      return v_pin;
    exception when unique_violation then
      null; -- someone in this business already has it: draw again
    end;
  end loop;
  raise exception 'Could not issue a clock-in PIN. Try again.' using errcode = 'P0001';
end;
$$;
revoke all on function private.clock_pin_issue(uuid) from public, anon, authenticated;

create or replace function private.clock_pin_read(p_membership uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select extensions.pgp_sym_decrypt(pin_enc, private.clock_pin_key()) from public.clock_pins where membership_id = p_membership;
$$;
revoke all on function private.clock_pin_read(uuid) from public, anon, authenticated;

-- A PIN is issued as soon as someone becomes an active member (onboarding).
create or replace function private.membership_issue_clock_pin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active' and not exists (select 1 from public.clock_pins where membership_id = new.id) then
    perform private.clock_pin_issue(new.id);
  end if;
  return null;
end;
$$;
revoke all on function private.membership_issue_clock_pin() from public, anon, authenticated;
create trigger memberships_issue_clock_pin
  after insert or update of status on public.memberships
  for each row when (new.status = 'active') execute function private.membership_issue_clock_pin();

-- Everyone already active gets one now.
do $$
declare
  v_id uuid;
begin
  for v_id in select id from public.memberships where status = 'active' order by created_at, id loop
    perform private.clock_pin_issue(v_id);
  end loop;
end $$;

-- Reading and re-issuing PINs ---------------------------------------------------------------
drop function public.set_clock_pin(uuid, text);

create or replace function public.my_clock_pin(p_org uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
begin
  if v_me is null then
    return null;
  end if;
  if not exists (select 1 from public.clock_pins where membership_id = v_me) then
    return private.clock_pin_issue(v_me);
  end if;
  return private.clock_pin_read(v_me);
end;
$$;

create or replace function private.clock_pin_audit(p_membership uuid, p_what text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  select m.organisation_id, (select auth.uid()), 'event', 'clock_pin', m.id, jsonb_build_object('event', p_what)
  from public.memberships m where m.id = p_membership;
$$;
revoke all on function private.clock_pin_audit(uuid, text) from public, anon, authenticated;

-- A time manager for the person sees their PIN (for someone who forgot it). Always audited.
create or replace function public.reveal_clock_pin(p_membership uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin text;
begin
  if not private.can_manage_member(p_membership, 'time.manage') then
    raise exception 'You cannot see this person''s clock-in PIN.' using errcode = '42501';
  end if;
  v_pin := coalesce(private.clock_pin_read(p_membership), private.clock_pin_issue(p_membership));
  perform private.clock_pin_audit(p_membership, 'shown');
  return v_pin;
end;
$$;

create or replace function public.issue_clock_pin(p_membership uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin text;
begin
  if not private.can_manage_member(p_membership, 'time.manage') then
    raise exception 'You cannot change this person''s clock-in PIN.' using errcode = '42501';
  end if;
  v_pin := private.clock_pin_issue(p_membership);
  perform private.clock_pin_audit(p_membership, 'reissued');
  return v_pin;
end;
$$;

revoke all on function public.my_clock_pin(uuid) from public, anon;
revoke all on function public.reveal_clock_pin(uuid) from public, anon;
revoke all on function public.issue_clock_pin(uuid) from public, anon;
grant execute on function public.my_clock_pin(uuid) to authenticated;
grant execute on function public.reveal_clock_pin(uuid) to authenticated;
grant execute on function public.issue_clock_pin(uuid) to authenticated;

-- Tablet: no names before a PIN; the pause after wrong PINs is per tablet -----------------
alter table public.clock_settings
  add column kiosk_failed int not null default 0,
  add column kiosk_locked_until timestamptz;
-- The wrong-PIN count changes often: audit only real set-up changes.
drop trigger clock_settings_audit on public.clock_settings;
create trigger clock_settings_audit
  after insert or update of method, latitude, longitude, radius_m, qr_token, kiosk_token_hash
  on public.clock_settings
  for each row execute function private.audit_row_change('organisation_id');

create or replace function public.kiosk_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.clock_settings := private.kiosk_settings(p_token);
begin
  if v_settings.location_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'organisation', (select name from public.organisations where id = v_settings.organisation_id),
    'location', (select name from public.locations where id = v_settings.location_id));
end;
$$;

-- Finds who a PIN belongs to on this tablet, counting wrong PINs. Returns {membership_id} or {error}.
-- Errors are returned, not raised, so the wrong-PIN count is kept.
create or replace function private.kiosk_member(p_settings public.clock_settings, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid;
  v_failed int;
begin
  if p_settings.kiosk_locked_until is not null and p_settings.kiosk_locked_until > now() then
    return jsonb_build_object('error', 'locked',
      'retry_in', ceil(extract(epoch from p_settings.kiosk_locked_until - now()))::int);
  end if;
  if coalesce(p_pin, '') ~ '^\d{4}$' then
    select c.membership_id into v_member from public.clock_pins c
    where c.organisation_id = p_settings.organisation_id
      and c.pin_lookup = private.clock_pin_lookup(p_settings.organisation_id, p_pin);
  end if;
  if v_member is null then
    update public.clock_settings
      set kiosk_failed = case when kiosk_failed + 1 >= 5 then 0 else kiosk_failed + 1 end,
          kiosk_locked_until = case when kiosk_failed + 1 >= 5 then now() + interval '2 minutes' else kiosk_locked_until end
      where location_id = p_settings.location_id
      returning kiosk_failed into v_failed;
    if v_failed = 0 then
      return jsonb_build_object('error', 'locked', 'retry_in', 120);
    end if;
    return jsonb_build_object('error', 'wrong_pin');
  end if;
  if p_settings.kiosk_failed <> 0 then
    update public.clock_settings set kiosk_failed = 0 where location_id = p_settings.location_id;
  end if;
  if not exists (select 1 from public.memberships m where m.id = v_member and m.status = 'active')
     or not private.member_at_location(v_member, p_settings.location_id)
     or not exists (select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id
                    where m.id = v_member and rp.permission_key = 'time.clock') then
    return jsonb_build_object('error', 'not_here');
  end if;
  return jsonb_build_object('membership_id', v_member);
end;
$$;
revoke all on function private.kiosk_member(public.clock_settings, text) from public, anon, authenticated;

-- What the tablet shows once a PIN is entered: first name and initial, and where they are.
create or replace function private.kiosk_person(p_membership uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', split_part(coalesce(p.preferred_name, p.full_name, 'Team member'), ' ', 1)
            || coalesce(' ' || nullif(left(split_part(coalesce(p.full_name, ''), ' ', 2), 1), '') || '.', ''),
    'state', s ->> 'state',
    'since', s ->> 'clock_in_at',
    'break_since', (select b.started_at from public.time_breaks b
                    where b.entry_id = (s ->> 'entry_id')::uuid and b.ended_at is null))
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  cross join lateral private.clock_state(m.id) s
  where m.id = p_membership;
$$;
revoke all on function private.kiosk_person(uuid) from public, anon, authenticated;

create or replace function public.kiosk_identify(p_token text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.clock_settings := private.kiosk_settings(p_token);
  v_found jsonb;
begin
  if v_settings.location_id is null then
    return jsonb_build_object('error', 'no_kiosk');
  end if;
  v_found := private.kiosk_member(v_settings, p_pin);
  if v_found ? 'error' then
    return v_found;
  end if;
  return private.kiosk_person((v_found ->> 'membership_id')::uuid);
end;
$$;

-- Photo records -----------------------------------------------------------------------------
create table public.clock_photos (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  membership_id uuid not null,
  entry_id uuid references public.time_entries (id) on delete cascade,
  kind text not null check (kind in ('in', 'break_start', 'break_end', 'out')),
  taken_at timestamptz not null default now(),
  path text,
  no_photo_reason text check (no_photo_reason in ('camera_unavailable', 'camera_denied', 'capture_failed')),
  ticket_hash text,
  ticket_expires_at timestamptz,
  ticket_used_at timestamptz,
  purged_at timestamptz,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  check (no_photo_reason is null or ticket_hash is null)
);
comment on table public.clock_photos is
  'One row per tablet clock event: a photo (path in bucket clock-photos) or a no-photo reason. Written only by functions; photos deleted after 60 days.';
create index clock_photos_entry_idx on public.clock_photos (entry_id);
create index clock_photos_member_idx on public.clock_photos (membership_id, organisation_id, taken_at desc);
create index clock_photos_org_idx on public.clock_photos (organisation_id);
create index clock_photos_location_idx on public.clock_photos (location_id, organisation_id);
create unique index clock_photos_ticket_idx on public.clock_photos (ticket_hash) where ticket_hash is not null;
create unique index clock_photos_path_idx on public.clock_photos (path) where path is not null;
create index clock_photos_expiry_idx on public.clock_photos (taken_at) where path is not null and purged_at is null;

alter table public.clock_photos enable row level security;
revoke all on public.clock_photos from anon, authenticated;
grant select (id, organisation_id, location_id, membership_id, entry_id, kind, taken_at, path, no_photo_reason, purged_at)
  on public.clock_photos to authenticated;
create policy "People see their own clock photos; time managers see their team's"
  on public.clock_photos for select to authenticated
  using (
    membership_id in (select a.membership_id from private.rls_my_memberships() a)
    or membership_id in (select private.rls_manageable_members('time.manage'))
  );

-- Recording a tablet event --------------------------------------------------------------------
drop function public.kiosk_clock(text, uuid, text, text, double precision, double precision, double precision);

create or replace function public.kiosk_clock(
  p_token text, p_pin text, p_action text,
  p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_no_photo_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.clock_settings := private.kiosk_settings(p_token);
  v_found jsonb;
  v_member uuid;
  v_before uuid;
  v_result jsonb;
  v_entry uuid;
  v_ticket text;
begin
  if v_settings.location_id is null then
    return jsonb_build_object('error', 'no_kiosk');
  end if;
  if p_action is null or p_action not in ('in', 'break_start', 'break_end', 'out')
     or (p_no_photo_reason is not null and p_no_photo_reason not in ('camera_unavailable', 'camera_denied', 'capture_failed')) then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_found := private.kiosk_member(v_settings, p_pin);
  if v_found ? 'error' then
    return v_found;
  end if;
  v_member := (v_found ->> 'membership_id')::uuid;
  v_before := (private.clock_state(v_member) ->> 'entry_id')::uuid;
  v_result := private.clock_do(v_settings.organisation_id, v_settings.location_id, v_member, p_action, 'kiosk',
                               p_lat, p_lng, p_accuracy);
  v_entry := coalesce((v_result ->> 'entry_id')::uuid, v_before);
  if p_no_photo_reason is null then
    v_ticket := encode(extensions.gen_random_bytes(24), 'hex');
  end if;
  insert into public.clock_photos (organisation_id, location_id, membership_id, entry_id, kind, no_photo_reason,
                                   ticket_hash, ticket_expires_at)
  values (v_settings.organisation_id, v_settings.location_id, v_member, v_entry, p_action, p_no_photo_reason,
          encode(extensions.digest(v_ticket, 'sha256'), 'hex'),
          case when v_ticket is not null then now() + interval '2 minutes' end);
  return private.kiosk_person(v_member)
    || jsonb_build_object('outside', coalesce((v_result ->> 'outside')::boolean, false))
    || case when v_ticket is not null then jsonb_build_object('photo_ticket', v_ticket) else '{}'::jsonb end;
end;
$$;

revoke all on function public.kiosk_info(text) from public;
revoke all on function public.kiosk_identify(text, text) from public;
revoke all on function public.kiosk_clock(text, text, text, double precision, double precision, double precision, text) from public;
-- The tablet is not signed in: it holds the secret link, and every call checks it.
grant execute on function public.kiosk_info(text) to anon, authenticated;
grant execute on function public.kiosk_identify(text, text) to anon, authenticated;
grant execute on function public.kiosk_clock(text, text, text, double precision, double precision, double precision, text)
  to anon, authenticated;

-- The clock-photo Edge Function (service role only) ------------------------------------------
-- Exchanges a ticket (single use, 2 minutes) for the photo's storage path.
create or replace function public.clock_photo_claim(p_ticket text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.clock_photos;
begin
  update public.clock_photos
    set ticket_used_at = now()
    where ticket_hash = encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex')
      and ticket_used_at is null and ticket_expires_at > now()
    returning * into v_row;
  if v_row.id is null then
    return null;
  end if;
  return jsonb_build_object('id', v_row.id,
    'path', v_row.organisation_id || '/' || v_row.membership_id || '/' || v_row.id || '.jpg');
end;
$$;

-- Marks the photo as stored once the upload has worked.
create or replace function public.clock_photo_stored(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.clock_photos
    set path = organisation_id || '/' || membership_id || '/' || id || '.jpg'
    where id = p_id and ticket_used_at is not null and path is null and purged_at is null;
$$;

create or replace function public.clock_photos_expired(p_limit int)
returns table (id uuid, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.path from public.clock_photos p
  where p.path is not null and p.purged_at is null and p.taken_at < now() - interval '60 days'
  order by p.taken_at, p.id
  limit least(greatest(coalesce(p_limit, 100), 1), 1000);
$$;

create or replace function public.clock_photos_mark_purged(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.clock_photos set path = null, purged_at = now()
  where id = any (p_ids) and taken_at < now() - interval '60 days';
$$;

revoke all on function public.clock_photo_claim(text) from public, anon, authenticated;
revoke all on function public.clock_photo_stored(uuid) from public, anon, authenticated;
revoke all on function public.clock_photos_expired(int) from public, anon, authenticated;
revoke all on function public.clock_photos_mark_purged(uuid[]) from public, anon, authenticated;
grant execute on function public.clock_photo_claim(text) to service_role;
grant execute on function public.clock_photo_stored(uuid) to service_role;
grant execute on function public.clock_photos_expired(int) to service_role;
grant execute on function public.clock_photos_mark_purged(uuid[]) to service_role;

-- Private bucket: only the Edge Function (service role) writes and deletes ------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clock-photos', 'clock-photos', false, 307200, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 307200, allowed_mime_types = array['image/jpeg'];

create policy "People and their time managers view clock photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'clock-photos'
    and name in (select p.path from public.clock_photos p where p.path is not null)
  );
