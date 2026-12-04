-- One personal workspace per owner. Deduplicate first if concurrent syncs already created extras.

with ranked as (
  select
    id,
    owner_user_id,
    row_number() over (
      partition by owner_user_id
      order by created_at asc, id asc
    ) as rn
  from public.workspaces
  where type = 'personal'
    and owner_user_id is not null
),
dupes as (
  select r.id as dupe_id, k.id as keep_id
  from ranked r
  join ranked k
    on k.owner_user_id = r.owner_user_id
   and k.rn = 1
  where r.rn > 1
),
moved_entries as (
  update public.work_entries we
  set workspace_id = d.keep_id
  from dupes d
  where we.workspace_id = d.dupe_id
  returning we.id
),
merged_members as (
  insert into public.workspace_members (workspace_id, user_id, role)
  select d.keep_id, wm.user_id, wm.role
  from public.workspace_members wm
  join dupes d on d.dupe_id = wm.workspace_id
  on conflict (workspace_id, user_id) do nothing
  returning workspace_id
),
deleted_members as (
  delete from public.workspace_members wm
  using dupes d
  where wm.workspace_id = d.dupe_id
  returning wm.workspace_id
)
delete from public.workspaces w
using dupes d
where w.id = d.dupe_id;

create unique index if not exists workspaces_one_personal_per_owner
  on public.workspaces (owner_user_id)
  where type = 'personal' and owner_user_id is not null;
