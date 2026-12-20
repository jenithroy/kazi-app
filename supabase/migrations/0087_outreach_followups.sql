-- ============================================================================
-- 0087_outreach_followups.sql
--
-- Outreach: "sequences" are now called "follow ups"; a follow-up email waits a RANGE of days after the one before it
-- instead of a fixed number; and the Mail screen (Marketing > Outreach > Mail) gets the SQL it reads from.
--
-- 1. outreach_steps.wait_days_max. A follow-up email waits between wait_days and wait_days_max whole days after the
--    previous email, and only goes out if the prospect hasn't replied, bounced or opted out (the engine already stops
--    on those). NULL means exactly wait_days, which is how every existing step behaves, so nothing already running
--    changes. The day is picked ONCE per prospect and email by outreach_followup_days(), from a hash of the enrolment
--    and the email's position: the same inputs always give the same day, so a retry or a re-save never reshuffles it.
--    outreach_record_send and outreach_save_sequence are replaced (their full bodies). Each differs from 0084 only where
--    the picked number of days stands in for wait_days; outreach_save_sequence also takes and checks wait_days_max and
--    says "follow up" where it said "sequence" in its messages. outreach_enroll and outreach_enrollment_status_change are
--    replaced too, with that one word in one message changed and nothing else.
-- 2. outreach_conversations: one row per conversation (one enrolment of one prospect: its emails and any reply) with the
--    facts the Mail screen filters and sorts by. outreach_mail_list() pages it (folder, mailbox, follow up, dates,
--    search; returns the total too) and outreach_mail_counts() counts the folders in one call. outreach_followup_stats
--    gives each follow up how many follow-up emails are still to go and when the next one is due.
-- 3. Three indexes for the above.
--
-- ADDITIVE and safe to run twice: add column if not exists, create or replace, create index if not exists. No existing
-- row is changed. Nothing is granted to anon; the new view and functions run as the caller (security invoker), so the
-- outreach_* row level security of 0084 decides what each person sees. Needs 0084.
-- Undo: supabase/undo/0087_outreach_followups.undo.sql.
-- ============================================================================

-- ─── 1. The wait is a range ──────────────────────────────────────────────

alter table public.outreach_steps add column if not exists wait_days_max integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.outreach_steps'::regclass and conname = 'outreach_steps_wait_range'
  ) then
    alter table public.outreach_steps
      add constraint outreach_steps_wait_range
      check (wait_days_max is null or (wait_days_max >= wait_days and wait_days_max <= 60));
  end if;
end $$;

comment on column public.outreach_steps.wait_days_max is
  'Longest wait in days after the previous email. NULL = exactly wait_days. The day actually used is picked per prospect by outreach_followup_days().';

-- The whole number of days a prospect waits for an email whose wait is p_min to p_max days. Stable for a given
-- (enrolment, position): the same inputs always give the same day, and over many enrolments every day in the range turns up.
-- The first 7 hex digits of an md5 are 28 bits, which is 0 to 268435455, so the remainder is plainly positive.
create or replace function public.outreach_followup_days(p_enrollment_id uuid, p_position integer, p_min integer, p_max integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_max is null or p_max <= p_min then p_min
    else p_min + (('x' || substr(md5(p_enrollment_id::text || ':' || p_position::text), 1, 7))::bit(28)::integer % (p_max - p_min + 1))
  end;
$$;

-- Saves a follow up's settings and its full list of emails in one go. p_steps is the new list in order:
-- [{ id?, wait_days, wait_days_max?, subject, body }]; steps not in it are deleted. Emails already sent to prospects
-- who are still in the follow up can be edited but not removed or moved, so nobody skips or repeats an email.
-- A follow-up email waits wait_days to wait_days_max days (no second number = exactly wait_days; the first email waits
-- for nothing). Returns the follow up's id (new when p_sequence_id is null).
create or replace function public.outreach_save_sequence(p_sequence_id uuid, p_settings jsonb, p_steps jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  seq_id uuid := p_sequence_id;
  max_sent integer;
  step jsonb;
  step_id uuid;
  new_pos integer := 0;
  old_pos integer;
  kept uuid[] := '{}';
  removed record;
  wait_min integer;
  wait_max integer;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can edit follow ups' using errcode = '42501';
  end if;
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) = 0 then
    raise exception 'A follow up needs at least one email' using errcode = '22023';
  end if;
  if jsonb_array_length(p_steps) > 20 then
    raise exception 'A follow up can have at most 20 emails' using errcode = '22023';
  end if;

  if seq_id is null then
    insert into public.outreach_sequences (name)
    values (coalesce(nullif(btrim(p_settings->>'name'), ''), 'Untitled follow up'))
    returning id into seq_id;
  end if;

  update public.outreach_sequences s
     set name = coalesce(nullif(btrim(p_settings->>'name'), ''), s.name),
         mailbox_id = case when p_settings ? 'mailbox_id' then nullif(p_settings->>'mailbox_id', '')::uuid else s.mailbox_id end,
         timezone = coalesce(p_settings->>'timezone', s.timezone),
         send_days = coalesce(
           (select array_agg(day::smallint order by day::smallint) from jsonb_array_elements_text(p_settings->'send_days') as day),
           s.send_days),
         send_from = coalesce((p_settings->>'send_from')::time, s.send_from),
         send_until = coalesce((p_settings->>'send_until')::time, s.send_until),
         stop_on_domain_reply = coalesce((p_settings->>'stop_on_domain_reply')::boolean, s.stop_on_domain_reply),
         unsubscribe_link = coalesce((p_settings->>'unsubscribe_link')::boolean, s.unsubscribe_link)
   where s.id = seq_id;
  if not found then
    raise exception 'That follow up no longer exists' using errcode = 'P0002';
  end if;

  select coalesce(max(e.last_step_position), 0) into max_sent
    from public.outreach_enrollments e
   where e.sequence_id = seq_id and e.status in ('active', 'paused', 'error');

  for removed in
    select st.position from public.outreach_steps st
     where st.sequence_id = seq_id
       and st.id not in (
         select nullif(value->>'id', '')::uuid from jsonb_array_elements(p_steps)
          where nullif(value->>'id', '') is not null
       )
  loop
    if removed.position <= max_sent then
      raise exception 'Email % has already gone to prospects who are still in this follow up, so it can''t be removed', removed.position
        using errcode = '22023';
    end if;
  end loop;

  for step in select value from jsonb_array_elements(p_steps) loop
    new_pos := new_pos + 1;
    if new_pos = 1 and coalesce(btrim(step->>'subject'), '') = '' then
      raise exception 'The first email needs a subject' using errcode = '22023';
    end if;
    if coalesce(btrim(step->>'body'), '') = '' then
      raise exception 'Email % is empty', new_pos using errcode = '22023';
    end if;

    if new_pos = 1 then
      wait_min := 0;
      wait_max := null;
    else
      wait_min := coalesce((step->>'wait_days')::integer, 3);
      wait_max := nullif(btrim(step->>'wait_days_max'), '')::integer;
      if wait_min < 0 or wait_min > 60 or wait_max > 60 then
        raise exception 'Email %: the days to wait must be between 0 and 60', new_pos using errcode = '22023';
      end if;
      if wait_max < wait_min then
        raise exception 'Email %: the first number of days can''t be higher than the second', new_pos using errcode = '22023';
      end if;
      if wait_max = wait_min then
        wait_max := null;
      end if;
    end if;

    step_id := nullif(step->>'id', '')::uuid;
    if step_id is not null then
      select st.position into old_pos from public.outreach_steps st where st.id = step_id and st.sequence_id = seq_id;
      if not found then
        raise exception 'Email % was removed by someone else — reload the page', new_pos using errcode = 'P0002';
      end if;
      if old_pos <> new_pos and least(old_pos, new_pos) <= max_sent then
        raise exception 'Emails that prospects in this follow up have already received can''t be moved'
          using errcode = '22023';
      end if;
      update public.outreach_steps
         set position = new_pos,
             wait_days = wait_min,
             wait_days_max = wait_max,
             subject = nullif(btrim(step->>'subject'), ''),
             body = step->>'body'
       where id = step_id;
    else
      insert into public.outreach_steps (sequence_id, position, wait_days, wait_days_max, subject, body)
      values (
        seq_id,
        new_pos,
        wait_min,
        wait_max,
        nullif(btrim(step->>'subject'), ''),
        step->>'body'
      )
      returning id into step_id;
    end if;
    kept := kept || step_id;
  end loop;

  delete from public.outreach_steps st where st.sequence_id = seq_id and st.id <> all (kept);

  -- Re-time follow-ups already waiting, so a changed wait applies to them too. The day inside the range is the one
  -- outreach_followup_days gives this enrolment, so saving without changing a wait moves nothing.
  update public.outreach_enrollments e
     set next_send_at = e.last_sent_at + make_interval(days => public.outreach_followup_days(e.id, st.position, st.wait_days, st.wait_days_max))
    from public.outreach_steps st
   where e.sequence_id = seq_id
     and e.status in ('active', 'paused', 'error')
     and e.last_sent_at is not null
     and st.sequence_id = e.sequence_id
     and st.position = e.last_step_position + 1
     and e.next_send_at is distinct from e.last_sent_at + make_interval(days => public.outreach_followup_days(e.id, st.position, st.wait_days, st.wait_days_max));

  return seq_id;
end;
$$;

-- Records a sent email and moves the enrolment on to its next step (or completes it). The next email is due after the
-- number of days outreach_followup_days picks from that step's range.
create or replace function public.outreach_record_send(p jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  enrollment public.outreach_enrollments;
  step_position integer := (p->>'step_position')::integer;
  next_wait integer;
begin
  select * into enrollment from public.outreach_enrollments where id = (p->>'enrollment_id')::uuid for update;
  if not found then
    raise exception 'Enrolment % not found', p->>'enrollment_id';
  end if;

  insert into public.outreach_messages (
    mailbox_id, prospect_id, enrollment_id, sequence_id, step_position, direction, kind,
    from_email, to_email, subject, body, gmail_message_id, gmail_thread_id
  ) values (
    (p->>'mailbox_id')::uuid, enrollment.prospect_id, enrollment.id, enrollment.sequence_id, step_position,
    'outbound', 'sequence', p->>'from_email', p->>'to_email', p->>'subject', p->>'body',
    p->>'gmail_message_id', p->>'gmail_thread_id'
  );

  select public.outreach_followup_days(enrollment.id, st.position, st.wait_days, st.wait_days_max) into next_wait
    from public.outreach_steps st
   where st.sequence_id = enrollment.sequence_id and st.position = step_position + 1;

  update public.outreach_enrollments
     set last_step_position = step_position,
         mailbox_id = (p->>'mailbox_id')::uuid,
         gmail_thread_id = p->>'gmail_thread_id',
         thread_subject = case when (p->>'new_thread')::boolean then p->>'subject' else thread_subject end,
         rfc_message_ids = case
           when (p->>'new_thread')::boolean then array_remove(array[p->>'rfc_message_id'], null)
           when p->>'rfc_message_id' is null then rfc_message_ids
           else rfc_message_ids || (p->>'rfc_message_id')
         end,
         last_sent_at = now(),
         next_send_at = case when next_wait is null then next_send_at else now() + make_interval(days => next_wait) end,
         status = case when next_wait is null then 'completed' else status end,
         status_detail = case when next_wait is null then 'Sent every email — no reply' else null end
   where id = enrollment.id;

  update public.outreach_prospects
     set status = case when status = 'new' then 'contacted' else status end,
         last_contacted_at = now()
   where id = enrollment.prospect_id;

  update public.outreach_mailboxes
     set next_send_at = now() + make_interval(secs => coalesce((p->>'next_gap_seconds')::integer, 300))
   where id = (p->>'mailbox_id')::uuid;
end;
$$;

-- Two more functions whose only change from 0084 is the word in one error message ("follow up" for "sequence"), so a refused
-- save or enrolment reads the same as everything else on the screen. Their rules are exactly 0084's.
-- Adding someone to a follow up (skips the do-not-contact list, people who already replied or are customers, anyone already in it or in another):
create or replace function public.outreach_enroll(p_sequence_id uuid, p_prospect_ids uuid[])
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can enrol prospects' using errcode = '42501';
  end if;
  if not exists (select 1 from public.outreach_sequences where id = p_sequence_id and status <> 'archived') then
    raise exception 'That follow up doesn''t exist or is archived' using errcode = 'P0002';
  end if;

  with classified as (
    select p.id,
      case
        when public.outreach_is_suppressed(p.email) then 'suppressed'
        when p.status not in ('new', 'contacted') then 'status'
        when exists (
          select 1 from public.outreach_enrollments e where e.prospect_id = p.id and e.sequence_id = p_sequence_id
        ) then 'already'
        when exists (
          select 1 from public.outreach_enrollments e
          where e.prospect_id = p.id and e.status in ('active', 'paused', 'error')
        ) then 'busy'
        else 'ok'
      end as outcome
    from public.outreach_prospects p
    where p.id = any (p_prospect_ids)
  ),
  inserted as (
    insert into public.outreach_enrollments (sequence_id, prospect_id)
    select p_sequence_id, c.id from classified c where c.outcome = 'ok'
    on conflict do nothing
    returning 1
  )
  select jsonb_build_object(
    'added', (select count(*) from inserted),
    'suppressed', (select count(*) from classified where outcome = 'suppressed'),
    'status', (select count(*) from classified where outcome = 'status'),
    'already', (select count(*) from classified where outcome = 'already'),
    'busy', (select count(*) from classified where outcome = 'busy')
  ) into result;
  return result;
end;
$$;

-- Stops staff from restarting an enrolment that already ended (a prospect who replied or opted out must never get the next follow-up by accident).
create or replace function public.outreach_enrollment_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status in ('completed', 'replied', 'bounced', 'unsubscribed', 'stopped')
     and new.status in ('active', 'paused', 'error')
     and current_user in ('anon', 'authenticated') then
    raise exception 'This prospect has already finished this follow up.'
      using errcode = '22023';
  end if;
  if new.status in ('completed', 'replied', 'bounced', 'unsubscribed', 'stopped') then
    new.finished_at := coalesce(new.finished_at, now());
  else
    new.finished_at := null;
  end if;
  return new;
end;
$$;

-- ─── 2. Indexes ──────────────────────────────────────────────────────────

-- A conversation's messages (the Mail screen's facts, and the messages shown when one is opened).
create index if not exists outreach_messages_enrollment
  on public.outreach_messages (enrollment_id, occurred_at desc) where enrollment_id is not null;
-- A prospect's latest enrolment, where a message matched no enrolment.
create index if not exists outreach_enrollments_prospect
  on public.outreach_enrollments (prospect_id, created_at desc);
-- The count of replies nobody has dealt with (the badge on Mail, the Overview, the Replied folder).
create index if not exists outreach_messages_unhandled_replies
  on public.outreach_messages (occurred_at desc) where kind = 'reply' and handled_at is null;

-- ─── 3. Conversations ────────────────────────────────────────────────────

-- One row per conversation: one enrolment of one prospect, with its emails and any reply, bounce or auto-reply.
--   * Test emails are not part of any conversation.
--   * A prospect enrolled several times over the months has one conversation for each enrolment.
--   * A message that matched no enrolment (outreach_record_inbound keeps it with the prospect alone) goes with that
--     prospect's latest enrolment; when the prospect has none it is a conversation of its own (enrollment_id is null,
--     conversation_id is the prospect's id).
--   * An enrolment that has sent nothing and isn't stopped by something yet (queued, or paused before the first email)
--     is not a conversation yet. One that failed before sending (status 'error') is, so it can be put right.
--   * mailbox_id and mailbox_email can be null: a deleted mailbox leaves its enrolments and messages with no mailbox.
-- security_invoker: the caller's row level security applies to every table read here, so someone with no Outreach access
-- sees no rows.
create or replace view public.outreach_conversations
with (security_invoker = true) as
with msgs as (
  select m.id, m.prospect_id, m.mailbox_id, m.direction, m.kind, m.step_position, m.subject, m.snippet,
         left(m.body, 240) as body_start, m.gmail_thread_id, m.occurred_at, m.handled_at,
         coalesce(m.enrollment_id, nearest.id) as enrollment_id
    from public.outreach_messages m
    left join lateral (
      select e2.id
        from public.outreach_enrollments e2
       where m.enrollment_id is null and e2.prospect_id = m.prospect_id
       order by e2.created_at desc, e2.id desc
       limit 1
    ) nearest on true
   where m.kind <> 'test'
     and (m.enrollment_id is not null or m.prospect_id is not null)
),
facts as (
  select coalesce(x.enrollment_id, x.prospect_id) as conversation_id,
         count(*) filter (where x.direction = 'outbound' and x.kind = 'sequence')::integer as emails_sent,
         count(*) filter (where x.direction = 'outbound' and x.kind = 'sequence' and x.step_position > 1)::integer as followups_sent,
         count(*) filter (where x.kind = 'reply')::integer as replies,
         count(*) filter (where x.kind = 'reply' and x.handled_at is null)::integer as unhandled_replies,
         count(*) filter (where x.kind = 'auto_reply')::integer as auto_replies,
         count(*) filter (where x.kind = 'bounce')::integer as bounce_messages,
         min(x.occurred_at) filter (where x.direction = 'outbound' and x.kind = 'sequence') as first_sent_at,
         max(x.occurred_at) filter (where x.direction = 'outbound' and x.kind = 'sequence') as last_outbound_at,
         max(x.occurred_at) filter (where x.direction = 'inbound') as last_inbound_at,
         max(x.occurred_at) as last_message_at
    from msgs x
   group by coalesce(x.enrollment_id, x.prospect_id)
),
latest as (
  select distinct on (coalesce(x.enrollment_id, x.prospect_id))
         coalesce(x.enrollment_id, x.prospect_id) as conversation_id,
         x.direction as latest_direction, x.kind as latest_kind, x.subject as latest_subject,
         x.snippet as latest_snippet, x.body_start as latest_body_start,
         x.gmail_thread_id as latest_thread_id, x.mailbox_id as latest_mailbox_id
    from msgs x
   order by coalesce(x.enrollment_id, x.prospect_id), x.occurred_at desc, x.id
),
step_counts as (
  select st.sequence_id, count(*)::integer as steps_total
    from public.outreach_steps st
   group by st.sequence_id
),
base as (
  select e.id as conversation_id, e.id as enrollment_id, e.prospect_id, e.sequence_id, e.mailbox_id, e.status, e.status_detail,
         e.last_step_position, e.next_send_at, e.thread_subject, e.gmail_thread_id,
         e.created_at as started_at, e.updated_at,
         (row_number() over (partition by e.prospect_id order by e.created_at desc, e.id desc) = 1) as latest_for_prospect
    from public.outreach_enrollments e
  union all
  select o.prospect_id, null::uuid, o.prospect_id, null::uuid, null::uuid, null::text, null::text,
         0, null::timestamptz, null::text, null::text,
         null::timestamptz, null::timestamptz, false
    from (select distinct x.prospect_id from msgs x where x.enrollment_id is null and x.prospect_id is not null) o
),
core as (
  select b.conversation_id,
         b.enrollment_id,
         p.id as prospect_id,
         p.first_name as prospect_first_name,
         p.last_name as prospect_last_name,
         p.company as prospect_company,
         p.email as prospect_email,
         p.website as prospect_website,
         p.status as prospect_status,
         b.sequence_id,
         s.name as sequence_name,
         s.timezone as sequence_timezone,
         s.send_days as sequence_send_days,
         to_char(s.send_from, 'HH24:MI') as sequence_send_from,
         to_char(s.send_until, 'HH24:MI') as sequence_send_until,
         coalesce(b.mailbox_id, l.latest_mailbox_id) as mailbox_id,
         mb.email as mailbox_email,
         b.status,
         b.status_detail,
         b.last_step_position,
         coalesce(sc.steps_total, 0) as steps_total,
         case when b.status in ('active', 'paused', 'error')
              then greatest(coalesce(sc.steps_total, 0) - greatest(b.last_step_position, 1), 0)
              else 0 end as followups_left,
         b.next_send_at,
         nx.wait_days as next_wait_days,
         nx.wait_days_max as next_wait_days_max,
         b.latest_for_prospect,
         b.started_at,
         coalesce(f.emails_sent, 0) as emails_sent,
         coalesce(f.followups_sent, 0) as followups_sent,
         coalesce(f.replies, 0) as replies,
         coalesce(f.unhandled_replies, 0) as unhandled_replies,
         coalesce(f.auto_replies, 0) as auto_replies,
         coalesce(f.bounce_messages, 0) as bounce_messages,
         f.first_sent_at,
         f.last_outbound_at,
         f.last_inbound_at,
         coalesce(f.last_message_at, b.updated_at, b.started_at) as activity_at,
         (coalesce(f.replies, 0) > 0 or coalesce(b.status, '') = 'replied') as replied,
         (coalesce(f.bounce_messages, 0) > 0 or coalesce(b.status, '') = 'bounced' or coalesce(sup.reason, '') = 'bounced') as bounced,
         (coalesce(b.status, '') = 'unsubscribed' or p.status = 'unsubscribed' or coalesce(sup.reason, '') in ('unsubscribed', 'complained')) as opted_out,
         (sup.reason is not null) as suppressed,
         sup.reason as suppression_reason,
         coalesce(nullif(btrim(b.thread_subject), ''), nullif(btrim(l.latest_subject), '')) as subject,
         coalesce(
           nullif(btrim(regexp_replace(
             case when l.latest_direction = 'inbound'
                  then coalesce(nullif(btrim(l.latest_snippet), ''), l.latest_body_start)
                  else l.latest_body_start end,
             '[[:space:]]+', ' ', 'g')), ''),
           b.status_detail
         ) as snippet,
         l.latest_direction,
         l.latest_kind,
         coalesce(b.gmail_thread_id, l.latest_thread_id) as gmail_thread_id
    from base b
    join public.outreach_prospects p on p.id = b.prospect_id
    left join public.outreach_sequences s on s.id = b.sequence_id
    left join facts f on f.conversation_id = b.conversation_id
    left join latest l on l.conversation_id = b.conversation_id
    left join public.outreach_mailboxes mb on mb.id = coalesce(b.mailbox_id, l.latest_mailbox_id)
    left join step_counts sc on sc.sequence_id = b.sequence_id
    left join public.outreach_steps nx on nx.sequence_id = b.sequence_id and nx.position = b.last_step_position + 1
    left join lateral (
      select su.reason
        from public.outreach_suppressions su
       where su.value in (p.email, p.email_domain)
       order by (su.value = p.email) desc
       limit 1
    ) sup on true
   where b.enrollment_id is null
      or f.conversation_id is not null
      or b.last_step_position > 0
      or b.status not in ('active', 'paused')
)
select c.*,
       -- The folders. A conversation can be in several, like labels.
       (c.emails_sent > 0) as in_all,
       (c.emails_sent > 0 and not c.replied and not c.bounced and not c.opted_out and not c.suppressed
          and coalesce(c.status, '') in ('active', 'paused', 'error', 'completed')) as in_waiting,
       c.replied as in_replied,
       (c.followups_sent > 0) as in_followed_up,
       (coalesce(c.status, '') = 'error') as in_attention,
       (c.bounced or c.opted_out or c.suppressed) as in_bounced,
       (c.auto_replies > 0) as in_auto
  from core c;

-- A follow up's progress for the list: how many follow-up emails are still to go across the prospects in it, and when
-- the earliest next one is due (the day was chosen when the email before it went out).
create or replace view public.outreach_followup_stats
with (security_invoker = true) as
select s.id as sequence_id,
       coalesce(sum(greatest(sc.steps_total - greatest(e.last_step_position, 1), 0))
                  filter (where e.status in ('active', 'paused', 'error')), 0)::integer as followups_left,
       min(e.next_send_at)
         filter (where e.status = 'active' and e.last_step_position > 0 and e.last_step_position < sc.steps_total) as next_followup_at
  from public.outreach_sequences s
  cross join lateral (select count(*)::integer as steps_total from public.outreach_steps st where st.sequence_id = s.id) sc
  left join public.outreach_enrollments e on e.sequence_id = s.id
 group by s.id, sc.steps_total;

-- One page of conversations. p_folder: all, waiting, replied, followed_up, attention, bounced or auto (anything else is
-- all). p_search: every word has to appear in the prospect's name, company or email, or in the subject or snippet. Newest
-- activity first, p_limit (1 to 200) at a time from p_offset. Returns { total, rows } so the screen can say "1-50 of 312".
create or replace function public.outreach_mail_list(
  p_folder text default 'all',
  p_mailbox uuid default null,
  p_sequence uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with terms as (
    select array_remove(regexp_split_to_array(lower(btrim(left(coalesce(p_search, ''), 200))), '[[:space:]]+'), '') as words
  ),
  hits as (
    select c.*
      from public.outreach_conversations c
     cross join terms
     where case coalesce(p_folder, 'all')
             when 'waiting' then c.in_waiting
             when 'replied' then c.in_replied
             when 'followed_up' then c.in_followed_up
             when 'attention' then c.in_attention
             when 'bounced' then c.in_bounced
             when 'auto' then c.in_auto
             else c.in_all
           end
       and (p_mailbox is null or c.mailbox_id = p_mailbox)
       and (p_sequence is null or c.sequence_id = p_sequence)
       and (p_from is null or c.activity_at >= p_from)
       and (p_to is null or c.activity_at < p_to)
       and (
         cardinality(terms.words) = 0
         or not exists (
           select 1
             from unnest(terms.words) as w(word)
            where strpos(
                    lower(concat_ws(' ', c.prospect_first_name, c.prospect_last_name, c.prospect_company, c.prospect_email,
                                    c.subject, c.snippet)),
                    w.word) = 0
         )
       )
  ),
  page as (
    select h.*
      from hits h
     order by h.activity_at desc, h.conversation_id
     limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from hits),
    'rows', coalesce((select jsonb_agg(to_jsonb(g) order by g.activity_at desc, g.conversation_id) from page g), '[]'::jsonb)
  );
$$;

-- The folders' counts in one call, for the same mailbox and follow up the screen is looking at (null = all of them).
-- replied_unhandled counts the replies nobody has dealt with, as the badge on Mail does.
create or replace function public.outreach_mail_counts(p_mailbox uuid default null, p_sequence uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'all', count(*) filter (where c.in_all),
    'waiting', count(*) filter (where c.in_waiting),
    'replied', count(*) filter (where c.in_replied),
    'replied_unhandled', coalesce(sum(c.unhandled_replies), 0)::integer,
    'followed_up', count(*) filter (where c.in_followed_up),
    'attention', count(*) filter (where c.in_attention),
    'bounced', count(*) filter (where c.in_bounced),
    'auto', count(*) filter (where c.in_auto)
  )
  from public.outreach_conversations c
  where (p_mailbox is null or c.mailbox_id = p_mailbox)
    and (p_sequence is null or c.sequence_id = p_sequence);
$$;

-- ─── Grants. Nothing for anon. The new view and functions are for signed-in staff; row level security (0084) decides what
-- they return. outreach_followup_days is also used by the Worker through outreach_record_send, which runs as the service role.

revoke all on public.outreach_conversations, public.outreach_followup_stats from anon, authenticated;
grant select on public.outreach_conversations, public.outreach_followup_stats to authenticated;
grant select on public.outreach_conversations, public.outreach_followup_stats to service_role;

revoke all on function public.outreach_followup_days(uuid, integer, integer, integer) from public, anon;
revoke all on function public.outreach_mail_list(text, uuid, uuid, timestamptz, timestamptz, text, integer, integer) from public, anon;
revoke all on function public.outreach_mail_counts(uuid, uuid) from public, anon;
grant execute on function public.outreach_followup_days(uuid, integer, integer, integer) to authenticated, service_role;
grant execute on function public.outreach_mail_list(text, uuid, uuid, timestamptz, timestamptz, text, integer, integer) to authenticated;
grant execute on function public.outreach_mail_counts(uuid, uuid) to authenticated;
