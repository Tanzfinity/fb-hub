-- Taventra Hub · A business, a property or a person's place in it is never deleted by accident (20270205100010), hotel figures stay, and holds are kept (20270205100030).
-- Rows made in this same transaction may go again, so the checks set created_at back first, as it is in real life.
-- Self-rolling-back. LOCAL HARNESS AND CI ONLY. Every check runs; the message lists all that fail.
do $t$
declare
  u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_d uuid; org_n uuid; loc uuid; loc_d uuid; m uuid; m2 uuid; r uuid; c1 uuid; c2 uuid; d uuid; n int; v text;
  passed int := 0; fails text[] := '{}';
begin
  insert into auth.users (id, email) values (u, 'bs1-' || sfx || '@example.test'), (u2, 'bs2-' || sfx || '@example.test');
  insert into public.organisations (name, slug, created_by) values ('Stays', 'bs-real-' || sfx, u) returning id into org;
  insert into public.organisations (name, slug, created_by) values ('Demo', 'bs-demo-' || sfx, u) returning id into org_d;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '1 day' where id = org_d;
  insert into public.locations (organisation_id, name) values (org, 'Stays One') returning id into loc;
  insert into public.locations (organisation_id, name) values (org_d, 'Demo One') returning id into loc_d;
  insert into public.roles (organisation_id, key, name) values (org, 'bs_stays', 'Stays role') returning id into r;
  insert into public.memberships (organisation_id, user_id, role_id, status) values (org, u, r, 'active')
    on conflict (organisation_id, user_id) do update set status = 'active' returning id into m;
  insert into public.memberships (organisation_id, user_id, role_id, status) values (org, u2, r, 'active') returning id into m2;
  update public.organisations set created_at = now() - interval '2 years' where id in (org, org_d);
  update public.locations set created_at = now() - interval '2 years' where id in (loc, loc_d);
  update public.memberships set created_at = now() - interval '2 years' where organisation_id in (org, org_d);

  -- 1. a real business: refused for the table's owner and for the service role, with a message that says what to do
  v := 'deleted';
  begin delete from public.organisations where id = org; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v like 'P0001 %is a real business%' then passed := passed + 1; else fails := fails || ('1 ' || v); end if;
  v := 'deleted';
  begin set local role service_role; delete from public.organisations where id = org; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  reset role;
  if v like 'P0001 %is a real business%' then passed := passed + 1; else fails := fails || ('2 ' || v); end if;

  -- 3. it can't be made a demo first, which the nightly clean-up would then delete
  v := 'changed';
  begin update public.organisations set is_demo = true, demo_expires_at = now() - interval '1 day' where id = org; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v like 'P0001 %can''t become a demo%' then passed := passed + 1; else fails := fails || ('3 ' || v); end if;

  -- 4. everything at once
  v := 'emptied';
  begin truncate public.organisations cascade; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v like 'P0001 %' then passed := passed + 1; else fails := fails || ('4 ' || v); end if;

  -- 5, 6. a property and a person's place, with everything that hangs on them
  v := 'deleted';
  begin delete from public.locations where id = loc; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v like 'P0001 %property%' then passed := passed + 1; else fails := fails || ('5 ' || v); end if;
  v := 'deleted';
  begin delete from public.memberships where id = m2; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v like 'P0001 %person%' then passed := passed + 1; else fails := fails || ('6 ' || v); end if;

  -- 7. a deleted person stays until the kept-until date, then the nightly job may erase them
  update public.memberships set deleted_at = now() - interval '11 years', status = 'suspended' where id = m2;
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, deleted_at, retain_until)
  values (org, m2, u2, 'Gone Person', now() - interval '11 years', current_date + 30);
  v := 'deleted';
  begin delete from public.memberships where id = m2; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v not like 'P0001 %person%' then fails := fails || ('7a ' || v); end if;
  update public.deleted_members set retain_until = current_date - 2 where membership_id = m2;
  perform private.purge_deleted_members();
  if not exists (select 1 from public.memberships where id = m2) then passed := passed + 1; else fails := fails || '7b still there after its time'::text; end if;

  -- 8. demos go as before, with their properties and people
  v := 'ok';
  begin delete from public.organisations where id = org_d; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v = 'ok' and not exists (select 1 from public.locations where id = loc_d) then passed := passed + 1; else fails := fails || ('8 ' || v); end if;

  -- 9. a demo that was bought is a real business
  insert into public.organisations (name, slug, created_by) values ('Bought', 'bs-bought-' || sfx, u) returning id into org_n;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '1 day' where id = org_n;
  update public.organisations set is_demo = false, demo_expires_at = null, created_at = now() - interval '40 days' where id = org_n;
  v := 'deleted';
  begin delete from public.organisations where id = org_n; exception when others then v := sqlstate || ' ' || sqlerrm; end;
  if v like 'P0001 %is a real business%' then passed := passed + 1; else fails := fails || ('9 ' || v); end if;

  -- 10. hotel figures stay: Finance counts old months from them
  insert into public.pms_daily_figures (organisation_id, location_id, day, source, inhouse_rooms) values (org, loc, current_date - 900, 'practice', 31);
  perform private.pms_purge();
  select count(*) into n from public.pms_daily_figures where location_id = loc and day = current_date - 900 and inhouse_rooms = 31;
  if n = 1 then passed := passed + 1; else fails := fails || '10 figures of 900 days ago were deleted'::text; end if;

  -- 11. a hold on a person keeps the closed case and the plan that name them; without it both go
  insert into private.hr_cases (organisation_id, kind, origin, opened_on, state, closed_on) values (org, 'grievance', 'handler', current_date - 4000, 'closed', current_date - 3900) returning id into c1;
  insert into private.hr_case_people (case_id, organisation_id, role, user_id, name) values (c1, org, 'witness', u, 'Held Person');
  insert into private.hr_changes (organisation_id, kind, opened_on, state, closed_on) values (org, 'other', current_date - 4000, 'closed', current_date - 3900) returning id into c2;
  insert into private.hr_changes_people (change_id, organisation_id, user_id, name) values (c2, org, u, 'Held Person');
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, m, 'A claim is open');
  perform private.hr_purge();
  select (select count(*) from private.hr_cases where id = c1) + (select count(*) from private.hr_changes where id = c2) into n;
  update private.hr_holds set released_at = now() where organisation_id = org;
  perform private.hr_purge();
  if n = 2 and not exists (select 1 from private.hr_cases where id = c1) and not exists (select 1 from private.hr_changes where id = c2) then passed := passed + 1;
  else fails := fails || format('11 kept %s of 2 while on hold, or kept afterwards', n); end if;

  -- 12. a new starter without a start date: the plan stays from the day they joined, and goes about 15 months later
  update public.memberships set starts_on = null, joined_at = now() - interval '20 days' where id = m;
  insert into public.ns_plans (organisation_id, membership_id) values (org, m);
  perform private.ns_purge(); select count(*) into n from public.ns_plans where membership_id = m;
  update public.memberships set joined_at = now() - interval '500 days' where id = m; perform private.ns_purge();
  if n = 1 and not exists (select 1 from public.ns_plans where membership_id = m) then passed := passed + 1; else fails := fails || format('12 %s plans after the first night', n); end if;

  -- 13. a department, and ways round: another day or another business on the row
  insert into public.departments (organisation_id, location_id, name, created_at) values (org, loc, 'Stays department', now() - interval '1 year') returning id into d;
  v := '';
  begin delete from public.departments where id = d; v := v || 'department deleted '; exception when others then if sqlerrm not like '%department of a real business%' then v := v || sqlerrm; end if; end;
  begin update public.organisations set created_at = now() where id = org; v := v || 'day of the business '; exception when raise_exception then null; end;
  begin update public.locations set created_at = now() where id = loc; v := v || 'day of the property '; exception when raise_exception then null; end;
  begin update public.memberships set organisation_id = org_n where id = m; v := v || 'business of the person '; exception when others then null; end;
  update public.locations set name = 'Renamed' where id = loc;
  if v = '' then passed := passed + 1; else fails := fails || ('13 ' || v); end if;

  -- 14. a deleted person on hold stays after the date as well
  update public.memberships set deleted_at = now() - interval '11 years', status = 'suspended' where id = m;
  insert into public.deleted_members (organisation_id, membership_id, user_id, full_name, deleted_at, retain_until) values (org, m, u, 'Held Person', now() - interval '11 years', current_date - 2);
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, m, 'A claim is open');
  v := 'deleted';
  begin delete from public.memberships where id = m; exception when raise_exception then v := 'stays'; end;
  if v = 'stays' then passed := passed + 1; else fails := fails || ('14 ' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'BUSINESS STAYS TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'BUSINESS STAYS TESTS PASSED (%/14)', passed;
end $t$;
