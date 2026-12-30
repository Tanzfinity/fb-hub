-- Taventra Hub · How long an own workspace is kept after its last day (owner decision of 30/12/2026): 90 days, and at least
-- 14 full days after the Console began to warn about it. This file only knows the dates; the next one warns and deletes.
-- Roll back: docs/rollback/2027-01-21-demos-finish.sql. Test: supabase/tests/demos_finish_test.sql

alter table private.demos
  -- since when the Console says that it is going to be deleted
  add column delete_warned_at timestamptz,
  -- "Keep 90 more days": the first moment after the last day that it is kept, instead of 90 days after the end
  add column keep_until timestamptz,
  -- the last time that the job tried to delete it, so that one that fails doesn't keep the others waiting
  add column delete_tried_at timestamptz,
  add constraint demos_kept check (kind = 'own' or delete_warned_at is null and keep_until is null and delete_tried_at is null);

-- Another last day, or bought: whatever was said about deleting it no longer counts, on every way that leads there.
create function private.demo_end_moved() returns trigger
language plpgsql set search_path = ''
as $function$
begin
  new.delete_warned_at := null; new.keep_until := null; new.delete_tried_at := null;
  return new;
end;
$function$;
revoke all on function private.demo_end_moved() from public, anon, authenticated;
create trigger demos_end_moved before update on private.demos for each row
  when (new.ends_at is distinct from old.ends_at or new.bought_at is distinct from old.bought_at) execute function private.demo_end_moved();

-- The last day before a moment, in the UK. A demo that ends at midnight had its last day the day before.
create function private.uk_last_day(p_moment timestamptz) returns date
language sql immutable set search_path = ''
as $function$ select ((p_moment - interval '1 microsecond') at time zone 'Europe/London')::date; $function$;
revoke all on function private.uk_last_day(timestamptz) from public, anon, authenticated;

-- The first moment that an own workspace may be deleted by itself, always a midnight in the UK; null for every other demo.
-- As long as nobody was warned the 14 days count from now, so the date that the business reads is never too early.
create function private.demo_delete_due(d private.demos) returns timestamptz
language sql stable set search_path = ''
as $function$
  select case when d.kind = 'own' and d.bought_at is null and d.delete_asked_at is null and d.ends_at <= now() then greatest(
    coalesce(d.keep_until, private.uk_day_start(private.uk_last_day(d.ends_at) + 90, true)),
    private.uk_day_start(private.uk_last_day(coalesce(d.delete_warned_at, now()) + interval '14 days'), true)) end;
$function$;
revoke all on function private.demo_delete_due(private.demos) from public, anon, authenticated;
