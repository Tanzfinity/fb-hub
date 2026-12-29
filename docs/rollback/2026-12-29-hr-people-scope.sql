-- Taventra Hub · Rollback of 20270115200080_hr_people_scope.
-- Restores the previous definitions exactly as PostgreSQL printed them.
-- Roll back the later migrations of 29/12/2026 that use these functions first.
-- To apply the migration again, also remove 20270115200080 from supabase_migrations.schema_migrations.
begin;

drop function private.rls_hr_people(text);
drop function private.hr_can_person(uuid, text);
drop function private.covers_person(uuid);

commit;
