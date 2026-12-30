-- Taventra Hub · A business may choose its own colours in its own empty demo (owner decision of 30/12/2026).
-- Every other demo stays as it is. A check can't look at another table, so a trigger takes its place, with the same error.
-- The colours stay when the demo is bought: then it is a business like any other.
-- Roll back: docs/rollback/2027-01-21-demos-finish.sql. Test: supabase/tests/demos_finish_test.sql

create function private.demo_keeps_colours() returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if not exists (select 1 from private.demos d where d.organisation_id = new.id and d.kind = 'own') then
    raise exception 'This demo keeps its colours.' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.demo_keeps_colours() from public, anon, authenticated;
create trigger organisations_demo_colours before insert or update of app_colours, is_demo on public.organisations for each row
  when (new.is_demo and new.app_colours is not null) execute function private.demo_keeps_colours();
alter table public.organisations drop constraint organisations_app_colours_not_demo;
