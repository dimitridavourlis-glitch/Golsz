# Owner runbook: the steps only you can do

Everything here needs a login an agent does not have (Supabase, Vercel, Stripe). Each step says how
to confirm it worked. Names only: never paste a secret into this file, a commit or a chat.

This file is removed from the served site at deploy time (`tools/unpublish-internal.cjs`).

## 1. Find out what is actually applied (DONE 2026-10-22: 158, 159, 160 and 026 all read true)

Paste `supabase-probe-migration-state.sql` into the Supabase SQL Editor and run it. One row per
check, with an `applied` column. It writes nothing.

- Any `false` in the 158, 159 or 160 rows: run those migrations, **in numeric order**
  (158, then 159, then 160). 160 re-creates `get_public_passport(uuid)`, which 158 also defines;
  running 158 after 160 silently undoes 160.1.
- All `true`: edit `supabase-schema.sql` (the 158 "pending" note near line 6447, and the 160 block
  at the end) to say so, then commit.

## 2. Run migration 160 (DONE 2026-10-22, confirmed by the probe)

Paste `supabase-migration-160-passport-parity-and-append-only.sql` and run it once. It is one
transaction and idempotent. Then run the probe again: rows 160.1 and 160.2 must read `true`.
The file's own verification block (bottom of the file) has the manual checks.

## 3. Rotate the push-webhook secret (DONE 2026-10-22 and verified; the text below is how to do it again)

The old value is dead once rotated, so the history stops mattering. Do steps a to d within a
couple of minutes: between b and c, new pushes are rejected (notifications only, nothing is lost
from the database).

a. Make a new value locally: `openssl rand -hex 32`. Keep it in your password manager.
b. Vercel, Project, Settings, Environment Variables: set `SUPABASE_WEBHOOK_SECRET` (Production) to
   the new value, then redeploy (a variable change takes effect only on a new deployment).
c. Open `supabase-migration-026-push-webhook-triggers.sql` locally, replace
   `REPLACE_WITH_SUPABASE_WEBHOOK_SECRET` with the new value, paste into the SQL Editor, run.
   **Do not save or commit the substituted file.**
d. Prove it: from one test account send a message to another and confirm the push arrives.
   Then run the probe: row 41 must be `true`. (It cannot tell you the secret *matches*; only
   step d does.)

## 4. Prove payments with one real purchase

Per `CLAUDE.md` § Current state: buy Basic (about CA$9), then in Stripe check the webhook
destination's Event deliveries show Total 1 / Failed 0, confirm `profiles.plan` flips, then cancel
in the customer portal to exercise the downgrade. Until then, payments are unproven.

## 5. Settle the signup bot-check state (DONE 2026-10-22: CAPTCHA is DISABLED in Supabase, site key empty, so they agree and privacy.html is accurate; the open question is whether to turn bot protection on before launch)

The code supports Cloudflare Turnstile but `TURNSTILE_SITE_KEY` in `golsz-app.html` is empty.
Supabase dashboard, Authentication, Attack Protection (CAPTCHA): is it on?

- **Off, and the key empty:** consistent. `privacy.html` ("not active") is correct.
- **On, and the key empty:** every signup is rejected for lack of a token. That is an outage;
  fix it first.
- **Off, but you want it:** set the key and Supabase's CAPTCHA together, and update `privacy.html`.

## 6. Counsel

Send `LEGAL-REVIEW-BRIEF.md` and run its three read-only count queries first. Under-18 managed
profiles are switched off today, so the live-product questions (French terms, Law 25, health
information, AI providers, withdrawal at checkout) matter more than parental consent.

## 7. Moderation queue (a launch blocker the guard skill still lists)

`select count(*) from moderation_queue where resolved_at is null;` Real reported content on a
platform that once admitted minors waits there until someone reviews it.

## 8. Admin two-step sign-in and admin roles (branch `admin-mfa-roles`)

Built, tested, not on `main`: a gate that could lock the only admin out should not ship before you
are ready. Order matters; each step says what to check.

a. **(DONE 2026-10-22: TOTP reads Enabled.) Enable TOTP in Supabase** (Authentication, Multi-Factor; newer dashboards list it under Sign In /
   Providers). If it is off, the panel will say so in step d instead of opening.
b. **(DONE 2026-10-22, verified: your account is the one owner.) Run migration 161** in the SQL Editor (roles). It is safe before or after the code ships: until it
   runs, every admin is treated as an owner, exactly as today. Run the probe: rows 161.1 to 161.3 `true`.
   Your admin account becomes an owner automatically.
c. **Merge the branch** to `main` (that deploys it). The first time you open the Admin Panel it asks you
   to set up an authenticator. Scan the QR code with 1Password, Google Authenticator or Authy, enter the
   6-digit code. **Also save the text key shown under the QR code in your password manager**: it is your
   backup if the phone is lost.
d. **Test it.** Sign out, sign in with the password only, open the Admin Panel: it must ask for a code and
   show nothing until you give it.
e. **Only now run migration 162.** It makes the database itself refuse admin rights to a session without
   the second factor. Run the probe: row 60 `true`. Do not run 162 earlier: before you enrol, it turns
   you into an ordinary user. Lost authenticator: the recovery SQL is in 162's header.
f. **Optional: prove the roles.** Make a throwaway second admin (it starts as a moderator), sign in as
   them, and run the checks in 161's verification block: they cannot change a plan, grant admin or delete
   an account; they can ban, unban and review reports.

New admins are moderators. To create an owner from the SQL Editor:
`update profiles set is_admin = true, admin_role = 'owner' where id = '<uuid>';`

## 9. Prove an athlete's data stays theirs on the live database (AVA job 250)

The rules were proven in a test copy of the database. These three steps check that production behaves the same,
and close the two gaps the tests found. Do them in this order, after job 250 is on `main`, with one exception:
**apply 167 first, as soon as you read this** (`supabase-migration-167-no-self-promotion.sql`, with the checks in
its header). This repository is public, and 167's header and `tests/test_no_self_promotion.cjs` spell out the path
it closes: a signed-in athlete deletes their own profile row and inserts a new one with a paid plan and admin rights.
Whether production is open to it depends on a rule the repo has never read from production (the probe prints it),
and 167 is safe either way: it removes two permissions that nothing in the app or api/ uses, and it needs nothing
else from job 250. If you ran 167 first, step a expects one FAIL only, the `168 applied ...` row.

a. **Run the probe.** Paste all of `supabase-probe-data-ownership.sql` into the SQL Editor and run it. It only
   reads. It returns one row per check with PASS or FAIL and the evidence. Expected today: exactly two FAILs,
   the rows `167 applied ...` and `168 applied ...`; those two are the only expected FAILs. That expectation is the
   test copy's, and the test copy matches production only as far as the repo records it. The repo's own check,
   `tests/test_schema_file_covers_migrations.cjs`, guards this on every change: it fails whenever an applied
   migration left something (a function the app may call or that bypasses the access rules, a link to a person, an
   access rule on a table of people's data, a unique index, a column) that the repo's record of the database does not
   carry.
   It does not compare the inside of functions or rules word for word. So any other FAIL means the live database differs from the repo's
   record, not necessarily a hole: copy that row (check_name and evidence) into the next agent session, which
   finds the migration that explains it or reports it as a real gap. Do not change the database for it yourself.
   167 and 168 are still safe to apply.
b. **Apply 167, then 168** in the SQL Editor (`supabase-migration-167-no-self-promotion.sql`, then
   `supabase-migration-168-complete-erasure.sql`). Each header has a check to run before, a check to run after,
   and the rollback. **Never run a migration 166:** it was withdrawn (it would have reopened a pending parent
   link). Then run the probe again: the 167 and 168 rows should now read PASS, and so should
   `166 (withdrawn) has not run`; every row should read PASS. Any FAIL left is one of the other rows from step a:
   send it on the same way.
c. **Run the live check.** Make two throwaway athlete accounts on golsz.com (not admins, not linked to each
   other). As the second one, build a plan and ask Scout one question, so it has rows to protect. Then, in a
   terminal in the project folder, set the four variables (their values stay on your machine; the tool never
   prints them) and run the tool:
   `GOLSZ_ISOLATION_A_EMAIL=... GOLSZ_ISOLATION_A_PASSWORD=... GOLSZ_ISOLATION_B_EMAIL=... GOLSZ_ISOLATION_B_PASSWORD=... node tools/check-live-isolation.cjs`
   Every line should read PASS. It only touches those two accounts and signs both out at the end. A FAIL saying
   "inconclusive" means Supabase did not really answer that attempt (an outage, a rate limit): it proves nothing
   either way, so run the tool again later; only a full run of PASS lines counts. A FAIL saying
   "A WAS PROMOTED" means the first account got a plan or admin it should not have, which is a real hole: tell the
   next session. The tool sets it back by itself and says so; only if the line says it could not, reset it with
   `update profiles set plan = 'free', is_admin = false where id = '<id of account A>';`.
   Delete both accounts from Settings afterwards.
