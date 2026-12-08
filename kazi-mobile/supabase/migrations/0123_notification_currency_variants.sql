-- =====================================================================
-- 0123 — the same finance notification in both currencies
--
-- A notification's text is written once, so the amount in it cannot follow the
-- currency each person picked in Settings. Instead each finance notification
-- carries two stored versions in `variants`:
--
--   { "NPR": { "title": "...", "body": "..." },
--     "GBP": { "title": "...", "body": "..." } }
--
-- The phone shows the version for its own currency. `title` and `body` stay as
-- the NPR version, so the push notification (one text for every device) and old
-- rows without `variants` read exactly as before.
--
-- The rate is the one on the day the money moved, not today's. The bank feed
-- (worker/lib/bankWebhook.js) saves the NPR-per-£ rate on each bank row in
-- `bank_transactions.fx_npr_per_gbp`; the phone saves the rate it had when it
-- wrote a large-amount alert. Each GBP version records its `rate`. If the bank
-- row has no rate (the rate feed was down), the app's fixed rate is used
-- (GBP_RATE in kazi-mobile/src/lib/currency.ts: 200 NPR per £).
--
-- Rewrites bank_transactions_notify() from 0078; everything else about it
-- (the 24-hour window, not notifying the person who typed the line, who may see
-- Finance > Bank) is unchanged.
--
-- Safe to run twice. Undo: drop the function body back to 0078's version and
-- drop the column (the column drop loses only the GBP versions).
-- =====================================================================

alter table mobile_notifications add column if not exists variants jsonb;
alter table bank_transactions add column if not exists fx_npr_per_gbp numeric;

create or replace function public.bank_transactions_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := app_person_id();   -- null for the bank feed
  v_actor_name text;
  v_sign text;
  v_npr text;
  v_gbp text;
  v_rate numeric;
  v_note text;
  v_title_npr text;
  v_title_gbp text;
  v_variants jsonb;
begin
  if coalesce(new.txn_at, new.created_at) < now() - interval '24 hours' then
    return new;
  end if;

  select full_name into v_actor_name from people where id = v_actor;

  v_sign := case when new.type = 'Debit' then 'Money out −' else 'Money in +' end;
  v_npr := 'रु ' || to_char(new.amount,
    case when new.amount = trunc(new.amount) then 'FM999,999,999,990' else 'FM999,999,999,990.00' end);
  -- The rate saved on the row when the alert came in; the app's fixed rate if that was not available.
  v_rate := coalesce(new.fx_npr_per_gbp, 200);
  v_gbp := '£' || to_char(round(new.amount / v_rate, 2), 'FM999,999,999,990.00');
  v_note := coalesce(nullif(btrim(new.remarks), ''), nullif(btrim(new.description), ''), 'Bank transaction');
  if length(v_note) > 120 then v_note := left(v_note, 117) || '…'; end if;

  v_title_npr := v_sign || v_npr;
  v_title_gbp := v_sign || v_gbp;
  v_variants := jsonb_build_object(
    'NPR', jsonb_build_object('title', v_title_npr, 'body', v_note),
    'GBP', jsonb_build_object('title', v_title_gbp, 'body', v_note, 'rate', v_rate));

  -- Who may open Finance > Bank: the same two rules as the bank_read policy (app_can_view('finance') and
  -- app_can_view_finance_tab('bank')), asked of every active person instead of the signed-in one.
  insert into mobile_notifications (recipient_id, recipient_email, type, event_type, section, title, body, deep_link, actor_name, variants)
  select p.id, p.email, 'info', 'bank.transaction', 'finance',
         v_title_npr, v_note, '/finance?tab=bank', coalesce(v_actor_name, 'Bank'), v_variants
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
