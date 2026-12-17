-- Read-only admin release check. Does not read user records or invoke application functions.
-- Run in the target database as the migration owner. Every row should have zero failures.
WITH required_fields (rel, cols) AS (VALUES
  ('admin_audit_log', 'id,actor_email,action,entity,entity_id,created_at'),
  ('admin_orders_view', 'id,reference,profile_id,customer_name,customer_phone,order_number,city,address,balance_due,amount_paid,notes,created_at,shipping_cost'),
  ('admin_order_items_view', 'id,order_id,product_name,quantity,unit_price,total_price,marketplace_key'),
  ('admin_customers_view', 'id,full_name,phone,city,tier,total_orders,total_spent'),
  ('profiles', 'id,phone,full_name,role,is_active'),
  ('customer_profiles', 'user_id,city,business_name,customer_type,tier'),
  ('staff_profiles', 'user_id,is_active,role,is_super_admin'),
  ('orders', 'id,user_id,reference,items,total_usd,balance_due_usd,subtotal_usd,shipping_estimate_usd,service_fee_usd,destination_city,shipping_method,delivery_address,notes,payment_status,status'),
  ('shipments', 'id,reference,order_id,origin,destination,method,departure_date,estimated_arrival,status,total_packages,total_weight_kg,total_cbm,freight_cost,chargeable_weight_kg'),
  ('warehouse_packages', 'id,order_id,barcode,weight_kg,length_cm,width_cm,height_cm,inspection_notes,status,received_at'),
  ('sourcing_requests', 'id,user_id,product_description,product_url,quantity,destination_city,status'),
  ('quotes', 'id,user_id,request_id,total_cny,total_usd,exchange_rate,discount,service_fee,freight_estimate,deposit_percent,valid_until,status'),
  ('quote_items', 'quote_id,product_name,unit_price_cny,quantity,subtotal_cny'),
  ('payments', 'id,order_id,status,reference,amount,method,currency,verified_at,verified_by'),
  ('source_products', 'id,marketplace,title_english,stock_status,price_usd_estimated'),
  ('customer_notes', 'id,customer_id,author_id,body,created_at'),
  ('notifications', 'id,created_by,read'),
  ('queue_dismissals', 'item_id'),
  ('exchange_rates', 'id'),
  ('marketplace_accounts', 'id'),
  ('settings', 'key,value')
), required_functions (signature) AS (VALUES
  ('auth_context()'), ('admin_kpis()'), ('admin_revenue_daily(integer)'),
  ('admin_order_status_counts(integer)'), ('admin_revenue_by_marketplace(integer)'),
  ('admin_category_product_counts()'), ('admin_revoke_user_sessions(uuid)'),
  ('admin_mutate(text,text,uuid,jsonb,text)'), ('admin_bulk_update(text,uuid[],jsonb,text)'),
  ('upsert_staff_member(uuid,public.staff_role,text,boolean)')
), required_triggers (rel, trigger_name) AS (VALUES
  ('orders', 'trg_orders_order_items_sync'), ('orders', 'orders_money_guard_trigger'),
  ('payments', 'orders_payment_status_sync'), ('staff_profiles', 'staff_profiles_revoke_sessions_on_deactivate')
), checks AS (
  SELECT 'columns' AS category, rel || '.' || col AS item,
    EXISTS (SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name=rel AND column_name=col) AS ok
  FROM required_fields CROSS JOIN LATERAL unnest(string_to_array(cols, ',')) AS f(col)
  UNION ALL
  SELECT 'staff RPCs', signature,
    has_function_privilege('authenticated', to_regprocedure('public.' || signature), 'EXECUTE')
  FROM required_functions
  UNION ALL
  SELECT 'triggers', trigger_name, EXISTS (
    SELECT FROM pg_trigger
    WHERE tgrelid=to_regclass('public.' || rel) AND tgname=trigger_name AND tgenabled IN ('A','O')
  ) FROM required_triggers
  UNION ALL
  SELECT 'order stages', stage, EXISTS (
    SELECT FROM pg_enum WHERE enumtypid=to_regtype('public.order_status') AND enumlabel=stage
  ) FROM unnest(ARRAY['pending','confirmed','purchasing','purchased','in_transit_china','warehouse',
    'inspection','consolidated','shipped','in_transit','arrived_somalia','customs','ready_for_pickup',
    'out_for_delivery','delivered','cancelled']) AS labels(stage)
)
SELECT category, count(*) AS checked, count(*) FILTER (WHERE ok IS NOT TRUE) AS failures,
       string_agg(item, ', ' ORDER BY item) FILTER (WHERE ok IS NOT TRUE) AS missing
FROM checks GROUP BY category ORDER BY category;
