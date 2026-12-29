-- Taventra Hub · A name typed for "Who is it about?" keeps that person out, also when it is only part of the name (independent review, 29/12/2026).
--  * Before: only exactly the same letters counted. "Olga" for Olga Accused could be sent to Olga, and a handler could add her afterwards.
--    A phone's curly apostrophe (O’Neill) or a missing accent was a different person.
--  * Exactly the same words, whatever the accents and marks: that person, by account, as before.
--  * Words that can mean somebody (part of the name, or the name with more words): never offered or accepted as the reader, not
--    added as a handler. A handler named in part: the app asks for the whole name. Too careful on purpose.
--  * The form in the browser already worked like this (canMean in src/modules/hr/cases/shared.ts); now the database does too.
-- Test: supabase/tests/hr_speak_review_test.sql (V1). Rollback: docs/rollback/2027-01-17-hr-speak.sql.
create function private.hr_name_words(p_name text)
returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(w order by i), '{}')
  from regexp_split_to_table(lower(regexp_replace(normalize(coalesce(p_name, ''), NFKD), '[\u0300-\u036f]', '', 'g')), '[^[:alnum:]]+') with ordinality s(w, i) where w <> '';
$$;

create or replace function private.hr_case_by_name(p_org uuid, p_name text)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  with w as (select private.hr_name_words(p_name) as n)
  select m.user_id from public.memberships m join public.profiles p on p.id = m.user_id, w
  where m.organisation_id = p_org and w.n <> '{}' and w.n in (private.hr_name_words(p.full_name), private.hr_name_words(p.preferred_name));
$$;

create function private.hr_name_can_mean(p_typed text, p_user uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select w.t <> '{}' and (w.t <@ (w.f || w.p) or (w.f <> '{}' and w.f <@ w.t) or (cardinality(w.p) > 1 and w.p <@ w.t))
    from (select private.hr_name_words(p_typed) as t, private.hr_name_words(p.full_name) as f, private.hr_name_words(p.preferred_name) as p
          from public.profiles p where p.id = p_user) w), false);
$$;

-- A name in this case that isn't tied to an account, and can mean this person.
create function private.hr_case_name_means(p_case uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.hr_case_people q where q.case_id = p_case and q.user_id is null and q.role in ('about', 'raised_by')
                 and private.hr_name_can_mean(q.name, p_user));
$$;

drop function private.hr_speak_readers(uuid, uuid[], uuid);
create function private.hr_speak_readers(p_org uuid, p_about uuid[], p_location uuid, p_names text[] default '{}')
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.user_id from private.hr_report_readers(p_org) r join public.memberships m on m.id = r
  where private.hr_part_on(p_org, 'speak_up')
    and m.user_id in (select private.hr_case_able(p_org, p_location))
    and m.user_id is distinct from (select auth.uid()) and m.user_id <> all (coalesce(p_about, '{}'))
    and not exists (select 1 from unnest(p_names) n where private.hr_name_can_mean(n, m.user_id));
$$;

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('public.hr_speak_up(uuid,jsonb,uuid)'::regprocedure);
  o := $q$private.hr_speak_readers(p_org, v_about, v_loc)$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_speak_up is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$private.hr_speak_readers(p_org, v_about, v_loc,
       array(select e ->> 'name' from jsonb_array_elements(coalesce(p_payload -> 'about', '[]')) e where e ->> 'user_id' is null))$q$);
  d := pg_get_functiondef('public.hr_report_choose_reader(uuid,uuid,text,uuid)'::regprocedure);
  o := $q$p.user_id is not null), c.location_id)$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_report_choose_reader is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$p.user_id is not null), c.location_id,
       array(select p.name from private.hr_case_people p where p.case_id = c.id and p.role = 'about' and p.user_id is null))$q$);
  d := pg_get_functiondef('private.hr_case_put_person(private.hr_cases,text,jsonb)'::regprocedure);
  o := $q$  if cardinality(v_ids) = 0 then
$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'private.hr_case_put_person is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$  if cardinality(v_ids) = 0 then
    if p_role in ('about', 'raised_by') and exists (select 1 from private.hr_case_handlers h where h.case_id = c.id and h.removed_on is null and private.hr_name_can_mean(v_name, h.user_id)) then
      raise exception 'This name can mean somebody who handles this case. Choose the right person from the list, or write the whole name.' using errcode = 'P0001';
    end if;
$q$);
  d := pg_get_functiondef('public.hr_case_add_handler(uuid,uuid,text)'::regprocedure);
  o := $q$  insert into private.hr_case_handlers$q$;
  if (length(d) - length(replace(d, o, ''))) <> length(o) then raise exception 'public.hr_case_add_handler is not the expected version; nothing changed.'; end if;
  execute replace(d, o, $q$  if private.hr_case_name_means(c.id, p_user) then
    raise exception 'A name in this case can mean this person. If it is somebody else, take that name out and choose the right person from the list, or write the whole name.' using errcode = 'P0001';
  end if;
  insert into private.hr_case_handlers$q$);
end
$mig$;

revoke all on function private.hr_name_words(text), private.hr_name_can_mean(text, uuid), private.hr_case_name_means(uuid, uuid), private.hr_speak_readers(uuid, uuid[], uuid, text[])
  from public, anon, authenticated;
