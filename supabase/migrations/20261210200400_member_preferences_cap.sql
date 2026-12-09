-- Taventra Hub · Workspace foundation W5 · At most 50 preferences per person (10/12/2026)
--
-- Review finding I1: each preference document is limited to 16 KB, but nothing limited how many
-- documents one membership could hold, so anyone could store thousands of 'page:<route>' rows.
-- A BEFORE INSERT trigger now refuses a new row once the membership already has 50. It runs for
-- every insert path: save_my_preference and the direct insert grant alike.
--
-- Replacing a surface the person already has is not a new row and is always allowed: an
-- INSERT … ON CONFLICT DO UPDATE (save_my_preference) fires BEFORE INSERT first, so the trigger
-- lets an insert through when the (membership_id, surface) row already exists.
--
-- Concurrency: the trigger takes a transaction-level advisory lock on the membership id before
-- counting, so two inserts for the same person cannot both see 49 rows and both succeed. Under
-- READ COMMITTED the count runs after the lock is granted and sees the other transaction's rows.
--
-- SECURITY DEFINER so the count sees every row of the membership whatever the caller's RLS; it
-- reads only rows of new.membership_id and returns nothing to the caller.

create or replace function private.member_preferences_enforce_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('member_preferences:' || new.membership_id::text, 0));
  if exists (select 1 from public.member_preferences p
             where p.membership_id = new.membership_id and p.surface = new.surface) then
    return new;
  end if;
  select count(*) into v_count from public.member_preferences p where p.membership_id = new.membership_id;
  if v_count >= 50 then
    raise exception 'You have reached the limit of 50 saved layouts.'
      using errcode = '54000',
            hint = 'Reset a page layout you no longer need, then try again.';
  end if;
  return new;
end;
$$;
revoke all on function private.member_preferences_enforce_cap() from public, anon, authenticated;

create trigger member_preferences_enforce_cap
  before insert on public.member_preferences
  for each row execute function private.member_preferences_enforce_cap();
