-- Taventra Hub · Roll back of 20270115100010_staff_emails_close_column.sql.
-- Signed-in people can read colleagues' email addresses directly again. No data changes and the app needs no other version.
grant select on public.profiles to authenticated;
