-- Only published, visitor-facing content belongs here. Private settings and drafts stay separate.
create table public.landing_page (
  key text primary key check (key = 'landing_page_v1'),
  value jsonb not null check (
    jsonb_typeof(value) = 'object' and octet_length(value::text) <= 12000
    and value ?& array['en','so','action','hero','motion','showBusiness','showHelp','featuredMarket']
    and value->>'action' in ('quote','download','whatsapp')
    and value->>'hero' in ('shopper','classic')
    and value->>'featuredMarket' in ('1688','alibaba','yiwugo','chinagoods')
  ),
  updated_at timestamptz not null default now()
);
alter table public.landing_page enable row level security;
revoke all on public.landing_page from public, anon, authenticated;
grant select on public.landing_page to anon, authenticated;
grant insert, update on public.landing_page to authenticated;
create policy "Published campaign" on public.landing_page for select to anon, authenticated using (true);
create policy "Mission Control publishers" on public.landing_page for all to authenticated
using (
  (select public.is_super_admin()) or (
    (select public.is_staff_or_admin()) and exists (
      select 1 from public.staff_profiles sp
      where sp.user_id = (select auth.uid()) and sp.is_active is not false
        and (sp.is_super_admin is true or sp.role::text = 'super_admin' or exists (
          select 1 from public.permissions p where p.role = sp.role and p.permission::text = 'manage_roles'
        ))
    )
  )
);
