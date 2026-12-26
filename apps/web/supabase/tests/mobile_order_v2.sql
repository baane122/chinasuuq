-- Standalone regression suite for an EMPTY, disposable PostgreSQL cluster:
-- psql -X -v ON_ERROR_STOP=1 -f mobile_order_v2.sql
-- Creates temporary test roles, schema, and synthetic customers, then rolls back.
\set ON_ERROR_STOP on
begin;
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.test_user', true), '')::uuid
$$;
create function public.fx_cny_per_usd() returns numeric language sql stable as $$
  select current_setting('app.test_fx')::numeric
$$;
create function public.fx_service_fee_pct() returns numeric language sql stable as $$ select 0.05 $$;
create function public.is_staff_or_admin() returns boolean language sql stable as $$ select false $$;
create type public.order_status as enum ('pending','confirmed');
create type public.payment_status as enum ('pending','confirmed');
create type public.shipping_method as enum ('air','sea','land');
create type public.marketplace_type as enum ('1688','taobao');
create table public.profiles(id uuid primary key, is_active boolean);
insert into public.profiles values
 ('00000000-0000-0000-0000-000000000001', true),
 ('00000000-0000-0000-0000-000000000002', true),
 ('00000000-0000-0000-0000-000000000003', false);
create table public.orders(
  id uuid primary key default gen_random_uuid(), reference text, user_id uuid references public.profiles(id),
  status public.order_status, payment_status public.payment_status, shipping_method public.shipping_method,
  currency text, subtotal_usd numeric(12,2), service_fee_usd numeric(12,2), total_usd numeric(12,2),
  balance_due_usd numeric(12,2), amount_paid_usd numeric(12,2), delivery_address text,
  destination_city text, notes text, quote_id uuid
);
create table public.order_items(
  order_id uuid references public.orders(id), product_id uuid, product_name text, quantity integer,
  unit_price numeric(12,2), total_price numeric(12,2), currency text, unit_price_cny numeric(12,2),
  exchange_rate numeric(12,6), price_cny_snapshot numeric, exchange_rate_snapshot numeric,
  marketplace public.marketplace_type, marketplace_key text, source_url text, image_url text,
  variant text, variant_name text, moq_at_purchase integer, origin text, metadata jsonb,
  created_at timestamptz, updated_at timestamptz
);
\ir ../migrations/202609260001_mobile_order_submit.sql
\ir ../migrations/202610030008_server_decides_money.sql
\ir ../migrations/202610310011_mobile_order_active_account.sql
\ir ../migrations/20261223055135_customer_cart_minimum_150.sql
\ir ../migrations/20261226082044_tiered_mobile_checkout.sql
\ir ../migrations/20261226091301_amount_only_mobile_fee.sql

set local plpgsql.check_asserts = on;
set local app.test_fx = '6.6';
set local app.test_user = '00000000-0000-0000-0000-000000000001';
set local role authenticated;
do $$
declare
  goods bigint;
  fee bigint;
  response jsonb;
  source jsonb;
  original jsonb;
  lines constant jsonb := '[
    {"product_name":"Garden lights","quantity":20,"unit_price_cny":38,"unit_price_usd":1,"marketplace_key":"1688"},
    {"product_name":"Kitchen set","quantity":16,"unit_price_cny":55,"unit_price_usd":8.3333333333333,"marketplace_key":"taobao"},
    {"product_name":"Earbuds","quantity":2,"unit_price_cny":89,"unit_price_usd":13.4848484848,"marketplace_key":"1688"}
  ]';
begin
  assert not has_function_privilege('anon', 'public.submit_mobile_order_v2(text,text,text,text,text,jsonb,bigint,bigint,bigint)', 'EXECUTE');
  assert not has_table_privilege('authenticated', 'public.mobile_order_v2_receipts', 'SELECT,INSERT,UPDATE,DELETE');
  assert has_function_privilege('anon', 'public.quote_mobile_service_fee(bigint)', 'EXECUTE');
  assert public.quote_mobile_service_fee(14999) is null;
  assert public.quote_mobile_service_fee(-1) is null;
  assert public.quote_mobile_service_fee(45727) = 3658;
  for goods, fee in select * from (values
    (15000,1200), (15007,1201), (50000,4000), (50001,3000), (50025,3002),
    (200000,12000), (200001,10000), (250000,12500), (250010,12501)
  ) values_in_cents loop
    assert public.quote_mobile_service_fee(goods) = fee;
    source := jsonb_build_array(jsonb_build_object('product_name','Sample','quantity',1,
              'unit_price_usd',goods/100.0,'freight',100,'duties',200,'service_fee_pct',0));
    response := public.submit_mobile_order_v2('tier-'||goods, 'sea', null, 'Hargeisa', null,
                source, goods, fee, goods+fee);
    assert (response->>'service_fee_usd')::numeric*100 = fee;
    assert (response->>'total_usd')::numeric*100 = goods+fee;
  end loop;

  original := public.submit_mobile_order_v2('screen', 'air', null, 'Hargeisa', null,
                lines, 27545, 2204, 29749);
  assert not (original ? 'service_fee_pct');
  assert (original->>'item_count')::integer = 3;
  perform public.submit_mobile_order_v2('mixed', 'sea', null, null, null,
    '[{"product_name":"USD","unit_price_cny":100,"unit_price_usd":50,"marketplace_key":"dollarstore","quantity":1},
      {"product_name":"CNY","unit_price_cny":330,"quantity":2}]',15000,1200,16200);
  source := '[{"product_name":"Sample","unit_price_usd":150,"quantity":1}]';
  response := public.submit_mobile_order('legacy', 'sea', null,null,null,0.08,source);
  assert (response->>'service_fee_usd')::numeric = 7.50;
  begin
    perform public.submit_mobile_order_v2('legacy', 'sea', null,null,null,source,15000,1200,16200);
    raise exception 'Legacy reference collision accepted';
  exception when sqlstate '22023' then assert sqlerrm like '%reference conflict%'; end;
  begin
    perform public.submit_mobile_order_v2('short', 'sea', null,null,null,
      '[{"product_name":"Below minimum","quantity":1,"unit_price_usd":149.99,"freight":100}]',14999,1200,16199);
    raise exception 'Under-minimum cart accepted';
  exception when sqlstate '22023' then assert sqlerrm like '%minimum merchandise cart%'; end;
  begin
    perform public.submit_mobile_order_v2('tiny', 'sea', null,null,null,
      '[{"product_name":"Below display precision","quantity":100000,"unit_price_usd":0.004}]',40000,3200,43200);
    raise exception 'Zero display price accepted';
  exception when sqlstate '22023' then assert sqlerrm like '%invalid unit price%'; end;
  begin
    perform public.submit_mobile_order_v2('tampered', 'air', null,'Hargeisa',null,lines,27545,1377,28922);
    raise exception 'Legacy fee accepted';
  exception when sqlstate '22023' then assert sqlerrm like '%basket price changed%'; end;
  begin
    perform public.submit_mobile_order_v2('missing', 'air', null,'Hargeisa',null,lines,27545,2204,null);
    raise exception 'Incomplete confirmation accepted';
  exception when sqlstate '22023' then assert sqlerrm like '%basket price changed%'; end;
  perform set_config('app.test_fx','7',true);
  begin
    perform public.submit_mobile_order_v2('stale', 'air', null,'Hargeisa',null,lines,27545,2204,29749);
    raise exception 'Stale FX accepted';
  exception when sqlstate '22023' then assert sqlerrm like '%basket price changed%'; end;
  assert public.submit_mobile_order_v2('screen', 'air', null, 'Hargeisa', null,lines,27545,2204,29749) = original;
  begin
    perform public.submit_mobile_order_v2('screen', 'sea', null,'Hargeisa',null,lines,27545,2204,29749);
    raise exception 'Changed request reused existing receipt';
  exception when sqlstate '22023' then assert sqlerrm like '%reference conflict%'; end;
  perform set_config('app.test_user','00000000-0000-0000-0000-000000000002',true);
  begin
    perform public.submit_mobile_order_v2('screen', 'air', null,'Hargeisa',null,lines,27545,2204,29749);
    raise exception 'Foreign request reused receipt';
  exception when sqlstate '22023' then assert sqlerrm like '%reference conflict%'; end;
  perform set_config('app.test_user','00000000-0000-0000-0000-000000000003',true);
  begin
    perform public.submit_mobile_order_v2('inactive', 'sea', null,null,null,source,15000,1200,16200);
    raise exception 'Inactive customer created an order';
  exception when insufficient_privilege then assert sqlerrm like '%active signed-in%'; end;
end;
$$;
reset role;
do $$
begin
  assert (select count(*) = 12 from public.orders);
  assert (select count(*) = 11 from public.mobile_order_v2_receipts);
  assert (select bool_and(status = 'pending' and payment_status = 'pending' and
          amount_paid_usd = 0 and balance_due_usd = total_usd) from public.orders);
  assert (select array_agg(total_price order by quantity desc) = array[115.15,133.33,26.97]
          from public.order_items i join public.orders o on i.order_id = o.id where o.reference = 'screen');
  assert not exists (
    select o.id from public.orders o left join public.order_items i on i.order_id = o.id
    group by o.id having sum(i.total_price) is distinct from o.subtotal_usd
  );
end;
$$;
rollback;
