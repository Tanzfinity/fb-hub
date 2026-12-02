-- F&B Hub · Rota views · A colour per department (from the design-system palette)
-- used on rota shifts, the day view, cover badges and the printed rota.

alter table public.departments
  add column colour text not null default 'slate'
  check (colour in ('teal', 'blue', 'violet', 'pink', 'red', 'orange', 'amber', 'green', 'slate'));

grant insert (colour) on public.departments to authenticated;
grant update (colour) on public.departments to authenticated;

-- Give existing departments a sensible colour from their kind.
update public.departments set colour = case kind
  when 'kitchen' then 'orange'
  when 'bar' then 'violet'
  when 'foh' then 'teal'
  when 'events' then 'green'
  when 'management' then 'red'
  when 'housekeeping' then 'blue'
  when 'reception' then 'pink'
  when 'maintenance' then 'amber'
  else 'slate' end;
