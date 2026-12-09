-- ============================================================================
-- 0083_order_archive.sql
--
-- Old orders can be put away. The Production page's "Finished and cancelled" list has held
-- every closed order since the first one, and nothing but Delete (which loses the notes and
-- the history) ever took one off it. An archived order is still a real order: the Dashboard,
-- Sales, a customer's card and a tech pack's order count all keep counting it. Only the
-- working lists on the website and the phone stop showing it.
--
--   orders.archived_at   when it was put away; null for one still in the list
--   fs_orders            carries it as "archivedAt", appended (a view can only gain columns
--                        at the end), and security invoker set again because REPLACE drops
--                        reloptions (see 0018). REPLACE keeps the privileges, so no grant here.
--   archive_orders()     put away (or bring back) a list of orders. Only a finished or
--                        cancelled order can be archived, and only by someone who may edit
--                        orders: the same check the table's own write policy makes.
--   a trigger            an order that is reactivated (Cancelled or Completed back to Active,
--                        a step back from Delivered) comes out of the archive by itself, from
--                        either app, with no client having to remember to clear the mark.
--
-- Additive only: nothing is dropped and no row is touched. Safe to run twice.
-- ============================================================================

-- ─── 1. The column ───────────────────────────────────────────────────────────

alter table public.orders
  add column if not exists archived_at timestamptz;

comment on column public.orders.archived_at is
  'When the order was put away (taken off the Finished list). Null while it is still listed. Only a Completed, Cancelled or Delivered order can carry one; reopening clears it (trigger orders_unarchive_on_reopen).';

-- ─── 2. An open order is never archived ──────────────────────────────────────

create or replace function public.orders_unarchive_on_reopen()
returns trigger
language plpgsql
as $$
begin
  if coalesce(new.status, '') not in ('Completed', 'Cancelled', 'Delivered') then
    new.archived_at := null;
  end if;
  return new;
end $$;

drop trigger if exists orders_unarchive_on_reopen on public.orders;
create trigger orders_unarchive_on_reopen
  before insert or update of status, archived_at on public.orders
  for each row execute function public.orders_unarchive_on_reopen();

-- ─── 3. Putting away and bringing back ───────────────────────────────────────

-- Archive (p_archive true) or bring back the orders named. Only closed orders are touched,
-- and one already in the state asked for is left as it is, so its date stays. Returns how
-- many really changed.
create or replace function public.archive_orders(p_ids uuid[], p_archive boolean default true)
returns integer
language plpgsql
volatile
strict
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  n integer;
begin
  -- the table carries these as policies; a function that runs as its owner has to ask itself
  if not coalesce(app_issuer_ok(), false) then
    raise exception 'That sign-in is not recognised.' using errcode = '42501';
  end if;
  if not coalesce(app_can_edit('orders'), false) then
    raise exception 'You cannot change orders.' using errcode = '42501';
  end if;

  update orders
     set archived_at = case when p_archive then now() else null end
   where id = any (p_ids)
     and status in ('Completed', 'Cancelled', 'Delivered')
     and (archived_at is null) = p_archive;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.archive_orders(uuid[], boolean) from public, anon;
grant execute on function public.archive_orders(uuid[], boolean) to authenticated, service_role;

-- ─── 4. fs_orders: the same as 0071 left it, "archivedAt" at the end ─────────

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
    o.archived_at             as "archivedAt"
  from public.orders o
  left join public.people pe on pe.id = o.assigned_to;
alter view public.fs_orders set (security_invoker = on);
