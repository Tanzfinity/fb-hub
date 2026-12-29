-- One person who can't be erased no longer stops the night's run for everybody after them (29/12/2026).
-- Each person is erased on their own. Whoever can't be is left as they were, tried again the next night, and shows
-- in the Taventra Console under Faults (no name and no id there).
create or replace function private.purge_deleted_members()
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
  v_state text;
begin
  for r in
    select d.id, d.membership_id, d.user_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
    order by d.retain_until, d.id
  loop
    begin
      delete from public.memberships where id = r.membership_id; -- cascades to the archive row
      if not exists (select 1 from public.memberships where user_id = r.user_id)
         and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
        delete from auth.users where id = r.user_id;
      end if;
      n := n + 1;
    exception when others then
      v_state := sqlstate;
      raise warning 'a deleted person could not be erased (%)', v_state;
      insert into private.app_faults as f (on_day, kind, route, digest, release, seen)
      values ((now() at time zone 'Europe/London')::date, 'part', 'Erasing deleted people', v_state, 'database', 1)
      on conflict (on_day, kind, route, digest) do update set seen = f.seen + 1, last_at = clock_timestamp();
    end;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$$;
revoke all on function private.purge_deleted_members() from public, anon, authenticated;
