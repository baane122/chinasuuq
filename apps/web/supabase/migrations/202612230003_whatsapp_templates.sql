-- Public, bilingual text only. Customer data is interpolated locally.
create table public.whatsapp_templates (
  key text primary key check (key = 'templates_v1'),
  value jsonb not null check (octet_length(value::text) <= 24000),
  updated_at timestamptz not null default now()
);
alter table public.whatsapp_templates enable row level security;
revoke all on public.whatsapp_templates from public,anon,authenticated;
grant select on public.whatsapp_templates to anon, authenticated;
grant insert (key,value),update (value) on public.whatsapp_templates to authenticated;
create policy "Read WhatsApp templates" on public.whatsapp_templates for select to anon,authenticated using (true);

create function public.whatsapp_templates_check_v1() returns trigger language plpgsql
set search_path = '' as $$
declare
  cfg jsonb := new.value;
  kind text;
  lang text;
  body text;
  required text;
  extra text;
begin
  if (jsonb_typeof(cfg) = 'object' and cfg->'version' = '1'::jsonb
      and cfg - array['version','basket','product','order','support']='{}'::jsonb) is not true then
    raise exception 'Invalid WhatsApp settings';
  end if;
  foreach kind in array array['basket','product','order','support'] loop
    if (jsonb_typeof(cfg->kind)='object' and (cfg->kind) - array['en','so']='{}'::jsonb) is not true then
      raise exception 'Missing WhatsApp template';
    end if;
    required := case kind when 'basket' then '{items}' when 'product' then '{product}' when 'order' then '{reference}' else '' end;
    extra := case kind when 'basket' then '{total}' when 'order' then '{status}' else '' end;
    foreach lang in array array['en','so'] loop
      body := cfg->kind->>lang;
      if (jsonb_typeof(cfg->kind->lang)='string' and length(body) between 1 and 600 and body ~ '[^[:space:]]'
          and strpos(body,required)>0 and replace(replace(body,required,''),extra,'') !~ '[{}]') is not true then
        raise exception 'Check WhatsApp template and variables';
      end if;
    end loop;
  end loop;
  new.updated_at := clock_timestamp();
  return new;
end
$$;
revoke all on function public.whatsapp_templates_check_v1() from public,anon,authenticated;
create trigger validate_whatsapp_templates before insert or update on public.whatsapp_templates
for each row execute function public.whatsapp_templates_check_v1();

-- Use the same active-staff permission as the existing website editor.
create policy "Publish WhatsApp templates" on public.whatsapp_templates for all to authenticated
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

notify pgrst, 'reload schema';
