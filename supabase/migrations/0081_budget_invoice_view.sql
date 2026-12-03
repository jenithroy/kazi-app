-- ============================================================================
-- 0081_budget_invoice_view.sql
--
-- The website and the phone read budget requests through fs_budget_requests, not the table, so the three columns 0080 added
-- (the invoice year and number, and the payroll period) are re-issued in the view, appended after the existing ones. security
-- invoker is set again afterwards, because REPLACE drops it.
-- Undo: supabase/undo/0081_budget_invoice_view.undo.sql
-- ============================================================================

begin;

create or replace view fs_budget_requests as
  select id::text as id,
    br_ref          as "brId",
    title,
    type,
    category,
    urgency,
    quantity,
    notes,
    amount,
    amount_npr      as "amountNPR",
    amount_gbp      as "amountGBP",
    status,
    requested_by    as "requestedBy",
    requested_by_role as "requestedByRole",
    reviewed_by     as "reviewedBy",
    reviewed_at     as "reviewedAt",
    created_at      as "createdAt",
    requested_by_id,
    region,
    invoice_fy      as "invoiceFy",
    invoice_no      as "invoiceNo",
    payroll_period  as "payrollPeriod"
  from budget_requests b;

alter view fs_budget_requests set (security_invoker = on);

commit;
