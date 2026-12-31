-- Exact non-personal, public catalogue keywords only. Never cache arbitrary queries, links or photos.
create or replace function chinasuuq_private.marketplace_public_term(p_cache_key text)
returns boolean language sql immutable strict security invoker set search_path = '' as $$
  select p_cache_key ~ '^(1688|alibaba|chinagoods):(bags|shoes|sneakers|sandals|handbags|backpacks|headphones|wireless earbuds|phones|phone cases|watches|dresses|abayas|t shirts|shirts|jeans|laptops|toys|sunglasses|cookware|water pumps|solar panels)$'
$$;
revoke all on function chinasuuq_private.marketplace_public_term(text) from public, anon, authenticated;
grant execute on function chinasuuq_private.marketplace_public_term(text) to service_role;

alter table chinasuuq_private.marketplace_customer_cache
  drop constraint marketplace_customer_cache_cache_key_check,
  add constraint marketplace_customer_cache_cache_key_check
    check (chinasuuq_private.marketplace_public_term(cache_key));

create or replace function public.marketplace_customer_admit(p_client text, p_action text, p_cache_key text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ts timestamptz := clock_timestamp();
  d date := (ts at time zone 'UTC')::date;
  h timestamptz := date_trunc('hour',ts,'UTC');
  cutoff timestamptz := ts - interval '4 hours';
  lane_name text := 'search';
  hour_max integer := 6;
  day_max integer := 20;
  hit jsonb;
  accepted boolean;
  budget chinasuuq_private.marketplace_pilot_budget;
  decision text := 'read';
begin
  if p_client is null or p_client !~ '^[0-9a-f]{64}$' or p_action is null or
     p_action not in ('photo-markets','search-photo','search') or
     (p_cache_key is not null and (p_action <> 'search' or
       not chinasuuq_private.marketplace_public_term(p_cache_key))) then
    raise exception 'invalid customer search';
  end if;

  delete from chinasuuq_private.marketplace_customer_limits where day_utc < d;
  delete from chinasuuq_private.marketplace_customer_cache where fetched_at <= cutoff;
  if p_action = 'photo-markets' then
    lane_name := 'availability'; hour_max := 30; day_max := 120;
  elsif p_cache_key is not null then
    select jsonb_build_object('items',items,'fetchedAt',fetched_at) into hit
      from chinasuuq_private.marketplace_customer_cache
      where cache_key=p_cache_key and fetched_at > cutoff;
    if hit is not null then
      lane_name := 'cached'; hour_max := 60; day_max := 240;
    end if;
  end if;

  insert into chinasuuq_private.marketplace_customer_limits as limits
    (client_id, lane, day_utc, hour_utc, hourly, daily)
    values(p_client,lane_name,d,h,1,1)
  on conflict (client_id,lane) do update set
    day_utc=d, hour_utc=h,
    hourly=case when limits.hour_utc=h then limits.hourly+1 else 1 end,
    daily=case when limits.day_utc=d then limits.daily+1 else 1 end
  where (limits.hour_utc<h or limits.hourly<hour_max)
    and (limits.day_utc<d or limits.daily<day_max)
  returning true into accepted;
  if accepted is not true then return jsonb_build_object('allowed',false); end if;
  -- This read cannot authorize a provider call. Misses still need the original
  -- atomic reservation and a fresh free-account check in the worker.
  select * into strict budget from chinasuuq_private.marketplace_pilot_budget where provider='apify';
  if budget.stopped or budget.expires_at <= clock_timestamp() + interval '2 minutes' then
    decision := 'stopped';
    hit := null;
  elsif hit is null and p_action <> 'photo-markets' and budget.next_allowed_at > clock_timestamp() then
    decision := 'busy';
  end if;
  return jsonb_build_object(
    'allowed',true,'hit',hit,'decision',decision,
    'remaining',case when decision='stopped' then 0 else budget.ceiling-budget.reserved end
  );
end;
$$;

revoke all on function public.marketplace_customer_admit(text,text,text) from public, anon, authenticated;
grant execute on function public.marketplace_customer_admit(text,text,text) to service_role;
