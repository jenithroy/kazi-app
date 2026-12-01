-- ============================================================================
-- 0079_bank_payment_reasons.sql
--
-- Finance > Bank asks why money went out. The amount always comes from the bank's line; the person only says why:
--   * an expense, or cash taken out: a row in expenses / journal_entries that points at the bank line (bank_txn_id);
--   * salary, a supplier bill already entered, or not spending: nothing new is recorded, the bank line itself keeps the
--     answer (bank_transactions.purpose and purpose_note).
-- The database holds the rules, so they stand for the web app, the phone app and the SQL editor alike:
--   * one answer per bank line;
--   * a linked record carries the bank's amount, and moves money through Nabil Bank;
--   * a line's amount or direction cannot be changed under a record that points at it.
-- Deleting the record, or clearing the purpose, makes the line need a reason again.
--
-- Additive only: new empty columns, no row changes. The three views are re-issued with the new columns APPENDED and security
-- invoker set again, because REPLACE drops reloptions. Safe to run twice.
-- Undo: supabase/undo/0079_bank_payment_reasons.undo.sql
-- ============================================================================

begin;

alter table public.bank_transactions add column if not exists purpose text;
alter table public.bank_transactions add column if not exists purpose_note text;
alter table public.bank_transactions add column if not exists explained_by text;
alter table public.bank_transactions add column if not exists explained_at timestamptz;
alter table public.bank_transactions drop constraint if exists bank_transactions_purpose_check;
alter table public.bank_transactions add constraint bank_transactions_purpose_check
  check (purpose is null or purpose in ('salary', 'bill', 'not_spending'));

alter table public.expenses        add column if not exists bank_txn_id uuid references public.bank_transactions(id) on delete set null;
alter table public.journal_entries add column if not exists bank_txn_id uuid references public.bank_transactions(id) on delete set null;
create unique index if not exists expenses_bank_txn_key        on public.expenses        (bank_txn_id) where bank_txn_id is not null;
create unique index if not exists journal_entries_bank_txn_key on public.journal_entries (bank_txn_id) where bank_txn_id is not null;

-- A record that points at a bank line must be that money. security definer: the check must see the line and both record
-- tables whatever the writer may read. The messages start "Not saved:" because the app shows those to the person as they are.
create or replace function public.bank_link_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.bank_transactions;
  linking boolean;
begin
  if new.bank_txn_id is null then return new; end if;
  linking := tg_op = 'INSERT';
  if not linking then linking := new.bank_txn_id is distinct from old.bank_txn_id; end if;

  -- two people answering the same line at once: the second waits here (on the line's row), then sees the first
  select * into t from public.bank_transactions where id = new.bank_txn_id for update;
  if not found then raise exception 'Not saved: that bank line is no longer there.'; end if;

  if new.amount_npr is distinct from t.amount then
    raise exception 'Not saved: this is linked to a bank payment of %, so the amount comes from the bank.', t.amount;
  end if;

  if tg_table_name = 'expenses' then
    if t.type is distinct from 'Debit' then raise exception 'Not saved: only money that went out can be an expense.'; end if;
    if new.status is distinct from 'Paid' or new.payment_type is distinct from 'Bank'
       or coalesce(new.bank_name, 'Nabil Bank') <> 'Nabil Bank' then
      raise exception 'Not saved: this expense was paid from Nabil Bank. To change that, delete it and give the bank line another reason.';
    end if;
  else
    if (case when t.type = 'Debit' then new.credit_account else new.debit_account end) is distinct from 'Nabil Bank' then
      raise exception 'Not saved: this entry is linked to a bank line, so it must move money through Nabil Bank.';
    end if;
  end if;

  if linking and (
       t.purpose is not null
    or exists (select 1 from public.expenses e        where e.bank_txn_id = new.bank_txn_id and not (tg_table_name = 'expenses' and e.id = new.id))
    or exists (select 1 from public.journal_entries j where j.bank_txn_id = new.bank_txn_id and not (tg_table_name = 'journal_entries' and j.id = new.id))
  ) then
    raise exception 'Not saved: this bank payment already has a reason.';
  end if;
  return new;
end $$;

create or replace function public.bank_purpose_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  linked boolean;
begin
  linked := exists (select 1 from public.expenses where bank_txn_id = new.id)
         or exists (select 1 from public.journal_entries where bank_txn_id = new.id);

  if linked and (new.amount is distinct from old.amount or new.type is distinct from old.type) then
    raise exception 'Not saved: a record is linked to this bank line. Remove its reason before changing the amount or direction.';
  end if;

  new.purpose_note := nullif(btrim(new.purpose_note, E' \t\r\n'), '');
  if new.purpose is null then
    new.purpose_note := null;
    new.explained_by := null;
    new.explained_at := null;
  elsif new.purpose is distinct from old.purpose or new.purpose_note is distinct from old.purpose_note then
    if new.type is distinct from 'Debit' then raise exception 'Not saved: only money that went out takes a reason.'; end if;
    if new.purpose_note is null then raise exception 'Not saved: say why the payment was made.'; end if;
    if linked then raise exception 'Not saved: this bank payment already has a reason.'; end if;
    new.explained_at := now();
  else
    new.explained_at := old.explained_at;
  end if;
  return new;
end $$;

-- Trigger functions are nobody's to call.
revoke all on function public.bank_link_guard() from public, anon, authenticated;
revoke all on function public.bank_purpose_guard() from public, anon, authenticated;

drop trigger if exists bank_link_guard on public.expenses;
create trigger bank_link_guard before insert or update on public.expenses
  for each row execute function public.bank_link_guard();
drop trigger if exists bank_link_guard on public.journal_entries;
create trigger bank_link_guard before insert or update on public.journal_entries
  for each row execute function public.bank_link_guard();
drop trigger if exists bank_purpose_guard on public.bank_transactions;
create trigger bank_purpose_guard before update on public.bank_transactions
  for each row execute function public.bank_purpose_guard();

create or replace view public.fs_bank_transactions as
  select id::text as id,
    coalesce(txn_date_text, to_char(txn_at, 'YYYY-MM-DD HH24:MI')) as date,
    txn_at          as "timestamp",
    type,
    amount,
    balance,
    description,
    remarks,
    created_at      as "createdAt",
    region,
    purpose,
    purpose_note    as "purposeNote",
    explained_by    as "explainedBy",
    explained_at    as "explainedAt"
  from public.bank_transactions;
alter view public.fs_bank_transactions set (security_invoker = on);

create or replace view public.fs_finance_expenses as
  select id::text as id,
    to_char(expense_date::timestamp with time zone, 'YYYY-MM-DD') as date,
    category,
    amount_npr as "amountNPR",
    note,
    status,
    vat_bill as "vatBill",
    logged_by as "loggedBy",
    created_at as "createdAt",
    region,
    payment_type as "paymentType",
    bank_name as "bankName",
    bank_txn_id::text as "bankTxnId"
  from public.expenses;
alter view public.fs_finance_expenses set (security_invoker = on);

create or replace view public.fs_journal_entries as
  select id::text as id,
    to_char(entry_date::timestamp with time zone, 'YYYY-MM-DD') as date,
    debit_account as "debitAccount",
    credit_account as "creditAccount",
    amount_npr as "amountNPR",
    description,
    reference,
    created_by as "createdBy",
    created_at as "createdAt",
    region,
    party_name as "partyName",
    bank_txn_id::text as "bankTxnId"
  from public.journal_entries;
alter view public.fs_journal_entries set (security_invoker = on);

notify pgrst, 'reload schema';

commit;
