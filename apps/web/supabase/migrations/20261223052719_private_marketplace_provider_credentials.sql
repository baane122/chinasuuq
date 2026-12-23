-- Apply only after staging approval. Existing provider allowances/market permissions
-- and AI credential tables are untouched. Vault 0.3.1 is already installed.
CREATE SCHEMA IF NOT EXISTS chinasuuq_private;
REVOKE ALL ON SCHEMA chinasuuq_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA chinasuuq_private TO service_role;
CREATE TABLE IF NOT EXISTS chinasuuq_private.marketplace_credentials (
  provider text PRIMARY KEY CHECK (provider IN ('apish','apify')),
  secret_id uuid NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_by uuid NOT NULL
);
ALTER TABLE chinasuuq_private.marketplace_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE chinasuuq_private.marketplace_credentials FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE chinasuuq_private.marketplace_credentials TO service_role;
-- No client policies. service_role has BYPASSRLS on Supabase.
-- RPCs are SECURITY INVOKER and execute only as service_role. No public/client
-- security-definer wrappers or blanket Vault changes.
CREATE OR REPLACE FUNCTION public.marketplace_credentials_status()
RETURNS TABLE(provider text, configured boolean, updated_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  SELECT p.provider, v.id IS NOT NULL, CASE WHEN v.id IS NOT NULL THEN c.updated_at END
  FROM (VALUES ('apish'::text), ('apify'::text)) AS p(provider)
  LEFT JOIN chinasuuq_private.marketplace_credentials AS c USING(provider)
  LEFT JOIN vault.secrets AS v ON v.id = c.secret_id
$$;

CREATE OR REPLACE FUNCTION public.marketplace_credential_save(p_provider text, p_key text, p_actor uuid)
RETURNS TABLE(provider text, configured boolean, updated_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE sid uuid; stamp timestamptz;
BEGIN
  IF p_provider IS NULL OR p_provider NOT IN ('apish','apify') OR p_actor IS NULL
     OR p_key IS NULL OR pg_catalog.length(p_key) < 10 OR pg_catalog.length(p_key) > 4096
     OR p_key ~ '[[:space:][:cntrl:]]' OR pg_catalog.strpos(p_key, '...') > 0
     OR p_key ~ '[*•]' THEN
    RAISE EXCEPTION 'invalid_credential_input' USING ERRCODE='22023';
  END IF;
  -- Serialize creation/rotation for each fixed provider; never use arbitrary
  -- Vault IDs or names supplied by the client.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chinasuuq-market-key-'||p_provider, 0));
  SELECT m.secret_id INTO sid
  FROM chinasuuq_private.marketplace_credentials AS m WHERE m.provider = p_provider;
  IF sid IS NULL OR NOT EXISTS(SELECT 1 FROM vault.secrets v WHERE v.id=sid) THEN
    -- No secret value ever copied to the mapping table. Random Vault UUID,
    -- intentionally unnamed to avoid any existing secret-name collision.
    sid := vault.create_secret(p_key, NULL, 'ChinaSuuq marketplace provider credential');
  ELSE
    PERFORM vault.update_secret(sid, p_key);
  END IF;
  stamp := pg_catalog.clock_timestamp();
  INSERT INTO chinasuuq_private.marketplace_credentials(provider,secret_id,updated_at,updated_by)
  VALUES(p_provider,sid,stamp,p_actor)
  ON CONFLICT ON CONSTRAINT marketplace_credentials_pkey DO UPDATE
  SET secret_id=EXCLUDED.secret_id, updated_at=EXCLUDED.updated_at, updated_by=EXCLUDED.updated_by;
  RETURN QUERY SELECT p_provider, true, stamp;
END
$$;

-- Internal worker only. Never call this RPC from a browser or customer endpoint.
CREATE OR REPLACE FUNCTION public.marketplace_worker_credential(p_provider text)
RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $$
 SELECT v.decrypted_secret
 FROM chinasuuq_private.marketplace_credentials c JOIN vault.decrypted_secrets v ON v.id=c.secret_id
 WHERE c.provider=p_provider AND p_provider IN ('apish','apify')
$$;

REVOKE ALL ON FUNCTION public.marketplace_credentials_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_credential_save(text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.marketplace_worker_credential(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.marketplace_credentials_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_credential_save(text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.marketplace_worker_credential(text) TO service_role;
