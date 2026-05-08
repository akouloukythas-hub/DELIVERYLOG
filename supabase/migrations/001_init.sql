-- WorkTrack Pro: initial schema + RLS (Clerk JWT)

create extension if not exists pgcrypto;

-- =========================
-- Helpers: Clerk JWT claims
-- =========================
create or replace function public.requesting_clerk_user_id()
returns text
language sql
stable
as $$
  select auth.jwt() ->> 'sub'
$$;

create or replace function public.requesting_clerk_org_id()
returns text
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'org_id', auth.jwt() ->> 'orgId')
$$;

create or replace function public.requesting_user_uuid()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select u.id
  from public.users u
  where u.clerk_user_id = public.requesting_clerk_user_id()
$$;

create or replace function public.is_workspace_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = public.requesting_user_uuid()
  )
$$;

-- =========
-- Core data
-- =========
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text not null unique,
  email text,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('personal', 'org')),
  clerk_org_id text unique,
  owner_user_id uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.work_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,

  date date not null,
  platform text,

  daily_wage numeric(12, 2) not null default 0,
  tips numeric(12, 2) not null default 0,
  hours numeric(10, 2) not null default 0,
  km numeric(12, 2) not null default 0,
  orders integer not null default 0,

  fuel_liters numeric(12, 3) not null default 0,
  fuel_price_per_liter numeric(12, 3) not null default 0,
  service_cost numeric(12, 2) not null default 0,
  fixed_cost numeric(12, 2) not null default 0,

  import_batch_id uuid,
  raw jsonb,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null
);

create index if not exists work_entries_workspace_date_idx
  on public.work_entries (workspace_id, date desc);

create index if not exists work_entries_workspace_platform_idx
  on public.work_entries (workspace_id, platform);

-- ============
-- Audit trigger
-- ============
create or replace function public.set_audit_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  v_user := public.requesting_user_uuid();

  if tg_op = 'INSERT' then
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := coalesce(new.updated_at, now());
    new.created_by := coalesce(new.created_by, v_user);
    new.updated_by := coalesce(new.updated_by, v_user);
  else
    new.updated_at := now();
    new.updated_by := v_user;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_work_entries_audit on public.work_entries;
create trigger trg_work_entries_audit
before insert or update on public.work_entries
for each row
execute function public.set_audit_fields();

-- ===
-- RLS
-- ===
alter table public.users enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.work_entries enable row level security;

-- users: client can read own row (needed for joins if you ever select it)
drop policy if exists users_select_self on public.users;
create policy users_select_self
on public.users
for select
using (clerk_user_id = public.requesting_clerk_user_id());

-- workspaces: only if member
drop policy if exists workspaces_select_member on public.workspaces;
create policy workspaces_select_member
on public.workspaces
for select
using (public.is_workspace_member(id));

-- workspace_members: only if member of that workspace
drop policy if exists workspace_members_select_member on public.workspace_members;
create policy workspace_members_select_member
on public.workspace_members
for select
using (public.is_workspace_member(workspace_id));

-- work_entries: CRUD allowed if member
drop policy if exists work_entries_select_member on public.work_entries;
create policy work_entries_select_member
on public.work_entries
for select
using (public.is_workspace_member(workspace_id));

drop policy if exists work_entries_insert_member on public.work_entries;
create policy work_entries_insert_member
on public.work_entries
for insert
with check (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);

drop policy if exists work_entries_update_member on public.work_entries;
create policy work_entries_update_member
on public.work_entries
for update
using (public.is_workspace_member(workspace_id))
with check (public.is_workspace_member(workspace_id));

drop policy if exists work_entries_delete_member on public.work_entries;
create policy work_entries_delete_member
on public.work_entries
for delete
using (public.is_workspace_member(workspace_id));

