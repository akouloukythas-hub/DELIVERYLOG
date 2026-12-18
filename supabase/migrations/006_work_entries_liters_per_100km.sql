-- Consumption reading from the bike computer. Not derived from fuel_liters and km.
alter table public.work_entries
  add column if not exists liters_per_100km numeric(8, 2) not null default 0;
