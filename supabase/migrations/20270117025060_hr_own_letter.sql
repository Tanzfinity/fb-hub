-- Taventra Hub · Somebody in HR can't take back a letter to themselves or delete its draft (independent review, 29/12/2026).
-- The page hid both buttons ("This is your own letter"), but the database allowed the calls. Reading it, and answering, stay as they were.
-- Test: supabase/tests/hr_speak_review_test.sql (V6).
do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.hr_delete_draft(uuid)'::regprocedure);
  o := $q$  perform private.require_hr_letters(l.membership_id);
$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_delete_draft is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$  perform private.require_hr_letters(l.membership_id);
  if l.membership_id is not distinct from private.my_membership(l.organisation_id) then
    raise exception 'Somebody else has to do this with your own letter.' using errcode = '42501';
  end if;
$q$);
  d := pg_get_functiondef('public.hr_take_back_letter(uuid)'::regprocedure);
  o := $q$  perform private.require_hr_letters(l.membership_id);
$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_take_back_letter is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$  perform private.require_hr_letters(l.membership_id);
  if l.membership_id is not distinct from private.my_membership(l.organisation_id) then
    raise exception 'Somebody else has to do this with your own letter.' using errcode = '42501';
  end if;
$q$);
end
$mig$;
