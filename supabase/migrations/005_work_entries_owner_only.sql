-- Only the shift owner can update or delete it.
-- user_id and workspace_id stay on the row that was inserted.

drop policy if exists work_entries_update_member on public.work_entries;
drop policy if exists work_entries_update_owner on public.work_entries;
create policy work_entries_update_owner
on public.work_entries
for update
using (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
)
with check (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);

drop policy if exists work_entries_delete_member on public.work_entries;
drop policy if exists work_entries_delete_owner on public.work_entries;
create policy work_entries_delete_owner
on public.work_entries
for delete
using (
  public.is_workspace_member(workspace_id)
  and user_id = public.requesting_user_uuid()
);

create or replace function public.work_entries_lock_identity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'work_entries.user_id is immutable';
  end if;
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'work_entries.workspace_id is immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists work_entries_lock_identity on public.work_entries;
create trigger work_entries_lock_identity
before update on public.work_entries
for each row
execute function public.work_entries_lock_identity();
