-- Taventra Hub · Roll back of HR Stage C "Growing" (20270117030100 to 20270117030500).
-- Put the app back to its earlier version first: the new screens call these functions.
-- Run from the top: the last migration comes off first.
-- What is lost: goals, one-to-ones, improvement plans, feedback, development plans, career paths and successor notes.
-- Export private.hr_goals, hr_goal_updates, hr_meetings, hr_meeting_notes, hr_feedback, hr_development, hr_development_steps and hr_successors first.

-- 20270117030500_hr_own_talks: the functions of HR set-up stop naming the choice, then it goes.
do $rb$
declare r record; d text;
begin
  for r in select * from (values
    ('private.hr_settings_of(uuid)', 's.share_one_to_ones := false; ', ''),
    ('public.hr_setup(uuid)', $a$'share_one_to_ones', s.share_one_to_ones, $a$, ''),
    ('public.hr_save_setup(uuid,integer,jsonb)', $a$  if p_payload ? 'share_one_to_ones' then s.share_one_to_ones := (p_payload ->> 'share_one_to_ones')::boolean; end if;
$a$, ''),
    ('public.hr_save_setup(uuid,integer,jsonb)', 'share_one_to_ones = s.share_one_to_ones, ', ''),
    ('public.hr_save_setup(uuid,integer,jsonb)', 'share_one_to_ones,', '')
  ) x(f, was, now) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if position(r.was in d) = 0 then raise exception '% is not the expected version; nothing changed.', r.f; end if;
    execute replace(d, r.was, r.now);
  end loop;
end
$rb$;
alter table private.hr_settings drop column share_one_to_ones;

-- The one page of a person is made of all four, so it goes with the first step.
drop function public.hr_growing(uuid), public.hr_growing_list(uuid);
update private.hr_retention_kinds set purge_fn = 'hr_purge_contracts' where kind = 'contracts';
drop function private.hr_purge_papers_and_growing(date, integer), private.hr_purge_growing(date, integer), private.hr_growing_any(uuid), private.hr_growing_delete(uuid);

-- 20270117030400_hr_development
drop function public.hr_paths(uuid), public.hr_save_position(uuid, uuid, jsonb, uuid[]), public.hr_save_wish(uuid, uuid), public.hr_add_step(uuid, text, date, uuid),
  public.hr_change_step(uuid, text), public.hr_successors(uuid), public.hr_save_successor(uuid, uuid, uuid, uuid, uuid, text), public.hr_remove_successor(uuid),
  private.hr_development_of(uuid, text);
drop table private.hr_successors, private.hr_development_steps, private.hr_development, private.hr_position_paths, private.hr_position_skills;

-- 20270117030300_hr_key_figures: the choices in private.hr_settings stay; they do nothing.
do $rb$
declare d text; n text;
begin
  d := pg_get_functiondef('private.action_items_for(uuid,text[])'::regprocedure);
  n := regexp_replace(d, '  -- HR: people the caller manages who reach six months.*?end if;\n\n', '');
  if n = d or position('hr_growing_attention' in n) > 0 then raise exception 'action_items_for is not the expected version; nothing changed.'; end if;
  execute n;
  d := pg_get_functiondef('private.action_kind_departments()'::regprocedure);
  n := regexp_replace(d, '\n    \(''six_months_soon'', +array\[''team''\]\),\n    \(''one_to_one_due'', +array\[''team''\]\),', '');
  if n = d then raise exception 'action_kind_departments is not the expected version; nothing changed.'; end if;
  execute n;
end
$rb$;
drop function private.hr_growing_attention(uuid), private.hr_key_figures(uuid), private.hr_six_months(date);

-- 20270117030200_hr_meetings and 20270117030100_hr_goals
drop function public.hr_plan_meeting(uuid, text, timestamptz), public.hr_move_meeting(uuid, timestamptz), public.hr_write_up(uuid, uuid, text, date, text),
  public.hr_start_improvement(uuid, text, text[], text, date), public.hr_change_improvement(uuid, date, text), public.hr_meeting_say(uuid, text),
  public.hr_say_feedback(uuid, text), public.hr_take_back(text, text), public.hr_add_goal(uuid, text, uuid, uuid, uuid, text, date, uuid),
  public.hr_update_goal(uuid, text, date, text), private.hr_meeting_seen(private.hr_meetings, text), private.require_hr_meeting(uuid, boolean),
  private.hr_words(text, integer), private.hr_main_position(uuid), private.require_growing_goal(private.hr_goals), private.hr_goal_for(private.hr_goals, uuid),
  private.hr_can_team_goal(uuid, uuid, uuid), private.hr_growing_tell(uuid, text, uuid), private.require_growing(uuid), private.require_known(uuid), private.hr_growing_side(uuid),
  private.hr_has_left(uuid), private.my_name();
drop table private.hr_goal_updates, private.hr_goals, private.hr_meeting_notes, private.hr_meetings, private.hr_feedback;
drop function private.tg_hr_words_kept(), private.tg_hr_meeting_shared();
-- The names of the log actions stay: the HR access log keeps its lines.
