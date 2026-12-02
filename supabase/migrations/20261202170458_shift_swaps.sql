-- F&B Hub · Stage H1b · Shift swaps and cover requests
--
-- A person offers one of their published, future shifts to a named colleague or
-- to anyone at the property. A colleague takes it (optionally giving one of their
-- own shifts back, which makes it a swap). A rota manager then approves it,
-- unless the organisation has switched approval off.

create table public.shift_swaps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  shift_id uuid not null,
  from_membership_id uuid not null default gen_random_uuid(), -- replaced by the offerer's membership
  to_membership_id uuid, -- null = anyone at the property
  taker_membership_id uuid,
  return_shift_id uuid, -- set when the taker gives a shift back (a swap)
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'offered'
    check (status in ('offered', 'accepted', 'approved', 'declined', 'cancelled')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (shift_id, organisation_id) references public.shifts (id, organisation_id) on delete cascade,
  foreign key (return_shift_id, organisation_id) references public.shifts (id, organisation_id) on delete cascade,
  foreign key (from_membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (to_membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade,
  foreign key (taker_membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create unique index shift_swaps_one_open_idx on public.shift_swaps (shift_id) where status in ('offered', 'accepted');
create index shift_swaps_org_status_idx on public.shift_swaps (organisation_id, status);
create index shift_swaps_shift_idx on public.shift_swaps (shift_id);
create index shift_swaps_return_shift_idx on public.shift_swaps (return_shift_id);
create index shift_swaps_from_idx on public.shift_swaps (from_membership_id);
create index shift_swaps_to_idx on public.shift_swaps (to_membership_id);
create index shift_swaps_taker_idx on public.shift_swaps (taker_membership_id);

-- Shift notifications can be quietened while a swap moves shifts (the swap sends its own).
create or replace function private.shift_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_when text;
begin
  if coalesce(current_setting('fbhub.rota_quiet', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' and new.status = 'published' and (
       new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
       or new.membership_id is distinct from old.membership_id or new.location_id is distinct from old.location_id) then
    v_when := to_char(new.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI') || '–'
              || to_char(new.ends_at at time zone 'Europe/London', 'HH24:MI');
    -- (Filling an open shift is announced by the claim decision instead.)
    if new.membership_id is not null and old.membership_id is not null then
      select user_id into v_user from public.memberships where id = new.membership_id;
      perform private.notify(new.organisation_id, v_user, 'shift.changed', 'Your shift has changed: ' || v_when, '', '/rota/me');
    end if;
    if old.membership_id is not null and old.membership_id is distinct from new.membership_id then
      select user_id into v_user from public.memberships where id = old.membership_id;
      perform private.notify(new.organisation_id, v_user, 'shift.removed',
        'A shift has been taken off your rota: ' || to_char(old.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI'),
        '', '/rota/me');
    end if;
  elsif tg_op = 'DELETE' and old.status = 'published' and old.membership_id is not null then
    select user_id into v_user from public.memberships where id = old.membership_id;
    perform private.notify(old.organisation_id, v_user, 'shift.removed',
      'A shift has been taken off your rota: ' || to_char(old.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI'),
      '', '/rota/me');
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function private.shift_swap_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(new.organisation_id);
  v_shift record;
  v_return record;
  v_need_approval boolean;
begin
  select * into v_shift from public.shifts where id = new.shift_id;

  if tg_op = 'INSERT' then
    new.from_membership_id := v_me;
    new.taker_membership_id := null;
    new.return_shift_id := null;
    new.status := 'offered';
    new.decided_by := null;
    new.decided_at := null;
    if v_me is null or v_shift.membership_id is distinct from v_me
       or v_shift.status <> 'published' or v_shift.starts_at <= now() then
      raise exception 'You can only offer your own published shifts that have not started.' using errcode = 'P0001';
    end if;
    if new.to_membership_id is not null and (new.to_membership_id = v_me
       or not private.member_at_location(new.to_membership_id, v_shift.location_id)) then
      raise exception 'That person does not work at this property.' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  -- Only status and the returned shift may change; everything else stays as offered.
  new.shift_id := old.shift_id;
  new.from_membership_id := old.from_membership_id;
  new.to_membership_id := old.to_membership_id;
  new.note := old.note;

  if new.status = 'cancelled' then
    if v_me is distinct from old.from_membership_id or old.status not in ('offered', 'accepted') then
      raise exception 'Only the person who offered the shift can withdraw it.' using errcode = 'P0001';
    end if;
    new.return_shift_id := old.return_shift_id;
    return new;
  end if;

  if new.status = 'accepted' then
    if old.status <> 'offered' or v_me is null or v_me = old.from_membership_id
       or (old.to_membership_id is not null and old.to_membership_id <> v_me)
       or not private.member_at_location(v_me, v_shift.location_id) then
      raise exception 'You cannot take this shift.' using errcode = 'P0001';
    end if;
    if v_shift.membership_id is distinct from old.from_membership_id or v_shift.starts_at <= now() then
      raise exception 'This shift is no longer available.' using errcode = 'P0001';
    end if;
    if new.return_shift_id is not null then
      select * into v_return from public.shifts where id = new.return_shift_id;
      if v_return.id is null or v_return.membership_id is distinct from v_me or v_return.status <> 'published'
         or v_return.starts_at <= now() or v_return.organisation_id <> new.organisation_id then
        raise exception 'You can only give back one of your own published shifts that has not started.' using errcode = 'P0001';
      end if;
    end if;
    new.taker_membership_id := v_me;
    select coalesce((select s.swaps_need_approval from public.rota_settings s
                     where s.organisation_id = new.organisation_id), true)
      into v_need_approval;
    if not v_need_approval then
      new.status := 'approved';
      new.decided_at := now();
    end if;
    return new;
  end if;

  if new.status in ('approved', 'declined') then
    new.return_shift_id := old.return_shift_id;
    new.taker_membership_id := old.taker_membership_id;
    if old.status <> 'accepted'
       or v_me in (old.from_membership_id, old.taker_membership_id)
       or not private.has_permission(new.organisation_id, 'rota.manage')
       or not private.can_manage_member(old.from_membership_id, 'rota.manage')
       or not private.can_manage_member(old.taker_membership_id, 'rota.manage') then
      raise exception 'You cannot decide this request.' using errcode = 'P0001';
    end if;
    new.decided_by := (select auth.uid());
    new.decided_at := now();
    return new;
  end if;

  raise exception 'That change is not allowed.' using errcode = 'P0001';
end;
$$;

create or replace function private.shift_swap_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift record;
  v_return record;
  v_user uuid;
  v_when text;
  v_name text;
begin
  select * into v_shift from public.shifts where id = new.shift_id;
  v_when := to_char(v_shift.starts_at at time zone 'Europe/London', 'Dy DD/MM HH24:MI') || '–'
            || to_char(v_shift.ends_at at time zone 'Europe/London', 'HH24:MI');
  select coalesce(p.preferred_name, p.full_name, p.email) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id
  where m.id = case when new.status = 'offered' then new.from_membership_id else new.taker_membership_id end;

  if tg_op = 'INSERT' then
    if new.to_membership_id is not null then
      select user_id into v_user from public.memberships where id = new.to_membership_id;
      perform private.notify(new.organisation_id, v_user, 'shift.swap_offered',
        format('%s offered you a shift: %s', coalesce(v_name, 'A colleague'), v_when), coalesce(new.note, ''), '/rota/me');
    else
      for v_user in
        select distinct m.user_id from public.memberships m
        join public.employee_assignments ea on ea.membership_id = m.id and ea.location_id = v_shift.location_id
        where m.organisation_id = new.organisation_id and m.status = 'active' and m.id <> new.from_membership_id
          and private.person_can_access_department(new.organisation_id, m.user_id, v_shift.location_id, v_shift.department_id)
      loop
        perform private.notify(new.organisation_id, v_user, 'shift.swap_offered',
          format('Can you cover %s? %s', v_when, coalesce(v_name, 'A colleague') || ' needs cover.'),
          coalesce(new.note, ''), '/rota/me');
      end loop;
    end if;
    return new;
  end if;

  if new.status = 'accepted' then
    select user_id into v_user from public.memberships where id = new.from_membership_id;
    perform private.notify(new.organisation_id, v_user, 'shift.swap_accepted',
      format('%s will take your shift %s once a manager approves', coalesce(v_name, 'A colleague'), v_when), '', '/rota/me');
    for v_user in select * from private.members_with_permission_in(new.organisation_id, 'rota.manage',
                                                                  v_shift.location_id, v_shift.department_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_requested',
        'A shift swap is waiting for approval: ' || v_when, '', '/approvals');
    end loop;
  elsif new.status = 'approved' then
    -- Re-check that both people still hold the shifts, then move them quietly.
    if v_shift.membership_id is distinct from new.from_membership_id then
      raise exception 'This shift has changed since it was offered.' using errcode = 'P0001';
    end if;
    if new.return_shift_id is not null then
      select * into v_return from public.shifts where id = new.return_shift_id;
      if v_return.membership_id is distinct from new.taker_membership_id then
        raise exception 'The shift given back has changed since the swap was agreed.' using errcode = 'P0001';
      end if;
      perform set_config('fbhub.rota_quiet', 'on', true);
      update public.shifts set membership_id = null where id = new.return_shift_id;
      update public.shifts set membership_id = new.taker_membership_id where id = new.shift_id;
      update public.shifts set membership_id = new.from_membership_id where id = new.return_shift_id;
      perform set_config('fbhub.rota_quiet', 'off', true);
    else
      perform set_config('fbhub.rota_quiet', 'on', true);
      update public.shifts set membership_id = new.taker_membership_id where id = new.shift_id;
      perform set_config('fbhub.rota_quiet', 'off', true);
    end if;
    update public.shift_claims set status = 'declined', decided_by = (select auth.uid()), decided_at = now()
      where shift_id in (new.shift_id, new.return_shift_id) and status = 'pending';
    for v_user in select user_id from public.memberships where id in (new.from_membership_id, new.taker_membership_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
        'Shift swap approved: ' || v_when, '', '/rota/me');
    end loop;
  elsif new.status = 'declined' then
    for v_user in select user_id from public.memberships where id in (new.from_membership_id, new.taker_membership_id) loop
      perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
        'Shift swap not approved: ' || v_when, '', '/rota/me');
    end loop;
  elsif new.status = 'cancelled' and old.status = 'accepted' then
    select user_id into v_user from public.memberships where id = old.taker_membership_id;
    perform private.notify(new.organisation_id, v_user, 'shift.swap_decided',
      'A shift offer was withdrawn: ' || v_when, '', '/rota/me');
  end if;
  return new;
end;
$$;

revoke all on function private.shift_swap_before_write() from public;
revoke all on function private.shift_swap_after_write() from public;

create trigger shift_swaps_before_write before insert or update on public.shift_swaps
  for each row execute function private.shift_swap_before_write();
create trigger shift_swaps_after_write after insert or update on public.shift_swaps
  for each row execute function private.shift_swap_after_write();
create trigger shift_swaps_audit after insert or update on public.shift_swaps
  for each row execute function private.audit_row_change('organisation_id');

alter table public.shift_swaps enable row level security;
revoke all on public.shift_swaps from anon, authenticated;
grant select on public.shift_swaps to authenticated;
grant insert (organisation_id, shift_id, to_membership_id, note) on public.shift_swaps to authenticated;
grant update (status, return_shift_id) on public.shift_swaps to authenticated;

create policy "People see swaps they are part of or can take; rota managers see their team's"
  on public.shift_swaps for select to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (
      (select private.my_membership(organisation_id)) in (from_membership_id, to_membership_id, taker_membership_id)
      or (status = 'offered' and to_membership_id is null
          and exists (select 1 from public.shifts s where s.id = shift_id))
      or ((select private.has_permission(organisation_id, 'rota.manage'))
          and private.can_view_member(from_membership_id, 'rota.manage'))
    )
  );
create policy "People offer their own shifts"
  on public.shift_swaps for insert to authenticated
  with check (
    (select private.module_member(organisation_id, 'rota'))
    and exists (select 1 from public.shifts s where s.id = shift_id and s.organisation_id = shift_swaps.organisation_id)
  );
create policy "Offerers withdraw, colleagues take, rota managers decide"
  on public.shift_swaps for update to authenticated
  using (
    (select private.module_member(organisation_id, 'rota'))
    and (
      from_membership_id = (select private.my_membership(organisation_id))
      or (status = 'offered' and (to_membership_id is null
          or to_membership_id = (select private.my_membership(organisation_id))))
      or ((select private.has_permission(organisation_id, 'rota.manage'))
          and private.can_manage_member(from_membership_id, 'rota.manage'))
    )
  )
  with check (true);
