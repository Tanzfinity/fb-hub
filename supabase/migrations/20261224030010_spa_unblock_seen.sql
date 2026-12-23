-- Taventra Hub · Spa diary board: removing a block that a colleague has just changed is refused, not done.
--  * public.spa_unblock_time takes p_seen, the block as the caller saw it, as public.spa_edit_block does. It may be left
--    out, because the app that is live until this one is deployed does not send it.
--  * It reads the block again under the diary lock, so the clashes worked out again are those of its time now.
-- Dropped and created again because the arguments change; the grants are the same. Previous definition: 20261223100030.
-- Rollback: docs/rollback/2026-12-23-spa-block-edit.sql. Tests: supabase/tests/spa_diary_board_test.sql (T, X, K).

drop function public.spa_unblock_time(uuid, uuid);
create function public.spa_unblock_time(p_org uuid, p_block uuid, p_seen jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.spa_blocks;
begin
  select * into b from public.spa_blocks x where x.id = p_block and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.block'), false) then
    raise exception 'You cannot change this blocked time.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  -- read again under the lock: its time may have changed while this call waited
  select * into b from public.spa_blocks x where x.id = p_block and x.organisation_id = p_org for update;
  if b.id is null then
    raise exception 'You cannot change this blocked time.' using errcode = '42501';
  end if;
  if p_seen is not null then
    perform private.spa_require_block_seen(b, p_seen);
  end if;
  delete from public.spa_blocks where id = b.id;
  perform private.spa_refresh_clash(b.location_id, b.starts_at, b.ends_at);
end;
$$;
revoke all on function public.spa_unblock_time(uuid, uuid, jsonb) from public, anon;
grant execute on function public.spa_unblock_time(uuid, uuid, jsonb) to authenticated;
