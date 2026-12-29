-- Undo of 0094_leads.sql. The leads themselves are lost: copy them out first if they matter.
-- orders.released_at / released_by and the two columns at the end of fs_orders are left in place (a view cannot lose columns
-- without being dropped, and other views depend on it). They are harmless when unused.

drop function if exists public.lead_to_order(uuid);
drop function if exists public.ingest_website_lead(jsonb);

-- the limits as 0071 had them (website orders only)
create or replace function public.website_order_limits_ok(p_ip text, p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select
    (coalesce(p_ip, '') = ''
       or (select count(*) from public.orders
            where source = 'website' and created_at > now() - interval '1 hour' and web_ip_hash = p_ip) < 10)
    and (coalesce(p_email, '') = ''
       or (select count(*) from public.orders
            where source = 'website' and created_at > now() - interval '1 hour' and lower(web_data #>> '{contact,email}') = lower(p_email)) < 5)
    and (select count(*) from public.orders
          where source = 'website' and created_at > now() - interval '1 hour') < 120;
$fn$;

drop view if exists public.fs_leads;
drop table if exists public.leads;

drop policy if exists website_leads_read on storage.objects;
do $$
begin
  if to_regclass('public.meta_leads') is not null then
    drop policy if exists meta_leads_sales_read on public.meta_leads;
    drop policy if exists meta_leads_sales_write on public.meta_leads;
  end if;
end $$;

notify pgrst, 'reload schema';
