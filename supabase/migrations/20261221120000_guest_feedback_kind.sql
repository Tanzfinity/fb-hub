-- Guest complaint and recovery log (21/12/2026): requests from guests are Issues of kind
-- guest_request, so they can be logged and resolved without counting as complaints.
alter table public.incident_reports drop constraint incident_reports_kind_check;
alter table public.incident_reports add constraint incident_reports_kind_check
  check (kind in ('maintenance', 'accident', 'guest', 'guest_request', 'stock', 'food_safety', 'security', 'other'));
