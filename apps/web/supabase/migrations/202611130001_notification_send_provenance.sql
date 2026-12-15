-- ============================================================
-- ChinaSuuq — notification send provenance (durable send history + recall)
-- 2026-11-13
--
-- WHY. Mission Control's Notifications screen could SEND but never LIST or
-- RECALL: the table had no column recording who sent a row, so a staff member
-- could not tell their own broadcasts apart, and the "Sent" panel was a local
-- array that vanished on reload.
--
-- The two policies that were missing at the time the screen was written DO
-- exist in production now (verified 2026-11-13 against pg_policies):
--   notifications_select_staff  SELECT  is_staff_or_admin()
--   notifications_delete_staff  DELETE  is_staff_or_admin()
-- so only the provenance column is missing.
--
-- `created_by` is filled by the database, not the client: a staff INSERT passes
-- no author, and DEFAULT auth.uid() makes the author unforgeable from the
-- browser. A scheduled job/system writer has no JWT and stores NULL, which the
-- console renders as "system" rather than inventing a person.
--
-- Safe to re-run: ADD COLUMN IF NOT EXISTS, policies recreated idempotently, and
-- no row is rewritten.
-- ============================================================

BEGIN;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS created_by uuid DEFAULT auth.uid();

COMMENT ON COLUMN public.notifications.created_by IS
 'Staff member who sent this notification. Filled by DEFAULT auth.uid() so the author cannot be spoofed from the client; NULL means an automated/system writer with no JWT.';

-- The console reads "my sends, newest first" and groups them by batch, so the
-- index has to carry both the author and the sort key.
CREATE INDEX IF NOT EXISTS notifications_created_by_created_at_idx
  ON public.notifications (created_by, created_at DESC);

-- Re-assert the staff policies so a database that predates them converges here.
DROP POLICY IF EXISTS notifications_select_staff ON public.notifications;
CREATE POLICY notifications_select_staff ON public.notifications
    FOR SELECT TO authenticated
    USING (is_staff_or_admin());

DROP POLICY IF EXISTS notifications_delete_staff ON public.notifications;
CREATE POLICY notifications_delete_staff ON public.notifications
    FOR DELETE TO authenticated
    USING (is_staff_or_admin());

COMMIT;

-- ============================================================
-- VERIFY (SQL editor as project owner):
--   SELECT column_name, column_default
--     FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='notifications'
--      AND column_name='created_by';
--   -- expect auth.uid()
--   SELECT policyname, cmd FROM pg_policies
--    WHERE schemaname='public' AND tablename='notifications'
--      AND policyname LIKE 'notifications_%staff';
--   -- expect SELECT and DELETE
-- ============================================================
