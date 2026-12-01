-- Undo 0078: new bank transactions stop raising notifications. Ones already raised stay in people's lists.
drop trigger if exists bank_transactions_notify_trg on public.bank_transactions;
drop function if exists public.bank_transactions_notify();
