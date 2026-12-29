-- Taventra Hub · Roll back of 20270117085040_leave_history_erase.
-- What comes back with it: nobody can be erased once somebody who ever sent or decided a leave request is due.
create or replace function private.leave_request_events_immutable()
returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Request history cannot be changed.' using errcode = 'P0001';
end;
$$;
