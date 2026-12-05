-- Taventra Hub · Events: index for the (event, organisation) foreign key on field answers (05/12/2026).
-- The primary key starts (event_id, field_id), which does not cover the composite foreign key
-- (event_id, organisation_id); catalogue_test.sql K7 requires an index that does.
create index ev_event_field_values_event_idx on public.ev_event_field_values (event_id, organisation_id);
