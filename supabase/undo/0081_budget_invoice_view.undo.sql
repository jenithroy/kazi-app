-- Undo for 0081_budget_invoice_view.sql: puts the view back to the columns it had after 0029.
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
    region
  from budget_requests b;
alter view fs_budget_requests set (security_invoker = on);
commit;
