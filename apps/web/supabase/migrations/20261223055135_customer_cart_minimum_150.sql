-- Enforce $150 USD merchandise-only cart minimum, preserving existing order amounts,
-- manual staff orders, and pre-existing quote conversion workflow.
DO $migration$
DECLARE
  body text := pg_get_functiondef('public._submit_mobile_order_impl(text,text,text,text,text,numeric,jsonb)'::regprocedure);
  anchor constant text := 'v_subtotal := round(v_subtotal, 2);';
  replacement constant text := 'v_subtotal := round(v_subtotal, 2);
    IF v_subtotal < 150 THEN
        RAISE EXCEPTION ''ChinaSuuq: minimum merchandise cart is $150 USD, excluding fees and shipping''
            USING ERRCODE = ''22023'';
    END IF;';
BEGIN
  IF body IS NULL OR (length(body)-length(replace(body,anchor,'')))/length(anchor) <> 1 THEN
    RAISE EXCEPTION 'Mobile order implementation changed; review it before enabling the cart minimum';
  END IF;
  EXECUTE replace(body,anchor,replacement);
END;
$migration$;
-- The existing direct customer INSERT policy is retained; a new cart guard
-- rejects under-minimum direct customer inserts as well. No historical UPDATE guard.
CREATE FUNCTION public.guard_customer_cart_minimum() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT coalesce(public.is_staff_or_admin(),false)
     AND NEW.quote_id IS NULL AND coalesce(NEW.subtotal_usd,0) < 150 THEN
    RAISE EXCEPTION 'ChinaSuuq: minimum merchandise cart is $150 USD, excluding fees and shipping'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_customer_cart_minimum() FROM public, anon, authenticated;
CREATE TRIGGER guard_customer_cart_minimum_before_insert
BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_customer_cart_minimum();
