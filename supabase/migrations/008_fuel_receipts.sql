-- Fuel receipts scanned from gas stations, optionally linked to a work_entries shift.
-- Strict owner-only RLS (select/insert/update/delete) + immutable identity trigger.

create table if not exists public.fuel_receipts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  work_entry_id uuid references public.work_entries(id) on delete set null,

  receipt_date date not null,
  receipt_time time,
  station_name text,
  station_brand text,
  station_vat text,
  fuel_type text,

  liters numeric(12, 3) not null default 0 check (liters >= 0),
  price_per_liter numeric(12, 3) not null default 0 check (price_per_liter >= 0),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  payment_method text check (payment_method is null or payment_method in ('card', 'cash')),
  dedup_hash text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null
);

create index if not exists fuel_receipts_workspace_user_date_idx
  on public.fuel_receipts (workspace_id, user_id, receipt_date desc);

create index if not exists fuel_receipts_work_entry_idx
  on public.fuel_receipts (work_entry_id);

create index if not exists fuel_receipts_user_dedup_hash_idx
  on public.fuel_receipts (user_id, dedup_hash)
  where dedup_hash is not null;

drop trigger if exists trg_fuel_receipts_audit on public.fuel_receipts;
create trigger trg_fuel_receipts_audit
before insert or update on public.fuel_receipts
for each row
execute function public.set_audit_fields();

create or replace function public.fuel_receipts_lock_identity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'fuel_receipts.user_id is immutable';
  end if;
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'fuel_receipts.workspace_id is immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_fuel_receipts_lock_identity on public.fuel_receipts;
create trigger trg_fuel_receipts_lock_identity
before update on public.fuel_receipts
for each row
execute function public.fuel_receipts_lock_identity();

alter table public.fuel_receipts enable row level security;

drop policy if exists fuel_receipts_select_owner on public.fuel_receipts;
create policy fuel_receipts_select_owner
on public.fuel_receipts
for select
using (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);

drop policy if exists fuel_receipts_insert_owner on public.fuel_receipts;
create policy fuel_receipts_insert_owner
on public.fuel_receipts
for insert
with check (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);

drop policy if exists fuel_receipts_update_owner on public.fuel_receipts;
create policy fuel_receipts_update_owner
on public.fuel_receipts
for update
using (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
)
with check (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);

drop policy if exists fuel_receipts_delete_owner on public.fuel_receipts;
create policy fuel_receipts_delete_owner
on public.fuel_receipts
for delete
using (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);
