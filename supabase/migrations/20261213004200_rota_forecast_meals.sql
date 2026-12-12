-- Rota guests per meal: expected breakfast, lunch and dinner covers per day on the
-- demand forecast, for the rota's "Guests expected" row. Optional; the existing
-- daily total stays. Existing RLS (rota managers at the property) applies unchanged;
-- only the column grants for the new columns are added.
alter table public.rota_forecasts
  add column breakfast_covers integer check (breakfast_covers is null or breakfast_covers between 0 and 100000),
  add column lunch_covers integer check (lunch_covers is null or lunch_covers between 0 and 100000),
  add column dinner_covers integer check (dinner_covers is null or dinner_covers between 0 and 100000);

grant insert (breakfast_covers, lunch_covers, dinner_covers),
  update (breakfast_covers, lunch_covers, dinner_covers) on public.rota_forecasts to authenticated;
