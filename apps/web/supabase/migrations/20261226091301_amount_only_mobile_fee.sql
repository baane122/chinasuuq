-- Public amount-only quote. No table reads, customer identifiers or rates.
-- Preview and final checkout use one calculation on the verified goods subtotal.
create function public.quote_mobile_service_fee(p_goods_cents bigint)
returns bigint language sql immutable strict security invoker set search_path = ''
as $$
  select case when p_goods_cents < 15000 then null
              else round(p_goods_cents::numeric * case
                     when p_goods_cents <= 50000 then 0.08
                     when p_goods_cents <= 200000 then 0.06
                     else 0.05 end)::bigint end
$$;
revoke all on function public.quote_mobile_service_fee(bigint) from public;
grant execute on function public.quote_mobile_service_fee(bigint) to anon, authenticated, service_role;

-- Keep the v2 account, idempotency and validation contract. Do not send an
-- internal rate on new submissions or when replaying a prior receipt.
create or replace function public.submit_mobile_order_v2(
  p_reference text,
  p_shipping_method text,
  p_delivery_address text,
  p_destination_city text,
  p_notes text,
  p_items jsonb,
  p_expected_goods_cents bigint,
  p_expected_fee_cents bigint,
  p_expected_total_cents bigint
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  customer uuid := auth.uid();
  ref text := nullif(btrim(p_reference), '');
  conflict_message constant text := 'ChinaSuuq: order reference conflict, review before submitting';
  changed_message constant text := 'ChinaSuuq: basket price changed, review before submitting';
  v_digest bytea;
  response jsonb;
  order_uuid uuid;
  fx numeric;
  item jsonb;
  qty integer;
  market text;
  yuan numeric;
  unit_usd numeric;
  unconverted_usd numeric := 0;
  unconverted_cny numeric := 0;
  goods numeric := 0;
  previous_goods numeric;
  fee numeric;
  due numeric;
  priced jsonb := '[]'::jsonb;
begin
  if customer is null or not exists (
    select 1 from public.profiles where id = customer and is_active is true
  ) then
    raise exception 'ChinaSuuq: an active signed-in customer is required' using errcode = '42501';
  end if;
  if ref is null or length(ref) > 96 or ref ~ '[[:cntrl:]]' then
    raise exception using errcode = '22023', message = conflict_message;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or p_items = '[]'::jsonb then
    raise exception 'ChinaSuuq: basket must contain items' using errcode = '22023';
  end if;

  -- Lock by reference across customers. Store only a request fingerprint, not
  -- another copy of the buyer's contact details or payment preferences.
  v_digest := sha256(convert_to(jsonb_build_array(
    customer, p_shipping_method, p_delivery_address, p_destination_city, p_notes,
    p_items, p_expected_goods_cents, p_expected_fee_cents, p_expected_total_cents
  )::text, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(ref, 0));
  select r.receipt || jsonb_build_object('status', o.status, 'payment_status', o.payment_status)
    into response
    from public.mobile_order_v2_receipts r join public.orders o on o.id = r.order_id
    where r.reference = ref and o.reference = ref and o.user_id = customer
      and r.request_digest = v_digest;
  if found then return response - 'service_fee_pct'; end if;
  if exists (select 1 from public.orders where reference = ref)
     or exists (select 1 from public.mobile_order_v2_receipts where reference = ref) then
    raise exception using errcode = '22023', message = conflict_message;
  end if;

  -- FX is decided by the server. A dollar-native source has no CNY charge.
  -- As with v1, a USD-only line requires an explicit positive dollar price.
  fx := public.fx_cny_per_usd();
  if fx is null or fx <= 0 or fx >= 'Infinity'::numeric then
    raise exception using errcode = '22023', message = changed_message;
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    qty := public._cs_item_int(item, array['quantity']);
    market := public._cs_item_text(item, array['marketplace_key']);
    yuan := public._cs_item_num(item, array['unit_price_cny']);
    unit_usd := public._cs_item_num(item, array['unit_price_usd']);
    if jsonb_typeof(item) <> 'object' or public._cs_item_text(item, array['product_name']) is null
       or qty is null or qty not between 1 and 100000
       or (item ->> 'unit_price_cny' is not null and (yuan is null or yuan < 0)) then
      raise exception 'ChinaSuuq: invalid basket item' using errcode = '22023';
    end if;
    if public.cs_marketplace_is_usd_native(market) or coalesce(yuan, 0) = 0 then
      yuan := null;
      unconverted_usd := unconverted_usd + unit_usd * qty;
    else
      unit_usd := yuan / fx;
      unconverted_cny := unconverted_cny + yuan * qty;
    end if;
    if unit_usd is null or round(unit_usd, 2) <= 0 or unit_usd > 100000 then
      raise exception 'ChinaSuuq: invalid unit price' using errcode = '22023';
    end if;
    -- Never multiply rounded display units. Adjacent rounded cumulative
    -- differences allocate fractional cents so stored lines sum to goods.
    previous_goods := goods;
    goods := round(unconverted_usd + unconverted_cny / fx, 2);
    priced := priced || jsonb_build_array(jsonb_build_object(
      'item', item, 'qty', qty, 'market', market, 'unit_usd', unit_usd,
      'line_usd', goods - previous_goods, 'yuan', yuan,
      'rate_used', case when yuan is not null then fx end
    ));
  end loop;
  if goods < 150 then
    raise exception 'ChinaSuuq: minimum merchandise cart is $150 USD, excluding fees and shipping'
      using errcode = '22023';
  end if;
  fee := public.quote_mobile_service_fee((goods * 100)::bigint) / 100.0;
  due := goods + fee;
  if goods * 100 is distinct from p_expected_goods_cents
     or fee * 100 is distinct from p_expected_fee_cents
     or due * 100 is distinct from p_expected_total_cents then
    raise exception using errcode = '22023', message = changed_message;
  end if;

  insert into public.orders (
    reference, user_id, status, payment_status, shipping_method, currency,
    subtotal_usd, service_fee_usd, total_usd, balance_due_usd, amount_paid_usd,
    delivery_address, destination_city, notes
  ) values (
    ref, customer, 'pending', 'pending', public._cs_shipping_enum(p_shipping_method), 'USD',
    goods, fee, due, due, 0, nullif(btrim(p_delivery_address), ''),
    nullif(btrim(p_destination_city), ''), nullif(btrim(p_notes), '')
  ) returning id into order_uuid;

  insert into public.order_items (
    order_id, product_id, product_name, quantity, unit_price, total_price, currency,
    unit_price_cny, exchange_rate, price_cny_snapshot, exchange_rate_snapshot,
    marketplace, marketplace_key, source_url, image_url, variant, variant_name,
    moq_at_purchase, origin, metadata, created_at, updated_at
  )
  select order_uuid, public._cs_safe_uuid(l.item ->> 'product_id'),
    btrim(l.item ->> 'product_name'), l.qty, round(l.unit_usd, 2), l.line_usd, 'USD',
    l.yuan, l.rate_used, l.yuan, l.rate_used,
    public._cs_marketplace_enum(l.market), l.market,
    public._cs_item_text(l.item, array['source_url']), public._cs_item_text(l.item, array['image_url']),
    public._cs_item_text(l.item, array['variant']), public._cs_item_text(l.item, array['variant_name']),
    public._cs_item_int(l.item, array['moq']), 'api',
    jsonb_build_object('pricing_version', 2, 'unit_usd_unrounded', l.unit_usd), now(), now()
  from jsonb_to_recordset(priced) as l(
    item jsonb, qty integer, market text, unit_usd numeric, line_usd numeric, yuan numeric, rate_used numeric
  );

  response := jsonb_build_object(
    'id', order_uuid, 'reference', ref, 'subtotal_usd', goods, 'service_fee_usd', fee,
    'total_usd', due, 'item_count', jsonb_array_length(p_items),
    'cny_per_usd', fx, 'status', 'pending', 'payment_status', 'pending'
  );
  insert into public.mobile_order_v2_receipts (reference, order_id, request_digest, receipt)
    values (ref, order_uuid, v_digest, response);
  return response;
end;
$$;

revoke all on function public.submit_mobile_order_v2(text,text,text,text,text,jsonb,bigint,bigint,bigint)
  from public, anon, authenticated;
grant execute on function public.submit_mobile_order_v2(text,text,text,text,text,jsonb,bigint,bigint,bigint)
  to authenticated;
