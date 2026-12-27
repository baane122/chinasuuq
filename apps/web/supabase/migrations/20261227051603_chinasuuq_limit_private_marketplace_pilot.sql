-- Only a service-role request from the authenticated pilot can reserve an allowance.
-- No credentials, search text, or supplier results are stored in this table.
create table chinasuuq_private.marketplace_pilot_budget (
  provider text primary key check(provider = 'apify'),
  ceiling integer not null check(ceiling between 0 and 500000),
  reserved integer not null default 0 check(reserved between 0 and ceiling),
  expires_at timestamptz not null,
  next_allowed_at timestamptz,
  stopped boolean not null default false
);
alter table chinasuuq_private.marketplace_pilot_budget enable row level security;
revoke all on chinasuuq_private.marketplace_pilot_budget from public,anon,authenticated;
grant select,update on chinasuuq_private.marketplace_pilot_budget to service_role;
insert into chinasuuq_private.marketplace_pilot_budget(provider,ceiling,expires_at)
values ('apify',500000,'2027-01-15 23:55:00+00');

create or replace function public.marketplace_pilot_meter(p_action text,p_units integer default 0)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  b chinasuuq_private.marketplace_pilot_budget;
  decision text := 'read';
begin
  if p_action is null or p_action not in ('read','stop','reserve') or p_units is null or
     (p_action='reserve' and p_units not between 1000 and 25000) or
     (p_action<>'reserve' and p_units<>0) then
    raise exception 'invalid pilot request';
  end if;
  select * into strict b from chinasuuq_private.marketplace_pilot_budget where provider='apify' for update;
  if p_action='stop' then
    update chinasuuq_private.marketplace_pilot_budget set stopped=true where provider='apify' returning * into b;
  end if;
  if b.stopped or b.expires_at<=clock_timestamp()+interval '2 minutes' then
    decision:='stopped';
  elsif p_action='reserve' then
    if b.reserved+p_units>b.ceiling then decision:='allowance-stop';
    elsif b.next_allowed_at>clock_timestamp() then decision:='busy';
    else
      update chinasuuq_private.marketplace_pilot_budget
      set reserved=reserved+p_units, next_allowed_at=clock_timestamp()+interval '8 seconds'
      where provider='apify' returning * into b;
      decision:='reserved';
    end if;
  end if;
  return jsonb_build_object('decision',decision,'granted',b.ceiling,'reserved',b.reserved,
    'remaining',case when decision='stopped' then 0 else b.ceiling-b.reserved end,
    'expiresAt',floor(extract(epoch from b.expires_at)*1000)::bigint);
end
$$;
revoke all on function public.marketplace_pilot_meter(text,integer) from public,anon,authenticated;
grant execute on function public.marketplace_pilot_meter(text,integer) to service_role;
