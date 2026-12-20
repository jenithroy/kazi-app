-- ============================================================================
-- 0090_outreach_hardening.sql
--
-- Fixes found in review of Outreach (0084 to 0089). Everything here REPLACES a function with the same name and arguments (create or replace: the old
-- text, with only the edits named below) or adds one small thing. No table, row or grant of 0084-0089 is touched and none of those files is edited.
-- Safe to run twice. Undo: supabase/undo/0090_outreach_hardening.undo.sql puts every old body back exactly as it was.
--
--   * A reply whose text cannot be read no longer holds up sending. outreach_messages.body_attempts counts, in the database, the tries to read a reply's
--     text, raised by outreach_message_body_tries BEFORE each try; after three the reply is left alone for good. (The count was kept in the Worker's
--     memory, which a message that crashed the Worker wiped every minute, so nothing behind it was ever sent.)
--   * Bounces and replies can no longer be forged to end a prospect's emails. outreach_record_inbound: a bounce only bounces and suppresses a prospect
--     when it names that prospect's own address and this mailbox emailed it in the last 30 days (answer 'bounce_unverified', and nothing changes,
--     otherwise); a reply the Worker says Gmail did not vouch for (authenticated: false) can only opt out the address it came from.
--   * Opt-out words further down a reply than its snippet now opt the person out. outreach_message_set_body takes unsubscribe: true and makes the
--     same do-not-contact entry outreach_record_inbound makes. (It also no longer stamps a reply saved WITHOUT a reading as analysed.)
--   * The do-not-contact list is kept by the emails a sample request sends by itself. outreach_request_claim_email refuses an address on it;
--     outreach_requests_tick drops a queued email to one (a request waiting for it goes to "needs a look"); outreach_request_handle_reply treats a no, a
--     question or a reply a person has to read, while the request is still "accepted", like one after the first email went out.
--   * Only people with Outreach edit as well as Billing edit can queue an email to a prospect. outreach_request_decide (accepting a sample whose address
--     is not known yet, declining with "tell them") and outreach_request_mark_posted (with "tell them") answer 42501 and a plain sentence without it.
--     Declining or posting without an email still needs Billing edit only. Return shapes are unchanged.
--   * Saving a follow up (outreach_save_sequence) leaves alone an enrolment the Worker reserved in the last 30 minutes: it is being sent right now.
--   * outreach_request_apply leaves out specs (and a delivery address) that are too big for their columns, instead of failing and rolling back the
--     request and its alert (the analysis allows 20000 bytes, the specs column 12000).
--
-- The Worker of this change reads outreach_messages.body_attempts: apply this BEFORE deploying it.
-- ============================================================================

-- ─── the count of tries ─────────────────────────────────────────────────────

alter table public.outreach_messages add column if not exists body_attempts smallint not null default 0;

-- The replies the Worker is about to read: each counts one try, before any of them is read, so a message that crashes the run still counts.
create or replace function public.outreach_message_body_tries(p jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.outreach_messages m
     set body_attempts = least(m.body_attempts + 1, 100)
   where m.direction = 'inbound' and m.kind = 'reply' and m.body is null
     and m.id in (
       select v.value::uuid
         from jsonb_array_elements_text(case when jsonb_typeof(p->'ids') = 'array' then p->'ids' else '[]'::jsonb end) as v(value));
$$;

-- Saving a follow up re-times the enrolments that are waiting for their next email (0087). One the Worker has reserved in the last 30 minutes
--    is being sent right now; it is left alone, so the next pass cannot send the same email again.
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
     -- one the Worker reserved a moment ago (it puts next_send_at half an hour ahead, and touches the row, while it sends) is being sent right now:
     -- moving it back to the date it was due would have the next pass send the same email again
     and not (e.next_send_at > now() and e.next_send_at <= now() + interval '30 minutes' and e.updated_at > now() - interval '30 minutes')
     and e.next_send_at is distinct from e.last_sent_at + make_interval(days => public.outreach_followup_days(e.id, st.position, st.wait_days, st.wait_days_max));

  return seq_id;
end;
$$;

-- outreach_record_inbound: a bounce only bounces and suppresses a prospect when it names that prospect's own address and this mailbox emailed it in
--    the last 30 days (it answers 'bounce_unverified' and changes nothing otherwise); a reply the Worker says Gmail did not vouch for (authenticated:
--    false) can only opt out the address it came from. Everything else is 0088's text, untouched.
create or replace function public.outreach_record_inbound(p jsonb)
returns text
language plpgsql
set search_path = ''
as $$
declare
  mailbox uuid := (p->>'mailbox_id')::uuid;
  kind text := p->>'kind';
  enrollment public.outreach_enrollments;
  prospect public.outreach_prospects;
  sequence_stops_domain boolean := false;
  inserted integer;
  -- false only when the Worker says Gmail did not vouch for the sender (no DKIM, SPF or DMARC pass): see the unsubscribe branch below
  vouched boolean := (p->'authenticated') is distinct from 'false'::jsonb;
  analysis_ok boolean := jsonb_typeof(p->'analysis') = 'object' and octet_length((p->'analysis')::text) <= 20000;
begin
  if p->>'gmail_thread_id' is not null then
    select * into enrollment from public.outreach_enrollments
     where gmail_thread_id = p->>'gmail_thread_id' and mailbox_id = mailbox
     order by created_at desc limit 1;
  end if;

  if enrollment.id is not null then
    select * into prospect from public.outreach_prospects where id = enrollment.prospect_id;
  else
    select * into prospect from public.outreach_prospects
     where email = lower(coalesce(case when kind = 'bounce' then p->>'failed_recipient' else p->>'from_email' end, ''));
    if prospect.id is null then
      return 'ignored';
    end if;
    select * into enrollment from public.outreach_enrollments
     where prospect_id = prospect.id
     order by (status in ('active', 'paused', 'error')) desc, created_at desc limit 1;
  end if;

  insert into public.outreach_messages (
    mailbox_id, prospect_id, enrollment_id, sequence_id, step_position, direction, kind,
    from_email, to_email, subject, snippet, gmail_message_id, gmail_thread_id, occurred_at,
    intent, wants, analysis, analysed_at, analysis_source
  ) values (
    mailbox, prospect.id, enrollment.id, enrollment.sequence_id, enrollment.last_step_position, 'inbound', kind,
    lower(p->>'from_email'), lower(p->>'to_email'), p->>'subject', p->>'snippet',
    p->>'gmail_message_id', p->>'gmail_thread_id', coalesce((p->>'occurred_at')::timestamptz, now()),
    case when kind = 'reply' and p->>'intent' in ('interested', 'not_interested', 'question', 'unclear') then p->>'intent' end,
    case when kind = 'reply' and jsonb_typeof(p->'wants') = 'array'
         then nullif(array(select v.value from jsonb_array_elements_text(p->'wants') as v(value) where v.value in ('quote', 'sample')), '{}') end,
    case when kind = 'reply' and analysis_ok then p->'analysis' end,
    case when kind = 'reply' and analysis_ok then now() end,
    case when kind = 'reply' and analysis_ok then 'rules' end
  )
  on conflict (mailbox_id, gmail_message_id) where gmail_message_id is not null do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then
    return 'duplicate';
  end if;

  if kind = 'auto_reply' then
    return 'auto_reply';
  end if;

  if kind = 'bounce' then
    -- Anyone can send mail that looks like a bounce and names any address as the one that failed. Only a bounce for this prospect's own address, which
    -- this mailbox emailed in the last 30 days, ends anything: any other is kept as a message and changes nothing.
    if lower(coalesce(p->>'failed_recipient', '')) is distinct from prospect.email
       or not exists (
         select 1 from public.outreach_messages o
          where o.mailbox_id = mailbox and o.direction = 'outbound'
            and o.occurred_at >= now() - interval '30 days'
            and lower(o.to_email) = prospect.email) then
      return 'bounce_unverified';
    end if;
    if enrollment.id is not null and enrollment.status in ('active', 'paused', 'error', 'completed') then
      update public.outreach_enrollments
         set status = 'bounced', status_detail = null
       where id = enrollment.id;
    end if;
    insert into public.outreach_suppressions (value, reason, note)
    values (prospect.email, 'bounced', 'Bounced: ' || coalesce(p->>'subject', ''))
    on conflict (value) do nothing;
    update public.outreach_prospects set status = 'bounced' where id = prospect.id and status <> 'customer';
    return 'bounce';
  end if;

  -- A reply.
  if enrollment.id is not null and enrollment.status in ('active', 'paused', 'error', 'completed') then
    update public.outreach_enrollments
       set status = 'replied', status_detail = null
     where id = enrollment.id;
    select s.stop_on_domain_reply into sequence_stops_domain
      from public.outreach_sequences s where s.id = enrollment.sequence_id;
  end if;

  update public.outreach_prospects
     set status = case when status in ('new', 'contacted') then 'replied' else status end,
         replied_at = now()
   where id = prospect.id;

  if coalesce(sequence_stops_domain, false)
     and prospect.email_domain not in (select jsonb_array_elements_text(coalesce(p->'free_mail_domains', '[]'::jsonb))) then
    update public.outreach_enrollments e
       set status = 'stopped', status_detail = 'A colleague at ' || prospect.email_domain || ' replied'
      from public.outreach_prospects colleague
     where colleague.id = e.prospect_id
       and colleague.email_domain = prospect.email_domain
       and colleague.id <> prospect.id
       and e.status in ('active', 'paused', 'error');
  end if;

  -- A reply nobody vouched for can only opt out the address it came from, never another prospect's it was matched to by thread.
  if coalesce((p->>'unsubscribe')::boolean, false)
     and (vouched or lower(coalesce(p->>'from_email', '')) = prospect.email) then
    insert into public.outreach_suppressions (value, reason, note)
    values (prospect.email, 'unsubscribed', 'Asked by email: ' || left(coalesce(p->>'snippet', ''), 200))
    on conflict (value) do nothing;
    update public.outreach_prospects set status = 'unsubscribed' where id = prospect.id and status <> 'customer';
    return 'unsubscribe';
  end if;

  return 'reply';
end;
$$;

-- outreach_message_set_body also takes unsubscribe: true, when the Worker found opt-out words further down the reply than its snippet. That puts
--    the prospect on the do-not-contact list exactly as outreach_record_inbound's unsubscribe branch does.
create or replace function public.outreach_message_set_body(p jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  new_intent text := case when p->>'intent' in ('interested', 'not_interested', 'question', 'unclear') then p->>'intent' end;
  new_wants text[] := case when jsonb_typeof(p->'wants') = 'array'
    then array(select v.value from jsonb_array_elements_text(p->'wants') as v(value) where v.value in ('quote', 'sample')) end;
  -- false, not null, when p has no analysis: a null made "not analysis_ok" null below, and a reply saved without a reading (one nobody
  -- vouched for) was stamped as analysed
  analysis_ok boolean := coalesce(jsonb_typeof(p->'analysis') = 'object' and octet_length((p->'analysis')::text) <= 20000, false);
  msg public.outreach_messages;
  prospect public.outreach_prospects;
begin
  -- Opt-out words found in the text (the Worker reads the whole reply, the snippet is only its first 200 characters) end the prospect's emails like an
  -- opt-out in the snippet does: the same entry on the do-not-contact list that outreach_record_inbound makes, and before the text is saved, so no request
  -- is ever raised for it. A reply nobody vouched for can only opt out the address it came from.
  if coalesce((p->>'unsubscribe')::boolean, false) then
    select * into msg from public.outreach_messages m
     where m.id = (p->>'message_id')::uuid and m.direction = 'inbound' and m.kind = 'reply';
    select * into prospect from public.outreach_prospects where id = msg.prospect_id;
    if prospect.id is not null
       and ((p->'authenticated') is distinct from 'false'::jsonb or lower(coalesce(msg.from_email, '')) = prospect.email) then
      insert into public.outreach_suppressions (value, reason, note)
      values (prospect.email, 'unsubscribed', 'Asked by email: ' || left(coalesce(p->>'body', msg.snippet, ''), 200))
      on conflict (value) do nothing;
      update public.outreach_prospects set status = 'unsubscribed' where id = prospect.id and status <> 'customer';
    end if;
  end if;
  update public.outreach_messages m
     set body = left(coalesce(p->>'body', ''), 4000),
         intent = case when m.analysis_source = 'ai' then m.intent else coalesce(new_intent, m.intent) end,
         wants = case when m.analysis_source = 'ai' then m.wants
                      else case when new_wants is null then m.wants else nullif(new_wants, '{}') end end,
         analysis = case when m.analysis_source = 'ai' or not analysis_ok then m.analysis else p->'analysis' end,
         analysed_at = case when m.analysis_source = 'ai' or not analysis_ok then m.analysed_at else now() end,
         analysis_source = case when m.analysis_source = 'ai' then 'ai' when analysis_ok then 'rules' else m.analysis_source end
   where m.id = (p->>'message_id')::uuid and m.direction = 'inbound' and m.kind = 'reply';
end $$;

-- outreach_request_decide / outreach_request_mark_posted: any path that queues an email to the prospect (accepting a sample whose address is not
--    known yet, declining with "tell them", posting with "tell them") also needs outreach_can_edit(): without it, error 42501 and a plain sentence.
--    Declining or posting without an email still needs Billing edit only. Return shapes are unchanged.
create or replace function public.outreach_request_decide(
  p_request uuid, p_accept boolean, p_tell_them boolean default false, p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
  note text := nullif(btrim(p_note), '');
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  if p_accept is null then
    raise exception 'Say whether to accept or decline the sample' using errcode = '22023';
  end if;
  if char_length(coalesce(note, '')) > 500 then
    raise exception 'The note is too long (500 characters at most)' using errcode = '22023';
  end if;
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.kind <> 'sample' then
    raise exception 'Only a sample request is accepted or declined' using errcode = '22023';
  end if;
  if r.status = 'dismissed' then
    raise exception 'This request was dismissed' using errcode = '22023';
  end if;
  if r.status <> 'new' then
    if (r.status <> 'declined') = p_accept then
      return to_jsonb(r);
    end if;
    raise exception 'This sample was already %', case when r.status = 'declined' then 'declined' else 'accepted' end using errcode = '22023';
  end if;

  if p_accept then
    if r.delivery is not null then
      update public.outreach_requests
         set status = 'address_received', decided_by = me, decided_by_name = me_name, decided_at = now(), decision_note = note,
             assigned_to = coalesce(assigned_to, me), assigned_name = coalesce(assigned_name, me_name),
             delivery_received_at = coalesce(delivery_received_at, now())
       where id = r.id returning * into r;
      perform public.outreach_request_log(r.id, 'accepted', me, 'Accepted. The address was already in their reply, so no email was needed');
    else
      if not public.outreach_can_edit() then
        raise exception 'Sending an email to the prospect needs Outreach edit access as well' using errcode = '42501';
      end if;
      update public.outreach_requests
         set status = 'accepted', decided_by = me, decided_by_name = me_name, decided_at = now(), decision_note = note,
             assigned_to = coalesce(assigned_to, me), assigned_name = coalesce(assigned_name, me_name),
             pending_email = 'address_request', email_due_at = now(), email_attempts = 0, email_error = null
       where id = r.id returning * into r;
      perform public.outreach_request_log(r.id, 'accepted', me, 'Accepted. An email asking where to post it goes out within a minute');
    end if;
  else
    if coalesce(p_tell_them, false) and not public.outreach_can_edit() then
      raise exception 'Sending an email to the prospect needs Outreach edit access as well' using errcode = '42501';
    end if;
    update public.outreach_requests
       set status = 'declined', decided_by = me, decided_by_name = me_name, decided_at = now(), decision_note = note,
           pending_email = case when coalesce(p_tell_them, false) then 'decline_notice' end,
           email_due_at = case when coalesce(p_tell_them, false) then now() end, email_attempts = 0, email_error = null
     where id = r.id returning * into r;
    perform public.outreach_request_log(r.id, 'declined', me,
      case when coalesce(p_tell_them, false) then 'Declined. They are being told, by a short polite email' else 'Declined. They were not told' end);
  end if;
  return to_jsonb(r);
end $$;

create or replace function public.outreach_request_mark_posted(p_request uuid, p_tracking text default null, p_tell_them boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
  tracking text := nullif(btrim(p_tracking), '');
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  if char_length(coalesce(tracking, '')) > 500 then
    raise exception 'The tracking note is too long (500 characters at most)' using errcode = '22023';
  end if;
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.kind <> 'sample' then
    raise exception 'Only a sample request is posted' using errcode = '22023';
  end if;
  if r.status = 'posted' then
    return to_jsonb(r);
  end if;
  if r.status <> 'address_received' then
    raise exception 'There is no delivery address yet, so the sample can''t be marked as posted' using errcode = '22023';
  end if;
  if coalesce(p_tell_them, true) and not public.outreach_can_edit() then
    raise exception 'Sending an email to the prospect needs Outreach edit access as well' using errcode = '42501';
  end if;
  update public.outreach_requests
     set status = 'posted', posted_at = now(), posted_by = me, posted_by_name = me_name, tracking_note = tracking,
         pending_email = case when coalesce(p_tell_them, true) then 'dispatch_notice' end,
         email_due_at = case when coalesce(p_tell_them, true) then now() end, email_attempts = 0, email_error = null
   where id = r.id returning * into r;
  perform public.outreach_request_log(r.id, 'posted', me,
    coalesce(tracking, 'No tracking note') || case when coalesce(p_tell_them, true) then '. They are being told it is on its way' else '. They were not told' end);
  return to_jsonb(r);
end $$;

-- The do-not-contact list: outreach_request_claim_email refuses an address on it, and outreach_requests_tick drops a queued email to one (a request
--    that was waiting for it goes to "needs a look"). outreach_request_handle_reply treats a no, a question or a reply a person has to read, while the
--    request is still "accepted", like one after the first email went out (so a person who said "stop" never gets the email asking for an address).
create or replace function public.outreach_request_claim_email(p_request uuid, p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.outreach_requests x
     set email_claimed_at = now()
   where x.id = p_request and x.pending_email = p_email and x.email_claimed_at is null
     and not public.outreach_is_suppressed(x.contact_email)
     and (x.email_due_at is null or x.email_due_at <= now())
     and ((x.pending_email = 'address_request' and x.status = 'accepted')
       or (x.pending_email = 'address_reask' and x.status = 'awaiting_address')
       or (x.pending_email = 'decline_notice' and x.status = 'declined')
       or (x.pending_email = 'dispatch_notice' and x.status = 'posted'));
  return found;
end $$;

create or replace function public.outreach_requests_tick(p_limit integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  out jsonb;
begin
  -- a reply nobody could read, and the AI pass has not either
  for r in
    select * from public.outreach_requests x
     where x.kind = 'sample' and x.status in ('accepted', 'awaiting_address') and x.reply_pending_at < now() - interval '15 minutes'
     for update skip locked
  loop
    perform public.outreach_request_to_attention(r.id, 'A reply came in that could not be read automatically. Read it, then enter the address or answer them yourself.');
  end loop;

  -- an email that no longer fits where the request is (dismissed, address typed in…) is dropped
  update public.outreach_requests x
     set pending_email = null, email_due_at = null, email_attempts = 0
   where x.pending_email is not null and x.email_claimed_at is null
     and not ((x.pending_email = 'address_request' and x.status = 'accepted')
           or (x.pending_email = 'address_reask' and x.status = 'awaiting_address')
           or (x.pending_email = 'decline_notice' and x.status = 'declined')
           or (x.pending_email = 'dispatch_notice' and x.status = 'posted'));

  -- an email to someone who is on the do-not-contact list is never sent: it is dropped, and a request that was waiting for it needs a look
  for r in
    select * from public.outreach_requests x
     where x.pending_email is not null and x.email_claimed_at is null and public.outreach_is_suppressed(x.contact_email)
     for update skip locked
  loop
    if r.status in ('accepted', 'awaiting_address') then
      perform public.outreach_request_to_attention(r.id, r.contact_email || ' is on the do-not-contact list, so nothing was sent to them.');
    else
      update public.outreach_requests set pending_email = null, email_due_at = null, email_attempts = 0 where id = r.id;
    end if;
    perform public.outreach_request_log(r.id, 'email_cancelled', null, 'They are on the do-not-contact list, so the automatic email was not sent');
  end loop;

  -- a send that was claimed and never recorded: it may or may not have gone out, so a person looks
  for r in
    select * from public.outreach_requests x
     where x.pending_email is not null and x.email_claimed_at < now() - interval '30 minutes'
     for update skip locked
  loop
    update public.outreach_requests set pending_email = null, email_due_at = null, email_claimed_at = null, email_error = left(
      'An email to ' || contact_email || ' was started and never confirmed, so it may or may not have gone out. Check the mailbox''s Sent folder.', 400)
     where id = r.id;
    perform public.outreach_request_log(r.id, 'email_unconfirmed', null, 'An automatic email was started and never confirmed');
    if r.status in ('accepted', 'awaiting_address') then
      perform public.outreach_request_to_attention(r.id, 'The email to ' || r.contact_email || ' was started and never confirmed, so it may or may not have gone out. Check the mailbox''s Sent folder, then enter the address or ask them yourself.');
    else
      perform public.outreach_request_notify(r.id, 'request.sample.attention', 'Needs a look: ' || public.outreach_request_label(r) || ' (sample)',
        'The email to ' || r.contact_email || ' was started and never confirmed. Check the mailbox''s Sent folder.');
    end if;
  end loop;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into out
    from (
      select jsonb_build_object(
               'request_id', x.id, 'email', x.pending_email, 'status', x.status,
               'to_email', x.contact_email, 'contact_name', x.contact_name, 'company', x.company,
               'tracking_note', x.tracking_note,
               'mailbox', case when mb.id is null then null else jsonb_build_object('id', mb.id, 'email', mb.email, 'from_name', mb.from_name, 'signature', mb.signature, 'status', mb.status) end,
               'thread', jsonb_build_object('gmail_thread_id', x.gmail_thread_id, 'subject', x.thread_subject,
                                            'rfc_message_ids', to_jsonb(coalesce(en.rfc_message_ids, '{}'::text[])))
             ) as item
        from public.outreach_requests x
        left join public.outreach_mailboxes mb on mb.id = x.mailbox_id
        left join public.outreach_enrollments en on en.id = x.enrollment_id
       where x.pending_email is not null and x.email_claimed_at is null
         and not public.outreach_is_suppressed(x.contact_email)
         and (x.email_due_at is null or x.email_due_at <= now())
       order by x.email_due_at nulls first, x.created_at
       limit greatest(coalesce(p_limit, 5), 0)
    ) due;
  return jsonb_build_object('emails', out);
end $$;

create or replace function public.outreach_request_handle_reply(p_request uuid, p_message public.outreach_messages)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  an jsonb := coalesce(p_message.analysis, '{}'::jsonb);
  src text := coalesce(p_message.analysis_source, 'rules');
  is_addr boolean := coalesce(an->'is_address' = 'true'::jsonb, false);
  needs_human boolean := coalesce(an->'needs_human' = 'true'::jsonb, false);
  excerpt text := left(coalesce(nullif(btrim(p_message.body), ''), nullif(btrim(p_message.snippet), '')), 600);
  addr jsonb;
  said text := left(regexp_replace(coalesce(excerpt, ''), '\s+', ' ', 'g'), 120);
begin
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null or r.kind <> 'sample' then
    return;
  end if;

  -- the message that gave the address is read again: a tidier address from the AI replaces the rules' one
  if r.status = 'address_received' then
    if r.delivery_message_id = p_message.id and r.delivery_source is distinct from 'team' and is_addr then
      addr := public.outreach_address_clean(an->'address', false);
      if addr is not null and octet_length(addr::text) <= 4000 then
        update public.outreach_requests set delivery = addr, delivery_source = src where id = r.id;
      end if;
    end if;
    return;
  end if;
  if r.status not in ('accepted', 'awaiting_address', 'needs_attention') then
    return;
  end if;

  if is_addr then
    addr := public.outreach_address_clean(an->'address', false);
    if addr is not null and octet_length(addr::text) > 4000 then
      addr := null;
    end if;
    if addr is null then
      addr := public.outreach_address_clean(jsonb_build_object('raw', excerpt), false);
    end if;
    if addr is not null then
      update public.outreach_requests
         set status = 'address_received', delivery = addr, delivery_received_at = now(), delivery_source = src,
             delivery_message_id = p_message.id, reply_handled_id = p_message.id, attention_reason = null,
             reply_pending_at = null,
             pending_email = case when email_claimed_at is null then null else pending_email end,
             email_due_at = case when email_claimed_at is null then null else email_due_at end
       where id = r.id;
      perform public.outreach_request_log(r.id, 'address_received', null, 'They sent a delivery address', p_message.id);
      perform public.outreach_request_notify(
        r.id, 'request.sample.address', 'Sample address received: ' || public.outreach_request_label(r),
        coalesce(nullif(left(regexp_replace(coalesce(addr->>'raw', concat_ws(', ', addr->>'name', addr->>'line1', addr->>'city', addr->>'postal_code', addr->>'country')), '\s+', ' ', 'g'), 120), ''), 'Open it to see where to post the sample'));
      return;
    end if;
  end if;

  if r.status = 'needs_attention' then
    update public.outreach_requests set reply_handled_id = p_message.id where id = r.id;
    return;
  end if;
  if r.status = 'accepted' and not (coalesce(p_message.intent, '') in ('not_interested', 'question') or needs_human) then
    -- the first email has not gone yet; a reply that is only thanks can wait for it
    return;
  end if;

  -- awaiting_address (or accepted, when what came back is a no, a question or something a person has to read: the email asking for the address is
  -- still queued, and outreach_request_to_attention drops it)
  if p_message.intent = 'not_interested' then
    perform public.outreach_request_to_attention(r.id, 'They said no, or asked us to stop: "' || said || '"');
  elsif p_message.intent = 'question' then
    perform public.outreach_request_to_attention(r.id, 'They asked a question: "' || said || '"');
  elsif needs_human then
    if src = 'ai' then
      perform public.outreach_request_to_attention(r.id, 'Their reply needs a person to read it: "' || said || '"');
    elsif r.reply_handled_id is distinct from p_message.id then
      update public.outreach_requests set reply_pending_at = now(), reply_handled_id = p_message.id where id = r.id;
    end if;
  elsif r.reply_handled_id is distinct from p_message.id or r.reply_pending_at is not null then
    if r.address_requests_sent >= 3 then
      perform public.outreach_request_to_attention(r.id, 'We asked three times and still have no address. Their last reply: "' || said || '"');
    else
      update public.outreach_requests
         set pending_email = 'address_reask', reply_pending_at = null, reply_handled_id = p_message.id, email_attempts = 0, email_error = null,
             email_due_at = greatest(now(), coalesce(last_address_request_at + interval '1 hour', now()))
       where id = r.id and (pending_email is null or pending_email = 'address_reask') and email_claimed_at is null;
      perform public.outreach_request_log(r.id, 'reply_received', null, 'They replied without an address', p_message.id);
    end if;
  end if;
end $$;

-- outreach_request_apply: specs (and a delivery address) too big for their columns are left out instead of failing the whole save, which rolled back
--     the request and its alert (the analysis allows 20000 bytes, the specs column 12000).
create or replace function public.outreach_request_apply(p_request uuid, p_message public.outreach_messages)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  an jsonb := coalesce(p_message.analysis, '{}'::jsonb);
  src text := coalesce(p_message.analysis_source, 'rules');
  new_summary text := nullif(left(btrim(an->>'summary'), 500), '');
  -- (the analysis may be 20000 bytes, the column holds 12000: specs that do not fit are left out, not allowed to undo the request and its alert)
  new_specs jsonb := case when jsonb_typeof(an->'specs') = 'object' and octet_length((an->'specs')::text) <= 12000 then an->'specs' end;
  excerpt text := left(coalesce(nullif(btrim(p_message.body), ''), nullif(btrim(p_message.snippet), '')), 1000);
  old_richness integer;
  new_richness integer := public.outreach_specs_richness(new_specs);
  is_addr boolean := coalesce(an->'is_address' = 'true'::jsonb, false);
  addr jsonb;
  later_reply boolean;
  something_new boolean;
begin
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    return jsonb_build_object('details_added', false);
  end if;
  old_richness := public.outreach_specs_richness(r.specs);
  later_reply := r.message_id is distinct from p_message.id;
  something_new := r.status = 'new' and r.last_notified_at is not null and r.details_notified_at is null
    and (new_richness > old_richness or (src = 'ai' and r.analysis_source is distinct from 'ai' and new_summary is not null));

  update public.outreach_requests
     set reply_excerpt = coalesce(excerpt, reply_excerpt),
         reply_received_at = coalesce(p_message.occurred_at, reply_received_at),
         message_id = p_message.id,
         summary = coalesce(new_summary, summary),
         specs = case when new_specs is not null and new_richness >= old_richness then new_specs else specs end,
         analysis_source = case when new_summary is not null or new_specs is not null then src else analysis_source end,
         reason = case when later_reply and p_message.id is not null
                       then left('Replied: "' || left(regexp_replace(coalesce(excerpt, ''), '\s+', ' ', 'g'), 140) || '"'
                                 || coalesce(' (' || left(new_summary, 120) || ')', ''), 600)
                       else reason end
   where id = r.id;

  -- a sample request still new, whose first reply already carried an address
  if r.kind = 'sample' and r.status = 'new' and is_addr and (r.delivery is null or r.delivery_source <> 'team') then
    addr := public.outreach_address_clean(an->'address', false);
    if addr is not null and octet_length(addr::text) > 4000 then
      addr := null;
    end if;
    if addr is null then
      addr := public.outreach_address_clean(jsonb_build_object('raw', excerpt), false);
    end if;
    if addr is not null then
      update public.outreach_requests
         set delivery = addr, delivery_received_at = coalesce(delivery_received_at, now()),
             delivery_source = src, delivery_message_id = p_message.id
       where id = r.id;
    end if;
  end if;

  if something_new then
    perform public.outreach_request_notify(
      r.id, 'request.' || r.kind || '.new',
      'Details added: ' || public.outreach_request_label(r) || case when r.kind = 'sample' then ' (sample)' else '' end,
      coalesce(new_summary, left(excerpt, 120), 'More detail arrived'));
    update public.outreach_requests set details_notified_at = now() where id = r.id;
    perform public.outreach_request_log(r.id, 'details_added', null, new_summary, p_message.id);
  end if;
  return jsonb_build_object('details_added', something_new);
end $$;

-- ─── who can reach what (as before) ─────────────────────────────────────────

revoke all on function public.outreach_message_body_tries(jsonb) from public, anon, authenticated;
grant execute on function public.outreach_message_body_tries(jsonb) to service_role;
revoke all on function public.outreach_save_sequence(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.outreach_record_inbound(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_message_set_body(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_request_decide(uuid, boolean, boolean, text) from public, anon;
revoke all on function public.outreach_request_mark_posted(uuid, text, boolean) from public, anon;
revoke all on function public.outreach_request_claim_email(uuid, text) from public, anon, authenticated;
revoke all on function public.outreach_requests_tick(integer) from public, anon, authenticated;
revoke all on function public.outreach_request_handle_reply(uuid, public.outreach_messages) from public, anon, authenticated;
revoke all on function public.outreach_request_apply(uuid, public.outreach_messages) from public, anon, authenticated;
grant execute on function public.outreach_save_sequence(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.outreach_record_inbound(jsonb) to service_role;
grant execute on function public.outreach_message_set_body(jsonb) to service_role;
grant execute on function public.outreach_request_decide(uuid, boolean, boolean, text) to authenticated;
grant execute on function public.outreach_request_mark_posted(uuid, text, boolean) to authenticated;
grant execute on function public.outreach_request_claim_email(uuid, text) to service_role;
grant execute on function public.outreach_requests_tick(integer) to service_role;
