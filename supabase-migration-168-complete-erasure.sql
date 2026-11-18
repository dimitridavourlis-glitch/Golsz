-- ============================================================
-- 168 — account deletion also removes the athlete's private events.
-- NOT YET APPLIED (written 2026-11-18, AVA job 250 t4).
--
-- WHY. An athlete's saved opportunities ("Add opportunity", AddToEventsModal)
-- are rows in events with visibility = 'private' and created_by = their id.
-- events.created_by references profiles(id) ON DELETE SET NULL, so when an
-- account is deleted (api/delete-account.js or the Admin Panel's delete, both
-- through admin_delete_profile_data() and then the Admin API) every private
-- event the athlete saved stays in the table with created_by = null: their
-- planning data, with no owner and no way for anyone to find or erase it.
-- privacy.html section 7 promises "your planning data" is deleted.
-- tests/test_account_erasure_in_postgres.cjs found it (live run: "leftovers on
-- live: events.created_by ... fixed by migration 168").
--
-- THE FIX. admin_delete_profile_data() keeps 027's five deletes and adds one:
-- delete the target's PRIVATE events. Public events (the admin-curated
-- directory) are not personal data and stay; the cascade still nulls their
-- created_by. Both delete paths call this function before the auth delete, so
-- one change covers both. Nothing references events by foreign key.
--
-- NOT DONE HERE. Private events already orphaned by accounts deleted before
-- this runs (created_by is null) cannot be traced to anyone. Removing them is
-- the owner's decision and cannot be undone, so it is not in this file:
--   delete from events where visibility = 'private' and created_by is null;
--
-- PRE-RUN CHECK:
--   -- the body today: 027's five deletes (scout_history, parent_links,
--   -- athletes, coaches, agents) and nothing else
--   select prosrc from pg_proc where proname = 'admin_delete_profile_data';
--   -- private events already without an owner (see NOT DONE HERE)
--   select count(*) from events where visibility = 'private' and created_by is null;
--
-- POST-RUN CHECK (true, false, false, true):
--   select prosrc like '%delete from events where created_by = p_target and visibility = ''private''%'
--     from pg_proc where proname = 'admin_delete_profile_data';
--   select has_function_privilege('anon', 'admin_delete_profile_data(uuid)', 'execute'),
--          has_function_privilege('authenticated', 'admin_delete_profile_data(uuid)', 'execute'),
--          has_function_privilege('service_role', 'admin_delete_profile_data(uuid)', 'execute');
--
-- ROLLBACK (exact SQL: 027's body; deleted accounts' private events would
-- again outlive them):
--   create or replace function admin_delete_profile_data(p_target uuid)
--   returns void language plpgsql security definer set search_path to 'public' as $$
--   begin
--     delete from scout_history where user_id = p_target;
--     delete from parent_links where athlete_id = p_target or parent_id = p_target;
--     delete from athletes where id = p_target;
--     delete from coaches where id = p_target;
--     delete from agents where id = p_target;
--   end;
--   $$;
--   revoke all on function admin_delete_profile_data(uuid) from public, authenticated, anon;
--   grant execute on function admin_delete_profile_data(uuid) to service_role;
--
-- HOW TO APPLY. Paste into the Supabase SQL Editor and run once. Idempotent.
-- ============================================================

create or replace function admin_delete_profile_data(p_target uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  delete from scout_history where user_id = p_target;
  delete from parent_links where athlete_id = p_target or parent_id = p_target;
  delete from athletes where id = p_target;
  delete from coaches where id = p_target;
  delete from agents where id = p_target;
  delete from events where created_by = p_target and visibility = 'private';
end;
$$;

revoke all on function admin_delete_profile_data(uuid) from public, authenticated, anon;
grant execute on function admin_delete_profile_data(uuid) to service_role;
