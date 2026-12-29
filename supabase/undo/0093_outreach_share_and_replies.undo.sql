-- Undo of 0093_outreach_share_and_replies.sql: brands stay on the accounts they have now, and an automatic reply no longer moves a brand.

drop trigger if exists outreach_mailboxes_share on public.outreach_mailboxes;
drop function if exists public.outreach_mailboxes_share();
drop function if exists public.outreach_prospects_share();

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

