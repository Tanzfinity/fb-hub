-- Rollback of the HR plan: 20270117070200 and 20270117070100. HR's goals become ordinary goals of the business; the headcount plan is
-- deleted. A budget keeps the wages it took from the plan. Run in one transaction, after the app no longer shows the pages.
drop function public.hr_headcount(uuid, date), public.hr_save_headcount(uuid, uuid, uuid, date, integer, numeric, text, uuid, text), public.hr_headcount_to_budget(uuid, uuid, boolean, text),
  public.hr_plan(uuid), public.hr_plan_cost(uuid), public.hr_add_hr_goal(uuid, text, date), private.hr_headcount_months(uuid, date, uuid), private.hr_headcount_print(uuid, uuid);
drop table private.hr_headcount_budgets, private.hr_headcount;
-- public.hr_update_goal as in 20270117030100
CREATE OR REPLACE FUNCTION public.hr_update_goal(p_goal uuid, p_state text, p_due date, p_words text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  g private.hr_goals;
  v_side text; v_words text := nullif(btrim(coalesce(p_words, '')), '');
  v_state text; v_due date; v_last uuid;
begin
  select * into g from private.hr_goals where id = p_goal for update;
  perform private.require_known(g.organisation_id);
  if g.level = 'person' then
    v_side := private.require_growing_goal(g);
  elsif not (g.level = 'team' and private.hr_can_team_goal(g.organisation_id, g.location_id, g.department_id)
          or g.level = 'business' and private.hr_can(g.organisation_id, 'staff.reviews') and private.has_permission(g.organisation_id, 'locations.access_all')) then
    raise exception 'You cannot change this goal.' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('not_started', 'on_the_way', 'needs_help', 'done', 'stopped') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if char_length(v_words) not between 2 and 1000 then raise exception 'Write 2 to 1,000 characters.' using errcode = 'P0001'; end if;
  v_state := case when p_state is distinct from g.state then p_state end;
  v_due := case when p_due is distinct from g.due_on then p_due end;
  if v_due is not null and (v_due < private.org_today(g.organisation_id) or v_due > private.org_today(g.organisation_id) + 1830) then
    raise exception 'Choose a date from today, up to five years ahead.' using errcode = 'P0001';
  end if;
  if num_nonnulls(v_state, v_due, v_words) = 0 then return; end if;
  if g.level <> 'person' and v_words is not null then
    -- a goal many people read is no place for words about one of them
    raise exception 'Words can be added to a person''s own goals only.' using errcode = 'P0001';
  end if;
  if (select count(*) from private.hr_goal_updates u where u.goal_id = g.id) >= 200 then
    raise exception 'This goal has enough updates. Start a new one.' using errcode = 'P0001';
  end if;
  select coalesce((select u.by_user from private.hr_goal_updates u where u.goal_id = g.id and not u.from_person order by u.id desc limit 1),
                  case when not g.from_person then g.by_user end) into v_last;
  insert into private.hr_goal_updates (goal_id, from_person, by_user, by_name, state, due_on, body)
  values (g.id, coalesce(v_side = 'self', false), (select auth.uid()), private.my_name(), v_state, v_due, v_words);
  update private.hr_goals set state = coalesce(v_state, state), due_on = coalesce(v_due, due_on) where id = g.id;
  if g.level = 'person' then
    if v_side = 'manager' then perform private.hr_log(g.organisation_id, g.membership_id, 'save_growing', null); end if;
    perform private.hr_growing_tell(g.membership_id, v_side, v_last);
  end if;
end;
$function$;
alter table private.hr_goals drop column area;                -- its two checks go with it
-- the access log keeps its lines, so the new actions stay in private.hr_log_actions
