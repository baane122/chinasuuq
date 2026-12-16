-- Operational queue: persist dismissals.
--
-- The queue page's dismiss button used to be React state only, so an item the
-- operator explicitly set aside came back on the next reload — the documented
-- "HONEST LIMITS" on that page. A dismissal is a staffing decision held by the
-- person who made it: one row per (queue item, staff member), readable and
-- writable only by staff, and cleared implicitly when the underlying row leaves
-- the queue (the page filters by whether the item is still open).

CREATE TABLE IF NOT EXISTS public.queue_dismissals (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  item_id     uuid NOT NULL,
  item_kind   text NOT NULL CHECK (item_kind IN ('order_confirmation', 'purchase_blocked')),
  dismissed_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, dismissed_by)
);

COMMENT ON TABLE public.queue_dismissals IS
  'Per-staff dismissals of operational queue items. One row hides the item from that staff member only; the underlying order/sourcing request is untouched.';
COMMENT ON COLUMN public.queue_dismissals.item_kind IS
  'Which source table item_id belongs to: order_confirmation -> orders, purchase_blocked -> sourcing_requests.';

CREATE INDEX IF NOT EXISTS queue_dismissals_dismissed_by_idx
  ON public.queue_dismissals (dismissed_by, item_id);

ALTER TABLE public.queue_dismissals ENABLE ROW LEVEL SECURITY;

-- Staff can see, create and undo only their own dismissals. No update path:
-- a dismissal is a set membership, not a record with mutable fields.
DROP POLICY IF EXISTS queue_dismissals_select_own ON public.queue_dismissals;
CREATE POLICY queue_dismissals_select_own
  ON public.queue_dismissals
  FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin() AND dismissed_by = auth.uid());

DROP POLICY IF EXISTS queue_dismissals_insert_own ON public.queue_dismissals;
CREATE POLICY queue_dismissals_insert_own
  ON public.queue_dismissals
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin() AND dismissed_by = auth.uid());

DROP POLICY IF EXISTS queue_dismissals_delete_own ON public.queue_dismissals;
CREATE POLICY queue_dismissals_delete_own
  ON public.queue_dismissals
  FOR DELETE
  TO authenticated
  USING (public.is_staff_or_admin() AND dismissed_by = auth.uid());
