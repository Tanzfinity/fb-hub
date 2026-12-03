-- F&B Hub · Stage H3a follow-up · Leave recorded by a manager (for example a
-- no-show) can only be withdrawn by a manager, not by the person it is about.
-- Otherwise unchanged from 20261202233843_leave_types.

create or replace function private.leave_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine boolean;
  v_for text := nullif(current_setting('fbhub.leave_for', true), '');
  v_type public.leave_types;
begin
  if tg_op = 'INSERT' then
    select * into v_type from public.leave_types
      where id = new.leave_type_id and organisation_id = new.organisation_id;
    if v_type.id is null or v_type.archived_at is not null then
      raise exception 'Choose a type of leave.' using errcode = 'P0001';
    end if;
    new.kind := case when v_type.uses_allowance then 'annual_leave'
                     when v_type.pay_type = 'unpaid' then 'unpaid' else 'other' end;
    new.decision_note := null;
    if v_for is not null then
      -- Recorded by a manager through public.record_leave().
      new.membership_id := v_for::uuid;
      new.status := 'approved';
      new.recorded_by := (select auth.uid());
      new.decided_by := (select auth.uid());
      new.decided_at := now();
      return new;
    end if;
    new.membership_id := private.my_membership(new.organisation_id);
    if new.membership_id is null then
      raise exception 'You are not a member of this organisation.' using errcode = '42501';
    end if;
    if not v_type.staff_can_request then
      raise exception 'A manager records this type of absence.' using errcode = 'P0001';
    end if;
    new.recorded_by := null;
    if v_type.needs_approval then
      new.status := 'pending';
      new.decided_by := null;
      new.decided_at := null;
    else
      new.status := 'approved';
      new.decided_by := null;
      new.decided_at := now();
    end if;
    return new;
  end if;
  if new.leave_type_id is distinct from old.leave_type_id or new.hours_per_day is distinct from old.hours_per_day then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  v_mine := old.membership_id = private.my_membership(old.organisation_id);
  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    if old.status not in ('pending', 'approved') then
      raise exception 'Only the person who asked can cancel this request.' using errcode = 'P0001';
    end if;
    if old.recorded_by is not null then
      -- Recorded by a manager (for example a no-show): only a manager can withdraw it.
      if v_mine or not private.has_permission(old.organisation_id, 'rota.manage')
         or not private.can_manage_member(old.membership_id, 'rota.manage') then
        raise exception 'Only a manager can withdraw this.' using errcode = 'P0001';
      end if;
    elsif not v_mine then
      raise exception 'Only the person who asked can cancel this request.' using errcode = 'P0001';
    end if;
  elsif new.status in ('approved', 'declined') then
    if v_mine or old.status <> 'pending'
       or not private.has_permission(old.organisation_id, 'rota.manage')
       or not private.can_manage_member(old.membership_id, 'rota.manage') then
      raise exception 'You cannot decide this request.' using errcode = 'P0001';
    end if;
    new.decided_by := (select auth.uid());
    new.decided_at := now();
  else
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
