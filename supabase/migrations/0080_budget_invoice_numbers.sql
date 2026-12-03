-- ============================================================================
-- 0080_budget_invoice_numbers.sql
--
-- Budget requirements get their own invoice numbers, 1, 2, 3 …, counted from 1 again every Nepali financial year (Shrawan 1),
-- the same way sales invoices are counted. Every request gets one when it is created, whichever app makes it.
--
-- A monthly payroll run is one budget requirement, not one per person: `payroll_period` ("2026-07") holds the run's key, and a
-- partial unique index keeps it to one request per month.
--
-- Additive only: three new nullable columns, one new counter table, one trigger, one index. Existing rows are numbered in the order
-- they were asked, per financial year, so the next request continues from them.
-- Undo: supabase/undo/0080_budget_invoice_numbers.undo.sql
-- ============================================================================

begin;

alter table public.budget_requests add column if not exists invoice_fy text;
alter table public.budget_requests add column if not exists invoice_no integer;
alter table public.budget_requests add column if not exists payroll_period text;

-- The financial year (for example '2083/84') a timestamp falls in. The app passes its own label when it has one; this is the same rule,
-- as a fallback for rows written without it: the year starts on 17 July (Shrawan 1 in the Nepali calendar is 16 or 17 July).
create or replace function public.budget_fy_label(ts timestamptz)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  local_ts timestamp := ts at time zone 'Asia/Kathmandu';
  ad_year integer := extract(year from local_ts)::integer;
  before_shrawan boolean := (extract(month from local_ts)::integer, extract(day from local_ts)::integer) < (7, 17);
  start_bs integer := ad_year + 57 - case when before_shrawan then 1 else 0 end;
begin
  return start_bs || '/' || lpad(((start_bs + 1) % 100)::text, 2, '0');
end $$;

create table if not exists public.budget_invoice_counters (
  fy text primary key,
  last_no integer not null default 0
);
-- Only the trigger below touches this table (it runs with the owner's rights). Nobody reads or writes it through the API.
alter table public.budget_invoice_counters enable row level security;
revoke all on public.budget_invoice_counters from anon, authenticated;

-- Numbers a request when it is created. A number given by the writer is kept (the backfill below uses that).
create or replace function public.budget_request_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  if new.invoice_fy is null or new.invoice_fy = '' then
    new.invoice_fy := public.budget_fy_label(coalesce(new.created_at, now()));
  end if;
  if new.invoice_no is not null then return new; end if;
  insert into public.budget_invoice_counters (fy, last_no) values (new.invoice_fy, 0) on conflict (fy) do nothing;
  -- the row lock on the counter makes two requests at the same moment take different numbers
  update public.budget_invoice_counters set last_no = last_no + 1 where fy = new.invoice_fy returning last_no into n;
  new.invoice_no := n;
  return new;
end $$;

drop trigger if exists budget_requests_number on public.budget_requests;
create trigger budget_requests_number
  before insert on public.budget_requests
  for each row execute function public.budget_request_number();

-- Backfill: every request already there, numbered in the order it was asked, per financial year.
update public.budget_requests b
   set invoice_fy = o.fy, invoice_no = o.n
  from (
    select id, budget_fy_label(created_at) as fy,
           row_number() over (partition by budget_fy_label(created_at) order by created_at, id) as n
      from public.budget_requests
  ) o
 where b.id = o.id and b.invoice_no is null;

insert into public.budget_invoice_counters (fy, last_no)
select invoice_fy, max(invoice_no) from public.budget_requests where invoice_fy is not null group by invoice_fy
on conflict (fy) do update set last_no = greatest(public.budget_invoice_counters.last_no, excluded.last_no);

create unique index if not exists budget_requests_invoice_key on public.budget_requests (invoice_fy, invoice_no);
create unique index if not exists budget_requests_payroll_period_key on public.budget_requests (payroll_period) where payroll_period is not null;

commit;
