-- ============================================================================
-- 0082_payroll_request_after_decline.sql
--
-- One payroll budget requirement per month, unless the last one was declined. The unique index from 0080 blocked a second request
-- for a month even after the first was rejected. This one only covers requests that are not rejected, so a declined month can be
-- asked for again (the new request gets the next invoice number).
-- Undo: supabase/undo/0082_payroll_request_after_decline.undo.sql
-- ============================================================================

begin;

drop index if exists public.budget_requests_payroll_period_key;
create unique index budget_requests_payroll_period_key
  on public.budget_requests (payroll_period)
  where payroll_period is not null and status is distinct from 'Rejected';

commit;
