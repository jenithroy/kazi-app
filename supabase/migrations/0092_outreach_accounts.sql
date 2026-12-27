-- 0092: each connected account has its own brands (Marketing › Outreach).
--
-- A brand belongs to one mailbox (outreach_prospects.mailbox_id) from the moment it is added, so the page can show each account's brands on
-- their own. Its emails leave from that account only, and it can be moved to another until the first one has gone.
--
--   * Brands already emailed stay with the account that wrote. All the rest stay together, on the connected ('active') account of the
--     name their drafts are signed with.
--   * A new brand with no account named goes to the connected account with the fewest brands still waiting.
--   * Only the autopilot's follow up takes the brand's account. A follow up built by hand keeps the sender chosen on it.
--
-- Additive: the code from before this runs on it unchanged. Undo: supabase/undo/0092_outreach_accounts.undo.sql.

alter table public.outreach_prospects add column if not exists mailbox_id uuid references public.outreach_mailboxes(id) on delete set null;
create index if not exists outreach_prospects_mailbox on public.outreach_prospects (mailbox_id);

-- ─── who is already whose ───────────────────────────────────────────────────
update public.outreach_prospects p
   set mailbox_id = first.mailbox_id
  from (select distinct on (m.prospect_id) m.prospect_id, m.mailbox_id
          from public.outreach_messages m
         where m.direction = 'outbound' and m.kind <> 'test' and m.mailbox_id is not null
         order by m.prospect_id, m.occurred_at) as first
 where first.prospect_id = p.id and p.mailbox_id is null;

-- Everything not yet emailed stays together. Its drafts are signed with the name in Settings, so it goes to the connected account of that
-- name (first names compared), or else to the one connected longest. Other accounts start with none.
update public.outreach_prospects p
   set mailbox_id = (
         select m.id
           from public.outreach_mailboxes m
           left join public.outreach_letter_settings s on s.id
          where m.status = 'active'
          order by (lower(split_part(btrim(coalesce(m.from_name, '')), ' ', 1)) = lower(split_part(btrim(coalesce(s.sender_name, '')), ' ', 1))) desc,
                   m.created_at, m.id
          limit 1)
 where p.mailbox_id is null;

-- Emails the autopilot has queued and not yet sent leave from their brand's account.
update public.outreach_enrollments e
   set mailbox_id = p.mailbox_id
  from public.outreach_prospects p
 where p.id = e.prospect_id and e.mailbox_id is null and e.last_step_position = 0
   and e.sequence_id = (select sequence_id from public.outreach_autopilot where id);

-- ─── a new brand gets an account ────────────────────────────────────────────
create or replace function public.outreach_prospects_assign()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mailbox_id is null then
    select m.id into new.mailbox_id
      from public.outreach_mailboxes m
     where m.status = 'active'
     order by (select count(*) from public.outreach_prospects p where p.mailbox_id = m.id and p.status = 'new'), m.created_at, m.id
     limit 1;
  end if;
  return new;
end;
$$;
drop trigger if exists outreach_prospects_assign on public.outreach_prospects;
create trigger outreach_prospects_assign before insert on public.outreach_prospects
  for each row execute function public.outreach_prospects_assign();

-- ─── moving one to another account ──────────────────────────────────────────
create or replace function public.outreach_prospects_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mailbox_id is not null and new.mailbox_id is distinct from old.mailbox_id then
    if old.mailbox_id is not null and (
      exists (select 1 from public.outreach_messages m where m.prospect_id = new.id and m.direction = 'outbound' and m.kind <> 'test')
      -- it went out, but the send couldn't be recorded
      or exists (select 1 from public.outreach_enrollments e where e.prospect_id = new.id and e.status_detail like 'This email was sent%')
    ) then
      raise exception 'This brand has already been emailed, so it stays with that account.';
    end if;
    -- While it sends a first email the Worker holds next_send_at ahead; moving then would change the account under it.
    if exists (
      select 1 from public.outreach_enrollments e
       where e.prospect_id = new.id and e.last_step_position = 0 and e.status in ('active', 'paused', 'error') and e.next_send_at > now()
         and e.sequence_id = (select sequence_id from public.outreach_autopilot where id)
    ) then
      raise exception 'This brand''s email is being sent right now. Try again in half an hour.';
    end if;
    update public.outreach_enrollments
       set mailbox_id = new.mailbox_id
     where prospect_id = new.id and last_step_position = 0 and status in ('active', 'paused', 'error')
       and sequence_id = (select sequence_id from public.outreach_autopilot where id);
  end if;
  return new;
end;
$$;
drop trigger if exists outreach_prospects_move on public.outreach_prospects;
create trigger outreach_prospects_move before update of mailbox_id on public.outreach_prospects
  for each row execute function public.outreach_prospects_move();

-- ─── the autopilot queues on the brand's account ────────────────────────────
create or replace function public.outreach_enrollments_own_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mailbox_id is null and new.sequence_id = (select sequence_id from public.outreach_autopilot where id) then
    select p.mailbox_id into new.mailbox_id from public.outreach_prospects p where p.id = new.prospect_id;
  end if;
  return new;
end;
$$;
drop trigger if exists outreach_enrollments_own_account on public.outreach_enrollments;
create trigger outreach_enrollments_own_account before insert on public.outreach_enrollments
  for each row execute function public.outreach_enrollments_own_account();

revoke all on function public.outreach_prospects_assign() from public, anon, authenticated;
revoke all on function public.outreach_prospects_move() from public, anon, authenticated;
revoke all on function public.outreach_enrollments_own_account() from public, anon, authenticated;

-- ─── the page ───────────────────────────────────────────────────────────────
-- 0091's view with one column added at the end: the account that wrote, or else the brand's own.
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

create or replace function public.outreach_pipeline_counts_by_mailbox()
returns table (mailbox_id uuid, stage text, n bigint)
language sql
stable
set search_path = ''
as $$
  select v.mailbox_id, v.stage, count(*) from public.outreach_pipeline v group by 1, 2;
$$;
revoke all on function public.outreach_pipeline_counts_by_mailbox() from public, anon;
grant execute on function public.outreach_pipeline_counts_by_mailbox() to authenticated, service_role;
