-- =====================================================================
-- 0078 — a notification when money goes into or out of the bank
--
-- A new bank_transactions row becomes an ordinary mobile_notifications row
-- for everyone who can open Finance > Bank, so it is listed on the phone's
-- Notifications screen, counts as unread, and is pushed to the phone by the
-- existing mobile_notifications_push trigger, app open or not.
--
-- It is written here, not in the app, because the bank's own alerts arrive
-- through the website's worker (/api/bank-webhook) with nobody signed in.
--
-- Quiet on purpose:
--   * a transaction more than a day old (importing missed bank emails must
--     not send one notification per old line);
--   * the person who typed the line in themselves;
--   * edits and deletions.
--
-- Safe to run twice. Undo: supabase/undo/0078_bank_transaction_notifications.undo.sql
-- =====================================================================

create or replace function public.bank_transactions_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app_person_id();   -- null for the bank feed
  v_actor_name text;
  v_money text;
  v_note text;
begin
  if coalesce(new.txn_at, new.created_at) < now() - interval '24 hours' then
    return new;
  end if;

  select full_name into v_actor_name from people where id = v_actor;

  v_money := 'रु ' || to_char(new.amount,
    case when new.amount = trunc(new.amount) then 'FM999,999,999,990' else 'FM999,999,999,990.00' end);
  v_note := coalesce(nullif(btrim(new.remarks), ''), nullif(btrim(new.description), ''), 'Bank transaction');
  if length(v_note) > 120 then v_note := left(v_note, 117) || '…'; end if;

  -- Who may open Finance > Bank: the same two rules as the bank_read policy (app_can_view('finance') and
  -- app_can_view_finance_tab('bank')), asked of every active person instead of the signed-in one.
  insert into mobile_notifications (recipient_id, recipient_email, type, event_type, section, title, body, deep_link, actor_name)
  select p.id, p.email, 'info', 'bank.transaction', 'finance',
         case when new.type = 'Debit' then 'Money out −' else 'Money in +' end || v_money,
         v_note, '/finance?tab=bank', coalesce(v_actor_name, 'Bank')
    from people p
   where p.status = 'Active'
     and coalesce(p.email::text, '') <> ''
     and p.id is distinct from v_actor
     and coalesce(
           (select o.can_view from person_permission_overrides o
             where o.person_id = p.id and o.section_id = 'finance' and o.can_view is not null),
           (select pp.can_view from position_permissions pp
             where pp.position_id = p.position_id and pp.section_id = 'finance'),
           false)
     and exists (select 1 from position_finance_tabs ft
                  where ft.position_id = p.position_id and ft.tab_id = 'bank' and ft.can_view);

  return new;
exception when others then
  -- A notification must never stop a bank transaction being saved.
  raise warning 'bank_transactions_notify failed for transaction %: %', new.id, sqlerrm;
  return new;
end $$;

-- A trigger function is nobody's to call.
revoke all on function public.bank_transactions_notify() from public, anon, authenticated;

drop trigger if exists bank_transactions_notify_trg on public.bank_transactions;
create trigger bank_transactions_notify_trg
  after insert on public.bank_transactions
  for each row execute function public.bank_transactions_notify();
