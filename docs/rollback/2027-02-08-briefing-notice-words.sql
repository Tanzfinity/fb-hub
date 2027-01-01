-- Rollback of 20270208100010_briefing_notice_words.sql: the notice of a briefing shows its marks (** and -) again.
create or replace function private.briefing_after_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_user uuid;
begin
  for v_user in
    select m.user_id from public.memberships m
    where m.organisation_id = new.organisation_id and m.status = 'active'
      and private.briefing_audience(new.organisation_id, new.location_id, new.department_id, m.user_id)
  loop
    perform private.notify(new.organisation_id, v_user, 'briefing.published',
      'Briefing: ' || new.title, left(new.body, 300), '/briefings/' || new.id);
  end loop;
  return new;
end;
$function$;
drop function if exists private.plain_words(text);
