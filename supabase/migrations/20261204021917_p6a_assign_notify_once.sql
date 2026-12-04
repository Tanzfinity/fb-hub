-- Phase 6A fix: notify the new owner of an Action Centre item once.
-- With INSERT … ON CONFLICT DO UPDATE, BEFORE INSERT triggers also run for the
-- row that is then turned into an update, so notifying in the BEFORE trigger sent
-- two notifications. Checks stay in the BEFORE trigger; the notification moves to
-- an AFTER trigger, which only runs for the change that is actually made.
create or replace function private.action_item_state_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  if new.owner_id is not null
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from private.members_with_permission(new.organisation_id, 'actions.manage') u
                     where u = new.owner_id) then
    raise exception 'Only managers can be given Action Centre items.' using errcode = '22023';
  end if;
  if new.snoozed_until is not null
     and (tg_op = 'INSERT' or new.snoozed_until is distinct from old.snoozed_until)
     and (new.snoozed_until <= now() or new.snoozed_until > now() + interval '7 days') then
    raise exception 'Snooze for up to seven days.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function private.action_item_state_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.owner_id is not null and new.owner_id is distinct from (select auth.uid())
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    perform private.notify(new.organisation_id, new.owner_id, 'action.assigned',
      left('Over to you: ' || coalesce(new.title, 'an Action Centre item'), 200),
      'A manager asked you to deal with this. It is in your Action Centre.', '/actions?owner=me');
  end if;
  return null;
end;
$$;
revoke all on function private.action_item_state_notify() from public, anon, authenticated;
create trigger action_item_state_notify after insert or update on public.action_item_states
  for each row execute function private.action_item_state_notify();
