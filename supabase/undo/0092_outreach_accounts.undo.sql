-- Undo of 0092_outreach_accounts.sql: brands stop belonging to an account, and each takes whichever mailbox sends its first email again.
-- Emails already queued keep the account they were given.

drop trigger if exists outreach_prospects_assign on public.outreach_prospects;
drop trigger if exists outreach_prospects_move on public.outreach_prospects;
drop trigger if exists outreach_enrollments_own_account on public.outreach_enrollments;
drop function if exists public.outreach_prospects_assign();
drop function if exists public.outreach_prospects_move();
drop function if exists public.outreach_enrollments_own_account();
drop function if exists public.outreach_pipeline_counts_by_mailbox();

-- A view can't lose a column in place: drop it and put 0091's back.
drop view if exists public.outreach_pipeline;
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
       end as stage
  from public.outreach_prospects p
  left join public.outreach_letters l on l.prospect_id = p.id
  left join lateral (
    select en.* from public.outreach_enrollments en where en.prospect_id = p.id order by en.created_at desc limit 1
  ) e on true;
revoke all on public.outreach_pipeline from anon, authenticated;
grant select on public.outreach_pipeline to authenticated, service_role;

alter table public.outreach_prospects drop column if exists mailbox_id;
