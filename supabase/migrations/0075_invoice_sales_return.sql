-- ============================================================================
-- 0075_invoice_sales_return.sql
--
-- A "Sales return" figure on an invoice: how much money went back to the client, typed on the Billing card beside the discount.
--
-- It is a record only. It changes no total, no VAT, no payment and no status. The amount is in the invoice's own currency, like total_npr.
--
-- Additive: one column (0 on every existing invoice) and the same column at the end of fs_invoices. Apply BEFORE the app that writes it is
-- deployed: until the column exists the figure cannot be saved.
-- Undo: supabase/undo/0075_invoice_sales_return.undo.sql.
-- ============================================================================

begin;

alter table public.invoices
  add column if not exists sales_return_amt numeric(14,2) not null default 0;

alter table public.invoices drop constraint if exists invoices_sales_return_amt_check;
alter table public.invoices add  constraint invoices_sales_return_amt_check check (sales_return_amt >= 0);

create or replace view fs_invoices as
  select id::text as id,
    invoice_no          as "invoiceNumber",
    client_name         as "clientName",
    client_address      as "clientAddress",
    client_phone        as "clientPhone",
    client_pan          as "clientPAN",
    currency,
    to_char(invoice_date::timestamptz, 'YYYY-MM-DD') as date,
    to_char(due_date::timestamptz,     'YYYY-MM-DD') as "dueDate",
    fiscal_year         as "fiscalYear",
    apply_vat           as "applyVAT",
    subtotal_npr        as "subtotalNPR",
    discount_pct        as "discountPct",
    discount_amt_npr    as "discountAmtNPR",
    taxable_amt_npr     as "taxableAmtNPR",
    vat_amount_npr      as "vatAmountNPR",
    total_npr           as "totalNPR",
    amount_paid         as "amountPaid",
    status,
    payment_terms       as "paymentTerms",
    payment_type        as "paymentType",
    bank_name           as "bankName",
    related_quotation   as "relatedQuotation",
    related_challan     as "relatedChallan",
    challan_number      as "challanNumber",
    note,
    created_by          as "createdBy",
    updated_by          as "updatedBy",
    created_at          as "createdAt",
    updated_at          as "updatedAt",
    coalesce((select jsonb_agg(jsonb_build_object(
        'description', l.description, 'qty', l.qty, 'unit', l.unit,
        'rate', l.rate, 'amount', l.amount,
        'stockItemId', l.stock_item_id) order by l.seq)
      from line_items l where l.invoice_id = i.id), '[]'::jsonb) as items,
    discount_mode       as "discountMode",
    discount_flat_amt   as "discountFlatAmt",
    linked_order_id     as "linkedOrderId",
    region,
    -- Appended last on purpose: CREATE OR REPLACE VIEW can add columns only at
    -- the end, and renaming an existing position is rejected outright.
    customer_id         as "customerId",
    sales_return_amt    as "salesReturnAmt"
  from invoices i;
alter view fs_invoices set (security_invoker = on);

commit;
