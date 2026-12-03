-- ============================================================
-- PROBE — does an athlete's data stay theirs on the LIVE database?
-- (AVA job 250, t6)
--
-- READ-ONLY. One SELECT over the catalogs (pg_class, pg_policies, pg_proc,
-- pg_trigger, pg_constraint, pg_attribute) and the privilege functions. It
-- writes nothing, reads no row of any user's data, and is safe to run any
-- number of times. It is NOT a migration.
--
-- WHY IT EXISTS. The database rules are tested in an in-memory Postgres
-- (tests/_pg.cjs), not against production. That test copy starts from
-- tests/fixtures/supabase-stand-in.sql, whose base policies, functions and
-- foreign keys are ASSUMED, NOT INTROSPECTED: they predate the migration
-- history. This probe asks the live database whether those assumptions, and
-- what the suites proved, hold there too.
--
-- HOW TO RUN. Paste the whole file into the Supabase SQL Editor and run it.
-- It returns one row per check: area, check_name, status (PASS or FAIL) and
-- the evidence. Migration 167 was applied on 2026-12-02, so its row
-- ('167 applied ...') should read PASS. Until migration 168 has run, its
-- row ('168 applied ...') is the ONLY expected FAIL; once it has run, every
-- row should read PASS. What a FAIL means, by area:
--   rls          a table holding people's rows has row level security off
--                (or is not on live): anyone with the public key could read it.
--   base policy  the live policy differs from what the test stand-in
--                assumes; the evidence prints the live text in full. If no
--                migration file explains it, copy it into
--                tests/fixtures/supabase-stand-in.sql and rerun the suites.
--   profile guard  protect_profile_columns() is off, or lets an athlete write
--                a column the repo protects (plan, is_admin, ...).
--   foreign key  an ON DELETE action differs from the one the erasure suite
--                proved complete; correct the stand-in or the schema file.
--   definer      a SECURITY DEFINER function (it bypasses RLS) is callable by
--                anon or authenticated without having been reviewed, or a
--                service-only one is callable by them.
--   migration    168 has not been run yet, or 167 was undone (run that
--                file; each header has its checks and rollback). 166 was
--                withdrawn and must never run: its row PASSes while it has not.
--
-- The lists below are checked against the suites by
-- tests/test_probe_data_ownership.cjs, which also runs this file in the
-- test database (all PASS with every migration, and in the live state, 167
-- applied, FAILs exactly the row of migration 168).
--
-- WHY ONLY 168. The expected values are the test database's, which
-- is built from supabase-schema.sql, so they are production's only as far as
-- that file carries the applied migrations. The guard that keeps the promise
-- honest is tests/test_schema_file_covers_migrations.cjs: on every change
-- (npm run check, the deploy gate) it reads every applied
-- supabase-migration-*.sql and fails when the schema file lacks what one left
-- behind: a SECURITY DEFINER or client-callable function with its grants, a
-- foreign key to a person with its ON DELETE action, a policy on a table
-- holding people's rows, a unique index, or a column (the profile guard
-- below reads every live profiles column). It does not compare function
-- bodies, policy text or plain indexes. The bodies this probe checks against
-- the test database's (protect_profile_columns(), admin_delete_profile_data())
-- are carried from the last applied migration that changed them (161.3, 027);
-- its other body checks are rules that the uncarried 126.9 bodies also meet
-- (is_parent_of() needs an approved link, admin functions check is_admin).
-- So a FAIL on live
-- other than 168's means the repo's record differs from production: first
-- grep supabase-migration-*.sql for the table, policy, key or function; if a
-- migration made it what live prints, carry that SQL verbatim into
-- supabase-schema.sql and rerun the suites. Only the stand-in's own base
-- tables, base policies, pre-004 is_parent_of() and on_auth_user_created are
-- corrected in tests/fixtures/supabase-stand-in.sql. If no migration explains
-- it, it is a live change nobody recorded: a finding for the owner.
-- ============================================================

with
-- Every table or view holding a person's rows: the sweep of
-- tests/test_rls_athlete_isolation.cjs (t2).
owned(name) as (values
  ('admin_action_log'), ('agents'), ('assessment_snapshots'), ('athlete_actions'), ('athlete_benchmarks'),
  ('athlete_diary_entries'), ('athlete_outcomes'), ('athlete_schedule'), ('athletes'), ('blocks'),
  ('coaches'), ('content_reports'), ('daily_activity'), ('development_plan_items'), ('development_plan_ticks'),
  ('error_log'), ('events'), ('follows'), ('hidden_conversations'), ('message_request_daily_usage'),
  ('message_requests'), ('messages'), ('moderation_appeals'), ('moderation_check_usage'), ('moderation_queue'),
  ('outreach_targets'), ('parent_links'), ('passport_share_tokens'), ('pathway_plan'), ('post_likes'),
  ('post_reports'), ('posts'), ('profiles'), ('public_profile_names'), ('push_subscriptions'),
  ('scout_conversation_summaries'), ('scout_daily_usage'), ('scout_history'), ('scout_memory'),
  ('scout_research_cache'), ('verification_requests')
),
-- The profiles columns an athlete may change on their own row: the trigger's
-- v_self_editable (161.3). plan is on it, then narrowed to "down to free".
self_editable(col) as (values
  ('full_name'), ('occupation'), ('avatar_url'), ('goal_text'), ('goal_defined'), ('goal_source'),
  ('goal_updated_at'), ('onboarding_conversion_shown'), ('passport_public'), ('plan')
),
-- Every other profiles column, plan included: the columns
-- tests/test_no_self_promotion.cjs (t3) forges, one UPDATE each.
protected_cols(col) as (values
  ('id'), ('role'), ('plan'), ('dob'), ('created_at'), ('is_minor'), ('pending_parent_email'), ('is_admin'),
  ('stripe_customer_id'), ('is_banned'), ('verified_tier'), ('ai_unlimited'), ('trust_score'),
  ('identity_verified'), ('free_ai_lifetime_used'), ('parent_managed'), ('payment_past_due'), ('scout_state'),
  ('scout_profile_ready'), ('scout_profile_confirmed_at'), ('scout_assessment'), ('scout_trial_started_at'),
  ('scout_trial_used'), ('full_access'), ('availability_status'), ('availability_since'),
  ('availability_expected_return'), ('availability_note'), ('admin_role'), ('current_period_end'),
  ('cancel_at_period_end')
),
-- The base policies tests/fixtures/supabase-stand-in.sql ASSUMES, as
-- Postgres prints them back (pg_policies), all PERMISSIVE. clubs_read is
-- 126.12's (supabase-schema.sql carries it; it replaced the stand-in's).
base_policy(tbl, policy, cmd, roles, using_expr, check_expr) as (values
  ('profiles', 'profiles_self', 'ALL', 'public', '((id = auth.uid()) OR is_parent_of(id))', '((id = auth.uid()) OR is_parent_of(id))'),
  ('athletes', 'athletes_rw', 'ALL', 'public', '((id = auth.uid()) OR is_parent_of(id))', '((id = auth.uid()) OR is_parent_of(id))'),
  ('scout_history', 'scout_history_read', 'SELECT', 'public', '((user_id = auth.uid()) OR is_parent_of(user_id))', ''),
  ('scout_history', 'scout_history_insert', 'INSERT', 'public', '', '(user_id = auth.uid())'),
  ('parent_links', 'parent_links_read', 'SELECT', 'public', '((parent_id = auth.uid()) OR (athlete_id = auth.uid()))', ''),
  ('clubs', 'clubs_read', 'SELECT', 'authenticated', 'true', '')
),
-- Every policy the test database has on those base tables. Policies are
-- OR'd, so one extra permissive policy on live can open a table.
base_table_policies(tbl, names) as (values
  ('athletes', 'athletes_read athletes_rw'),
  ('clubs', 'clubs_read'),
  ('parent_links', 'parent_links_approve parent_links_delete parent_links_read'),
  ('profiles', 'profiles_admin_read profiles_admin_write profiles_linked profiles_self'),
  ('scout_history', 'scout_history_delete scout_history_insert scout_history_read')
),
-- Every foreign key to a person, with the ON DELETE action
-- tests/test_account_erasure_in_postgres.cjs (t4) proved complete.
fk_expected(tbl, col, ref, on_delete) as (values
  ('admin_action_log', 'admin_id', 'public.profiles', 'SET NULL'),
  ('agents', 'id', 'public.profiles', 'NO ACTION'),
  ('assessment_snapshots', 'athlete_id', 'public.profiles', 'CASCADE'),
  ('athlete_actions', 'user_id', 'public.profiles', 'CASCADE'),
  ('athlete_benchmarks', 'user_id', 'public.profiles', 'CASCADE'),
  ('athlete_diary_entries', 'user_id', 'public.profiles', 'CASCADE'),
  ('athlete_outcomes', 'athlete_id', 'public.profiles', 'CASCADE'),
  ('athlete_schedule', 'user_id', 'public.profiles', 'CASCADE'),
  ('athletes', 'id', 'public.profiles', 'NO ACTION'),
  ('blocks', 'blocked_id', 'public.profiles', 'CASCADE'),
  ('blocks', 'blocker_id', 'public.profiles', 'CASCADE'),
  ('coaches', 'id', 'public.profiles', 'NO ACTION'),
  ('content_reports', 'reporter_id', 'public.profiles', 'SET NULL'),
  ('daily_activity', 'user_id', 'public.profiles', 'CASCADE'),
  ('development_plan_items', 'user_id', 'public.profiles', 'CASCADE'),
  ('development_plan_ticks', 'user_id', 'public.profiles', 'CASCADE'),
  ('error_log', 'resolved_by', 'public.profiles', 'SET NULL'),
  ('error_log', 'user_id', 'public.profiles', 'SET NULL'),
  ('events', 'created_by', 'public.profiles', 'SET NULL'),
  ('follows', 'followed_id', 'public.profiles', 'CASCADE'),
  ('follows', 'follower_id', 'public.profiles', 'CASCADE'),
  ('hidden_conversations', 'other_id', 'public.profiles', 'CASCADE'),
  ('hidden_conversations', 'user_id', 'public.profiles', 'CASCADE'),
  ('message_request_daily_usage', 'user_id', 'public.profiles', 'CASCADE'),
  ('message_requests', 'recipient_id', 'public.profiles', 'CASCADE'),
  ('message_requests', 'sender_id', 'public.profiles', 'CASCADE'),
  ('messages', 'recipient_id', 'public.profiles', 'CASCADE'),
  ('messages', 'sender_id', 'public.profiles', 'CASCADE'),
  ('moderation_appeals', 'reviewed_by', 'public.profiles', 'SET NULL'),
  ('moderation_appeals', 'user_id', 'public.profiles', 'SET NULL'),
  ('moderation_check_usage', 'user_id', 'public.profiles', 'CASCADE'),
  ('moderation_queue', 'author_id', 'public.profiles', 'SET NULL'),
  ('moderation_queue', 'recipient_id', 'public.profiles', 'SET NULL'),
  ('moderation_queue', 'resolved_by', 'public.profiles', 'SET NULL'),
  ('outreach_targets', 'user_id', 'public.profiles', 'CASCADE'),
  ('parent_links', 'athlete_id', 'public.profiles', 'NO ACTION'),
  ('parent_links', 'parent_id', 'public.profiles', 'NO ACTION'),
  ('passport_share_tokens', 'user_id', 'public.profiles', 'CASCADE'),
  ('pathway_plan', 'user_id', 'public.profiles', 'CASCADE'),
  ('post_likes', 'profile_id', 'public.profiles', 'CASCADE'),
  ('post_reports', 'reporter_id', 'public.profiles', 'SET NULL'),
  ('posts', 'author_id', 'public.profiles', 'CASCADE'),
  ('profiles', 'id', 'auth.users', 'CASCADE'),
  ('push_subscriptions', 'user_id', 'public.profiles', 'CASCADE'),
  ('scout_conversation_summaries', 'user_id', 'public.profiles', 'CASCADE'),
  ('scout_daily_usage', 'user_id', 'public.profiles', 'CASCADE'),
  ('scout_history', 'user_id', 'public.profiles', 'NO ACTION'),
  ('scout_memory', 'athlete_id', 'public.profiles', 'CASCADE'),
  ('scout_research_cache', 'athlete_id', 'public.profiles', 'CASCADE'),
  ('verification_requests', 'reviewed_by', 'public.profiles', 'SET NULL'),
  ('verification_requests', 'user_id', 'public.profiles', 'CASCADE')
),
-- SECURITY DEFINER functions anon or authenticated may call, as reviewed in
-- tests/test_no_self_promotion.cjs (t3, CALLABLE): admin (opens with an
-- is_admin check), helper (a boolean RLS helper), own (acts on the caller's
-- own rows), read (read-only), trigger (Postgres refuses a direct call).
reviewed_definer(name, kind) as (values
  ('admin_analytics_counts', 'admin'), ('admin_get_model_config', 'admin'), ('admin_moderation_stats', 'admin'),
  ('admin_list_knowledge_candidates', 'admin'), ('admin_review_knowledge', 'admin'),
  ('admin_review_appeal', 'admin'), ('admin_review_verification', 'admin'), ('admin_scout_cache_stats', 'admin'),
  ('admin_scout_cost_by_plan', 'admin'), ('admin_scout_cost_summary', 'admin'), ('admin_scout_debug', 'admin'),
  ('admin_scout_margin_summary', 'admin'), ('admin_scout_model_mix', 'admin'), ('admin_scout_top_cost_users', 'admin'),
  ('admin_update_model_config', 'admin'), ('log_admin_action', 'admin'), ('resolve_error_log_item', 'admin'),
  ('resolve_moderation_item', 'admin'), ('reset_scout_intelligence', 'admin'),
  ('can_message', 'helper'), ('is_admin', 'helper'), ('is_admin_owner', 'helper'), ('is_banned', 'helper'),
  ('is_parent_of', 'helper'), ('is_restricted_minor', 'helper'),
  ('create_passport_share_token', 'own'), ('revoke_passport_share_token', 'own'), ('ensure_message_request', 'own'),
  ('respond_to_message_request', 'own'), ('record_activity_ping', 'own'), ('sync_athlete_actions', 'own'), ('request_parent_link', 'own'),
  ('pending_parent_link_names', 'own'), ('reserve_trial_question', 'own'), ('release_trial_question', 'own'),
  ('set_athlete_context_field', 'own'), ('log_client_error', 'own'),
  ('get_public_passport', 'read'), ('get_public_passport_by_token', 'read'), ('search_events', 'read'),
  ('search_golsz_knowledge', 'read'),
  ('check_event_fake_signals', 'trigger'), ('handle_new_user', 'trigger'), ('notify_send_push', 'trigger'),
  ('protect_event_columns', 'trigger'), ('protect_profile_columns', 'trigger'), ('stamp_parent_link_requester', 'trigger'),
  ('_post_likes_sync', 'trigger'), ('protect_message_columns', 'trigger'), ('protect_parent_link_columns', 'trigger')
),
-- Each meters, merges or deletes for a user id it is GIVEN; only the
-- service role (api/*.js) may call them.
service_only(name) as (values
  ('increment_scout_usage'), ('reserve_scout_question'), ('merge_scout_context'), ('admin_delete_profile_data')
),

-- ---- what the live database has ----
live_owned as (
  select c.relname::text as name, c.relkind::text as kind,
    case when c.relkind in ('v', 'm') then coalesce('security_invoker=true' = any(c.reloptions), false)
         else c.relrowsecurity end as guarded
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
),
live_owned_by_column as (
  select o.* from live_owned o join pg_class c on c.relnamespace = 'public'::regnamespace and c.relname = o.name
  where exists (
    select 1 from pg_attribute a
    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      and (a.attname in ('user_id', 'athlete_id', 'owner_id') or exists (
        select 1 from pg_constraint k
        where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any(k.conkey)
          and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass))))
),
guard_fn as (
  select p.prosrc as src from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname = 'protect_profile_columns'
  limit 1
),
live_self_editable as (
  select coalesce(array(
    select m[1] from guard_fn g,
      regexp_matches(substring(g.src from 'v_self_editable constant text\[\] := array\[([^]]*)\]'), '''([a-z_]+)''', 'g') m
  ), '{}') as cols
),
live_profile_cols as (
  select a.attname::text as col from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass and a.attnum > 0 and not a.attisdropped
),
live_fk as (
  select cl.relname::text as tbl, a.attname::text as col, rn.nspname || '.' || rc.relname as ref,
    case k.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' when 'c' then 'CASCADE'
      when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' end as on_delete,
    pg_get_constraintdef(k.oid) as def
  from pg_constraint k
  join pg_class cl on cl.oid = k.conrelid
  join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
  join pg_class rc on rc.oid = k.confrelid
  join pg_namespace rn on rn.oid = rc.relnamespace
  where k.contype = 'f' and cl.relnamespace = 'public'::regnamespace
    and k.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
),
live_definer as (
  select p.proname::text as name, p.oid::regprocedure::text as sig, p.prosrc as src,
    p.prorettype = 'trigger'::regtype as is_trigger,
    has_function_privilege('anon', p.oid, 'execute') as anon,
    has_function_privilege('authenticated', p.oid, 'execute') as authed
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef
    and not exists (select 1 from pg_depend d
                    where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
),
profiles_linked as (
  select coalesce(max(qual), '') as qual from pg_policies
  where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_linked'
),

checks(ord, area, check_name, ok, evidence) as (

  -- rls ------------------------------------------------------------
  select 10, 'rls', 'row level security on: ' || o.name,
    coalesce(l.guarded, false),
    case when l.name is null then 'not on live: supabase-schema.sql has it, the live database does not'
         when l.kind in ('v', 'm') then 'view, security_invoker=' || case when l.guarded then 'true' else 'FALSE (runs as its owner, past RLS)' end
         else 'row level security ' || case when l.guarded then 'on' else 'OFF' end end
  from owned o left join live_owned l on l.name = o.name

  union all
  select 11, 'rls', 'no other table holding people''s rows lacks row level security',
    not exists (select 1 from live_owned_by_column l where l.name not in (select name from owned) and not l.guarded),
    coalesce('not in the repo''s list: ' || (
      select string_agg(l.name || case when l.guarded then ' (guarded)' else ' (UNGUARDED)' end, ', ' order by l.name)
      from live_owned_by_column l where l.name not in (select name from owned)), 'none outside the list')

  -- base policy ----------------------------------------------------
  union all
  select 20, 'base policy', 'live matches the stand-in: ' || b.tbl || '.' || b.policy,
    p.policyname is not null and p.cmd = b.cmd and p.permissive = 'PERMISSIVE'
      and array_to_string(p.roles, ',') = b.roles
      and coalesce(p.qual, '') = b.using_expr and coalesce(p.with_check, '') = b.check_expr,
    case when p.policyname is null then 'MISSING on live; expected ' || b.cmd || ' to ' || b.roles || ' using ' || b.using_expr || ' with check ' || b.check_expr
         else 'live: ' || p.cmd || ' ' || p.permissive || ' to ' || array_to_string(p.roles, ',')
           || ' using ' || coalesce(p.qual, '-') || ' with check ' || coalesce(p.with_check, '-') end
  from base_policy b
  left join pg_policies p on p.schemaname = 'public' and p.tablename = b.tbl and p.policyname = b.policy

  union all
  select 21, 'base policy', 'only the known policies on ' || t.tbl,
    coalesce((select string_agg(p.policyname::text, ' ' order by p.policyname) from pg_policies p
              where p.schemaname = 'public' and p.tablename = t.tbl), '') = t.names,
    coalesce((select string_agg(p.policyname || ': ' || p.cmd || ' ' || p.permissive || ' to ' || array_to_string(p.roles, ',')
                || ' using ' || coalesce(p.qual, '-') || ' with check ' || coalesce(p.with_check, '-'), ' | ' order by p.policyname)
              from pg_policies p where p.schemaname = 'public' and p.tablename = t.tbl), 'no policies')
  from base_table_policies t

  union all
  select 22, 'base policy', 'is_parent_of() needs an APPROVED parent link',
    coalesce((select bool_and(p.prosrc ~* 'approved_at\s+is\s+not\s+null') from pg_proc p
              where p.pronamespace = 'public'::regnamespace and p.proname = 'is_parent_of'), false),
    coalesce((select string_agg(p.oid::regprocedure::text || ': ' || regexp_replace(btrim(p.prosrc), '\s+', ' ', 'g'), ' | ')
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'is_parent_of'), 'MISSING on live')

  union all
  select 23, 'base policy', 'on_auth_user_created runs handle_new_user() on every sign-up',
    exists (select 1 from pg_trigger t join pg_proc f on f.oid = t.tgfoid
            where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created'
              and t.tgenabled in ('O', 'A') and f.proname = 'handle_new_user'),
    coalesce((select string_agg(pg_get_triggerdef(t.oid) || ' (enabled=' || t.tgenabled::text || ')', ' | ')
              from pg_trigger t where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_created'), 'MISSING on live')

  -- profile guard --------------------------------------------------
  union all
  select 30, 'profile guard', 'protect_profile_columns_trigger is enabled, BEFORE UPDATE, for each row',
    exists (select 1 from pg_trigger t join pg_proc f on f.oid = t.tgfoid
            where t.tgrelid = 'public.profiles'::regclass and t.tgname = 'protect_profile_columns_trigger'
              and t.tgenabled in ('O', 'A') and f.proname = 'protect_profile_columns'
              and (t.tgtype::int & 19) = 19),
    coalesce((select string_agg(pg_get_triggerdef(t.oid) || ' (enabled=' || t.tgenabled::text || ')', ' | ')
              from pg_trigger t where t.tgrelid = 'public.profiles'::regclass and t.tgname = 'protect_profile_columns_trigger'),
             'MISSING on live')

  union all
  select 31, 'profile guard', 'the self-editable list is the one the repo reviewed',
    (select array(select col from self_editable order by col)) = (select array(select unnest(cols) order by 1) from live_self_editable),
    'live: ' || coalesce((select nullif(array_to_string(cols, ', '), '') from live_self_editable), 'list not found in the function source')

  union all
  select 32, 'profile guard', 'every other column is pinned (default-deny loop) and plan only moves down to free',
    coalesce((select g.src ~ 'jsonb_object_keys\(v_old\)' and g.src ~ 'jsonb_populate_record\(new, v_new\)'
                and g.src ~ 'new\.plan <> ''free''' from guard_fn g), false),
    coalesce((select 'loop: ' || case when g.src ~ 'jsonb_object_keys\(v_old\)' then 'present' else 'MISSING' end
                || '; plan rule: ' || case when g.src ~ 'new\.plan <> ''free''' then 'present' else 'MISSING' end from guard_fn g),
             'protect_profile_columns() MISSING on live')

  union all
  select 33, 'profile guard', 'protected: profiles.' || pc.col,
    exists (select 1 from live_profile_cols lc where lc.col = pc.col)
      and exists (select 1 from guard_fn)
      and (not (pc.col = any(lse.cols))
           or (pc.col = 'plan' and coalesce((select g.src ~ 'new\.plan <> ''free''' from guard_fn g), false))),
    case when not exists (select 1 from live_profile_cols lc where lc.col = pc.col) then 'not a column of live profiles'
         when pc.col = 'plan' then 'on the self-editable list, then held to a move down to free'
         when pc.col = any(lse.cols) then 'ON THE SELF-EDITABLE LIST: an athlete can write it'
         else 'outside the self-editable list, so the loop pins it' end
      || '; named in the function source: '
      || case when coalesce((select g.src ~ ('\m' || pc.col || '\M') from guard_fn g), false) then 'yes' else 'no' end
  from protected_cols pc cross join live_self_editable lse

  union all
  select 34, 'profile guard', 'every live profiles column is known to the repo',
    not exists (select 1 from live_profile_cols lc
                where lc.col not in (select col from protected_cols) and lc.col not in (select col from self_editable)),
    coalesce('unknown to supabase-schema.sql (the loop pins them, but the schema file is behind production): ' || (
      select string_agg(lc.col, ', ' order by lc.col) from live_profile_cols lc
      where lc.col not in (select col from protected_cols) and lc.col not in (select col from self_editable)), 'none')

  -- foreign key ----------------------------------------------------
  union all
  select 40, 'foreign key', 'on delete ' || e.on_delete || ': ' || e.tbl || '.' || e.col || ' -> ' || e.ref,
    exists (select 1 from live_fk f where f.tbl = e.tbl and f.col = e.col and f.ref = e.ref and f.on_delete = e.on_delete),
    coalesce((select string_agg('live: ' || f.def, ' | ') from live_fk f where f.tbl = e.tbl and f.col = e.col and f.ref = e.ref),
             'MISSING on live')
  from fk_expected e

  union all
  select 41, 'foreign key', 'no foreign key to a person that the repo does not know',
    not exists (select 1 from live_fk f where not exists (
      select 1 from fk_expected e where e.tbl = f.tbl and e.col = f.col and e.ref = f.ref)),
    coalesce('unknown: ' || (select string_agg(f.tbl || '.' || f.col || ' ' || f.def, ' | ' order by f.tbl, f.col) from live_fk f
      where not exists (select 1 from fk_expected e where e.tbl = f.tbl and e.col = f.col and e.ref = f.ref)), 'none')

  -- definer --------------------------------------------------------
  union all
  select 50, 'definer', 'callable by a client role: ' || d.sig,
    r.kind is not null and (r.kind <> 'trigger' or d.is_trigger) and (r.kind <> 'admin' or d.src ~ 'is_admin'),
    'anon=' || case when d.anon then 'yes' else 'no' end || ', authenticated=' || case when d.authed then 'yes' else 'no' end
      || '; ' || coalesce('reviewed as ' || r.kind
        || case when r.kind = 'admin' and d.src !~ 'is_admin' then ', but its source has NO is_admin check' else '' end,
        'NOT REVIEWED: add it, with a reason, to CALLABLE in tests/test_no_self_promotion.cjs, or revoke it')
  from live_definer d left join reviewed_definer r on r.name = d.name
  where d.anon or d.authed

  union all
  select 51, 'definer', 'service role only: ' || s.name,
    exists (select 1 from live_definer d where d.name = s.name)
      and not exists (select 1 from live_definer d where d.name = s.name and (d.anon or d.authed)),
    coalesce((select string_agg(d.sig || ': anon=' || case when d.anon then 'YES' else 'no' end
                || ', authenticated=' || case when d.authed then 'YES' else 'no' end, ' | ')
              from live_definer d where d.name = s.name), 'MISSING on live')
  from service_only s

  -- migration ------------------------------------------------------
  union all
  select 60, 'migration', '166 (withdrawn) has not run: profiles_linked needs an approved link on both sides (126.2)',
    (select (length(qual) - length(replace(qual, 'approved_at IS NOT NULL', ''))) / length('approved_at IS NOT NULL') >= 2 from profiles_linked),
    'never run a migration 166 (withdrawn in job 250). live profiles_linked: '
      || coalesce((select nullif(regexp_replace(qual, '\s+', ' ', 'g'), '') from profiles_linked), 'MISSING')

  union all
  select 61, 'migration', '167 applied: anon and authenticated cannot INSERT or DELETE profiles rows',
    not (has_table_privilege('anon', 'public.profiles', 'INSERT') or has_table_privilege('anon', 'public.profiles', 'DELETE')
      or has_table_privilege('authenticated', 'public.profiles', 'INSERT') or has_table_privilege('authenticated', 'public.profiles', 'DELETE')),
    'authenticated insert=' || case when has_table_privilege('authenticated', 'public.profiles', 'INSERT') then 'YES' else 'no' end
      || ' delete=' || case when has_table_privilege('authenticated', 'public.profiles', 'DELETE') then 'YES' else 'no' end
      || '; anon insert=' || case when has_table_privilege('anon', 'public.profiles', 'INSERT') then 'YES' else 'no' end
      || ' delete=' || case when has_table_privilege('anon', 'public.profiles', 'DELETE') then 'YES' else 'no' end
      || case when has_table_privilege('authenticated', 'public.profiles', 'INSERT') or has_table_privilege('authenticated', 'public.profiles', 'DELETE')
                or has_table_privilege('anon', 'public.profiles', 'INSERT') or has_table_privilege('anon', 'public.profiles', 'DELETE')
              then ' -> run supabase-migration-167-no-self-promotion.sql' else '' end

  union all
  select 62, 'migration', '168 applied: deleting an account deletes its private events',
    coalesce((select bool_and(d.src ~* 'delete\s+from\s+(public\.)?events\s+where\s+created_by') from live_definer d
              where d.name = 'admin_delete_profile_data'), false),
    coalesce((select case when count(*) = 0 then null
                          when bool_and(d.src ~* 'delete\s+from\s+(public\.)?events\s+where\s+created_by')
                          then 'admin_delete_profile_data() deletes the account''s private events'
                          else 'admin_delete_profile_data() leaves private events behind -> run supabase-migration-168-complete-erasure.sql' end
              from live_definer d where d.name = 'admin_delete_profile_data'), 'admin_delete_profile_data() MISSING on live')
)
select area, check_name, case when ok then 'PASS' else 'FAIL' end as status, evidence
from checks
order by ord, check_name;
