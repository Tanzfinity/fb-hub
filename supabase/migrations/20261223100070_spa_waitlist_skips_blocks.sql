-- Taventra Hub · Spa diary board, S1 (8/8): "Spa slot free for a waiting guest" leaves out blocked time.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 3: a block stops free-time suggestions).
--  * private.action_items_for, kind spa_waitlist_match: a cancelled slot whose room or therapist is now blocked is not
--    offered. Previous definition: 20261222100700_spa_attention_waitlist.sql. Only that condition is added, to the
--    definition as it stands when this runs, so that a change made to this long function by another migration is kept.
-- Tests: supabase/tests/spa_diary_board_test.sql (W), spa_booking_test.sql (W2, W4).

do $patch$
declare
  def text := pg_get_functiondef('private.action_items_for(uuid, text[])'::regprocedure);
  old_text constant text :=
'                        and (b.therapist_id = a.therapist_id or (a.therapist_id is null and b.room_id = a.room_id)))
';
  new_text constant text := old_text ||
'      and not exists (select 1 from public.spa_blocks bl
                      where bl.location_id = a.location_id
                        and bl.starts_at < a.ends_at and bl.ends_at > a.starts_at
                        and (bl.therapist_id = a.therapist_id or bl.room_id = a.room_id))
';
begin
  if (length(def) - length(replace(def, old_text, ''))) <> length(old_text) then
    raise exception 'private.action_items_for: expected the waitlist condition once';
  end if;
  execute replace(def, old_text, new_text);
end;
$patch$;
