-- Taventra Hub · Phase 7B · Audits and inspections: module, permissions, tables, RLS.
--
-- Built the same way as the checklist engine (immutable template versions, append-only
-- answers with a device id so retries are safe, the latest answer per question counts),
-- with scoring on top:
--  * au_templates / au_template_versions / au_questions: scored audit templates with
--    sections, weights (1–10), critical questions and "photo needed when failed".
--    Publishing changes creates a new version; audits already done keep theirs.
--  * au_runs: one audit of a property. In progress → submitted (scored, read-only) →
--    approved by a manager who did not carry it out. Can be cancelled while in progress.
--  * au_answers: pass / fail / not applicable, note, photo, and for a fail the owner and
--    due date of the corrective action.
--  * au_actions: every failed point becomes a corrective action with an owner and a due
--    date when the audit is submitted.
-- Signed-in users have SELECT only: every write goes through the SECURITY DEFINER
-- functions in the next migration. RLS uses the set-based private.rls_* helpers.

-- Module and permissions -----------------------------------------------------------
update public.modules
  set status = 'available', depends_on = '{}',
      description = 'Scored audit templates, walk-round audits on a phone, corrective actions with owners and due dates, approval and score trends.'
  where key = 'audits';

insert into public.permissions (key, module_key, description) values
  ('audits.conduct', 'audits', 'Carry out audits and see audit results at their properties'),
  ('audits.manage', 'audits', 'Build audit templates, approve audits and manage corrective actions')
on conflict (key) do nothing;

-- Supervisors and managers carry out audits; the people who set up checks manage them.
insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'audits.conduct' from public.role_template_permissions where permission_key = 'actions.resolve'
union
select role_key, 'audits.manage' from public.role_template_permissions where permission_key = 'checklists.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('audits.conduct', 'audits.manage')
on conflict do nothing;

-- Templates ---------------------------------------------------------------------------
create table public.au_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid, -- null = every property
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text check (description is null or char_length(description) <= 1000),
  category text not null default 'other' check (category in
    ('brand_standards', 'food_hygiene', 'health_safety', 'bar_cellar', 'housekeeping', 'other')),
  pass_mark smallint not null default 80 check (pass_mark between 0 and 100),
  frequency text not null default 'monthly' check (frequency in
    ('none', 'weekly', 'fortnightly', 'monthly', 'quarterly')),
  current_version_id uuid,
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.au_templates is
  'Audit templates written by the business. A practice audit score does not predict an official inspection result.';

create table public.au_template_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  template_id uuid not null,
  version_no integer not null check (version_no > 0),
  pass_mark smallint not null check (pass_mark between 0 and 100),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version_no),
  unique (id, organisation_id),
  unique (id, template_id),
  foreign key (template_id, organisation_id) references public.au_templates (id, organisation_id) on delete cascade
);

alter table public.au_templates
  add foreign key (current_version_id) references public.au_template_versions (id) on delete set null;

create table public.au_questions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version_id uuid not null,
  position integer not null check (position >= 0),
  section text not null check (char_length(btrim(section)) between 1 and 80),
  label text not null check (char_length(btrim(label)) between 2 and 300),
  guidance text check (guidance is null or char_length(guidance) <= 500),
  weight smallint not null default 1 check (weight between 1 and 10),
  critical boolean not null default false,
  photo_on_fail boolean not null default false,
  unique (version_id, position),
  unique (id, organisation_id),
  unique (id, version_id),
  foreign key (version_id, organisation_id) references public.au_template_versions (id, organisation_id) on delete cascade
);

-- Audits --------------------------------------------------------------------------------
create table public.au_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  template_id uuid not null,
  version_id uuid not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'approved', 'cancelled')),
  client_id uuid,
  started_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  summary text check (summary is null or char_length(summary) <= 2000),
  points_possible integer check (points_possible is null or points_possible >= 0),
  points_scored integer check (points_scored is null or points_scored >= 0),
  score_pct numeric(5, 2) check (score_pct is null or score_pct between 0 and 100),
  pass_mark smallint check (pass_mark is null or pass_mark between 0 and 100),
  critical_failed boolean,
  passed boolean,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  approval_note text check (approval_note is null or char_length(approval_note) <= 1000),
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz,
  unique (id, organisation_id),
  unique (organisation_id, client_id),
  check ((status in ('submitted', 'approved')) = (submitted_at is not null)),
  check ((status = 'approved') = (approved_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (template_id, organisation_id) references public.au_templates (id, organisation_id) on delete cascade,
  foreign key (version_id, template_id) references public.au_template_versions (id, template_id)
);
comment on table public.au_runs is
  'One audit of a property. Submitted and approved audits are never changed.';

create table public.au_answers (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique, -- generated on the device; a retry is ignored
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  run_id uuid not null,
  question_id uuid not null,
  result text not null check (result in ('pass', 'fail', 'na')),
  note text check (note is null or char_length(note) <= 1000),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  action_owner uuid references public.profiles (id) on delete set null,
  action_due_on date,
  answered_by uuid references public.profiles (id) on delete set null,
  answered_at timestamptz not null default now(),
  received_at timestamptz not null default now(),
  check (result = 'fail' or (action_owner is null and action_due_on is null)),
  foreign key (run_id, organisation_id) references public.au_runs (id, organisation_id) on delete cascade,
  foreign key (question_id, organisation_id) references public.au_questions (id, organisation_id)
);

create table public.au_actions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  run_id uuid not null,
  question_id uuid not null,
  title text not null check (char_length(btrim(title)) between 2 and 300),
  details text check (details is null or char_length(details) <= 2000),
  critical boolean not null default false,
  assigned_to uuid references public.profiles (id) on delete set null,
  due_on date not null,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  closed_note text check (closed_note is null or char_length(closed_note) <= 2000),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, question_id),
  unique (id, organisation_id),
  check ((status = 'open') = (closed_at is null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (run_id, organisation_id) references public.au_runs (id, organisation_id) on delete cascade,
  foreign key (question_id, organisation_id) references public.au_questions (id, organisation_id)
);
comment on table public.au_actions is
  'Corrective actions from failed audit points. Records what the business did; it does not certify compliance.';

create index au_templates_org_idx on public.au_templates (organisation_id);
create index au_templates_location_idx on public.au_templates (location_id);
create index au_templates_current_version_idx on public.au_templates (current_version_id);
create index au_templates_created_by_idx on public.au_templates (created_by);
create index au_template_versions_template_idx on public.au_template_versions (template_id);
create index au_template_versions_org_idx on public.au_template_versions (organisation_id);
create index au_template_versions_created_by_idx on public.au_template_versions (created_by);
create index au_questions_version_idx on public.au_questions (version_id);
create index au_questions_org_idx on public.au_questions (organisation_id);
create index au_runs_org_status_idx on public.au_runs (organisation_id, status, submitted_at desc);
create index au_runs_location_idx on public.au_runs (location_id);
create index au_runs_template_idx on public.au_runs (template_id, location_id, submitted_at desc);
create index au_runs_version_idx on public.au_runs (version_id);
create index au_runs_started_by_idx on public.au_runs (started_by);
create index au_runs_approved_by_idx on public.au_runs (approved_by);
create index au_runs_cancelled_by_idx on public.au_runs (cancelled_by);
create index au_answers_run_idx on public.au_answers (run_id, question_id, answered_at desc);
create index au_answers_org_idx on public.au_answers (organisation_id);
create index au_answers_question_idx on public.au_answers (question_id);
create index au_answers_owner_idx on public.au_answers (action_owner);
create index au_answers_answered_by_idx on public.au_answers (answered_by);
create index au_answers_photo_idx on public.au_answers (photo_path) where photo_path is not null;
create index au_actions_org_status_idx on public.au_actions (organisation_id, status, due_on);
create index au_actions_location_idx on public.au_actions (location_id);
create index au_actions_question_idx on public.au_actions (question_id);
create index au_actions_assigned_idx on public.au_actions (assigned_to);
create index au_actions_closed_by_idx on public.au_actions (closed_by);
create index au_actions_photo_idx on public.au_actions (photo_path) where photo_path is not null;

-- Audit log --------------------------------------------------------------------------------
create trigger au_templates_audit after insert or update on public.au_templates
  for each row execute function private.audit_row_change('organisation_id');
create trigger au_template_versions_audit after insert on public.au_template_versions
  for each row execute function private.audit_row_change('organisation_id');
create trigger au_runs_audit after insert or update on public.au_runs
  for each row execute function private.audit_row_change('organisation_id');
create trigger au_actions_audit after insert or update on public.au_actions
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS: read only; writes go through the audit functions -----------------------
alter table public.au_templates enable row level security;
alter table public.au_template_versions enable row level security;
alter table public.au_questions enable row level security;
alter table public.au_runs enable row level security;
alter table public.au_answers enable row level security;
alter table public.au_actions enable row level security;
revoke all on public.au_templates, public.au_template_versions, public.au_questions,
  public.au_runs, public.au_answers, public.au_actions from anon, authenticated;
grant select on public.au_templates, public.au_template_versions, public.au_questions,
  public.au_runs, public.au_answers, public.au_actions to authenticated;

-- Templates: people who carry out or manage audits, for every property or one of theirs.
create policy "Auditors can view audit templates"
  on public.au_templates for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('audits')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('audits.conduct')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('audits.manage')), false))
    and (location_id is null
         or coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Auditors can view template versions"
  on public.au_template_versions for select to authenticated
  using (template_id in (select t.id from public.au_templates t));
-- Questions are also readable for an audit or action the person can see (an action
-- owner sees the question behind their action).
create policy "Auditors can view audit questions"
  on public.au_questions for select to authenticated
  using (
    version_id in (select v.id from public.au_template_versions v)
    or id in (select a.question_id from public.au_actions a)
  );

-- Audits: auditors and managers at the property.
create policy "Auditors can view audits at their properties"
  on public.au_runs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('audits')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('audits.conduct')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('audits.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "People who can see an audit can view its answers"
  on public.au_answers for select to authenticated
  using (run_id in (select r.id from public.au_runs r));

-- Corrective actions: everyone who can see the audit, and the person who owns the action.
create policy "Auditors and owners can view corrective actions"
  on public.au_actions for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('audits')), false)
    and (assigned_to = (select auth.uid()) or run_id in (select r.id from public.au_runs r))
  );

-- Private photo bucket: {organisation_id}/{user_id}/{uuid}.jpg -----------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audit-photos', 'audit-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Auditors and action owners can upload audit photos to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'audit-photos'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'audits')
    and (private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'audits.conduct')
         or private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'audits.manage')
         or exists (select 1 from public.au_actions a
                    where a.organisation_id = private.try_uuid((storage.foldername(name))[1])
                      and a.assigned_to = (select auth.uid()) and a.status = 'open'))
  );

create policy "People who can see an audit answer or action can view its photo"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'audit-photos'
    and (exists (select 1 from public.au_answers x where x.photo_path = storage.objects.name)
         or exists (select 1 from public.au_actions x where x.photo_path = storage.objects.name))
  );
