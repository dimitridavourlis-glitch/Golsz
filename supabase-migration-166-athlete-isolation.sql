-- ============================================================
-- 166 — profiles_linked: a PENDING parent link no longer opens the child's
-- profile row (AVA job 250, found by tests/test_rls_athlete_isolation.cjs).
--
-- The gap: profiles_linked (migration 004) let the parent side of ANY
-- parent_links row read the child's whole profiles row (dob, plan, is_admin,
-- stripe_customer_id, availability_note, ...), approved or not. Any signed-in
-- adult can create a pending row with request_parent_link('<email>') and
-- learns only "true", so knowing another athlete's email was enough to read
-- their profile row. Every other table already required an APPROVED link
-- (is_parent_of() checks approved_at); profiles was the one exception.
--
-- The fix: the parent side needs approved_at is not null. The child side is
-- unchanged: the athlete still sees the name of whoever asked, which is what
-- they approve or deny on (FamilyAccess), and that person chose to ask.
-- Cost: a parent's own pending request shows no child name until approved
-- (FamilyAccess resolves names through profiles); the parent typed the email.
-- Additive in effect (one policy replaced, no data touched, no table locked
-- beyond the policy swap). The app does not depend on it.
--
-- PRE-RUN CHECK (expect one row whose qual has no approved_at; and how many
-- pending links currently open a child's profile row to the requester):
--   select polname, pg_get_expr(polqual, polrelid) from pg_policy
--   where polrelid = 'public.profiles'::regclass and polname = 'profiles_linked';
--   select count(*) from parent_links where approved_at is null;
--
-- POST-RUN CHECK (expect true):
--   select pg_get_expr(polqual, polrelid) like '%approved_at IS NOT NULL%'
--   from pg_policy
--   where polrelid = 'public.profiles'::regclass and polname = 'profiles_linked';
--
-- ROLLBACK (exact SQL, restores 004's policy and reopens the gap):
--   drop policy if exists profiles_linked on profiles;
--   create policy profiles_linked on profiles
--     for select using (
--       exists (select 1 from parent_links where parent_id = auth.uid() and athlete_id = profiles.id)
--       or exists (select 1 from parent_links where athlete_id = auth.uid() and parent_id = profiles.id)
--     );
-- ============================================================

drop policy if exists profiles_linked on profiles;
create policy profiles_linked on profiles
  for select using (
    exists (select 1 from parent_links
            where parent_id = auth.uid() and athlete_id = profiles.id and approved_at is not null)
    or exists (select 1 from parent_links
               where athlete_id = auth.uid() and parent_id = profiles.id)
  );
