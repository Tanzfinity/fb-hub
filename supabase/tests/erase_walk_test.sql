-- Taventra Hub · Nothing leads back to somebody who was erased. The example business is built, one person gets a hand in a row of every table (approved, signed,
-- wrote, handled, was paid), they are erased, and every text, JSON and id column of every table is searched for their ids, names and e-mail address.
-- LOCAL HARNESS AND CI ONLY: it builds a whole business (about 30 s); never run it on live. Self-rolling-back. success → "ERASE WALK TESTS PASSED (12/12)".
do $t$
declare
  v_login uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); org uuid; org2 uuid; m record; r record; c record; rl uuid; m2 uuid; loc uuid; mn uuid; un uuid; twin uuid; mt uuid; dv uuid; tp uuid; cs uuid;
  fails text[] := '{}'; npass int := 0; ntotal int := 0; n bigint; k int; x text; q text; before text; after text; v_email text; v_links int; v_left text[]; v_handled text := ''; j jsonb;
  -- Kept on purpose: approved and issued records don't change (CLAUDE.md, SECURITY.md)
  v_kept constant text[] := array['allergen_dish_versions.approved_by_name', 'ev_sheet_versions.snapshot'];
begin
  if exists (select 1 from private.showcase_demo s join auth.users u on u.id = s.login_user_id where u.email not like '%.test') then
    raise exception 'ERASE WALK TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
  end if;

  -- W1 Every check that can refuse a change lets the erasure through, in a migration written later too
  ntotal := ntotal + 1;
  select string_agg(distinct p.proname, ', ') into x from pg_proc p join pg_trigger t on t.tgfoid = p.oid join pg_class k on k.oid = t.tgrelid
  where not t.tgisinternal and t.tgtype & 17 = 17 and k.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosrc ~* 'raise exception' and p.prosrc !~ $r$\n  if (tg_op = 'UPDATE' and )?current_setting\('taventra\.erasing_person', true\) = 'on' and session_user <> 'authenticator' then return new; end if;\n$r$
    and p.proname <> all (array['same_business', 'real_stays_real', 'bought_is_for_good', 'demo_keeps_colours', 'demo_stays_inside', 'protect_last_owner', 'protect_role_in_use',
        'guard_wage_totals', 'keep_demo_login_out', 'check_module_rules', 'check_entitlement_plan', 'membership_deleted_guard', 'department_name_once', 'workspace_templates_check', 'shared_demo_read_only']);
  if x is null then npass := npass + 1; else fails := fails || ('W1 refuse an erasure (add the line with taventra.erasing_person, see 20270206100010; it asks for the setting itself, because some checks run as somebody who may not open the schema private): ' || x); end if;

  -- W2 Every column that can hold a colleague's name is cleaned, or is known to hold something else
  ntotal := ntotal + 1;
  select string_agg(z.col, ', ') into x from (
    select k.oid::regclass::text || '.' || a.attname as col, format('%L, %L', k.relnamespace::regnamespace || '.' || k.relname, a.attname) as listed
    from pg_class k join pg_attribute a on a.attrelid = k.oid and a.attnum > 0 and not a.attisdropped
    where k.relkind in ('r', 'p') and not k.relispartition and k.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and a.atttypid in ('text'::regtype, 'varchar'::regtype)
      and private.rows_of_a_business(k.oid) is not null and a.attname ~ '(^|_)name$|(^|_)(by|person|holder|who|author|owner|contact|operator|assignee|witness|trainer)(_|$)|email'
      -- what things are called
      and not (a.attname = 'name' and k.relname !~ 'people|handlers|member|staff|person|log|notes')
  ) z
  where strpos((select prosrc from pg_proc where oid = 'private.forget_person(uuid,uuid,uuid,uuid,uuid,text[],text[])'::regprocedure), z.listed) = 0
    and z.col <> all (v_kept) and z.col <> all (array[
      -- goes with the person
      'deleted_members.full_name', 'deleted_members.email', 'invitations.full_name', 'invitations.email', 'private.staff_personal.legal_name', 'private.staff_personal.emergency_name', 'private.hr_letters.signed_name',
      -- guests, applicants, suppliers and other outsiders, with their own times
      'allergen_suppliers.contact', 'ev_documents.accepted_name', 'ev_enquiries.email', 'ev_event_details.contact_name', 'ev_event_details.email', 'mt_assets.contractor_name', 'mt_assets.contractor_email', 'suppliers.contact_name', 'suppliers.email',
      'private.hk_lost_owners.owner_name', 'private.hk_lost_owners.owner_contact', 'private.hr_applicants.email', 'private.hr_applicants.source_name', 'private.hr_applications.email', 'spa_appointments.guest_name', 'spa_bookings.guest_name',
      'spa_bookings.guest_email', 'spa_vouchers.buyer_name', 'spa_waitlist.guest_name', 'spa_waitlist.guest_email', 'private.hr_settings.outside_name', 'private.tip_periods.operator', 'private.demos.contact_name', 'private.demos.business_name',
      -- the business itself, things and choices
      'ev_invoice_settings.legal_name', 'ev_invoice_settings.email', 'ev_invoice_settings.bank_name', 'ev_sales_settings.seller_name', 'ev_sales_settings.email', 'ev_menus.file_name', 'deleted_members.role_name', 'fs_deliveries.supplier_name',
      'private.fin_bills.supplier_name', 'private.fin_purchase_orders.supplier_name', 'private.fin_purchase_quotes.supplier_name', 'private.fin_imports.file_name', 'private.fin_sources.owner', 'private.fin_cash_settings.hmrc_paid_by',
      'private.fin_cash_settings.vat_paid_by', 'private.hr_accidents.person_job', 'private.hr_benefits.who_for', 'private.hr_development.wants_name', 'private.hr_successors.position_name', 'private.hr_settings.tips_by', 'private.hr_settings.thanks_seen_by',
      'private.fin_links.external_name', 'private.fin_links.split_name', 'private.fin_links.all_at_name', 'private.fin_link_splits.option_name', 'private.fin_link_bills.supplier_name', 'private.fin_link_suppliers.contact_id', 'private.fin_links.renewing_by', 'private.jobs.locked_by', 'pms_connections.operator_code', 'spa_settings.online_contact_phone', 'spa_vouchers.paid_by', 'private.tip_periods.shared_by']);
  if x is null then npass := npass + 1; else fails := fails || ('W2 may hold a name (add it to private.forget_person, or here with the reason): ' || x); end if;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select z.u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', z.e || substr(z.u::text, 1, 8) || '@example.test', now(), '{}', jsonb_build_object('full_name', z.nm), now(), now()
  from (values (v_login, 'showcase-', 'Alex Taylor'), (uo, 'walk-o-', 'Olive Owner')) z(u, e, nm);
  insert into private.showcase_demo (login_user_id) values (v_login) on conflict (singleton) do update set login_user_id = excluded.login_user_id;
  set local client_min_messages = error;
  perform private.build_showcase_demo();
  set local client_min_messages = notice;
  select organisation_id into org from private.showcase_demo;
  select id into loc from public.locations where organisation_id = org order by id limit 1;
  -- a second business, where the second person works too
  insert into public.access_grants (email) select email from auth.users where id = uo on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select id into org2 from public.create_organisation('Other House', 'walk-' || substr(uo::text, 1, 8), '{restaurant}', 'Other Site');
  perform set_config('request.jwt.claims', '', true);

  -- a demo can't invite; a real business, which this stands for, can
  for r in select tgname from pg_trigger where tgrelid = 'public.invitations'::regclass and tgfoid = 'private.block_demo_invitations'::regproc loop
    execute format('drop trigger %I on public.invitations', r.tgname);
  end loop;

  for k in 1..2 loop
    select me.* into m from public.memberships me join public.roles ro on ro.id = me.role_id
    where me.organisation_id = org and me.status = 'active' and me.user_id <> v_login and ro.key = (array['general_manager', 'department_manager'])[k]
    order by (select count(*) from public.shifts s where s.membership_id = me.id) desc, me.id limit 1;
    update public.profiles set full_name = 'Zelda Uniquename' || k, preferred_name = 'Zelda' || k || 'pet' where id = m.user_id;
    select email into v_email from auth.users where id = m.user_id;

    if k = 2 then
      insert into public.memberships (organisation_id, user_id, role_id) select org2, m.user_id, ro.id from public.roles ro where ro.organisation_id = org2 and ro.key = 'general_manager' returning id into m2;
      insert into public.notifications (organisation_id, recipient_id, kind, title, body, link) values (org2, m.user_id, 'task.assigned', 'Zelda Uniquename2 has a task', 'x', '/app/x/staff/' || m2);
      insert into public.tasks (organisation_id, title, assignee_id, created_by) values (org2, 'Theirs', m.user_id, m.user_id);
      insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes) values (org2, m.user_id, 'update', 'memberships', m2, jsonb_build_object('approved_by', m.user_id, 'approved_by_name', 'Zelda Uniquename2'));
      -- somebody else here has the same name, and keeps it
      select me.user_id, me.id into twin, mt from public.memberships me where me.organisation_id = org and me.status = 'active' and me.user_id not in (v_login, m.user_id) order by me.id limit 1;
      update public.profiles set full_name = 'Zelda Uniquename2' where id = twin;
    end if;

    -- A hand in one row of every table that can say who
    v_links := 0;
    for r in
      select t.oid::regclass as t, a.attname, a.attname ~ 'membership_id' or exists (select 1 from pg_constraint f where f.conrelid = t.oid and f.contype = 'f' and a.attnum = any (f.conkey) and f.confrelid = 'public.memberships'::regclass) as mem
      from pg_class t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype
      where t.relkind in ('r', 'p') and not t.relispartition and t.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and private.rows_of_a_business(t.oid) is not null and a.attname <> 'organisation_id'
        and t.oid not in ('public.memberships'::regclass, 'private.showcase_demo'::regclass, 'public.deleted_members'::regclass)
        and (exists (select 1 from pg_constraint f where f.conrelid = t.oid and f.contype = 'f' and cardinality(f.conkey) <= 2 and a.attnum = any (f.conkey) and f.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.memberships'::regclass))
          or a.attname ~ '(_by|actor|actor_id|by_user|user_id|verifier|membership_id)$' and not exists (select 1 from pg_constraint f where f.conrelid = t.oid and f.contype = 'f' and a.attnum = any (f.conkey)))
    loop
      execute format('alter table %s disable trigger user', r.t);
      begin
        execute format('update %1$s z set %2$I = $2 where z.ctid = (select z.ctid from %1$s z where %3$s and z.%2$I is distinct from $2 offset %4$s limit 1)', r.t, r.attname, private.rows_of_a_business(r.t), k) using org, case when r.mem then m.id else m.user_id end;
        get diagnostics n = row_count; v_links := v_links + n;
      exception when integrity_constraint_violation then null; end;   -- one row per person, or a person that has to fit something else
      execute format('alter table %s enable trigger user', r.t);
    end loop;
    -- ... with their name next to it
    for r in select * from (values ('private.hr_goals', 'by_name', 'by_user'), ('private.hr_goal_updates', 'by_name', 'by_user'), ('private.hr_meetings', 'by_name', 'by_user'), ('private.hr_meeting_notes', 'by_name', 'by_user'), ('private.hr_feedback', 'by_name', 'by_user'),
        ('private.hr_case_people', 'name', 'user_id'), ('private.hr_case_handlers', 'name', 'user_id'), ('private.hr_case_notes', 'by_name', 'by_user'), ('private.hr_case_steps', 'by_name', 'by_user'), ('private.hr_case_files', 'by_name', 'by_user'),
        ('private.hr_case_log', 'actor_name', 'actor_id'), ('private.hr_accidents', 'person_name', 'person_user'), ('private.hr_accident_changes', 'changed_by_name', 'changed_by'), ('private.hr_thanks', 'from_name', 'from_membership_id'),
        ('public.reg_licences', 'holder_name', 'holder_membership_id'), ('public.allergen_dish_versions', 'approved_by_name', 'approved_by')) z(t, col, who) loop
      execute format('alter table %s disable trigger user', r.t);
      execute format('update %s set %I = $1 where %I in ($2, $3)', r.t, r.col, r.who) using 'Zelda Uniquename' || k, m.user_id, m.id;
      execute format('alter table %s enable trigger user', r.t);
    end loop;
    -- names with no id next to them (only when nobody else has the name)
    if k = 1 then
      for r in select * from (values ('private.hr_letters', 'signed_for_by'), ('private.hr_letter_notes', 'by_name'), ('private.hr_question_notes', 'by_name'), ('private.hr_headcount_budgets', 'by_name'), ('private.hr_changes_notes', 'by_name'), ('private.hr_development_steps', 'agreed_name')) z(t, col) loop
        execute format('alter table %s disable trigger user', r.t);
        begin execute format('update %1$s set %2$I = $1 where ctid = (select ctid from %1$s where %2$I is not null limit 1)', r.t, r.col) using 'Zelda Uniquename1';
        exception when integrity_constraint_violation then null; end;
        execute format('alter table %s enable trigger user', r.t);
      end loop;
    end if;
    -- tips, a licence's history, a closed case
    insert into private.tip_periods (organisation_id, location_id, place, month, part, pence, shared_by, way) select org, loc, 'x', date '2011-01-01' + (k || ' months')::interval, 1, 3000, 'we', 'hours'
    where not exists (select 1 from private.tip_periods t where t.organisation_id = org);
    select t.id into tp from private.tip_periods t where t.organisation_id = org order by t.id limit 1;
    insert into private.tip_steps (period_id, what, by_id, shares) values (tp, 'confirmed', m.user_id,
      jsonb_build_array(jsonb_build_object('person', 'Zelda Uniquename' || k, 'membership_id', m.id, 'pence', 1234), jsonb_build_object('person', 'Zelda Uniquename2', 'membership_id', mt, 'pence', 777)));
    update private.pay_runs p set rows = jsonb_build_array(jsonb_build_object('membership_id', m.id, 'full_name', 'Zelda Uniquename' || k, 'payroll_id', 'UNIQUEPAY9', 'pence', 1)) where p.id = (select p1.id from private.pay_runs p1 where p1.organisation_id = org and p1.state <> 'closed' limit 1);
    -- invited twice, once without an answer; messages to a manager about them; lines of the log
    insert into public.invitations (organisation_id, email, full_name, role_id, token_hash, accepted_at, accepted_by, expires_at, created_at)
    select org, z.e, 'Zelda Uniquename' || k, m.role_id, encode(sha256(convert_to(org::text || k || z.i, 'UTF8')), 'hex'), z.at, case when z.at is not null then m.user_id end, now() - interval '3000 days', now() - interval '3010 days'
    from (values (1, upper(v_email), null::timestamptz), (2, v_email, now() - interval '3005 days')) z(i, e, at);
    insert into public.notifications (organisation_id, recipient_id, kind, title, body, link, created_at)
    values (org, v_login, 'leave.request', 'Zelda' || k || 'pet asked for leave', null, '/app/x/rota/leave', now() - interval '3 days'), (org, v_login, 'leave.request', 'Leave', 'Zelda Uniquename' || k || ' asked', '/app/x/staff/' || m.id, now() - interval '3 days'),
           (org, v_login, 'walk.other', 'A colleague asked for leave', null, '/app/x/rota/leave', now() - interval '3 days');
    select v1.id into dv from public.allergen_dish_versions v1 where v1.organisation_id = org and v1.approved_by = m.user_id limit 1;
    insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes) values
      (org, m.user_id, 'insert', 'allergen_dish_versions', dv, jsonb_build_object('approved_by', m.user_id, 'approved_by_name', 'Zelda Uniquename' || k)),
      (org, v_login, 'update', 'tasks', gen_random_uuid(), jsonb_build_object('assignee_id', jsonb_build_object('old', m.user_id, 'new', null), 'title', 'Kept words'));

    update public.memberships set status = 'suspended', deleted_at = now() where id = m.id;
    insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, email, properties, retain_until) values (org, m.id, m.user_id, 'Zelda Uniquename' || k, v_email, '{}', current_date - 1);

    if k = 2 then
      before := '';
      for r in select t.oid, t.oid::regclass as t from pg_class t where t.relkind in ('r', 'p') and not t.relispartition and t.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and private.rows_of_a_business(t.oid) is not null order by 2 loop
        execute format('select coalesce(md5(string_agg(z::text, '''' order by z::text)), '''') from %s z where %s', r.t, private.rows_of_a_business(r.oid)) into x using org2; before := before || r.t || x || ' ';
      end loop;
    end if;

    -- W3, W8 Erased, whatever they had a hand in
    ntotal := ntotal + 1;
    n := private.purge_deleted_members();
    if n = 1 and v_links > 150 and not exists (select 1 from public.memberships where id = m.id) then npass := npass + 1; else fails := fails || format('W%s erased %s with %s links: %s', case k when 1 then 3 else 8 end, n, v_links, (select string_agg(digest, ',') from private.app_faults)); end if;

    -- W4, W9 Nowhere a trace: both ids, the names, the address, the payroll number
    ntotal := ntotal + 1; v_left := '{}';
    for r in select t.oid, t.oid::regclass as t, a.attname from pg_class t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
             where t.relkind in ('r', 'p') and not t.relispartition and t.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
               and a.atttypid in ('uuid'::regtype, 'uuid[]'::regtype, 'jsonb'::regtype, 'json'::regtype, 'text'::regtype, 'text[]'::regtype, 'varchar'::regtype) loop
      q := private.rows_of_a_business(r.oid);
      -- somebody who still works elsewhere keeps their account, and their name is a colleague's too
      execute format('select count(*) from %1$s z where %3$s and (strpos(z.%2$I::text, $2) > 0 or strpos(z.%2$I::text, $3) > 0 or strpos(lower(z.%2$I::text), $5) > 0 or strpos(z.%2$I::text, ''UNIQUEPAY9'') > 0 or strpos(z.%2$I::text, $6) > 0 or $4 and strpos(z.%2$I::text, ''Uniquename1'') > 0)',
        r.t, r.attname, case when k = 1 then '($1 is not null)' else coalesce(q, 'false and $1 is null') end) into n using org, m.id::text, m.user_id::text, k = 1, lower(v_email), 'Zelda' || k || 'pet';
      if n > 0 and r.t || '.' || r.attname = any (v_kept) then   -- a name may stay there, an id may not
        execute format('select count(*) from %1$s z where %3$s and (strpos(z.%2$I::text, $2) > 0 or strpos(z.%2$I::text, $3) > 0)', r.t, r.attname, case when k = 1 then '($1 is not null)' else coalesce(q, 'false and $1 is null') end) into n using org, m.id::text, m.user_id::text;
      end if;
      if n > 0 then v_left := v_left || (r.t || '.' || r.attname || ' ' || n); end if;
    end loop;
    if cardinality(v_left) = 0 then npass := npass + 1; else fails := fails || format('W%s still leads to them: %s', case k when 1 then 4 else 9 end, array_to_string(v_left, ', ')); end if;

    if k = 1 then
      -- W5 What keeps a name on purpose has it, and nothing leads from there to the colleague without a name: no id in the record, nobody in its lines of the log
      ntotal := ntotal + 1;
      select me.id, me.user_id into mn, un from public.memberships me join public.profiles p on p.id = me.user_id where me.organisation_id = org and p.full_name = 'Former colleague' and me.deleted_at is not null limit 1;
      if dv is not null and exists (select 1 from public.allergen_dish_versions v1 where v1.id = dv and v1.approved_by is null and v1.approved_by_name = 'Zelda Uniquename1')
         and not exists (select 1 from public.audit_logs a where a.entity_id = dv and (a.actor_id is not null and a.actor_id = un or strpos(a.changes::text, un::text) > 0 or strpos(a.changes::text, mn::text) > 0))
         and not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.actor_id = un)
         and not exists (select 1 from public.ev_sheet_versions s where strpos(s::text, un::text) > 0 or strpos(s::text, mn::text) > 0) then npass := npass + 1; else fails := fails || 'W5 an approved record leads to the colleague without a name'::text; end if;

      -- W6 The records themselves stay: tips as they were shared, what colleagues wrote down in the log, other messages
      ntotal := ntotal + 1;
      if exists (select 1 from private.tip_steps t, jsonb_array_elements(t.shares) e where t.period_id = tp and e ->> 'person' = 'Former colleague' and e ->> 'pence' = '1234')
         and exists (select 1 from private.tip_steps t, jsonb_array_elements(t.shares) e where t.period_id = tp and e ->> 'person' = 'Zelda Uniquename2' and e ->> 'pence' = '777')
         and exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'tasks' and a.changes ->> 'title' = 'Kept words' and a.actor_id = v_login)
         and exists (select 1 from public.notifications where organisation_id = org and kind = 'walk.other') then npass := npass + 1; else fails := fails || 'W6 a colleague''s record changed'::text; end if;

      -- W7 Somebody invited back is not erased before they had the chance to accept
      ntotal := ntotal + 1;
      select me.id, me.user_id, u.email into r from public.memberships me join auth.users u on u.id = me.user_id where me.organisation_id = org and me.status = 'active' and me.user_id <> v_login order by me.id desc limit 1;
      begin
        update public.memberships set status = 'suspended', deleted_at = now() where id = r.id;
        insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, email, properties, retain_until) values (org, r.id, r.user_id, 'Back Again', r.email, '{}', current_date - 1);
        insert into public.invitations (organisation_id, email, role_id, token_hash, expires_at) values (org, r.email, m.role_id, encode(sha256('back'), 'hex'), now() + interval '2 days');
        n := private.purge_deleted_members();
        raise exception 'x%', n using errcode = 'P0099';
      exception when sqlstate 'P0099' then if sqlerrm = 'x0' then npass := npass + 1; else fails := fails || ('W7 erased while invited back: ' || sqlerrm); end if; end;
    else
      -- W10 The other business is exactly as it was, and they can still work there
      ntotal := ntotal + 1; after := '';
      for r in select t.oid, t.oid::regclass as t from pg_class t where t.relkind in ('r', 'p') and not t.relispartition and t.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and private.rows_of_a_business(t.oid) is not null order by 2 loop
        execute format('select coalesce(md5(string_agg(z::text, '''' order by z::text)), '''') from %s z where %s', r.t, private.rows_of_a_business(r.oid)) into x using org2; after := after || r.t || x || ' ';
      end loop;
      if before = after and exists (select 1 from auth.users where id = m.user_id and email = v_email) and exists (select 1 from public.memberships where id = m2 and status = 'active') then npass := npass + 1;
      else fails := fails || 'W10 the other business changed'::text; end if;

      -- W11 A colleague with the same name keeps it, next to their own id (in the share added above: the demo's own tips can have them under their first name)
      ntotal := ntotal + 1;
      if (select full_name from public.profiles where id = twin) = 'Zelda Uniquename2'
         and (select count(*) from private.tip_steps t, jsonb_array_elements(t.shares) e where t.period_id = tp and e ->> 'membership_id' = mt::text and e ->> 'pence' = '777' and e ->> 'person' = 'Zelda Uniquename2') = 1 then npass := npass + 1;
      else fails := fails || 'W11 a colleague with the same name lost it'::text; end if;
    end if;
  end loop;

  -- W12 Nobody signed in can run any part of it
  ntotal := ntotal + 1;
  select string_agg(p.proname, ', ') into x from pg_proc p where p.pronamespace = 'private'::regnamespace
    and p.proname in ('purge_deleted_members', 'keep_nameless', 'forget_person', 'blank_person_audit', 'json_nameless', 'rows_of_a_business', 'shift_details_nameless', 'whole_words')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'));
  if x is null then npass := npass + 1; else fails := fails || ('W12 open to people who are signed in: ' || x); end if;

  if cardinality(fails) > 0 then raise exception E'ERASE WALK TESTS FAILED (%/%):\n  %', npass, ntotal, array_to_string(fails, E'\n  '); end if;
  raise exception 'ERASE WALK TESTS PASSED (%/%)', npass, ntotal;
end;
$t$;
