-- Keep provider secrets behind the authenticated Edge Function boundary.
-- Existing provider values and service-role grants are unchanged.
REVOKE ALL PRIVILEGES ON TABLE public.ai_provider_config, public.ai_provider_tasks FROM PUBLIC, anon, authenticated;
REVOKE SELECT(api_key), INSERT(api_key), UPDATE(api_key), REFERENCES(api_key) ON TABLE public.ai_provider_config FROM PUBLIC, anon, authenticated;
REVOKE SELECT(api_key), INSERT(api_key), UPDATE(api_key), REFERENCES(api_key) ON TABLE public.ai_provider_tasks FROM PUBLIC, anon, authenticated;
