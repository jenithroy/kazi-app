-- Undo of 0079_bank_payment_reasons.sql: the rules stop being enforced. The new columns, what was written in them and the views stay,
-- so no reason is lost and an app that reads them keeps working. Running 0079 again turns the rules back on (it fails if two records
-- were meanwhile pointed at one bank line).

begin;

drop trigger if exists bank_link_guard on public.expenses;
drop trigger if exists bank_link_guard on public.journal_entries;
drop trigger if exists bank_purpose_guard on public.bank_transactions;
drop function if exists public.bank_link_guard();
drop function if exists public.bank_purpose_guard();

drop index if exists public.expenses_bank_txn_key;
drop index if exists public.journal_entries_bank_txn_key;
alter table public.bank_transactions drop constraint if exists bank_transactions_purpose_check;

commit;
