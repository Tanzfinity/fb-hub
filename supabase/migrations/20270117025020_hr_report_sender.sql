-- Taventra Hub · A report belongs to whoever sent it, and to nobody a handler adds (independent review, 29/12/2026).
-- Before: a handler who added a person as "Raised it" to a report gave that person the whole report and its messages under "What you
-- sent", and a notice. For a report without a name that was a guess shown to the person guessed. It could not be taken back either.
-- Now the row made by sending is marked; reading, answering, notices and the daily number look at the mark, not at the role.
-- Test: supabase/tests/hr_speak_review_test.sql (V2).
alter table private.hr_case_people add column sent_it boolean not null default false;
comment on column private.hr_case_people.sent_it is 'This person sent the report themselves, in the app, with their name. Only hr_speak_up() sets it; it opens the report and its messages to them.';
update private.hr_case_people p set sent_it = true from private.hr_cases c where c.id = p.case_id and c.origin = 'report' and not c.nameless and p.role = 'raised_by';

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.hr_speak_up(uuid,jsonb,uuid)'::regprocedure);
  o := $q$jsonb_build_object('user_id', (select auth.uid()))); end if;$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_speak_up is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$jsonb_build_object('user_id', (select auth.uid())));
      update private.hr_case_people q set sent_it = true where q.case_id = c.id and q.user_id = (select auth.uid()) and q.role = 'raised_by';
    end if;$q$);
  d := pg_get_functiondef('public.hr_speak_up(uuid,jsonb,uuid)'::regprocedure);
  o := $q$q.role = 'raised_by' and q.user_id = (select auth.uid())
                            where$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_speak_up is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$q.sent_it and q.user_id = (select auth.uid())
                            where$q$);
  d := pg_get_functiondef('private.hr_report_find(uuid,uuid,text)'::regprocedure);
  o := $q$p.role = 'raised_by'$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'private.hr_report_find is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$p.sent_it$q$);
  d := pg_get_functiondef('public.hr_my_reports(uuid)'::regprocedure);
  o := $q$p.role = 'raised_by'$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_my_reports is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$p.sent_it$q$);
  d := pg_get_functiondef('public.hr_case_message(uuid,text)'::regprocedure);
  o := $q$p.role = 'raised_by' and p.user_id is not null$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_case_message is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$p.sent_it$q$);
  d := pg_get_functiondef('private.hr_case_morning(date)'::regprocedure);
  o := $q$p.role = 'raised_by' and p.user_id is not null$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'private.hr_case_morning is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$p.sent_it$q$);
  d := pg_get_functiondef('public.hr_case_remove_person(uuid,uuid)'::regprocedure);
  o := $q$v.role = 'raised_by' and c.origin = 'report'$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_case_remove_person is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$v.sent_it$q$);
end
$mig$;
