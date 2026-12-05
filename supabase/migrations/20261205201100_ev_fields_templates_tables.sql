-- Taventra Hub · Events: extra sheet fields, their answers and sheet templates (05/12/2026).
--
--  * ev_fields: the business's own extra questions on a function sheet ("Cake", "Parking").
--    Names are unique among active fields (case-insensitive). Archived, never deleted.
--  * ev_event_field_values: an event's answer to a field; no answer is no row.
--  * ev_sheet_templates: a saved starting point (field answers and sheet lines, prices
--    included) that can be applied to an event.
-- Signed-in users have SELECT only: every write goes through SECURITY DEFINER functions
-- (later migrations). The "up to 50 active" limits are enforced there.

create table public.ev_fields (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  position integer not null default 0 check (position >= 0),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);
create unique index ev_fields_name_key on public.ev_fields (organisation_id, lower(btrim(name))) where archived_at is null;
create index ev_fields_org_idx on public.ev_fields (organisation_id);
create index ev_fields_created_by_idx on public.ev_fields (created_by);

create table public.ev_event_field_values (
  event_id uuid not null,
  field_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  value text not null check (char_length(btrim(value)) between 1 and 500),
  updated_at timestamptz not null default now(),
  primary key (event_id, field_id),
  foreign key (event_id, organisation_id) references public.ev_events (id, organisation_id) on delete cascade,
  foreign key (field_id, organisation_id) references public.ev_fields (id, organisation_id) on delete cascade
);
create index ev_event_field_values_org_idx on public.ev_event_field_values (organisation_id);
create index ev_event_field_values_field_idx on public.ev_event_field_values (field_id, organisation_id);

create table public.ev_sheet_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  event_type text check (event_type is null or event_type in
    ('wedding', 'private_dining', 'party', 'conference', 'meeting', 'funeral', 'christmas', 'other')),
  field_values jsonb not null default '{}'::jsonb check (jsonb_typeof(field_values) = 'object'),
  lines jsonb not null default '[]'::jsonb
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 200),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index ev_sheet_templates_name_key on public.ev_sheet_templates (organisation_id, lower(btrim(name))) where archived_at is null;
create index ev_sheet_templates_org_idx on public.ev_sheet_templates (organisation_id);
create index ev_sheet_templates_created_by_idx on public.ev_sheet_templates (created_by);

-- Audit log (the trigger handles deletes, so removed answers are recorded too)
create trigger ev_fields_audit after insert or update on public.ev_fields
  for each row execute function private.audit_row_change('organisation_id');
create trigger ev_event_field_values_audit after insert or update or delete on public.ev_event_field_values
  for each row execute function private.audit_row_change('organisation_id');
create trigger ev_sheet_templates_audit after insert or update on public.ev_sheet_templates
  for each row execute function private.audit_row_change('organisation_id');

alter table public.ev_fields enable row level security;
alter table public.ev_event_field_values enable row level security;
alter table public.ev_sheet_templates enable row level security;
revoke all on public.ev_fields, public.ev_event_field_values, public.ev_sheet_templates from anon, authenticated;
grant select on public.ev_fields, public.ev_event_field_values, public.ev_sheet_templates to authenticated;

comment on table public.ev_sheet_templates is
  'Saved function sheet starting points. Lines carry prices, so only events managers can read them.';
