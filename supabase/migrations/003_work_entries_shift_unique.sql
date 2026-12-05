-- One shift per workspace, user, date, and platform.
-- NULLS NOT DISTINCT so a missing platform still conflicts with another empty platform.
create unique index if not exists work_entries_shift_key
  on public.work_entries (workspace_id, user_id, date, platform)
  nulls not distinct;
