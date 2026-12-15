-- Staff notes on customers, in the database instead of one browser.
--
-- The Customers console used to keep notes in localStorage, so a note written
-- at the shop desk did not exist for anyone on another device, and clearing
-- site data silently destroyed it. Notes are staff record-keeping about a
-- customer: append-only from the UI, attributed to the author, and never
-- readable by the customer.
--
-- customer_id is profiles.id (auth.users.id) — that is what admin_customers_view
-- exposes as `id` and what the console's rows carry.

CREATE TABLE IF NOT EXISTS public.customer_notes (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id  uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  body         text NOT NULL CHECK (length(btrim(body)) > 0),
  author_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.customer_notes IS
  'Internal staff notes about a customer. Staff-only: never exposed to the customer, never selected by any customer-facing query.';

CREATE INDEX IF NOT EXISTS customer_notes_customer_created_idx
  ON public.customer_notes (customer_id, created_at DESC);

ALTER TABLE public.customer_notes ENABLE ROW LEVEL SECURITY;

-- Staff only, no customer policy at all — a customer selecting here returns
-- zero rows rather than someone else's internal commentary.
DROP POLICY IF EXISTS customer_notes_select_staff ON public.customer_notes;
CREATE POLICY customer_notes_select_staff
  ON public.customer_notes
  FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS customer_notes_insert_staff ON public.customer_notes;
CREATE POLICY customer_notes_insert_staff
  ON public.customer_notes
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin() AND author_id = auth.uid());

-- Any staff member may remove a note they wrote. Deleting someone else's note
-- needs a super_admin (the live user_role enum is customer | staff |
-- super_admin — there is no 'admin' label), because the note is that person's
-- record of a conversation.
DROP POLICY IF EXISTS customer_notes_delete_own ON public.customer_notes;
CREATE POLICY customer_notes_delete_own
  ON public.customer_notes
  FOR DELETE
  TO authenticated
  USING (public.is_staff_or_admin() AND author_id = auth.uid());

DROP POLICY IF EXISTS customer_notes_delete_admin ON public.customer_notes;
CREATE POLICY customer_notes_delete_admin
  ON public.customer_notes
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'super_admin'
    )
  );
