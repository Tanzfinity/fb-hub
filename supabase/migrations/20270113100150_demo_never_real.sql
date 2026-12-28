-- Taventra Hub · Rebuilding the example demo can never delete a business that is not a demo (28/12/2026).
-- Needs nothing else: it can go live alone, before the rest of Finance Part 3.
--  * private.build_showcase_demo() deleted every business that the demo sign-in was a member of, and whichever business had the demo's web address. Now it deletes
--    only what is marked is_demo. If a business that is not a demo is in the way, it stops before anything is deleted and says what to do. The rest of the builder is as it was.
--  * The demo sign-in, whose details many people have, cannot join a business that is not a demo: not by invitation, by creating one, by being moved, nor by starting an ended access again.
--    An access that is there already can be ended.
--  * The clean-up of visitors' demos (private.cleanup_demos) already looks only at is_demo; the test holds it to that.
-- Previous version: 20261203120435_showcase_demo_food_safety and the later patches of the same function.
-- Tests: supabase/tests/showcase_demo_test.sql (S9 to S12)

do $patch$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  r record;
begin
  for r in select * from (values
    ($a$  perform set_config('request.jwt.claims', '', true);
  delete from public.organisations where id = v_old or slug = c_slug;
$a$, $b$  perform set_config('request.jwt.claims', '', true);
  -- Never a business that is not a demo: look first, delete after.
  select string_agg(format('"%s" (%s)', o.name, o.slug), ', ' order by o.slug) into v_text
  from public.organisations o where (o.id = v_old or o.slug = c_slug) and not o.is_demo;
  if v_text is not null then
    raise exception 'Nothing was built or deleted: % is not a demo, but has the web address of the demo (%) or is written down as the demo. Change that first.', v_text, c_slug;
  end if;
  select string_agg(format('"%s" (%s)', o.name, o.slug), ', ' order by o.slug) into v_text
  from public.organisations o join public.memberships m on m.organisation_id = o.id where m.user_id = v_login and not o.is_demo;
  if v_text is not null then
    raise exception 'Nothing was built or deleted: the demo sign-in is a member of a business that is not a demo: %. Take the demo sign-in out of it first.', v_text;
  end if;
  delete from public.organisations where (id = v_old or slug = c_slug) and is_demo;
$b$),
    ($a$  where exists (select 1 from public.memberships m where m.organisation_id = o.id and m.user_id = v_login);
$a$, $b$  where o.is_demo and exists (select 1 from public.memberships m where m.organisation_id = o.id and m.user_id = v_login);
$b$)) x(old_text, new_text) loop
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception 'build_showcase_demo() is not as expected: %', left(r.old_text, 80);
    end if;
    v_def := replace(v_def, r.old_text, r.new_text);
  end loop;
  execute v_def;
end;
$patch$;
revoke all on function private.build_showcase_demo() from public, anon, authenticated;

create function private.keep_demo_login_out()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.showcase_demo d where d.login_user_id = new.user_id)
    and not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo) then
    raise exception 'This is the sign-in of the example business, which many people use. It cannot join a real business. Use your own email address.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.keep_demo_login_out() from public, anon, authenticated;
create trigger memberships_keep_demo_login_out before insert on public.memberships
  for each row execute function private.keep_demo_login_out();
create trigger memberships_keep_demo_login_out_again before update of user_id, organisation_id, status, deleted_at on public.memberships
  for each row when (new.user_id is distinct from old.user_id or new.organisation_id is distinct from old.organisation_id
    or (new.status = 'active' and old.status <> 'active') or (new.deleted_at is null and old.deleted_at is not null))
  execute function private.keep_demo_login_out();
