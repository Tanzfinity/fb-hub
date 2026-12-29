-- Taventra Hub · HR documents: one list of who has what (owner, 29/12/2026).
-- hr_documents_overview(): everybody still employed at the caller's properties (private.rls_hr_people), with the kinds and dates of
-- their documents. No titles, file names or files: those stay on the person's profile, where each look is
-- logged for that person. Same rule as there: hr.view and two-step sign-in (private.hr_can), and only people
-- in the caller's reach. Each call writes one line to the HR access log (view_document_list, no person).
-- One JSON value, so the API's 1,000-row limit cannot cut the list short.
-- Test: supabase/tests/hr_documents_overview_test.sql.
alter table private.hr_access_log drop constraint hr_access_log_action_check;
alter table private.hr_access_log add constraint hr_access_log_action_check check (action in
  ('view_details', 'reveal_ni', 'update_details', 'view_pay', 'set_pay', 'export_payroll', 'view_pay_list',
   'view_documents', 'add_document', 'open_document', 'remove_document', 'purge_document', 'view_document_list'));

create function public.hr_documents_overview(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not private.hr_can(p_org, 'hr.view') then
    raise exception 'You cannot see these documents.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'membership_id', m.id,
           'name', private.person_name(p.preferred_name, p.full_name),
           'employment_type', s.employment_type,
           'documents', coalesce(d.docs, '[]'::jsonb))
         order by lower(private.person_name(p.preferred_name, p.full_name)), m.id), '[]'::jsonb)
  into v_out
  from public.memberships m
  left join public.profiles p on p.id = m.user_id
  left join public.staff_profiles s on s.membership_id = m.id
  left join lateral (
    select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'uploaded_at', x.uploaded_at,
                                        'check_again_on', x.check_again_on, 'checked_on', x.checked_on)
                     order by x.uploaded_at desc, x.id) as docs
    from private.staff_documents x where x.membership_id = m.id
  ) d on true
  where m.organisation_id = p_org and m.deleted_at is null
    and (m.ends_on is null or m.ends_on >= private.org_today(p_org))
    and m.id in (select private.rls_hr_people('hr.view'));
  perform private.hr_log(p_org, null, 'view_document_list', jsonb_build_object('people', jsonb_array_length(v_out)));
  return v_out;
end;
$$;
revoke all on function public.hr_documents_overview(uuid) from public, anon;
grant execute on function public.hr_documents_overview(uuid) to authenticated;
