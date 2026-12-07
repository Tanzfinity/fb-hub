-- Taventra Hub · Escalation sweep: the whole current body in one file (07/12/2026).
--
-- No change in behaviour. private.action_escalation_sweep() was created in
-- 20261204020412_p6a_action_centre.sql and one line of it was then patched in place by
-- 20261207102301_speed_escalation_sweep.sql (it now reads
-- private.action_centre_for(r.id, private.action_operational_kinds())), so the live body was in
-- no single repo file. This migration writes that live body out in full, taken from
-- pg_get_functiondef: the body text is byte-identical to the live one (md5 of prosrc
-- 5045ffba4b998a5eac582c897daf6a73, 3,073 characters). Owner (postgres), SECURITY INVOKER,
-- search_path '' and the grants (postgres only) are unchanged.
--
-- Next time the sweep changes, start from this file (or pg_get_functiondef), not from p6a:
-- the p6a body reads public.action_centre(r.id), which is correct but much slower.
-- Test: supabase/tests/action_sweep_test.sql and action_centre_test.sql.

create or replace function private.action_escalation_sweep()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  r record;
  u uuid;
  v_items jsonb;
  v_new jsonb;
  v_n int;
  v_sent int := 0;
begin
  for r in
    select o.id, coalesce(s.alert_after_hours, 2) as alert_h
    from public.organisations o
    left join public.action_settings s on s.organisation_id = o.id
    where o.archived_at is null and o.suspended_at is null and not o.is_demo
      and coalesce(s.alerts_on, true)
  loop
    for u in select x from private.members_with_permission(r.id, 'actions.escalations') x loop
      begin
        -- Read the Action Centre as this person, under their RLS and permissions.
        perform set_config('request.jwt.claims',
          json_build_object('sub', u, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
        select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'ref', c.ref_id,
                 'title', c.title, 'detail', c.detail) order by c.due_at), '[]'::jsonb)
          into v_items
        from private.action_centre_for(r.id, private.action_operational_kinds()) c
        where c.severity = 1 and c.snoozed_until is null
          and c.kind = any (private.action_operational_kinds())
          and c.due_at <= now() - make_interval(hours => r.alert_h);
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
      exception when others then
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
        raise warning 'action escalation sweep skipped a person: %', sqlerrm;
        continue;
      end;

      with fresh as (
        insert into private.action_alerts (organisation_id, kind, ref_id, user_id)
        select r.id, x ->> 'kind', (x ->> 'ref')::uuid, u from jsonb_array_elements(v_items) x
        on conflict do nothing
        returning kind, ref_id
      )
      select coalesce(jsonb_agg(x), '[]'::jsonb) into v_new
      from jsonb_array_elements(v_items) x
      join fresh f on f.kind = x ->> 'kind' and f.ref_id = (x ->> 'ref')::uuid;
      v_n := jsonb_array_length(v_new);

      if v_n = 1 then
        perform private.notify(r.id, u, 'action.escalated',
          left('Still open: ' || coalesce(nullif(v_new -> 0 ->> 'title', ''), 'an urgent item'), 200),
          nullif(v_new -> 0 ->> 'detail', ''), '/actions');
      elsif v_n > 1 then
        perform private.notify(r.id, u, 'action.escalated',
          v_n || ' urgent items are still open',
          left((select string_agg(coalesce(nullif(x ->> 'title', ''), '—'), '; ')
                from (select x from jsonb_array_elements(v_new) x limit 3) y), 2000)
            || case when v_n > 3 then ' and ' || (v_n - 3) || ' more.' else '.' end,
          '/actions');
      end if;
      v_sent := v_sent + least(v_n, 1);
    end loop;
  end loop;

  delete from private.action_alerts where sent_at < now() - interval '30 days';
  delete from public.action_item_states where updated_at < now() - interval '30 days'
    and (snoozed_until is null or snoozed_until < now());
  return v_sent;
end;
$$;
revoke all on function private.action_escalation_sweep() from public, anon, authenticated;
comment on function private.action_escalation_sweep() is
  'Every 15 minutes (pg_cron): alert people with actions.escalations about urgent items open longer than the business allows. Reads each person''s Action Centre as them.';
