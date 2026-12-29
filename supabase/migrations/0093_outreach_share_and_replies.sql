-- 0093: waiting brands are shared between the accounts, and an automatic reply shows on the page (Marketing › Outreach).
--
--   * 0092 gave a brand its account when it was added, so an account connected afterwards had none. Now the brands still in New are dealt
--     out evenly over the connected ('active') accounts: once here, and again whenever an account is connected or disconnected. A brand with
--     a draft or an email stays where it is, and so does one on a paused account. A brand moved by hand while still New is dealt again.
--   * An out-of-office or other automatic reply puts the brand under Replied until the next follow-up goes out. The follow up itself carries on.
--
-- Additive. Undo: supabase/undo/0093_outreach_share_and_replies.undo.sql.

create or replace function public.outreach_prospects_share()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  moved integer;
begin
  with box as (
    select m.id, row_number() over (order by m.created_at, m.id) - 1 as turn, count(*) over () as boxes
      from public.outreach_mailboxes m
     where m.status = 'active'
  ), waiting as (
    select v.prospect_id as id, row_number() over (order by v.created_at, v.prospect_id) - 1 as place
      from public.outreach_pipeline v
     where v.stage = 'new'
       and not exists (select 1 from public.outreach_mailboxes m where m.id = v.mailbox_id and m.status = 'paused')
  )
  update public.outreach_prospects p
     set mailbox_id = box.id
    from waiting, box
   where p.id = waiting.id and box.turn = waiting.place % box.boxes and p.mailbox_id is distinct from box.id;
  get diagnostics moved = row_count;
  return moved;
end;
$$;
revoke all on function public.outreach_prospects_share() from public, anon, authenticated;

create or replace function public.outreach_mailboxes_share()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'active' then perform public.outreach_prospects_share(); end if;
  elsif new.status is distinct from old.status and new.status in ('active', 'disconnected') then
    perform public.outreach_prospects_share();
  end if;
  return null;
end;
$$;
revoke all on function public.outreach_mailboxes_share() from public, anon, authenticated;

drop trigger if exists outreach_mailboxes_share on public.outreach_mailboxes;
create trigger outreach_mailboxes_share after insert or update of status on public.outreach_mailboxes
  for each row execute function public.outreach_mailboxes_share();

-- ─── the page ───────────────────────────────────────────────────────────────
-- 0092's view with one rule added, ahead of 'sending'.
create or replace view public.outreach_pipeline with (security_invoker = true) as
select p.id as prospect_id, p.email, p.first_name, p.last_name, p.company, p.website, p.status as prospect_status, p.created_at,
       l.id as letter_id, l.status as letter_status, l.status_detail as letter_detail, l.email_subject, l.email_body, l.email_problems,
       l.email_review, l.email_auto_approved,
       e.id as enrollment_id, e.status as enrollment_status, e.status_detail as enrollment_detail, e.last_step_position, e.last_sent_at, e.next_send_at,
       greatest(p.updated_at, l.updated_at, e.updated_at) as changed_at,
       case
         when p.status in ('interested', 'meeting', 'customer') then 'interested'
         when p.status = 'replied' then 'replied'
         when p.status in ('not_interested', 'bounced', 'unsubscribed') or public.outreach_is_suppressed(p.email) then 'stopped'
         when e.status in ('active', 'paused', 'error') and exists (
           select 1 from public.outreach_messages a
            where a.prospect_id = p.id and a.direction = 'inbound' and a.kind = 'auto_reply'
              and a.occurred_at >= e.last_sent_at - interval '1 minute') then 'replied'
         when e.status in ('active', 'paused', 'error') then 'sending'
         when e.id is not null then 'stopped'
         when l.email_review = 'approved' then 'sending'
         when l.email_review = 'skipped' or l.status in ('failed', 'no_facts', 'no_address', 'inactive') then 'stopped'
         when l.email_body is not null then 'to_approve'
         when l.status = 'researched' then 'researched'
         when l.id is not null and l.status <> 'new' then 'to_approve'
         when coalesce(btrim(p.website), '') = '' then 'stopped'
         else 'new'
       end as stage,
       coalesce(case when e.last_step_position > 0 then e.mailbox_id end, p.mailbox_id) as mailbox_id
  from public.outreach_prospects p
  left join public.outreach_letters l on l.prospect_id = p.id
  left join lateral (
    select en.* from public.outreach_enrollments en where en.prospect_id = p.id order by en.created_at desc limit 1
  ) e on true;

select public.outreach_prospects_share();
