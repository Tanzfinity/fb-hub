-- Taventra Hub · Roll back of HR Stage F "Listening" (20270117060100 to 20270117060400).
-- Put the app back to its earlier version first: the new screens call these functions.
-- Run from the top: the last migration comes off first.
-- What is lost: surveys and their results, thank-yous, activities, questions to HR, and answers to briefings.
-- Surveys: tell people whose survey was running. Their answers can't be brought back.

-- 20270117060400_briefing_replies
drop function public.briefing_replies(uuid), public.briefing_reply(uuid, uuid, text), private.briefing_reach(public.briefings);
drop table private.briefing_replies;
alter table public.briefings drop column allow_replies;

-- 20270117060300_hr_questions (a business's own keeping time and holds of this kind go too)
drop function public.hr_ask(uuid, text, uuid), public.hr_my_questions(uuid), public.hr_questions(uuid), public.hr_question(uuid), public.hr_question_say(uuid, text), public.hr_delete_question(uuid),
  private.check_hr_question(private.hr_questions), private.hr_question_thread(uuid), private.hr_question_tell_hr(uuid, uuid), private.hr_question_readers(uuid);
delete from private.hr_retention where kind = 'questions';
delete from private.hr_holds where kind = 'questions';
delete from private.hr_retention_kinds where kind = 'questions';
drop function private.hr_purge_questions(date, integer);
drop table private.hr_question_notes, private.hr_questions;

-- 20270117060200_hr_thanks_activities
select cron.unschedule('hr-listening-night');
drop function public.hr_listening(uuid), public.hr_save_listening(uuid, jsonb), public.hr_listening_mine(uuid), public.hr_send_thanks(uuid, uuid, text, uuid), public.hr_thanks(uuid), public.hr_change_thanks(uuid, text),
  public.hr_post_activity(uuid, jsonb, uuid), public.hr_activities(uuid), public.hr_join_activity(uuid, boolean), public.hr_cancel_activity(uuid), public.hr_well_being(uuid),
  private.hr_listening_on(uuid, text), private.require_listening(uuid, text), private.require_hr_member(uuid), private.hr_main_place(uuid), private.hr_my_activity(private.hr_activities), private.hr_listening_night(date);
drop table private.hr_activity_coming, private.hr_activities, private.hr_thanks, private.hr_listening;

-- 20270117060100_hr_surveys (the choices in private.hr_settings stay; they do nothing)
select cron.unschedule('hr-survey-night');
update private.hr_retention_kinds set purge_fn = null where kind = 'surveys';
drop function public.hr_send_survey(uuid, jsonb, uuid), public.hr_survey(uuid), public.hr_survey_answer(uuid, jsonb), public.hr_surveys(uuid), public.hr_survey_results(uuid), public.hr_end_survey(uuid), public.hr_take_back_survey(uuid),
  private.hr_survey_finish(uuid), private.hr_survey_night(date), private.hr_purge_surveys(date, integer), private.hr_survey_merge(jsonb, text, text), private.require_survey(uuid),
  private.can_reach_hr_place(uuid, uuid, boolean), private.hr_survey_people(uuid, uuid, uuid);
drop table private.hr_survey_answers, private.hr_survey_done, private.hr_surveys;

-- The names of the log actions stay: the HR access log keeps its lines.
