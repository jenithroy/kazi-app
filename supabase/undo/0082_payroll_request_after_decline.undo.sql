-- Undo for 0082: back to one payroll request per month, rejected or not. Fails if a month now has two requests.
begin;
drop index if exists public.budget_requests_payroll_period_key;
create unique index budget_requests_payroll_period_key on public.budget_requests (payroll_period) where payroll_period is not null;
commit;
