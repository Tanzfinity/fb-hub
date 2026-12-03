-- Taventra Hub · Rota history: removing an organisation or property removes its
-- shifts by cascade; their history would be removed with it, so the log trigger
-- must not try to record those removals (it failed on the foreign key and
-- blocked deleting an organisation).

do $patch$
declare
  def text := pg_get_functiondef('private.shift_log()'::regprocedure);
  old_text text := E'  else\n    insert into public.shift_history (organisation_id, location_id, shift_id, action, before, membership_id, shift_starts_at, was_published, announced_at)';
  new_text text := E'  else\n    -- The property (or the whole organisation) is being removed: nothing to keep.\n    if not exists (select 1 from public.locations l where l.id = old.location_id) then\n      return old;\n    end if;\n    insert into public.shift_history (organisation_id, location_id, shift_id, action, before, membership_id, shift_starts_at, was_published, announced_at)';
begin
  if position(old_text in def) = 0 then
    raise exception 'shift_log(): expected text not found';
  end if;
  execute replace(def, old_text, new_text);
end;
$patch$;
