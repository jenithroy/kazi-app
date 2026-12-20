-- Undo 0088_outreach_requests.sql. Deletes every quote and sample request and its timeline, and what the reader of replies kept on each
-- reply (intent, wants, analysis; the saved reply text stays). Notifications already sent stay in people's lists. Emails already sent stay
-- in outreach_messages, except the ones of kind quote or sample: the kind check goes back to what 0084 allowed, so those rows are removed.

drop trigger if exists outreach_messages_request_ins on public.outreach_messages;
drop trigger if exists outreach_messages_request_upd on public.outreach_messages;
drop trigger if exists outreach_messages_request on public.outreach_messages;
drop trigger if exists outreach_requests_status on public.outreach_requests;
drop table if exists public.outreach_request_events cascade;
drop table if exists public.outreach_requests cascade;

drop function if exists public.outreach_request_assign(uuid);
drop function if exists public.outreach_request_decide(uuid, boolean, boolean, text);
drop function if exists public.outreach_request_set_address(uuid, jsonb);
drop function if exists public.outreach_request_mark_posted(uuid, text, boolean);
drop function if exists public.outreach_request_dismiss(uuid, text);
drop function if exists public.outreach_request_link_quotation(uuid, uuid);
drop function if exists public.outreach_request_create_manual(uuid, uuid, uuid, text, text);
drop function if exists public.outreach_request_set_notes(uuid, text);
drop function if exists public.outreach_request_unlock_send(uuid);
drop function if exists public.outreach_request_mark_sent(uuid);
drop function if exists public.outreach_request_mailbox(uuid);
drop function if exists public.outreach_request_send_context(uuid, text);
drop function if exists public.outreach_request_begin_send(uuid, text, uuid);
drop function if exists public.outreach_request_release_send(uuid, text);
drop function if exists public.outreach_request_finish_send(jsonb);
drop function if exists public.outreach_requests_tick(integer);
drop function if exists public.outreach_request_claim_email(uuid, text);
drop function if exists public.outreach_request_email_sent(jsonb);
drop function if exists public.outreach_request_email_failed(uuid, text, text, text);
drop function if exists public.outreach_message_set_body(jsonb);
drop function if exists public.outreach_request_handle_reply(uuid, public.outreach_messages);
drop function if exists public.outreach_request_to_attention(uuid, text);
drop function if exists public.outreach_request_apply(uuid, public.outreach_messages);
drop function if exists public.outreach_request_open(text, uuid, uuid, uuid, text, text, text, uuid);
drop function if exists public.outreach_address_clean(jsonb, boolean);
drop function if exists public.outreach_specs_richness(jsonb);
drop function if exists public.outreach_request_label(public.outreach_requests);
drop function if exists public.outreach_request_log(uuid, text, uuid, text, uuid);
drop function if exists public.outreach_request_notify(uuid, text, text, text);
drop function if exists public.outreach_billing_editors();
drop function if exists public.outreach_messages_request_trg();
drop function if exists public.outreach_requests_status_trg();

-- outreach_record_inbound, as 0084 had it (it no longer keeps intent, wants or analysis).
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
    from_email, to_email, subject, snippet, gmail_message_id, gmail_thread_id, occurred_at
  ) values (
    mailbox, prospect.id, enrollment.id, enrollment.sequence_id, enrollment.last_step_position, 'inbound', kind,
    lower(p->>'from_email'), lower(p->>'to_email'), p->>'subject', p->>'snippet',
    p->>'gmail_message_id', p->>'gmail_thread_id', coalesce((p->>'occurred_at')::timestamptz, now())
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

  if coalesce((p->>'unsubscribe')::boolean, false) then
    insert into public.outreach_suppressions (value, reason, note)
    values (prospect.email, 'unsubscribed', 'Asked by email: ' || left(coalesce(p->>'snippet', ''), 200))
    on conflict (value) do nothing;
    update public.outreach_prospects set status = 'unsubscribed' where id = prospect.id and status <> 'customer';
    return 'unsubscribe';
  end if;

  return 'reply';
end;
$$;

revoke all on function public.outreach_record_inbound(jsonb) from public, anon, authenticated;
grant execute on function public.outreach_record_inbound(jsonb) to service_role;

alter table public.outreach_messages drop column if exists intent;
alter table public.outreach_messages drop column if exists wants;
alter table public.outreach_messages drop column if exists analysis;
alter table public.outreach_messages drop column if exists analysed_at;
alter table public.outreach_messages drop column if exists analysis_source;

-- The kind check back to the kinds 0084 allowed. Emails of kind quote or sample can no longer be allowed, so they go.
delete from public.outreach_messages where kind in ('quote', 'sample');
do $$
declare
  con_row record;
  allowed text[];
  wanted text[];
begin
  for con_row in
    select con.conname, pg_get_constraintdef(con.oid) as def
      from pg_constraint con
     where con.conrelid = 'public.outreach_messages'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ '\mkind\M'
       and pg_get_constraintdef(con.oid) ~ '''reply'''
  loop
    select array_agg(t.m[1] order by t.m[1]) into allowed
      from regexp_matches(con_row.def, '''([^'']+)''', 'g') as t(m);
    select array_agg(v order by v) into wanted from unnest(allowed) as v where v not in ('quote', 'sample');
    if wanted is distinct from allowed then
      execute format('alter table public.outreach_messages drop constraint %I', con_row.conname);
      execute format('alter table public.outreach_messages add constraint %I check (kind in (%s))', con_row.conname,
        (select string_agg(quote_literal(v), ', ' order by v) from unnest(wanted) as v));
    end if;
  end loop;
end $$;
