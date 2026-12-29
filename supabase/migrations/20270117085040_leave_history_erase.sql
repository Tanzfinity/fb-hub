-- Erasing somebody after ten years stopped, for everybody, as soon as they had ever sent or decided a
-- leave request: the history of requests refused every change, also the database's own emptying of who
-- did it. The one change let through is that one: the person taken off a line, and nothing else in it.
create or replace function private.leave_request_events_immutable()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.actor_membership_id is null and (to_jsonb(new) - 'actor_membership_id') = (to_jsonb(old) - 'actor_membership_id') then
    return new;
  end if;
  raise exception 'Request history cannot be changed.' using errcode = 'P0001';
end;
$$;
