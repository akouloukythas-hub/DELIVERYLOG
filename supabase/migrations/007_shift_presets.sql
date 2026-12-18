-- User-owned shift presets. user_id is public.users.id (uuid), same as work_entries.
-- Clerk's text id stays on users.clerk_user_id; RLS uses requesting_user_uuid().

create table if not exists public.shift_presets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  start_time time not null,
  end_time time not null,
  duration_hours numeric(6, 2) generated always as (
    round(
      (
        extract(epoch from (
          case
            when end_time > start_time then end_time - start_time
            else (end_time - start_time) + interval '24 hours'
          end
        )) / 3600
      )::numeric,
      2
    )
  ) stored,
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint shift_presets_times_differ check (start_time <> end_time),
  constraint shift_presets_name_present check (char_length(btrim(name)) > 0),
  constraint shift_presets_color_hex check (color is null or color ~ '^#[0-9A-Fa-f]{6}$')
);

create index if not exists shift_presets_user_order_idx
  on public.shift_presets (user_id, sort_order, created_at);

alter table public.shift_presets enable row level security;

drop policy if exists shift_presets_select_owner on public.shift_presets;
create policy shift_presets_select_owner
on public.shift_presets
for select
using (user_id = public.requesting_user_uuid());

drop policy if exists shift_presets_insert_owner on public.shift_presets;
create policy shift_presets_insert_owner
on public.shift_presets
for insert
with check (user_id = public.requesting_user_uuid());

drop policy if exists shift_presets_update_owner on public.shift_presets;
create policy shift_presets_update_owner
on public.shift_presets
for update
using (user_id = public.requesting_user_uuid())
with check (user_id = public.requesting_user_uuid());

drop policy if exists shift_presets_delete_owner on public.shift_presets;
create policy shift_presets_delete_owner
on public.shift_presets
for delete
using (user_id = public.requesting_user_uuid());

alter table public.work_entries
  add column if not exists preset_id uuid references public.shift_presets(id) on delete set null;

alter table public.work_entries
  add column if not exists start_time time;

alter table public.work_entries
  add column if not exists end_time time;

create index if not exists work_entries_preset_id_idx
  on public.work_entries (preset_id);
