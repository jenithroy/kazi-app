-- Undo for 0080_budget_invoice_numbers.sql. Removes the trigger, the counter table, the indexes, the three columns and the function.
-- Any invoice numbers already given are lost with the columns, so only run this to back the migration out entirely.
begin;
drop trigger if exists budget_requests_number on public.budget_requests;
drop index if exists public.budget_requests_payroll_period_key;
drop index if exists public.budget_requests_invoice_key;
drop function if exists public.budget_request_number();
drop table if exists public.budget_invoice_counters;
drop function if exists public.budget_fy_label(timestamptz);
alter table public.budget_requests drop column if exists payroll_period;
alter table public.budget_requests drop column if exists invoice_no;
alter table public.budget_requests drop column if exists invoice_fy;
commit;
