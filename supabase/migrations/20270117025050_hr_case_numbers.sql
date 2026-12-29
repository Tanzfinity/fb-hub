-- Taventra Hub · Each case counts its own messages and log lines (independent review, 29/12/2026).
-- Before: both tables took their number from one sequence for every case of every business. A report without a name keeps only its day, but
-- its number stood between lines that have a time to the second, so somebody with a copy of the tables could read off when it was sent.
-- Every function that writes a line holds the case's row, so counting per case is safe.
-- What stays: PostgreSQL's own bookkeeping inside the live database (row versions), as with the hosting company's logs.
-- Test: supabase/tests/hr_speak_review_test.sql (V5).
create function private.tg_hr_case_number()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  execute format('select coalesce(max(x.id), 0) + 1 from private.%I x where x.case_id = $1', tg_table_name) into new.id using new.case_id;
  return new;
end;
$$;
revoke all on function private.tg_hr_case_number() from public, anon, authenticated;

do $mig$
declare t text;
begin
  foreach t in array '{hr_case_messages,hr_case_log}'::text[] loop
    execute format('alter table private.%I alter column id drop identity', t);
    execute format('alter table private.%I drop constraint %I', t, t || '_pkey');
    execute format('update private.%I x set id = n.n from (select id, row_number() over (partition by case_id order by id) as n from private.%I) n where n.id = x.id', t, t);
    execute format('alter table private.%I add primary key (case_id, id)', t);
    execute format('drop index private.%I', t || '_case_idx');       -- the same two columns as the new key
    execute format('create trigger %I before insert on private.%I for each row execute function private.tg_hr_case_number()', t || '_number', t);
  end loop;
end
$mig$;
