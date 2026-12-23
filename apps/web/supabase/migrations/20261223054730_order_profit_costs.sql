-- New finance-only ledger; no changes to order pricing, customer records or existing permissions.
create or replace function public.can_manage_order_profit()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.is_active is true
    and (p.role::text = 'super_admin' or (p.role::text = 'staff' and exists (
      select 1 from public.staff_profiles s where s.user_id = p.id and s.is_active is true
      and (s.is_super_admin is true or exists (
        select 1 from public.permissions g where g.role = s.role and g.permission::text = 'verify_payment'
      ))
    )))
  );
$$;
revoke all on function public.can_manage_order_profit() from public, anon, authenticated;
grant execute on function public.can_manage_order_profit() to authenticated, service_role;
create table public.order_profit_costs (
  order_id uuid primary key references public.orders(id) on delete cascade,
  supplier_usd numeric(12,2) check (supplier_usd >= 0),
  logistics_usd numeric(12,2) check (logistics_usd >= 0),
  payment_usd numeric(12,2) check (payment_usd >= 0),
  operations_usd numeric(12,2) check (operations_usd >= 0),
  credits_usd numeric(12,2) check (credits_usd >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid
);
alter table public.order_profit_costs enable row level security;
revoke all on public.order_profit_costs from public, anon, authenticated;
grant select, insert, update, delete on public.order_profit_costs to authenticated, service_role;
create policy order_profit_finance_only on public.order_profit_costs
  for all to authenticated using ((select public.can_manage_order_profit()))
  with check ((select public.can_manage_order_profit()));
create function public.stamp_order_profit_costs() returns trigger
language plpgsql security invoker set search_path = ''
as $$ begin
  if tg_op = 'UPDATE' and new.order_id is distinct from old.order_id then
    raise exception 'Cost records cannot move to another order';
  end if;
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end; $$;
revoke all on function public.stamp_order_profit_costs() from public, anon, authenticated;
create trigger stamp_order_profit_costs before insert or update on public.order_profit_costs
for each row execute function public.stamp_order_profit_costs();
