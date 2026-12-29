-- Taventra Hub · /jobs/application is Taventra's own page (an applicant's link), so no business can take that name for its job page:
-- its page could never be opened (independent review of hiring). Test: supabase/tests/hr_hiring_review_test.sql (V1).
insert into private.hr_job_names (slug, organisation_id) values ('application', null) on conflict do nothing;
