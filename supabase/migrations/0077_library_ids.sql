-- ============================================================================
-- 0077_library_ids.sql
--
-- An ID a person types on a fabric (Materials & fabrics), a sample and a tech pack (the `patterns` table). It is optional, and no two
-- of them may share one: not two fabrics, and not a fabric and a sample either. Capitals and the spaces round it make no difference
-- ("FB-01" and " fb-01 " are the same ID).
--
-- The database refuses a repeat, so it holds for the web app, the phone app and the SQL editor alike:
--   * a unique index on each table;
--   * a trigger on each that looks in all three, one writer per ID at a time (an advisory lock), and says who has it.
--
-- Additive only: a new empty column, no row changes. The two views are re-issued with "code" APPENDED and security invoker set again,
-- because REPLACE drops reloptions. Apply this BEFORE the app that has the ID box is deployed: that app reads and writes "code".
-- Safe to run twice.
--
-- Undo: supabase/undo/0077_library_ids.undo.sql (stops enforcing; keeps the column and what was typed).
-- ============================================================================

begin;

alter table public.fabrics  add column if not exists code text;
alter table public.samples  add column if not exists code text;
alter table public.patterns add column if not exists code text;

create unique index if not exists fabrics_code_key  on public.fabrics  (lower(code));
create unique index if not exists samples_code_key  on public.samples  (lower(code));
create unique index if not exists patterns_code_key on public.patterns (lower(code));

-- security definer: the look must see every row, whatever the writer may read.
create or replace function public.library_code_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  holder record;
begin
  new.code := nullif(btrim(new.code, E' \t\r\n'), '');
  if new.code is null then return new; end if;
  if tg_op = 'UPDATE' and lower(new.code) = lower(old.code) then return new; end if;

  -- two people saving the same ID at once: the second waits here, then sees the first
  perform pg_advisory_xact_lock(hashtextextended('library_code:' || lower(new.code), 0));

  select x.kind, x.name into holder from (
    select 'fabric' as kind, f.name from public.fabrics f
     where lower(f.code) = lower(new.code) and not (tg_table_name = 'fabrics' and f.id = new.id)
    union all
    select 'sample', s.name from public.samples s
     where lower(s.code) = lower(new.code) and not (tg_table_name = 'samples' and s.id = new.id)
    union all
    select 'tech pack', p.name from public.patterns p
     where lower(p.code) = lower(new.code) and not (tg_table_name = 'patterns' and p.id = new.id)
  ) x limit 1;

  if found then
    raise exception 'ID "%" is already used by the % "%"', new.code, holder.kind, coalesce(holder.name, 'with no name')
      using errcode = 'unique_violation';
  end if;
  return new;
end $$;

revoke all on function public.library_code_guard() from public, anon, authenticated;

drop trigger if exists library_code_guard on public.fabrics;
create trigger library_code_guard before insert or update of code on public.fabrics
  for each row execute function public.library_code_guard();
drop trigger if exists library_code_guard on public.samples;
create trigger library_code_guard before insert or update of code on public.samples
  for each row execute function public.library_code_guard();
drop trigger if exists library_code_guard on public.patterns;
create trigger library_code_guard before insert or update of code on public.patterns
  for each row execute function public.library_code_guard();

-- --- The views: the same columns as before, "code" at the end ----------------

create or replace view public.fs_fabrics as
  select id::text as id,
    name,
    type,
    composition,
    supplier,
    gsm,
    weight,
    price_per_meter,
    price_per_kg    as "pricePerKg",
    available_colors,
    status,
    notes,
    swatch_image_url as "swatchImageUrl",
    created_at      as "createdAt",
    updated_at      as "updatedAt",
    region,
    code
  from public.fabrics;
alter view public.fs_fabrics set (security_invoker = on);

create or replace view public.fs_samples as
  select s.id::text as id,
    s.name, s.product_type, s.stage, s.status,
    s.fabric_used, s.size, s.color, s.cost, s.photo_url, s.notes,
    s.created_at as "createdAt",
    s.updated_at as "updatedAt",
    s.region,
    s.code
  from public.samples s;
alter view public.fs_samples set (security_invoker = on);

create or replace view public.fs_patterns as
  select id::text as id,
    style_no          as "styleNo",
    name,
    product_type,
    category,
    season,
    market,
    designer_name     as "designerName",
    sizes_available,
    available_colors,
    spec_size         as "specSize",
    to_char(spec_date::timestamptz, 'YYYY-MM-DD') as "specDate",
    trims,
    wash_care         as "washCare",
    remarks,
    notes,
    measurements,
    fabric_rows       as "fabricRows",
    front_sketch_url  as "frontSketchUrl",
    back_sketch_url   as "backSketchUrl",
    tech_pack_url,
    tech_pack_images,
    created_at        as "createdAt",
    updated_at        as "updatedAt",
    region,
    callouts,
    wastage_pct       as "wastagePct",
    customer_id::text as "customerId",
    brand,
    description,
    header_lines      as "headerLines",
    views,
    details,
    materials,
    prints,
    construction,
    labelling,
    finishing,
    measure_unit      as "measureUnit",
    brand_logo_url    as "brandLogoUrl",
    sheet_format      as "sheetFormat",
    code
  from public.patterns;
alter view public.fs_patterns set (security_invoker = on);

notify pgrst, 'reload schema';

commit;
