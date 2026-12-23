-- Public, non-secret banner content only. Editors keep unpublished drafts in their browser.
create table public.mobile_home (
  key text primary key check (key = 'home_v1'),
  value jsonb not null check (octet_length(value::text) <= 16000),
  updated_at timestamptz not null default now()
);
alter table public.mobile_home enable row level security;
revoke all on public.mobile_home from public,anon,authenticated;
grant select on public.mobile_home to anon, authenticated;
grant insert (key,value),update (value) on public.mobile_home to authenticated;
create policy "Read mobile campaigns" on public.mobile_home for select to anon,authenticated using (true);

create function public.mobile_home_check_v1() returns trigger language plpgsql
set search_path = '' as $$
declare
  cfg jsonb := new.value;
  slide jsonb;
  wording jsonb;
  seen text[] := '{}';
  enabled boolean := false;
  moment text;
begin
  if (jsonb_typeof(cfg) = 'object' and cfg->'version' = '1'::jsonb
      and jsonb_typeof(cfg->'autoplay')='boolean'
      and jsonb_typeof(cfg->'rotationSeconds')='number'
      and (cfg->>'rotationSeconds')::integer between 3 and 15
      and cfg - array['version','autoplay','rotationSeconds','slides']='{}'::jsonb
      and jsonb_array_length(cfg->'slides') between 1 and 6) is not true then
    raise exception 'Invalid banner settings';
  end if;
  for slide in select jsonb_array_elements(cfg->'slides') loop
    if (slide ?& array['id','enabled','art','image','tone','action','en','so','startsAt','endsAt']
        and slide - array['id','enabled','art','image','tone','action','en','so','startsAt','endsAt']='{}'::jsonb
        and jsonb_typeof(slide->'id')='string' and slide->>'id' ~ '^[a-z0-9_-]{1,40}$'
        and not (slide->>'id'=any(seen))
        and jsonb_typeof(slide->'enabled')='boolean'
        and slide->>'art' in ('shopper','recipient','friends')
        and slide->>'tone' in ('orange','peach','ink')
        and jsonb_typeof(slide->'action')='string'
        and slide->>'action' in ('search','photo','markets','categories','basket','1688','alibaba','yiwugo','chinagoods')
        and (slide->>'image' is null or slide->>'image' ~ '^https://athkmrvsaijwgsyvwrbp[.]supabase[.]co/storage/v1/object/public/mobile-banners/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$')) is not true then
      raise exception 'Invalid mobile banner';
    end if;
    seen := array_append(seen,slide->>'id');
    enabled := enabled or (slide->>'enabled')::boolean;
    foreach wording in array array[slide->'en',slide->'so'] loop
      if (concat(wording->>'line1',wording->>'line2',wording->>'cta') !~ '[[:cntrl:]]'
          and wording - array['line1','line2','cta']='{}'::jsonb and
          jsonb_typeof(wording->'line1')='string' and length(trim(wording->>'line1')) between 1 and 22 and
          jsonb_typeof(wording->'line2')='string' and length(trim(wording->>'line2')) between 1 and 22 and
          jsonb_typeof(wording->'cta')='string' and length(trim(wording->>'cta')) between 1 and 20) is not true then
        raise exception 'Incomplete bilingual banner';
      end if;
    end loop;
    foreach moment in array array[slide->>'startsAt',slide->>'endsAt'] loop
      if moment is not null and (moment !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{3})?Z$'
          or not isfinite(moment::timestamptz)) then raise exception 'Invalid banner time'; end if;
    end loop;
    if (slide->>'endsAt')::timestamptz <= (slide->>'startsAt')::timestamptz then
      raise exception 'Banner end must follow start';
    end if;
  end loop;
  if not enabled then raise exception 'Enable at least one banner'; end if;
  new.updated_at := clock_timestamp();
  return new;
end
$$;
revoke all on function public.mobile_home_check_v1() from public,anon,authenticated;
create trigger validate_mobile_home before insert or update on public.mobile_home
for each row execute function public.mobile_home_check_v1();

-- Use the same active-staff permission as the existing website editor.
create policy "Publish mobile campaigns" on public.mobile_home for all to authenticated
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

-- Immutable public WebP creatives. No list, overwrite or deletion permissions.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('mobile-banners','mobile-banners',true,1048576,array['image/webp']);
create policy "Upload mobile banner art" on storage.objects for insert to authenticated
with check (
  bucket_id='mobile-banners' and name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$'
  and ((select public.is_super_admin()) or (
    (select public.is_staff_or_admin()) and exists (
      select 1 from public.staff_profiles sp
      where sp.user_id = (select auth.uid()) and sp.is_active is not false
        and (sp.is_super_admin is true or sp.role::text = 'super_admin' or exists (
          select 1 from public.permissions p where p.role = sp.role and p.permission::text = 'manage_roles'
        ))
    )
  ))
);
notify pgrst, 'reload schema';
