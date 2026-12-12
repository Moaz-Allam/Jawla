-- Supabase performance advisor (2026-12-12, lint 0001 unindexed_foreign_keys): the two foreign keys
-- to auth.users on public.cancellation_requests had no covering index, so deleting a user
-- (on delete set null) had to scan the whole table to find the rows to update.

create index cancellation_requests_requester_user_idx
  on public.cancellation_requests (requester_user_id);

create index cancellation_requests_decided_by_idx
  on public.cancellation_requests (decided_by);
