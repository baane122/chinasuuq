BEGIN;
CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     uuid,
  actor_email  text,
  action       text NOT NULL CHECK (action IN ('insert','update','delete','bulk_update')),
  entity       text NOT NULL,
  entity_id    uuid,
  before_row   jsonb,
  after_row    jsonb,
  reason       text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.admin_audit_log TO authenticated;
DROP POLICY IF EXISTS admin_audit_log_staff_select ON public.admin_audit_log;
CREATE POLICY admin_audit_log_staff_select ON public.admin_audit_log
  FOR SELECT TO authenticated
  USING (COALESCE(public.is_staff_or_admin(), false));
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx
  ON public.admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_entity_idx
  ON public.admin_audit_log (entity, entity_id);
CREATE INDEX IF NOT EXISTS admin_audit_log_actor_idx
  ON public.admin_audit_log (actor_id, created_at DESC);
COMMENT ON TABLE public.admin_audit_log IS
  'Append-only Mission Control write ledger. Readable by active staff, writable only through admin_mutate()/admin_bulk_update().';
CREATE OR REPLACE FUNCTION public.admin_mutation_target(p_entity text, p_keys text[])
RETURNS regclass
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_allowed constant text[] := ARRAY[
    'orders', 'quotes', 'payments', 'shipments', 'sourcing_requests',
    'warehouse_packages', 'notifications', 'source_products',
    'marketplace_accounts', 'staff_profiles', 'categories', 'support_tickets'
  ];
  v_forbidden constant text[] := ARRAY[
    'id', 'user_id', 'owner_id', 'created_at', 'updated_at', 'role',
    'is_super_admin', 'is_active', 'amount', 'total_usd', 'total', 'price_usd',
    'cost_price', 'service_fee', 'exchange_rate', 'api_key', 'secret',
    'password', 'password_encrypted', 'session_id', 'stripe_id'
  ];
  v_rel regclass;
  v_key text;
BEGIN
  IF p_entity IS NULL OR NOT (p_entity = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'ChinaSuuq: entity "%" is not in the admin write allowlist', p_entity
      USING ERRCODE = '42501';
  END IF;
  v_rel := to_regclass('public.' || p_entity);
  IF v_rel IS NULL THEN
    RAISE EXCEPTION 'ChinaSuuq: table public.% does not exist', p_entity
      USING ERRCODE = '42P01';
  END IF;
  FOREACH v_key IN ARRAY COALESCE(p_keys, ARRAY[]::text[]) LOOP
    IF v_key = ANY(v_forbidden) THEN
      RAISE EXCEPTION 'ChinaSuuq: column "%" is protected and cannot be written through admin_mutate', v_key
        USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_attribute a
       WHERE a.attrelid = v_rel
         AND a.attname = v_key
         AND a.attnum > 0
         AND NOT a.attisdropped
    ) THEN
      RAISE EXCEPTION 'ChinaSuuq: "%" is not a column of public.%', v_key, p_entity
        USING ERRCODE = '42703';
    END IF;
  END LOOP;
  RETURN v_rel;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_assert_actor(p_entity text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, auth, pg_temp
AS $function$
DECLARE
  v_ctx jsonb;
  v_staff_role text;
  v_configured boolean;
  v_has_grant boolean;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.jwt() ->> 'role', '') <> 'authenticated' THEN
    RAISE EXCEPTION 'ChinaSuuq: sign in required'
      USING ERRCODE = '42501';
  END IF;
  v_ctx := public.auth_context();
  IF NOT COALESCE((v_ctx ->> 'is_staff')::boolean, false) THEN
    RAISE EXCEPTION 'ChinaSuuq: active staff session required'
      USING ERRCODE = '42501';
  END IF;
  IF COALESCE((v_ctx ->> 'is_super_admin')::boolean, false) THEN
    RETURN v_ctx;
  END IF;
  v_staff_role := COALESCE(v_ctx ->> 'staff_role', v_ctx ->> 'role', '');
  SELECT EXISTS (SELECT 1 FROM public.permissions) INTO v_configured;
  IF NOT v_configured THEN
    RETURN v_ctx;
  END IF;
  IF p_entity = 'payments' OR p_entity = 'staff_profiles' OR p_entity = 'marketplace_accounts' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.permissions pm
       WHERE pm.role::text = v_staff_role
         AND pm.permission::text IN ('verify_payment', 'manage_roles')
    ) INTO v_has_grant;
    IF NOT v_has_grant THEN
      RAISE EXCEPTION 'ChinaSuuq: your staff role lacks the grant required to write "%"', p_entity
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN v_ctx;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_audit_write(
  p_action text, p_entity text, p_entity_id uuid,
  p_before jsonb, p_after jsonb, p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, auth, pg_temp
AS $function$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.admin_audit_log
    (actor_id, actor_email, action, entity, entity_id, before_row, after_row, reason)
  VALUES
    (auth.uid(), NULLIF(auth.jwt() ->> 'email', ''), p_action, p_entity, p_entity_id,
     p_before, p_after, NULLIF(btrim(COALESCE(p_reason, '')), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_mutate(
  p_entity text,
  p_op text,
  p_id uuid DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, auth, pg_temp
AS $function$
DECLARE
  v_ctx jsonb;
  v_rel regclass;
  v_keys text[];
  v_key text;
  v_val jsonb;
  v_type text;
  v_cols text[] := ARRAY[]::text[];
  v_vals text[] := ARRAY[]::text[];
  v_sets text[] := ARRAY[]::text[];
  v_sql text;
  v_before jsonb;
  v_after jsonb;
  v_new_id uuid;
BEGIN
  IF p_op NOT IN ('insert', 'update', 'delete') THEN
    RAISE EXCEPTION 'ChinaSuuq: unsupported operation "%"', p_op USING ERRCODE = '22023';
  END IF;
  IF p_op = 'delete' AND p_id IS NULL THEN
    RAISE EXCEPTION 'ChinaSuuq: delete requires p_id' USING ERRCODE = '22023';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'ChinaSuuq: p_payload must be a JSON object' USING ERRCODE = '22023';
  END IF;
  v_ctx := public.admin_assert_actor(p_entity);
  SELECT array_agg(key ORDER BY key) INTO v_keys
    FROM jsonb_object_keys(p_payload) AS key;
  v_rel := public.admin_mutation_target(p_entity, v_keys);
  FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_payload) LOOP
    SELECT format_type(a.atttypid, a.atttypmod) INTO v_type
      FROM pg_attribute a
     WHERE a.attrelid = v_rel AND a.attname = v_key AND a.attnum > 0;
    v_cols := v_cols || quote_ident(v_key);
    v_vals := v_vals || (quote_nullable(v_val #>> '{}') || '::' || v_type);
    v_sets := v_sets || (quote_ident(v_key) || ' = ' || quote_nullable(v_val #>> '{}') || '::' || v_type);
  END LOOP;
  IF p_op = 'insert' THEN
    IF cardinality(v_cols) = 0 THEN
      RAISE EXCEPTION 'ChinaSuuq: insert requires at least one column' USING ERRCODE = '22023';
    END IF;
    v_sql := format(
      'INSERT INTO public.%I AS t (%s) VALUES (%s) RETURNING to_jsonb(t.*)',
      p_entity, array_to_string(v_cols, ', '), array_to_string(v_vals, ', ')
    );
    EXECUTE v_sql INTO v_after;
    v_new_id := NULLIF(v_after ->> 'id', '')::uuid;
  ELSIF p_op = 'update' THEN
    IF p_id IS NULL THEN
      RAISE EXCEPTION 'ChinaSuuq: update requires p_id' USING ERRCODE = '22023';
    END IF;
    IF cardinality(v_sets) = 0 THEN
      RAISE EXCEPTION 'ChinaSuuq: update requires at least one column' USING ERRCODE = '22023';
    END IF;
    EXECUTE format('SELECT to_jsonb(t.*) FROM public.%I AS t WHERE t.id = $1', p_entity)
       INTO v_before USING p_id;
    IF v_before IS NULL THEN
      RAISE EXCEPTION 'ChinaSuuq: % % not found', p_entity, p_id USING ERRCODE = 'P0002';
    END IF;
    v_sql := format(
      'UPDATE public.%I AS t SET %s WHERE t.id = $1 RETURNING to_jsonb(t.*)',
      p_entity, array_to_string(v_sets, ', ')
    );
    EXECUTE v_sql INTO v_after USING p_id;
    v_new_id := p_id;
  ELSE
    v_sql := format(
      'DELETE FROM public.%I AS t WHERE t.id = $1 RETURNING to_jsonb(t.*)', p_entity
    );
    EXECUTE v_sql INTO v_before USING p_id;
    IF v_before IS NULL THEN
      RAISE EXCEPTION 'ChinaSuuq: % % not found', p_entity, p_id USING ERRCODE = 'P0002';
    END IF;
    v_new_id := p_id;
  END IF;
  PERFORM public.admin_audit_write(p_op, p_entity, v_new_id, v_before, v_after, p_reason);
  RETURN jsonb_build_object(
    'ok', true, 'entity', p_entity, 'op', p_op, 'id', v_new_id,
    'before', v_before, 'after', v_after,
    'actor', auth.uid(), 'role', v_ctx ->> 'role'
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_bulk_update(
  p_entity text,
  p_ids uuid[],
  p_patch jsonb,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, auth, pg_temp
AS $function$
DECLARE
  v_ctx jsonb;
  v_rel regclass;
  v_keys text[];
  v_key text;
  v_val jsonb;
  v_type text;
  v_sets text[] := ARRAY[]::text[];
  v_sql text;
  v_count integer;
BEGIN
  IF p_ids IS NULL OR cardinality(p_ids) = 0 THEN
    RAISE EXCEPTION 'ChinaSuuq: p_ids must contain at least one id' USING ERRCODE = '22023';
  END IF;
  IF cardinality(p_ids) > 500 THEN
    RAISE EXCEPTION 'ChinaSuuq: a bulk update is capped at 500 rows' USING ERRCODE = '22023';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'ChinaSuuq: p_patch must be a JSON object' USING ERRCODE = '22023';
  END IF;
  v_ctx := public.admin_assert_actor(p_entity);
  SELECT array_agg(key ORDER BY key) INTO v_keys FROM jsonb_object_keys(p_patch) AS key;
  IF cardinality(COALESCE(v_keys, ARRAY[]::text[])) = 0 THEN
    RAISE EXCEPTION 'ChinaSuuq: p_patch must contain at least one column' USING ERRCODE = '22023';
  END IF;
  v_rel := public.admin_mutation_target(p_entity, v_keys);
  FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_patch) LOOP
    SELECT format_type(a.atttypid, a.atttypmod) INTO v_type
      FROM pg_attribute a
     WHERE a.attrelid = v_rel AND a.attname = v_key AND a.attnum > 0;
    v_sets := v_sets || (quote_ident(v_key) || ' = ' || quote_nullable(v_val #>> '{}') || '::' || v_type);
  END LOOP;
  v_sql := format(
    'UPDATE public.%I AS t SET %s WHERE t.id = ANY($1)',
    p_entity, array_to_string(v_sets, ', ')
  );
  EXECUTE v_sql USING p_ids;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM public.admin_audit_write(
    'bulk_update', p_entity, NULL, NULL,
    jsonb_build_object('ids', p_ids, 'patch', p_patch, 'affected', v_count),
    p_reason
  );
  RETURN jsonb_build_object(
    'ok', true, 'entity', p_entity, 'affected', v_count,
    'ids', p_ids, 'actor', auth.uid()
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_mutation_target(text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_assert_actor(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_audit_write(text, text, uuid, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_mutate(text, text, uuid, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_bulk_update(text, uuid[], jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mutate(text, text, uuid, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_bulk_update(text, uuid[], jsonb, text) TO authenticated;
COMMIT;
