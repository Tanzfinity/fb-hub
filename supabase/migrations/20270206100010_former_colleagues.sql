-- Taventra Hub · Reports of old years stay the same when somebody is erased (owner, 01/01/2027: a business sees its figures for as long as it uses Taventra Hub).
-- Ten years after somebody is deleted they are erased, and everything hung on them went along: their hours, shifts, leave, pay rates and place of work. So the
-- hours, labour cost, sickness, staff turnover, wages in Finance and read briefings of old years became smaller at night.
-- Now a colleague without a name takes over what the reports count, and the person is erased as before, in this business only:
-- 1. private.keep_nameless() moves what the reports count, and nothing else. Notes, places of clock-ins and contact details don't move.
-- 2. private.forget_person() takes the person out of the records of others: it walks every table of the business, one made tomorrow too, so it is the same
--    for somebody who still works in another business.
-- 3. Their place in the business, their invitations and (if they work nowhere else) their account are deleted.
-- 4. private.blank_person_audit() cleans the audit log: who did it is emptied, and lines about the person keep only times, places and states.
-- What keeps a name on purpose: who approved an allergen sheet, and the sheets of events as they were issued (approved records don't change).
-- Who may see hours or pay doesn't change: the same role, property and department.
-- Roll back: docs/rollback/2027-02-06-former-colleagues.sql

-- While somebody is being erased (taventra.erasing_person, set by private.purge_deleted_members only), the checks and notes of an ordinary change don't run: nothing of
-- the record itself changes. The checks ask for the setting themselves, not through a function: some run as whoever saves, and service_role may not open this schema.
-- For a connection of the app (authenticator) the answer is always no.

-- Every check that can refuse a change of a record lets the erasure through: it changes only whose record it is, never what it says.
-- Left out: checks on businesses, places in a business, roles and modules, which an erasure never changes. erase_walk_test.sql fails when a new check forgets this line.
do $p$
declare
  r record; d text; was constant text := E'\nbegin\n';
begin
  for r in
    select p.oid, p.proname from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and (p.proname in ('audit_row_change', 'shift_track_changes', 'shift_log', 'record_shift_notice')
        or p.prosrc ~* 'raise exception' and exists (select 1 from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid = t.tgrelid
             where t.tgfoid = p.oid and not t.tgisinternal and t.tgtype & 17 = 17 and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)))
      and p.proname <> all (array['same_business', 'real_stays_real', 'bought_is_for_good', 'demo_keeps_colours', 'demo_stays_inside', 'protect_last_owner', 'protect_role_in_use',
        'guard_wage_totals', 'keep_demo_login_out', 'check_module_rules', 'check_entitlement_plan', 'membership_deleted_guard', 'department_name_once', 'workspace_templates_check', 'shared_demo_read_only'])
    order by p.proname
  loop
    d := pg_get_functiondef(r.oid);
    if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 or d like '%taventra.erasing_person%' then raise exception 'private.% has changed: read it again.', r.proname; end if;
    -- a role that was archived since may go along, so that one asks nothing about the kind of change
    execute replace(d, was, was || '  -- Somebody is erased: a colleague without a name takes over the record (20270206100010).' || E'\n'
      || case when r.proname = 'ensure_role_assignable' then '  if ' else '  if tg_op = ''UPDATE'' and ' end || 'current_setting(''taventra.erasing_person'', true) = ''on'' and session_user <> ''authenticator'' then return new; end if;' || E'\n');
  end loop;
end $p$;

-- The details of a shift, in its versions and history. A version that was theirs is the same for somebody else, without the note; a version of a colleague doesn't change.
create function private.shift_details_nameless(p jsonb, p_old uuid, p_new uuid) returns jsonb
language sql immutable set search_path = '' as $$
  select case jsonb_typeof(p)
    when 'array' then (select coalesce(jsonb_agg(private.shift_details_nameless(x.v, p_old, p_new) order by x.i), '[]') from jsonb_array_elements(p) with ordinality x(v, i))
    when 'object' then (select coalesce(jsonb_object_agg(e.key, case
        when e.key = 'notes' and (not p ? 'membership_id' or p ->> 'membership_id' = p_old::text) then 'null'::jsonb
        when e.key = 'membership_id' and e.value = to_jsonb(p_old) then to_jsonb(p_new)
        when jsonb_typeof(e.value) in ('object', 'array') then private.shift_details_nameless(e.value, p_old, p_new)
        else e.value end), '{}') from jsonb_each(p) e)
    else p end
$$;
revoke all on function private.shift_details_nameless(jsonb, uuid, uuid) from public, anon, authenticated;

-- A colleague without a name, with the records of one person that reports count. Returns the new membership.
create function private.keep_nameless(p_membership uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m public.memberships; v_user uuid := gen_random_uuid(); v_new uuid := gen_random_uuid(); v_first date;
begin
  select * into strict m from public.memberships where id = p_membership for update;
  if m.deleted_at is null then raise exception 'Only somebody who was deleted can be erased.' using errcode = 'P0001'; end if;
  -- The first day they can have cost anything: a start date can be corrected or belong to a second time here
  v_first := least(m.starts_on, (m.joined_at at time zone 'Europe/London')::date,
    (select sp.start_date from public.staff_profiles sp where sp.membership_id = m.id),
    (select (min(s.starts_at) at time zone 'Europe/London')::date from public.shifts s where s.membership_id = m.id),
    (select (min(t.clock_in_at) at time zone 'Europe/London')::date from public.time_entries t where t.membership_id = m.id),
    (select min(r.effective_from) from private.pay_rates r where r.membership_id = m.id));

  -- No email, password or identity: nobody can ever sign in with it, and its place in the business is a deleted one.
  insert into auth.users (id, instance_id, aud, role, confirmation_token, recovery_token, email_change_token_new, email_change, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '', '', '', '', '{}', '{"full_name": "Former colleague"}', now(), now());
  insert into public.memberships (id, organisation_id, user_id, role_id, status, joined_at, created_at, deleted_at, starts_on, ends_on)
  values (v_new, m.organisation_id, v_user, m.role_id, 'suspended', m.joined_at, m.created_at, m.deleted_at, m.starts_on, m.ends_on);

  -- Where they worked: reports are per property and department, and it decides who may see them
  update public.employee_assignments set membership_id = v_new, job_title = null where membership_id = m.id;

  -- Planned and worked hours. A shift that was theirs once and went to a colleague still says so in its versions.
  update public.shift_history h set membership_id = case when h.membership_id = m.id then v_new else h.membership_id end,
    before = private.shift_details_nameless(h.before, m.id, v_new), after = private.shift_details_nameless(h.after, m.id, v_new)
  where h.organisation_id = m.organisation_id and (h.membership_id = m.id or h.before ->> 'membership_id' = m.id::text or h.after ->> 'membership_id' = m.id::text
    or h.shift_id in (select s.id from public.shifts s where s.membership_id = m.id));
  update public.shifts s set membership_id = case when s.membership_id = m.id then v_new else s.membership_id end, notes = case when s.membership_id is distinct from m.id then s.notes end,
    published_version = private.shift_details_nameless(s.published_version, m.id, v_new), previous_version = private.shift_details_nameless(s.previous_version, m.id, v_new)
  where s.organisation_id = m.organisation_id and (s.membership_id = m.id or s.published_version ->> 'membership_id' = m.id::text or s.previous_version ->> 'membership_id' = m.id::text);
  update public.rota_publications p set snapshot = private.shift_details_nameless(p.snapshot, m.id, v_new) where p.organisation_id = m.organisation_id and strpos(p.snapshot::text, m.id::text) > 0;
  update public.rota_change_notices set membership_id = v_new where membership_id = m.id;
  update public.time_entries set membership_id = v_new, manager_note = null, in_latitude = null, in_longitude = null, in_accuracy_m = null, in_distance_m = null,
    out_latitude = null, out_longitude = null, out_accuracy_m = null, out_distance_m = null where membership_id = m.id;
  update public.time_entry_reopenings set reason = '---', manager_note = null where entry_id in (select t.id from public.time_entries t where t.membership_id = v_new);

  -- Leave and sickness that was approved: the kind and the days, never the reason. A request that was refused, taken back or never answered goes.
  update public.leave_requests set membership_id = v_new, note = null, decision_note = null, internal_note = null
  where membership_id = m.id and status = 'approved';

  -- What an hour cost. Read only through the pay functions (pay.manage and two-step sign-in), as before.
  update private.pay_rates set membership_id = v_new, note = null where membership_id = m.id;
  update private.rota_contract_history set membership_id = v_new where membership_id = m.id;
  update public.rota_people set membership_id = v_new, wtr_opt_out = false, opt_out_signed_on = null, leave_days = null, leave_hours = null where membership_id = m.id;
  insert into public.staff_profiles (membership_id, organisation_id, employment_type, start_date)
  select v_new, sp.organisation_id, sp.employment_type, sp.start_date from public.staff_profiles sp where sp.membership_id = m.id;
  update public.memberships set starts_on = m.starts_on where id = v_new and starts_on is distinct from m.starts_on;
  -- Employer National Insurance depends on being under 21 (an apprentice under 25) on the last day of a month. So the month of birth, never the day,
  -- and only of somebody who was that young when they started.
  insert into private.staff_personal (membership_id, organisation_id, date_of_birth)
  select v_new, pd.organisation_id,
         case when to_char(pd.date_of_birth, 'MM-DD') = '02-29' then pd.date_of_birth + 1 else date_trunc('month', pd.date_of_birth)::date end
  from private.staff_personal pd left join public.staff_profiles sp on sp.membership_id = pd.membership_id
  where pd.membership_id = m.id and pd.date_of_birth > v_first - case when sp.employment_type = 'apprentice' then interval '25 years' else interval '21 years' end;

  -- Money shared as tips stays as it was paid (without a colleague it would count as "still to pay another way"). The record itself keeps its own time.
  update private.tip_shares set membership_id = v_new, person = 'Former colleague' where membership_id = m.id;

  -- Spa figures per therapist, and how many people read a briefing, a procedure or an allergen sheet
  update public.spa_appointments set therapist_id = v_new where therapist_id = m.id;
  update public.briefing_acknowledgements set user_id = v_user where user_id = m.user_id and organisation_id = m.organisation_id;
  update public.sop_acknowledgements set user_id = v_user where user_id = m.user_id and organisation_id = m.organisation_id;
  update public.allergen_acknowledgements set user_id = v_user where user_id = m.user_id and organisation_id = m.organisation_id;
  return v_new;
end $$;
revoke all on function private.keep_nameless(uuid) from public, anon, authenticated;

-- Somebody's ids and name inside a value, at any depth. A name only as a whole value, and only where the key says that it is a person's name, so an ingredient or a dish
-- that is called like them keeps its name. Any of their names (p_all, a pet name too) goes next to their own id; without an id only p_names: full names and e-mail
-- addresses that nobody else here has. An e-mail address is emptied, and so is their payroll number.
create function private.json_nameless(p jsonb, p_old uuid, p_new uuid, p_old_user uuid, p_new_user uuid, p_names text[], p_all text[], p_name boolean default false) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v text; v_near boolean; v_theirs boolean;
begin
  case jsonb_typeof(p)
  when 'object' then
    -- v_near: they did or hold it; v_theirs: it is about them. A change in the audit log is {"old": …, "new": …}
    select coalesce(bool_or(true), false), coalesce(bool_or(e.key in ('membership_id', 'user_id')), false) into v_near, v_theirs
    from jsonb_each(p) e where array[e.value, e.value -> 'old', e.value -> 'new'] && array[to_jsonb(p_old), to_jsonb(p_old_user)];
    return (select coalesce(jsonb_object_agg(replace(replace(e.key, p_old::text, p_new::text), p_old_user::text, coalesce(p_new_user, p_new)::text),
      case when v_theirs and e.key = 'payroll_id' then 'null'::jsonb
        when e.key ~ '^(.*_)?by_name$|^(holder|actor|from|agreed)_name$|^signed_for_by$' then private.json_nameless(e.value, p_old, p_new, p_old_user, p_new_user, case when v_near then p_all else p_names end, p_all, true)
        when e.key ~ '^(full|preferred|legal|person)_name$|^(person|email)$' then private.json_nameless(e.value, p_old, p_new, p_old_user, p_new_user, case when v_theirs then p_all else p_names end, p_all, true)
        when e.key = 'name' and v_theirs then private.json_nameless(e.value, p_old, p_new, p_old_user, p_new_user, p_all, p_all, true)
        else private.json_nameless(e.value, p_old, p_new, p_old_user, p_new_user, p_names, p_all, p_name and e.key in ('old', 'new')) end), '{}') from jsonb_each(p) e);
  when 'array' then
    return (select coalesce(jsonb_agg(private.json_nameless(x.v, p_old, p_new, p_old_user, p_new_user, p_names, p_all) order by x.i), '[]') from jsonb_array_elements(p) with ordinality x(v, i));
  when 'string' then
    v := p #>> '{}';
    if p_name and v = any (p_names) then return case when strpos(v, '@') > 0 then 'null'::jsonb else '"Former colleague"'::jsonb end; end if;
    if v = p_old_user::text then return coalesce(to_jsonb(p_new_user), 'null'::jsonb); end if;
    return to_jsonb(replace(replace(v, p_old::text, p_new::text), p_old_user::text, coalesce(p_new_user, p_new)::text));
  else return p;
  end case;
end $$;
revoke all on function private.json_nameless(jsonb, uuid, uuid, uuid, uuid, text[], text[], boolean) from public, anon, authenticated;

-- Which rows of a table belong to business $1: by its own column, or by the record a row is part of. Null for a table that is not about a business.
create function private.rows_of_a_business(p_table regclass) returns text
language sql stable set search_path = '' as $$
  select case
    when p_table = 'public.organisations'::regclass then 'z.id = $1'
    when exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = p_table and a.attname = 'organisation_id' and not a.attisdropped) then 'z.organisation_id = $1'
    else (
      select format('exists (select 1 from %I.%I o where o.%I = z.%I and o.organisation_id = $1)', pk.relnamespace::regnamespace, pk.relname, pa.attname, ca.attname)
      from pg_catalog.pg_constraint f join pg_catalog.pg_class pk on pk.oid = f.confrelid
        join pg_catalog.pg_attribute ca on ca.attrelid = f.conrelid and ca.attnum = f.conkey[1] and ca.attnotnull
        join pg_catalog.pg_attribute pa on pa.attrelid = f.confrelid and pa.attnum = f.confkey[1]
      where f.conrelid = p_table and f.contype = 'f' and cardinality(f.conkey) = 1 and pk.oid <> 'public.memberships'::regclass
        and exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = pk.oid and a.attname = 'organisation_id' and not a.attisdropped)
      order by f.conname limit 1) end
$$;
revoke all on function private.rows_of_a_business(regclass) from public, anon, authenticated;

-- A pattern for a name as whole words: "Al" is not in "also" or "Alina".
create function private.whole_words(p text) returns text
language sql immutable set search_path = '' as $$ select '(^|[^[:alnum:]])' || regexp_replace(p, '([^[:alnum:][:space:]])', '\\\1', 'g') || '($|[^[:alnum:]])' $$;
revoke all on function private.whole_words(text) from public, anon, authenticated;

-- Takes an erased person out of everything else in one business, as if their account were deleted, whether or not they still work in another one.
-- Ids: every column of every table that belongs to the business, from the catalogue. What is deleted or emptied with an account is deleted or emptied here;
-- an id without a foreign key becomes the one of the colleague without a name. Names: the list below; a new column that holds a name fails erase_walk_test.sql.
create function private.forget_person(p_org uuid, p_old uuid, p_new uuid, p_old_user uuid, p_new_user uuid, p_names text[], p_all text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t record; c record; v_mine text; v_set text[]; v_any text[]; v_gone text[];
begin
  -- Names first, while the ids next to them still say whose they are. Without an id next to it, a full name or an e-mail address counts when nobody else here has it.
  for c in select * from (values
      ('public.deleted_members', 'deleted_by_name', 'deleted_by'), ('public.reg_licences', 'holder_name', 'holder_membership_id'),
      ('private.hr_case_people', 'name', 'user_id'), ('private.hr_case_handlers', 'name', 'user_id'), ('private.hr_case_steps', 'by_name', 'by_user'), ('private.hr_case_notes', 'by_name', 'by_user'),
      ('private.hr_case_messages', 'by_name', 'by_user'), ('private.hr_case_files', 'by_name', 'by_user'), ('private.hr_case_log', 'actor_name', 'actor_id'),
      ('private.hr_accidents', 'person_name', 'person_user'), ('private.hr_accident_changes', 'changed_by_name', 'changed_by'),
      ('private.hr_goals', 'by_name', 'by_user'), ('private.hr_goal_updates', 'by_name', 'by_user'), ('private.hr_meetings', 'by_name', 'by_user'), ('private.hr_meeting_notes', 'by_name', 'by_user'),
      ('private.hr_feedback', 'by_name', 'by_user'), ('private.hr_development_steps', 'by_name', 'by_user'), ('private.hr_development_steps', 'agreed_name', null), ('private.hr_successors', 'by_name', 'by_user'),
      ('private.hr_letters', 'signed_for_by', null), ('private.hr_letter_notes', 'by_name', null), ('private.hr_question_notes', 'by_name', null), ('private.hr_headcount_budgets', 'by_name', null),
      ('private.hr_thanks', 'from_name', 'from_membership_id'), ('private.hr_changes_people', 'name', 'user_id'), ('private.hr_changes_handlers', 'name', 'user_id'),
      ('private.hr_changes_notes', 'by_name', null), ('private.hr_changes_log', 'actor_name', 'actor_id'), ('private.tip_shares', 'person', 'membership_id')) x(tab, col, who)
  loop
    execute format('update %s z set %I = ''Former colleague'' where %s and %s', c.tab, c.col, private.rows_of_a_business(c.tab::regclass),
      case when c.who is null then format('z.%I = any ($3)', c.col) else format('(z.%1$I in ($2, $4) or z.%1$I is null and z.%2$I = any ($3))', c.who, c.col) end) using p_org, p_old, p_names, p_old_user;
  end loop;
  for c in select * from (values ('private.tip_steps', 'shares'), ('private.tip_requests', 'record'), ('private.hr_accident_changes', 'before'), ('private.pay_runs', 'rows'),
      ('public.reg_licence_events', 'snapshot'), ('public.reg_obligation_events', 'snapshot'), ('public.business_events', 'payload')) x(tab, col)
  loop
    execute format('update %1$s z set %2$I = private.json_nameless(z.%2$I, $2, $3, $4, $5, $6, $7) where %3$s and exists (select 1 from unnest(array[$2::text, $4::text] || $6) n where strpos(z.%2$I::text, n) > 0)',
      c.tab, c.col, private.rows_of_a_business(c.tab::regclass)) using p_org, p_old, p_new, p_old_user, p_new_user, p_names, p_all;
  end loop;

  for t in
    select k.oid, k.oid::regclass::text as name, format('%I.%I', k.relnamespace::regnamespace, k.relname) as q
    from pg_catalog.pg_class k
    where k.relkind in ('r', 'p') and not k.relispartition and k.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      and k.oid not in ('public.memberships'::regclass, 'public.audit_logs'::regclass, 'private.showcase_demo'::regclass)
    order by 2
  loop
    v_mine := private.rows_of_a_business(t.oid);
    if v_mine is null then continue; end if;
    v_set := '{}'; v_any := '{}'; v_gone := '{}';
    for c in
      select a.attname, a.atttypid, a.attnotnull,
        (select max(f.confdeltype::text) from pg_catalog.pg_constraint f where f.conrelid = t.oid and f.contype = 'f' and a.attnum = any (f.conkey) and f.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)) as with_account,
        exists (select 1 from pg_catalog.pg_constraint f where f.conrelid = t.oid and f.contype = 'f' and a.attnum = any (f.conkey)) as linked
      from pg_catalog.pg_attribute a where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attname not in ('id', 'organisation_id')
    loop
      if c.atttypid = 'uuid'::regtype then
        if c.with_account = 'c' then v_gone := v_gone || format('z.%I = $4', c.attname);
        elsif c.with_account in ('n', 'd') or not c.linked and not c.attnotnull and (t.name, c.attname) in (('business_events', 'actor_membership_id'),
            ('private.hr_case_people', 'user_id'), ('private.hr_changes_people', 'user_id'), ('private.hr_accidents', 'person_user')) then
          -- who did it, and who a case or an accident was about: emptied
          v_set := v_set || format('%1$I = nullif(nullif(z.%1$I, $4), $2)', c.attname); v_any := v_any || format('z.%I in ($2, $4)', c.attname);
        elsif not c.linked then
          v_set := v_set || format('%1$I = case z.%1$I when $2 then $3 when $4 then $5 else z.%1$I end', c.attname); v_any := v_any || format('z.%I in ($2, $4)', c.attname);
        end if;
      elsif c.atttypid = 'uuid[]'::regtype then
        v_set := v_set || format('%1$I = array_replace(array_replace(z.%1$I, $2, $3), $4, $5)', c.attname); v_any := v_any || format('z.%I && array[$2, $4]', c.attname);
      elsif c.atttypid = 'jsonb'::regtype then
        -- the one that approved records keep a name next to: no id at all
        v_set := v_set || format('%1$I = private.json_nameless(z.%1$I, $2, $3, $4, %2$s, ''{}'', ''{}'')', c.attname, case when t.name = 'ev_sheet_versions' then 'null' else '$5' end);
        v_any := v_any || format('strpos(z.%1$I::text, $2::text) > 0 or strpos(z.%1$I::text, $4::text) > 0', c.attname);
      elsif c.atttypid in ('text'::regtype, 'varchar'::regtype) then
        v_set := v_set || format('%1$I = replace(replace(z.%1$I, $2::text, $3::text), $4::text, $5::text)', c.attname);
        v_any := v_any || format('strpos(z.%1$I, $2::text) > 0 or strpos(z.%1$I, $4::text) > 0', c.attname);
      end if;
    end loop;
    if cardinality(v_gone) > 0 then execute format('delete from %s z where %s and (%s)', t.q, v_mine, array_to_string(v_gone, ' or ')) using p_org, p_old, p_new, p_old_user; end if;
    if cardinality(v_set) > 0 then execute format('update %s z set %s where %s and (%s)', t.q, array_to_string(v_set, ', '), v_mine, array_to_string(v_any, ' or ')) using p_org, p_old, p_new, p_old_user, p_new_user; end if;
  end loop;
end $$;
revoke all on function private.forget_person(uuid, uuid, uuid, uuid, uuid, text[], text[]) from public, anon, authenticated;

-- The audit log keeps that something was changed, when and what. Who did it is emptied: with an id, one line would lead to all others, and from there to an
-- approval that keeps a name. Of lines about the person only times, places and states stay; in all others their ids and name go.
create function private.blank_person_audit(p_org uuid, p_old uuid, p_new uuid, p_old_user uuid, p_new_user uuid, p_invitations uuid[], p_names text[], p_all text[]) returns void
language sql security definer set search_path = '' as $$
  with known as materialized (
    select a.id, a.entity_type, a.entity_id, a.changes ->> 'membership_id' = p_old::text as about
    from public.audit_logs a cross join lateral (select a.changes::text as v offset 0) c
    where a.organisation_id = p_org and (a.actor_id = p_old_user or a.entity_id in (p_old, p_old_user) or strpos(c.v, p_old::text) > 0 or strpos(c.v, p_old_user::text) > 0
      or exists (select 1 from unnest(p_names) n where strpos(c.v, to_jsonb(n)::text) > 0))
  ), named as materialized (
    select entity_type, entity_id from known where about and entity_id is not null
    union select z.t, p_old from unnest(array['memberships', 'staff_profiles', 'rota_people']) z(t)
    union select 'invitations', i from unnest(p_invitations) i
    union select 'shifts', s.id from public.shifts s where s.membership_id = p_new
    union select 'time_entries', t.id from public.time_entries t where t.membership_id = p_new
    union select 'leave_requests', r.id from public.leave_requests r where r.membership_id = p_new
    union select 'employee_assignments', e.id from public.employee_assignments e where e.membership_id = p_new
  ), lines as (
    select x.id, bool_or(x.about) as about from (
      select k.id, k.about is true as about from known k
      union all select a.id, true from named n join public.audit_logs a on a.entity_type = n.entity_type and a.entity_id = n.entity_id where a.organisation_id = p_org) x
    group by x.id
  )
  update public.audit_logs a set actor_id = nullif(a.actor_id, p_old_user), entity_id = case a.entity_id when p_old then p_new when p_old_user then p_new_user else a.entity_id end,
    changes = private.json_nameless(case when not l.about then a.changes else
      (select coalesce(jsonb_object_agg(c.key, c.value), '{}') from jsonb_each(a.changes) c
       where c.key = any (array['id', 'organisation_id', 'location_id', 'department_id', 'membership_id', 'shift_id', 'status', 'starts_at', 'ends_at', 'break_minutes', 'is_training',
         'clock_in_at', 'clock_out_at', 'starts_on', 'ends_on', 'leave_type_id', 'published_at', 'approved_at', 'deleted_at', 'created_at'])) end,
      p_old, p_new, p_old_user, null, 
      -- lines about food and suppliers: no name or address without their id next to it
      case when a.entity_type ~ '^(allergen|fnb|fs|st)_|^suppliers$' then '{}' else p_names end, p_all)
  from lines l where l.id = a.id
$$;
revoke all on function private.blank_person_audit(uuid, uuid, uuid, uuid, uuid, uuid[], text[], text[]) from public, anon, authenticated;

-- A change to somebody's staff record says whose it is, so that it can be found when they are erased (the table has no id of its own).
do $p$
declare
  d text := pg_get_functiondef('private.audit_row_change()'::regprocedure);
  was constant text := $q$case when row_data ? 'id' then (row_data ->> 'id')::uuid end,$q$;
begin
  if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then raise exception 'private.audit_row_change has changed: read it again.'; end if;
  execute replace(d, was, $q$case when row_data ? 'id' then (row_data ->> 'id')::uuid when tg_table_name in ('staff_profiles', 'rota_people') then (row_data ->> 'membership_id')::uuid end,$q$);
  -- Somebody erased left on the day they were deleted, not again tonight
  d := pg_get_functiondef('public.team_leavers(uuid, date, date)'::regprocedure);
  if (length(d) - length(replace(d, $q$al.action = 'delete'$q$, ''))) / length($q$al.action = 'delete'$q$) <> 1 then raise exception 'public.team_leavers has changed: read it again.'; end if;
  execute replace(d, $q$al.action = 'delete'$q$, $q$al.action = 'delete' and not exists (select 1 from public.memberships k where k.id = al.entity_id)$q$);
end $p$;

-- One person at a time: each is a transaction of its own, so nobody's work waits longer than one erasure. Who could not be erased is tried again the next night.
alter table public.deleted_members add column erase_tried_on date;
comment on column public.deleted_members.erase_tried_on is 'The last night on which erasing this person failed.';
drop function private.purge_deleted_members();
CREATE FUNCTION private.purge_deleted_members(p_most integer DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
  v_new uuid; v_new_user uuid; v_all text[]; v_own text[]; v_names text[];
  v_invitations uuid[];
  v_state text;
begin
  for r in
    select d.id, d.membership_id, d.user_id, d.organisation_id, d.full_name, d.email, d.deleted_at
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
      -- somebody who is invited back may still accept
      and not exists (select 1 from public.invitations i where i.organisation_id = d.organisation_id and lower(i.email) = lower(d.email) and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
      and (p_most is null or d.erase_tried_on is distinct from (now() at time zone 'Europe/London')::date)
    order by d.retain_until, d.id
    limit p_most
  loop
    begin
      -- v_all: their names and addresses. v_own: no colleague has that name, or a name with that word in it. v_names: of those, full names and addresses; they can be
      -- looked for without an id. A single word can't: it may be an ingredient, or part of another word
      select array_agg(distinct btrim(z.n)) into v_all from (
        select r.full_name union select r.email union select u.email from auth.users u where u.id = r.user_id
        union select unnest(array[p.full_name, p.preferred_name, private.person_name(p.preferred_name, p.full_name)]) from public.profiles p where p.id = r.user_id) z(n)
      where char_length(btrim(z.n)) > 1 and z.n <> 'Former colleague';
      v_all := coalesce(v_all, '{}');
      select coalesce(array_agg(z.n), '{}') into v_own from unnest(v_all) z(n) where not exists (
        select 1 from public.memberships k join public.profiles p on p.id = k.user_id where k.organisation_id = r.organisation_id and k.id <> r.membership_id and concat_ws(' | ', p.full_name, p.preferred_name) ~ private.whole_words(z.n));
      select coalesce(array_agg(z.n), '{}') into v_names from unnest(v_own) z(n) where z.n ~ '[ @]';
      -- what the reports count goes to a colleague without a name; everything else about the person goes with them
      perform set_config('taventra.erasing_person', 'on', true);
      v_new := private.keep_nameless(r.membership_id);
      select k.user_id into v_new_user from public.memberships k where k.id = v_new;
      -- old messages that name them are of no use any more: those that lead to them, those of the staff lists, and for a full name or address all others
      -- but the ones about dishes, stock, purchases and bills
      delete from public.notifications x using unnest(v_all) w where x.organisation_id = r.organisation_id and concat_ws(' | ', x.title, x.body) ~ private.whole_words(w)
        and (strpos(x.link, r.membership_id::text) > 0 or strpos(x.link, r.user_id::text) > 0 or w = any (v_own) and x.kind ~ '^(availability|hr|leave|people|rota|shift|time)\.'
          or w = any (v_names) and x.kind !~ '^(allergen|stock)\.|^finance\.(bill|purchase)');
      perform private.forget_person(r.organisation_id, r.membership_id, v_new, r.user_id, v_new_user, v_names, v_all);
      perform set_config('taventra.erasing_person', '', true);
      delete from public.memberships where id = r.membership_id; -- cascades to the archive row
      -- invitations have their name and address too, those that were never accepted as well
      with gone as (delete from public.invitations i where i.organisation_id = r.organisation_id
        and (i.accepted_by = r.user_id or lower(i.email) in (select lower(w) from unnest(v_all) w)) returning i.id)
      select coalesce(array_agg(g.id), '{}') into v_invitations from gone g;
      if not exists (select 1 from public.memberships where user_id = r.user_id)
         and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
        delete from auth.users where id = r.user_id;
      end if;
      perform private.blank_person_audit(r.organisation_id, r.membership_id, v_new, r.user_id, v_new_user, v_invitations, v_names, v_all);
      n := n + 1;
    -- "others" leaves out a statement that is cancelled: without it, one erasure past the job's time limit would be tried first in every run, for good
    exception when query_canceled or others then
      v_state := sqlstate;
      perform set_config('taventra.erasing_person', '', true);
      raise warning 'a deleted person could not be erased (%)', v_state;
      insert into private.app_faults as f (on_day, kind, route, digest, release, seen)
      values ((now() at time zone 'Europe/London')::date, 'part', 'Erasing deleted people', v_state, 'database', 1)
      on conflict (on_day, kind, route, digest) do update set seen = f.seen + 1, last_at = clock_timestamp();
      update public.deleted_members set erase_tried_on = (now() at time zone 'Europe/London')::date where id = r.id;
    end;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$function$;
revoke all on function private.purge_deleted_members(integer) from public, anon, authenticated;
-- One person per run, 32 a night, before the first shifts start. Looking through the whole log of a big business takes longer than an ordinary job may.
select cron.schedule('purge-deleted-people', '0,10,15,30,40,45,50,55 1-4 * * *', $$set statement_timeout to '10min'; select private.purge_deleted_members(1)$$);
