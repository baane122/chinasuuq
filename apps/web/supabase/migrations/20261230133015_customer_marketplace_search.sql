-- Only a server-side search can touch these tables. All searches, including
-- staff searches, remain subject to the original shared free allowance.
create table chinasuuq_private.marketplace_customer_limits (
  client_id text not null check (client_id ~ '^[0-9a-f]{64}$'),
  lane text not null check (lane in ('availability','search','cached')),
  day_utc date not null,
  hour_utc timestamptz not null,
  hourly integer not null check (hourly > 0),
  daily integer not null check (daily > 0),
  primary key (client_id, lane)
);
create index marketplace_customer_limits_day on chinasuuq_private.marketplace_customer_limits(day_utc);

-- Only allowlisted, generic catalogue terms can share results for 15 minutes.
create table chinasuuq_private.marketplace_customer_cache (
  cache_key text primary key check (cache_key ~ '^(1688|alibaba|chinagoods):(bags|shoes)$'),
  items jsonb not null check (jsonb_typeof(items) = 'array' and
    jsonb_array_length(items) between 1 and 3 and octet_length(items::text) <= 32768),
  fetched_at timestamptz not null
);
alter table chinasuuq_private.marketplace_customer_limits enable row level security;
alter table chinasuuq_private.marketplace_customer_cache enable row level security;
revoke all on chinasuuq_private.marketplace_customer_limits,
  chinasuuq_private.marketplace_customer_cache from public, anon, authenticated;
grant select, insert, update, delete on chinasuuq_private.marketplace_customer_limits,
  chinasuuq_private.marketplace_customer_cache to service_role;

create function public.marketplace_customer_admit(p_client text, p_action text, p_cache_key text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ts timestamptz := clock_timestamp();
  d date := (ts at time zone 'UTC')::date;
  h timestamptz := date_trunc('hour',ts,'UTC');
  lane_name text := 'search';
  hour_max integer := 6;
  day_max integer := 20;
  hit jsonb;
  accepted boolean;
begin
  if p_client is null or p_client !~ '^[0-9a-f]{64}$' or p_action is null or
     p_action not in ('photo-markets','search-photo','search') or
     (p_cache_key is not null and (p_action <> 'search' or
       p_cache_key !~ '^(1688|alibaba|chinagoods):(bags|shoes)$')) then
    raise exception 'invalid customer search';
  end if;

  delete from chinasuuq_private.marketplace_customer_limits where day_utc < d;
  delete from chinasuuq_private.marketplace_customer_cache where fetched_at <= ts - interval '15 minutes';
  if p_action = 'photo-markets' then
    lane_name := 'availability'; hour_max := 30; day_max := 120;
  elsif p_cache_key is not null then
    select jsonb_build_object('items',items,'fetchedAt',fetched_at) into hit
      from chinasuuq_private.marketplace_customer_cache
      where cache_key=p_cache_key and fetched_at > ts - interval '15 minutes';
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
  return jsonb_build_object('allowed',true,'hit',hit);
end;
$$;

create function public.marketplace_customer_store(p_cache_key text, p_items jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from jsonb_array_elements(p_items) as a(item)
    where (item->>'market') is distinct from split_part(p_cache_key,':',1)) then
    raise exception 'invalid market';
  end if;
  insert into chinasuuq_private.marketplace_customer_cache(cache_key, items, fetched_at)
    values(p_cache_key,p_items,clock_timestamp())
    on conflict (cache_key) do update set items=excluded.items, fetched_at=excluded.fetched_at;
end;
$$;
revoke all on function public.marketplace_customer_admit(text,text,text),
  public.marketplace_customer_store(text,jsonb) from public, anon, authenticated;
grant execute on function public.marketplace_customer_admit(text,text,text),
  public.marketplace_customer_store(text,jsonb) to service_role;
