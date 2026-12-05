create table if not exists public.workspace_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  default_hourly_rate numeric(8, 2) not null default 0,
  holiday_hourly_rate numeric(8, 2) not null default 0,
  default_fuel_allowance numeric(8, 2) not null default 0,
  default_platform text,
  updated_at timestamptz not null default now()
);

alter table public.workspace_settings enable row level security;

drop policy if exists workspace_settings_select_member on public.workspace_settings;
create policy workspace_settings_select_member
on public.workspace_settings
for select
using (public.is_workspace_member(workspace_id));

drop policy if exists workspace_settings_insert_member on public.workspace_settings;
create policy workspace_settings_insert_member
on public.workspace_settings
for insert
with check (public.is_workspace_member(workspace_id));

drop policy if exists workspace_settings_update_member on public.workspace_settings;
create policy workspace_settings_update_member
on public.workspace_settings
for update
using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));
