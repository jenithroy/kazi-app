-- Undo 0087_outreach_followups.sql. Safe to run twice.
-- Drops the Mail screen's view and functions, the follow-up stats view, the three indexes and the wait range. A follow-up
-- email that waited a range of days waits its first number of days again (the second number is dropped with the column).
-- Prospects' emails, replies and enrolments are not touched.
-- outreach_save_sequence, outreach_record_send, outreach_enroll and outreach_enrollment_status_change go back to their 0084 text, copied here so this file stands alone.

drop function if exists public.outreach_mail_list(text, uuid, uuid, timestamptz, timestamptz, text, integer, integer);
drop function if exists public.outreach_mail_counts(uuid, uuid);
drop view if exists public.outreach_conversations;
drop view if exists public.outreach_followup_stats;

drop index if exists public.outreach_messages_enrollment;
drop index if exists public.outreach_enrollments_prospect;
drop index if exists public.outreach_messages_unhandled_replies;

-- 0084's outreach_save_sequence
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
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can edit sequences' using errcode = '42501';
  end if;
  if jsonb_typeof(p_steps) is distinct from 'array' or jsonb_array_length(p_steps) = 0 then
    raise exception 'A sequence needs at least one email' using errcode = '22023';
  end if;
  if jsonb_array_length(p_steps) > 20 then
    raise exception 'A sequence can have at most 20 emails' using errcode = '22023';
  end if;

  if seq_id is null then
    insert into public.outreach_sequences (name)
    values (coalesce(nullif(btrim(p_settings->>'name'), ''), 'Untitled sequence'))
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
    raise exception 'That sequence no longer exists' using errcode = 'P0002';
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
      raise exception 'Email % has already gone to prospects who are still in this sequence, so it can''t be removed', removed.position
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

    step_id := nullif(step->>'id', '')::uuid;
    if step_id is not null then
      select st.position into old_pos from public.outreach_steps st where st.id = step_id and st.sequence_id = seq_id;
      if not found then
        raise exception 'Email % was removed by someone else — reload the page', new_pos using errcode = 'P0002';
      end if;
      if old_pos <> new_pos and least(old_pos, new_pos) <= max_sent then
        raise exception 'Emails that prospects in this sequence have already received can''t be moved'
          using errcode = '22023';
      end if;
      update public.outreach_steps
         set position = new_pos,
             wait_days = case when new_pos = 1 then 0 else coalesce((step->>'wait_days')::integer, 3) end,
             subject = nullif(btrim(step->>'subject'), ''),
             body = step->>'body'
       where id = step_id;
    else
      insert into public.outreach_steps (sequence_id, position, wait_days, subject, body)
      values (
        seq_id,
        new_pos,
        case when new_pos = 1 then 0 else coalesce((step->>'wait_days')::integer, 3) end,
        nullif(btrim(step->>'subject'), ''),
        step->>'body'
      )
      returning id into step_id;
    end if;
    kept := kept || step_id;
  end loop;

  delete from public.outreach_steps st where st.sequence_id = seq_id and st.id <> all (kept);

  -- Re-time follow-ups already waiting, so a changed delay applies to them too.
  update public.outreach_enrollments e
     set next_send_at = e.last_sent_at + make_interval(days => st.wait_days)
    from public.outreach_steps st
   where e.sequence_id = seq_id
     and e.status in ('active', 'paused', 'error')
     and e.last_sent_at is not null
     and st.sequence_id = e.sequence_id
     and st.position = e.last_step_position + 1
     and e.next_send_at is distinct from e.last_sent_at + make_interval(days => st.wait_days);

  return seq_id;
end;
$$;

-- 0084's outreach_record_send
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

  select st.wait_days into next_wait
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

-- 0084's outreach_enroll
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
    raise exception 'That sequence doesn''t exist or is archived' using errcode = 'P0002';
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

-- 0084's outreach_enrollment_status_change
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
    raise exception 'This prospect has already finished this sequence.'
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

drop function if exists public.outreach_followup_days(uuid, integer, integer, integer);
alter table public.outreach_steps drop constraint if exists outreach_steps_wait_range;
alter table public.outreach_steps drop column if exists wait_days_max;
