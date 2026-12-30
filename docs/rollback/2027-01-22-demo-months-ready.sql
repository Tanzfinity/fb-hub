-- Taventra Hub · Undoes 20270122010010: the build of a copy leaves the Finance months for the first visit again. Nothing is lost.
create or replace function private.demo_build_next() returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  d private.demos;
  v_org uuid;
  v_id uuid;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('demo_build', 0)) then return null; end if;
  -- the row is not held while building, so the Console answers meanwhile; it is looked at again before it is written
  select * into d from private.demos where kind = 'sample' and build_state = 'waiting' and ends_at > now() and delete_asked_at is null
  order by created_at, id limit 1;
  if d.id is null then return null; end if;
  v_id := d.id;
  begin
    v_org := private.build_demo_copy(d.login_user_id, private.demo_copy_name(d.id));
    select * into d from private.demos where id = v_id and ends_at > now() and delete_asked_at is null for update;
    if d.id is null then raise exception 'the demo was ended meanwhile'; end if;
    update private.demos set organisation_id = v_org, build_state = 'ready', build_tries = build_tries + 1 where id = d.id;
    update public.organisations set demo_expires_at = d.ends_at where id = v_org;
    perform private.demo_apply_modules(d.id);
  exception when query_canceled or others then
    raise warning 'demo % not built: %', v_id, sqlerrm;
    update private.demos set build_tries = build_tries + 1, build_state = case when build_tries >= 2 then 'failed' else 'waiting' end where id = v_id;
  end;
  perform set_config('request.jwt.claims', '', true);
  return v_id;
end;
$function$;
