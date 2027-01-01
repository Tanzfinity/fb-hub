-- Taventra Hub · The notice of a new briefing is plain words.
-- A briefing is written with simple marks (**bold**, "- " lists, "# " headings). Its own page draws them; the notice and the message on a phone
-- showed them as stars and dashes. They are now left out before the words are cut to 300. The briefing itself is not changed.
-- Notices already sent stay as they are (the Notifications page leaves the marks out when it shows them).
-- Roll back: docs/rollback/2027-02-08-briefing-notice-words.sql
create or replace function private.plain_words(p_text text)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  -- The same marks that the page draws: src/components/ui/rich-text.tsx and src/lib/plain-words.ts. "n": ^ is the start of each line.
  select pg_catalog.regexp_replace(pg_catalog.regexp_replace(
    pg_catalog.replace(p_text, E'\r\n', E'\n'),
    '^(#{1,3}|[ \t]*[-*])[ \t]+', '', 'gn'),
    '\*\*([^*]+)\*\*', '\1', 'g')
$function$;
revoke all on function private.plain_words(text) from public, anon, authenticated;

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
      'Briefing: ' || new.title, left(private.plain_words(new.body), 300), '/briefings/' || new.id);
  end loop;
  return new;
end;
$function$;
