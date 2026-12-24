-- The settings pages (Modules, Roles) show these two descriptions. They still used the old name;
-- everywhere else in the app it is the Manager Assistant. Wording only: no access changes.
update public.modules
set description = 'Answers from your own SOPs for staff, and the Manager Assistant for today''s work. Practice mode works without any AI service.'
where key = 'assistant';

update public.permissions
set description = 'Ask the Manager Assistant about today''s work, using records they can already see'
where key = 'assistant.copilot';
