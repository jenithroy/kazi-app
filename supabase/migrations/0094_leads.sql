-- ============================================================================
-- 0094_leads.sql
--
-- One list for everyone who has asked for something and not bought yet, and a "Sales first"
-- step for orders that were paid on a website.
--
--   leads                  a request or an email address sent through kazimanufacturing.com or
--                          blanksbypinkk.com: the quote forms, Create by design, pricing, merch,
--                          the popups, embroidery requests. The Worker is the only writer
--                          (ingest_website_lead); the Sales > Leads page reads and updates them.
--   orders.released_at     when Sales sent a website order on to production. Until then the
--                          Production page does not show it; every other page does, as before.
--   fs_orders              gains "releasedAt" and "releasedBy", appended (a view can only gain
--                          columns at the end); security invoker set again (see 0018).
--   fs_leads               the camelCase view the app reads.
--   lead_to_order()        makes a won lead into an order, numbered with the lead's WEB-nnn.
--   website_order_limits_ok()  now counts leads and website orders together.
--   meta_leads             people with Sales access may read and update them too.
--
-- The one change to existing rows: a website order that is already being worked on (moved past
-- "Order Received", or no longer "Active") is marked as released, so it stays in Production.
--
-- Additive: nothing is dropped or deleted. Safe to run twice.
-- Undo: supabase/undo/0094_leads.undo.sql
-- ============================================================================

-- --- 1. The leads table -----------------------------------------------------------------
create table if not exists public.leads (
  id          uuid primary key default gen_random_uuid(),
  ref         text not null,
  key         uuid not null,
  site        text not null default 'kazi',
  source      text not null default 'quote',
  name        text,
  email       text,
  phone       text,
  company     text,
  summary     text,
  quantity    integer,
  message     text,
  web_data    jsonb not null default '{}'::jsonb,
  status      text not null default 'new',
  notes       text,
  order_id    uuid references public.orders(id) on delete set null,
  ip_hash     text,
  created_at  timestamptz not null default now(),
  constraint leads_site_check   check (site in ('kazi', 'blanks')),
  constraint leads_source_check check (source in ('quote', 'design', 'pricing', 'popup', 'merch', 'quiz', 'embroidery')),
  constraint leads_status_check check (status in ('new', 'contacted', 'quoted', 'won', 'lost'))
);
create unique index if not exists leads_key_key on public.leads (key);
create index if not exists leads_created_idx on public.leads (created_at desc);

comment on table public.leads is
  'Requests and email addresses sent through the websites. Written only by the Worker (ingest_website_lead); see 0094.';
comment on column public.leads.ref is 'WEB-nnn, the number the sender is given; it becomes the order number if the lead is won.';
comment on column public.leads.key is 'The sender''s own key: one row per key, so a resend never makes a second lead.';
comment on column public.leads.web_data is 'What the website sent, in the same shape as orders.web_data.';
comment on column public.leads.ip_hash is 'A salted hash of the sender''s address, kept only so the hourly limits can count. Not in any view.';

alter table public.leads enable row level security;
drop policy if exists require_known_issuer on public.leads;
create policy require_known_issuer on public.leads as restrictive for all to authenticated using (app_issuer_ok());
drop policy if exists leads_read on public.leads;
create policy leads_read on public.leads for select to authenticated
  using ((select public.app_can_view('sales')) or (select public.app_can_view('orders')));
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using ((select public.app_can_edit('sales')) or (select public.app_can_edit('orders')))
  with check ((select public.app_can_edit('sales')) or (select public.app_can_edit('orders')));
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using ((select public.app_can_edit('sales')) or (select public.app_can_edit('orders')));

-- The app may read and delete leads, and change only the team's own columns. What the sender wrote stays as sent.
revoke all on public.leads from anon, authenticated;
grant select, delete on public.leads to authenticated;
grant update (status, notes, order_id) on public.leads to authenticated;
grant all on public.leads to service_role;

create or replace view public.fs_leads as
  select l.id::text        as id,
         l.ref,
         l.site,
         l.source,
         l.name,
         l.email,
         l.phone,
         l.company,
         l.summary,
         l.quantity,
         l.message,
         l.web_data        as web,
         l.status,
         l.notes,
         l.order_id::text  as "orderId",
         l.created_at      as "createdAt"
    from public.leads l;
alter view public.fs_leads set (security_invoker = on);
revoke all on public.fs_leads from anon, authenticated;
grant select on public.fs_leads to authenticated;
grant select on public.fs_leads to service_role;

-- --- 2. Website orders go to Sales first ---------------------------------------------------
alter table public.orders add column if not exists released_at timestamptz;
alter table public.orders add column if not exists released_by text;
comment on column public.orders.released_at is
  'Website orders: when Sales sent the order to production. Null = not yet; the Production page leaves it out.';
comment on column public.orders.released_by is 'Website orders: who sent it to production.';

update public.orders
   set released_at = now(), released_by = 'Already in production'
 where source = 'website' and released_at is null
   and (stage is distinct from 'Order Received' or status is distinct from 'Active');

create or replace view public.fs_orders as
  select o.id::text as id,
    o.order_no                as "orderId",
    o.customer_name           as "customerName",
    o.style_name              as "styleName",
    o.colorway,
    o.fabric_type             as "fabricType",
    o.quantity,
    o.price_per_pc_npr        as "pricePerPcNPR",
    o.total_value_npr         as "totalValueNPR",
    o.fabric_cost_per_pc_npr  as "fabricCostPerPcNPR",
    o.fabric_grams_used       as "fabricGramsUsed",
    o.fabric_required_per_pc  as "fabricRequiredPerPc",
    o.material_cost_total_npr as "materialCostTotalNPR",
    o.stage,
    o.status,
    to_char(o.order_date::timestamptz,    'YYYY-MM-DD') as date,
    to_char(o.delivery_date::timestamptz, 'YYYY-MM-DD') as "deliveryDate",
    coalesce(pe.full_name, '') as "assignedTo",
    o.invoice_ref             as "invoiceRef",
    o.sample_name             as "sampleName",
    o.notes,
    o.created_by              as "createdBy",
    o.created_at              as "createdAt",
    coalesce((select jsonb_agg(jsonb_build_object(
        'stage', h.stage,
        'date',  to_char(h.changed_at::timestamptz, 'YYYY-MM-DD'),
        'by',    h.changed_by) order by h.seq)
      from public.order_stage_history h where h.order_id = o.id), '[]'::jsonb) as "stageHistory",
    coalesce((select jsonb_agg(jsonb_build_object(
        'id',   n.id::text,
        'text', n.text,
        'by',   n.author) order by n.created_at)
      from public.order_notes n where n.order_id = o.id), '[]'::jsonb) as "notesList",
    o.customer_id,
    o.assigned_to,
    o.embellishments,
    o.sample_id::text         as "sampleId",
    o.region,
    o.recipe_id::text         as "recipeId",
    o.pattern_id::text        as "patternId",
    o.source,
    o.web_seen_at             as "webSeenAt",
    o.web_seen_by             as "webSeenBy",
    o.web_data                as web,
    o.archived_at             as "archivedAt",
    o.released_at             as "releasedAt",
    o.released_by             as "releasedBy"
  from public.orders o
  left join public.people pe on pe.id = o.assigned_to;
alter view public.fs_orders set (security_invoker = on);

-- --- 3. One set of hourly limits for leads and website orders ------------------------------
create or replace function public.website_order_limits_ok(p_ip text, p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  with recent as (
    select web_ip_hash as ip, lower(web_data #>> '{contact,email}') as email
      from public.orders
     where source = 'website' and created_at > now() - interval '1 hour'
    union all
    select ip_hash, lower(email)
      from public.leads
     where created_at > now() - interval '1 hour'
  )
  select
    (coalesce(p_ip, '') = '' or (select count(*) from recent where ip = p_ip) < 10)
    and (coalesce(p_email, '') = '' or (select count(*) from recent where email = lower(p_email)) < 5)
    and (select count(*) from recent) < 120;
$fn$;
revoke all on function public.website_order_limits_ok(text, text) from public, anon, authenticated;
grant execute on function public.website_order_limits_ok(text, text) to service_role;

-- --- 4. The one door for leads --------------------------------------------------------------
create or replace function public.ingest_website_lead(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_key     uuid;
  v_found   public.leads%rowtype;
  v_web     jsonb;
  v_ip      text;
  v_email   text;
  v_site    text;
  v_source  text;
  v_qty     integer := null;
  v_ref     text;
  v_id      uuid;
  v_replay  boolean;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid: body' using errcode = 'PT400';
  end if;
  begin
    v_key := (p ->> 'key')::uuid;
  exception when others then
    v_key := null;
  end;
  if v_key is null then
    raise exception 'invalid: key' using errcode = 'PT400';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('website-lead:' || v_key::text, 0));
  select * into v_found from public.leads where key = v_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_found.id, 'ref', v_found.ref);
  end if;

  v_site := coalesce(nullif(p ->> 'site', ''), 'kazi');
  v_source := coalesce(nullif(p ->> 'source', ''), 'quote');
  if v_site not in ('kazi', 'blanks') then
    raise exception 'invalid: site' using errcode = 'PT400';
  end if;
  if v_source not in ('quote', 'design', 'pricing', 'popup', 'merch', 'quiz', 'embroidery') then
    raise exception 'invalid: source' using errcode = 'PT400';
  end if;

  v_email := lower(left(btrim(coalesce(p ->> 'email', '')), 254));
  if v_email = '' then
    raise exception 'invalid: email' using errcode = 'PT400';
  end if;

  v_web := case when jsonb_typeof(p -> 'web') = 'object' then p -> 'web' else '{}'::jsonb end;
  if pg_column_size(v_web) > 200000 then
    raise exception 'invalid: web is too large' using errcode = 'PT400';
  end if;

  begin
    v_qty := nullif(p ->> 'quantity', '')::integer;
  exception when others then
    v_qty := null;
  end;
  if v_qty is not null and (v_qty < 1 or v_qty > 1000000) then
    v_qty := null;
  end if;

  v_ip := nullif(left(coalesce(p ->> 'ip_hash', ''), 128), '');
  v_replay := coalesce(p ->> 'replay', 'false') = 'true';
  if not v_replay and not public.website_order_limits_ok(v_ip, v_email) then
    raise exception 'rate_limited' using errcode = 'PT429';
  end if;

  v_ref := 'WEB-' || lpad(nextval('public.web_order_seq')::text, 3, '0');
  insert into public.leads (ref, key, site, source, name, email, phone, company, summary, quantity, message, web_data, ip_hash)
  values (
    v_ref, v_key, v_site, v_source,
    nullif(left(btrim(regexp_replace(coalesce(p ->> 'name', ''), '[[:cntrl:]]+', ' ', 'g')), 120), ''),
    v_email,
    nullif(left(btrim(regexp_replace(coalesce(p ->> 'phone', ''), '[[:cntrl:]]+', ' ', 'g')), 40), ''),
    nullif(left(btrim(regexp_replace(coalesce(p ->> 'company', ''), '[[:cntrl:]]+', ' ', 'g')), 160), ''),
    nullif(left(btrim(regexp_replace(coalesce(p ->> 'summary', ''), '[[:cntrl:]]+', ' ', 'g')), 200), ''),
    v_qty,
    nullif(left(btrim(regexp_replace(coalesce(p ->> 'message', ''), '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]+', ' ', 'g')), 4000), ''),
    v_web, v_ip
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'duplicate', false, 'id', v_id, 'ref', v_ref);
end;
$fn$;
comment on function public.ingest_website_lead(jsonb) is
  'The one door for website leads (called by the Worker with the service key). Idempotent on p.key; rate-limited (PT429); see 0094.';
revoke all on function public.ingest_website_lead(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_website_lead(jsonb) to service_role;

-- --- 5. A won lead becomes an order ----------------------------------------------------------
-- Runs as the person pressing the button (security invoker): they need Edit on Orders, as for any new order.
create or replace function public.lead_to_order(p_lead uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_lead  public.leads%rowtype;
  v_id    uuid;
  v_today date := (now() at time zone 'Asia/Kathmandu')::date;
begin
  select * into v_lead from public.leads where id = p_lead for update;
  if not found then
    raise exception 'That lead is not there, or you may not change it.' using errcode = 'PT404';
  end if;
  if v_lead.order_id is not null then
    return jsonb_build_object('ok', true, 'orderId', v_lead.order_id, 'ref', v_lead.ref);
  end if;

  v_id := gen_random_uuid();
  insert into public.orders
    (id, order_no, customer_name, style_name, quantity, price_per_pc_npr, total_value_npr,
     stage, status, order_date, notes, created_by, source, web_ref, web_data)
  values
    (v_id, v_lead.ref, coalesce(v_lead.company, v_lead.name, v_lead.email), v_lead.summary, coalesce(v_lead.quantity, 0), 0, 0,
     'Order Received', 'Active', v_today, v_lead.message, 'Website', 'website', v_lead.key, v_lead.web_data);
  insert into public.order_stage_history (order_id, stage, changed_at, changed_by, seq)
  values (v_id, 'Order Received', v_today, 'Website', 0);
  update public.leads set order_id = v_id, status = 'won' where id = p_lead;

  return jsonb_build_object('ok', true, 'orderId', v_id, 'ref', v_lead.ref);
end;
$fn$;
revoke all on function public.lead_to_order(uuid) from public, anon;
grant execute on function public.lead_to_order(uuid) to authenticated;

-- --- 6. Sales may see the files, and Meta's lead-form leads -----------------------------------
drop policy if exists website_leads_read on storage.objects;
create policy website_leads_read on storage.objects
  for select to authenticated
  using (bucket_id = 'website-orders' and (select public.app_can_view('sales')));

do $$
begin
  if to_regclass('public.meta_leads') is not null then
    drop policy if exists meta_leads_sales_read on public.meta_leads;
    create policy meta_leads_sales_read on public.meta_leads
      for select to authenticated using ((select public.app_can_view('sales')));
    drop policy if exists meta_leads_sales_write on public.meta_leads;
    create policy meta_leads_sales_write on public.meta_leads
      for update to authenticated
      using ((select public.app_can_edit('sales'))) with check ((select public.app_can_edit('sales')));
  end if;
end $$;

-- --- 7. The Leads page updates as they arrive -------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'leads') then
    alter publication supabase_realtime add table public.leads;
  end if;
end $$;

notify pgrst, 'reload schema';
