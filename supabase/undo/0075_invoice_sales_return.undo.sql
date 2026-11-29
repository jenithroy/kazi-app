-- ============================================================================
-- 0075_invoice_sales_return.undo.sql
--
-- Takes back 0075_invoice_sales_return.sql. It refuses (and changes nothing) while any invoice has a sales return typed on it, because
-- dropping the column would lose those figures. Safe to run when the migration was never applied.
-- A view cannot lose a column in place, so fs_invoices is dropped and made again as 0030 left it, with the grants it had.
-- ============================================================================

begin;

do $guard$
declare
  n integer;
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'invoices' and column_name = 'sales_return_amt') then
    execute 'select count(*) from public.invoices where sales_return_amt <> 0' into n;
    if n > 0 then
      raise exception '% invoice(s) have a sales return recorded. Leave 0075 in place.', n using errcode = 'check_violation';
    end if;
  end if;
end $guard$;

drop view if exists public.fs_invoices;

create view fs_invoices as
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
    customer_id         as "customerId"
  from invoices i;
alter view fs_invoices set (security_invoker = on);
grant all on public.fs_invoices to anon, authenticated, service_role;

alter table public.invoices drop constraint if exists invoices_sales_return_amt_check;
alter table public.invoices drop column if exists sales_return_amt;

commit;
