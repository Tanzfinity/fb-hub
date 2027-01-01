-- Taventra Hub · A reminder before right-to-work papers that nobody checked are deleted (owner, 01/01/2027: "Right-to-work papers - Yes").
-- A paper that a new starter sent goes after 90 days, or when the person leaves (private.hr_purge_right_to_work, which doesn't change).
-- From 14 days before, the Action Centre shows one line for a person (kind starter_papers_unchecked) to people who may see those papers:
-- hr.view for that person, HR & Pay on, two-step sign-in. Never to the person. It gives the name and the last day, not what the papers are.
-- The title has no name, because a title goes into a notice when the item is given to somebody. Checked, sent back or held: no line.
-- Rolling back: docs/rollback/2027-02-10-papers-reminder.sql. Test: hr_papers_reminder_test.sql, which compares the days with the clean-up.

-- The night in which a paper goes: the first day whose start is more than 90 days after it was sent (the clean-up counts in UTC), or the day after the last one.
create function private.hr_paper_goes_on(p_at timestamptz, p_ends_on date)
returns date
language sql immutable set search_path = '' as $$
  select least((p_at at time zone 'UTC')::date + 91, p_ends_on + 1);
$$;

create function private.hr_papers_attention(p_org uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'Europe/London')::date;
begin
  if not coalesce(private.hr_can(p_org, 'hr.view'), false) then return; end if;
  return query
  select 'starter_papers_unchecked', 2, 'Papers of a new starter that nobody has checked',
    private.person_name(p.preferred_name, p.full_name) || '. They are deleted after ' || to_char(x.last_day, 'DD/MM/YYYY') || '.',
    x.last_day::timestamp at time zone 'Europe/London', '/staff/' || m.id || '?tab=pay', m.id,
    (select ea.location_id from public.employee_assignments ea where ea.membership_id = m.id order by ea.is_primary desc, ea.created_at, ea.id limit 1)
  from (
    select s.membership_id, greatest(min(private.hr_paper_goes_on(s.at, y.ends_on)) - 1, v_today) as last_day
    from private.hr_starter_papers s join public.memberships y on y.id = s.membership_id
    where s.organisation_id = p_org and s.sent and y.deleted_at is null
      and private.hr_paper_goes_on(s.at, y.ends_on) - 14 <= v_today
      and not private.hr_held(s.organisation_id, 'right_to_work', s.id, s.membership_id)
    group by s.membership_id) x
  join public.memberships m on m.id = x.membership_id
  left join public.profiles p on p.id = m.user_id
  where m.user_id is distinct from (select auth.uid()) and m.id in (select private.rls_hr_people('hr.view'));
end;
$$;

do $p$
declare s text; v text;
begin
  s := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  v := replace(s, '  -- HR: people the caller manages who reach six months,', '  -- HR: papers of new starters that nobody checked, soon deleted. The function decides who sees them.
  if v_all or ''starter_papers_unchecked'' = any (p_kinds) then
    return query select pa.* from private.hr_papers_attention(p_organisation_id) pa;
  end if;

  -- HR: people the caller manages who reach six months,');
  if v = s then raise exception 'action_items_for has changed: read it again.'; end if;
  execute v;
  s := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  v := replace(s, '    (''new_starter_checkin'',          array[''team'']),', '    (''new_starter_checkin'',          array[''team'']),
    (''starter_papers_unchecked'',     array[''team'']),');
  if v = s then raise exception 'action_kind_departments has changed: read it again.'; end if;
  execute v;
end $p$;
insert into private.action_kind_modules (kind, module_key) values ('starter_papers_unchecked', 'hr_pay');

revoke all on function private.hr_paper_goes_on(timestamptz, date), private.hr_papers_attention(uuid) from public, anon, authenticated, service_role;
grant execute on function private.hr_papers_attention(uuid) to authenticated;    -- called by action_items_for as the person; it checks for itself
