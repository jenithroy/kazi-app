-- ============================================================================
-- 0088_outreach_requests.sql
--
-- Quote and sample requests raised from outreach replies.
--
-- A prospect who answers an outreach email with real interest ("send me your prices", "can I have a sample")
-- becomes a REQUEST for the team. The Worker reads each reply with fixed rules (worker/lib/outreach/classify.js,
-- analyse.js) and records what it understood on the reply (intent, wants, analysis). An AI pass built later may
-- read the same reply and replace that analysis. A trigger turns an interested reply into a request, fills it
-- from the analysis, and tells everyone who may edit Billing (the mobile_notifications feed 0078 uses, with a
-- link '/requests/<id>' that opens the request's popup on the phone and on the web).
--
--   quote   new -> preparing -> sent          the team makes the quotation in Billing, then sends it by email
--   sample  new -> accepted -> awaiting_address -> address_received -> posted   (a PHYSICAL sample, posted)
--           new -> declined · any open status -> dismissed · awaiting_address -> needs_attention
--
-- Four emails go out by themselves, from the Worker's every-minute pass, in the same thread and from the same
-- mailbox, and only from fixed templates (worker/lib/outreach/requestEmails.js): asking for the delivery address
-- after the team accepts, asking again (at most twice, an hour apart), telling them no when the team ticked "Tell
-- them", and telling them it is on its way when the team posts it and ticks "Email them". The team's click is the
-- authorisation. Nothing an AI writes is ever sent.
--
-- ADDITIVE. Creates the tables outreach_requests and outreach_request_events, five nullable columns on
-- outreach_messages (intent, wants, analysis, analysed_at, analysis_source), functions and triggers. It also
--   * REPLACES outreach_record_inbound(jsonb) (0084): its body is 0084's plus those columns in the insert and
--     nothing else. If 0086 or 0087 also replace it, merge the two by hand: the last one applied wins;
--   * widens the outreach_messages.kind check to also allow 'quote' and 'sample' (it keeps every kind the
--     constraint already allows, so it composes with a migration that adds another kind).
-- Safe to run twice. Undo: supabase/undo/0088_outreach_requests.undo.sql.
--
-- Who may do what:
--   see requests        app_can_view('billing')           (the table and the timeline: select only, no write grant)
--   change a request    app_can_edit('billing'), only through the outreach_request_* functions below
--   raise one by hand   app_can_edit('billing') AND outreach_can_edit()
--   send the quote      the Worker, which checks Billing edit and Outreach edit with the caller's own session
--   automatic emails    the Worker, as the service role, from the fixed templates, after a person's click
-- Nothing here is readable or callable by anon.
-- ============================================================================

-- ─── 1. what the reader of replies understood ──────────────────────────────

alter table public.outreach_messages
  add column if not exists intent text
    check (intent is null or intent in ('interested', 'not_interested', 'question', 'unclear'));
alter table public.outreach_messages
  add column if not exists wants text[]
    check (wants is null or wants <@ array['quote', 'sample']::text[]);
-- { summary, intent, wants, specs, is_address, address, needs_human }: OUTREACH.md has the shape. Text from a
-- stranger's email, or from a model: shown as text, never as HTML.
alter table public.outreach_messages
  add column if not exists analysis jsonb
    check (analysis is null or (jsonb_typeof(analysis) = 'object' and octet_length(analysis::text) <= 20000));
alter table public.outreach_messages add column if not exists analysed_at timestamptz;
alter table public.outreach_messages
  add column if not exists analysis_source text
    check (analysis_source is null or analysis_source in ('rules', 'ai'));

-- ─── 2. a message may now also be a 'quote' or a 'sample' we sent ──────────

-- Finds the check constraint over `kind` by what it says (its name is not relied on), keeps every kind it
-- already allows and adds the two new ones. A second run finds nothing to add.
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
    select array_agg(distinct v order by v) into wanted
      from unnest(allowed || array['quote', 'sample']) as v;
    if wanted is distinct from allowed then
      execute format('alter table public.outreach_messages drop constraint %I', con_row.conname);
      execute format('alter table public.outreach_messages add constraint %I check (kind in (%s))', con_row.conname,
        (select string_agg(quote_literal(v), ', ' order by v) from unnest(wanted) as v));
    end if;
  end loop;
end $$;

-- ─── 3. the requests ───────────────────────────────────────────────────────

create table if not exists public.outreach_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('quote', 'sample')),
  -- quote:  new, preparing, sent, dismissed
  -- sample: new, accepted, awaiting_address, address_received, posted, declined, dismissed, needs_attention
  status text not null default 'new',
  source text not null default 'reply_detected' check (source in ('reply_detected', 'manual')),

  -- Copied from the prospect, so the request survives the prospect being deleted. contact_email is the only
  -- address an email for this request is ever sent to.
  company text,
  contact_name text,
  contact_email text not null check (contact_email = lower(contact_email) and char_length(contact_email) <= 254),
  contact_phone text,
  website text,
  contact_city text,
  contact_country text,

  -- What they asked for, from the analysis of their reply (rules, or the AI pass when it has run).
  summary text check (summary is null or char_length(summary) <= 500),
  specs jsonb check (specs is null or (jsonb_typeof(specs) = 'object' and octet_length(specs::text) <= 12000)),
  analysis_source text check (analysis_source is null or analysis_source in ('rules', 'ai')),
  reply_excerpt text check (reply_excerpt is null or char_length(reply_excerpt) <= 1000),
  reply_received_at timestamptz,
  -- Why it exists, in one plain sentence: Replied: "Yes please send prices" (detected: Asked for prices)
  reason text not null default '' check (char_length(reason) <= 600),

  prospect_id uuid references public.outreach_prospects(id) on delete set null,
  enrollment_id uuid references public.outreach_enrollments(id) on delete set null,
  -- The reply that raised it (the latest one, when more came in), and the mailbox that received it.
  message_id uuid references public.outreach_messages(id) on delete set null,
  mailbox_id uuid references public.outreach_mailboxes(id) on delete set null,
  -- What emails are replies to.
  thread_subject text check (thread_subject is null or char_length(thread_subject) <= 300),
  gmail_thread_id text,

  -- Quotes: the Billing quotation, and its number as it was when it was linked (a number can be renumbered by
  -- date, so the Worker reads the current one again when it sends).
  quotation_id uuid references public.quotations(id) on delete set null,
  quotation_number text,
  sending_at timestamptz,
  send_error text check (send_error is null or char_length(send_error) <= 400),
  sent_at timestamptz,
  sent_by uuid references public.people(id) on delete set null,
  sent_by_name text,
  sent_message_id uuid references public.outreach_messages(id) on delete set null,

  -- Samples: where to post it, once they have said (or the team has typed it in).
  delivery jsonb check (delivery is null or (jsonb_typeof(delivery) = 'object' and octet_length(delivery::text) <= 4000)),
  delivery_received_at timestamptz,
  delivery_source text check (delivery_source is null or delivery_source in ('rules', 'ai', 'team')),
  delivery_message_id uuid references public.outreach_messages(id) on delete set null,
  tracking_note text check (tracking_note is null or char_length(tracking_note) <= 500),
  posted_at timestamptz,
  posted_by uuid references public.people(id) on delete set null,
  posted_by_name text,
  decided_by uuid references public.people(id) on delete set null,
  decided_by_name text,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  -- The emails asking for the address: the first, and at most two more (an hour apart).
  address_requests_sent smallint not null default 0 check (address_requests_sent between 0 and 10),
  last_address_request_at timestamptz,
  -- The email the Worker should send next, from a fixed template: address_request (after Accept), address_reask,
  -- decline_notice, dispatch_notice. email_claimed_at is the guard: one update sets it before anything is sent, so
  -- a retry or an overlapping run never sends twice.
  pending_email text check (pending_email is null or pending_email in ('address_request', 'address_reask', 'decline_notice', 'dispatch_notice')),
  email_due_at timestamptz,
  email_claimed_at timestamptz,
  email_attempts smallint not null default 0,
  email_error text check (email_error is null or char_length(email_error) <= 400),
  -- A reply came in that the rules could not read: waiting briefly for the AI pass before asking a person.
  reply_pending_at timestamptz,
  reply_handled_id uuid,
  attention_reason text check (attention_reason is null or char_length(attention_reason) <= 400),

  notes text check (notes is null or char_length(notes) <= 4000),
  assigned_to uuid references public.people(id) on delete set null,
  assigned_name text,
  created_by uuid references public.people(id) on delete set null,
  last_notified_at timestamptz,
  details_notified_at timestamptz,
  dismissed_at timestamptz,
  dismissed_by uuid references public.people(id) on delete set null,
  dismissed_by_name text,
  dismiss_reason text check (dismiss_reason is null or char_length(dismiss_reason) <= 500),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint outreach_requests_status_by_kind check (
    (kind = 'quote' and status in ('new', 'preparing', 'sent', 'dismissed'))
    or (kind = 'sample' and status in ('new', 'accepted', 'awaiting_address', 'address_received', 'posted', 'declined', 'dismissed', 'needs_attention'))),
  constraint outreach_requests_quote_only check (
    kind = 'quote' or (quotation_id is null and quotation_number is null and sending_at is null and sent_at is null)),
  constraint outreach_requests_sample_only check (
    kind = 'sample' or (delivery is null and pending_email is null and tracking_note is null and posted_at is null
                        and decided_at is null and address_requests_sent = 0)),
  constraint outreach_requests_closed_when check (
    (status <> 'sent' or sent_at is not null) and (status <> 'posted' or posted_at is not null)
    and (status <> 'declined' or decided_at is not null) and (status <> 'dismissed' or dismissed_at is not null))
);

create index if not exists outreach_requests_status on public.outreach_requests (status, created_at desc);
create index if not exists outreach_requests_prospect on public.outreach_requests (prospect_id);
create index if not exists outreach_requests_quotation on public.outreach_requests (quotation_id) where quotation_id is not null;
create index if not exists outreach_requests_assignee on public.outreach_requests (assigned_to) where assigned_to is not null;
create index if not exists outreach_requests_email on public.outreach_requests (email_due_at) where pending_email is not null;
-- One open request per person, enrolment and kind. (An enrolment-less request counts as one "no enrolment".)
create unique index if not exists outreach_requests_one_open
  on public.outreach_requests (prospect_id, coalesce(enrollment_id, '00000000-0000-0000-0000-000000000000'::uuid), kind)
  where status in ('new', 'preparing', 'accepted', 'awaiting_address', 'address_received', 'needs_attention') and prospect_id is not null;

drop trigger if exists outreach_requests_touch on public.outreach_requests;
create trigger outreach_requests_touch before update on public.outreach_requests
  for each row execute function public.outreach_touch_updated_at();

-- What happened to a request, in order: the popup's timeline.
create table if not exists public.outreach_request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.outreach_requests(id) on delete cascade,
  event text not null check (char_length(event) <= 40),
  actor_id uuid references public.people(id) on delete set null,
  actor_name text,
  detail text check (detail is null or char_length(detail) <= 600),
  message_id uuid references public.outreach_messages(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists outreach_request_events_request on public.outreach_request_events (request_id, created_at);

-- ─── 4. small helpers (nobody's to call) ───────────────────────────────────

-- Every active person who may EDIT Billing: a personal override first, then the position's rule (the same two
-- steps app_can_edit() takes for the person holding the token, here asked of everyone).
create or replace function public.outreach_billing_editors()
returns table (person_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email::text
    from public.people p
   where p.status = 'Active'
     and coalesce(p.email::text, '') <> ''
     and coalesce(
           (select o.can_edit from public.person_permission_overrides o
             where o.person_id = p.id and o.section_id = 'billing' and o.can_edit is not null),
           (select pp.can_edit from public.position_permissions pp
             where pp.position_id = p.position_id and pp.section_id = 'billing'),
           false);
$$;

-- One notification row for each of them, in the feed the phone app lists and pushes. The link opens the request's
-- popup (phone: the bottom sheet; web: /billing?request=<id>). Never raises: a notification must not stop a
-- request from existing or moving on.
create or replace function public.outreach_request_notify(p_request uuid, p_event_type text, p_title text, p_body text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  sent integer := 0;
begin
  insert into public.mobile_notifications (recipient_id, recipient_email, type, event_type, section, title, body, deep_link, actor_name)
  select e.person_id, e.email, 'info', p_event_type, 'billing', left(p_title, 200), left(coalesce(p_body, ''), 300),
         '/requests/' || p_request::text, 'Outreach'
    from public.outreach_billing_editors() e;
  get diagnostics sent = row_count;
  return sent;
exception when others then
  raise warning 'outreach_request_notify failed (%): %', p_event_type, sqlerrm;
  return 0;
end $$;

-- A line in a request's timeline. Never raises.
create or replace function public.outreach_request_log(p_request uuid, p_event text, p_actor uuid, p_detail text, p_message uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.outreach_request_events (request_id, event, actor_id, actor_name, detail, message_id)
  values (p_request, p_event, p_actor, (select full_name from public.people where id = p_actor), left(p_detail, 600), p_message);
exception when others then
  raise warning 'outreach_request_log failed (%): %', p_event, sqlerrm;
end $$;

-- How a request is named in a title: the company, else the person, else the address.
create or replace function public.outreach_request_label(r public.outreach_requests)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(r.company), ''), nullif(btrim(r.contact_name), ''), r.contact_email);
$$;

-- How much a specs object says: its lines plus its other filled-in fields. Used to tell whether a later analysis
-- brought something new.
create or replace function public.outreach_specs_richness(p jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p is null or jsonb_typeof(p) <> 'object' then 0 else
    coalesce(case when jsonb_typeof(p->'items') = 'array' then jsonb_array_length(p->'items') end, 0)
    + (select count(*)::integer from jsonb_each(p) as e
        where e.key <> 'items' and e.value::text not in ('""', '{}', '[]', 'null', 'false'))
  end;
$$;

-- A delivery address as it may be stored: only the known fields, as trimmed text, within their limits. Strict (what
-- a person typed in): an unknown field, a value that is not text or one that is too long is refused with a
-- sentence. Lenient (what the reader of replies found): it is tidied instead. Returns null when nothing postable is
-- left (there must be a first line, or the address as it was written in `raw`).
create or replace function public.outreach_address_clean(p_address jsonb, p_strict boolean)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  allowed text[] := array['name', 'line1', 'line2', 'city', 'region', 'postal_code', 'country', 'phone', 'raw'];
  limits jsonb := '{"name":120,"line1":200,"line2":200,"city":100,"region":100,"postal_code":20,"country":100,"phone":40,"raw":600}';
  k text;
  v jsonb;
  s text;
  cap integer;
  tidy jsonb := '{}'::jsonb;
begin
  if p_address is null or jsonb_typeof(p_address) <> 'object' then
    if p_strict then
      raise exception 'The address has to be a set of fields (name, line1, line2, city, region, postal_code, country, phone)' using errcode = '22023';
    end if;
    return null;
  end if;
  for k, v in select e.key, e.value from jsonb_each(p_address) as e loop
    if not (k = any (allowed)) then
      if p_strict then
        raise exception 'The address has no field called "%"', left(k, 40) using errcode = '22023';
      end if;
      continue;
    end if;
    if jsonb_typeof(v) = 'null' then
      continue;
    end if;
    if jsonb_typeof(v) <> 'string' then
      if p_strict then
        raise exception 'The address field "%" has to be text', k using errcode = '22023';
      end if;
      continue;
    end if;
    s := btrim(regexp_replace(regexp_replace(v #>> '{}', '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]', '', 'g'), '\r', '', 'g'));
    if s = '' then
      continue;
    end if;
    cap := (limits->>k)::integer;
    if char_length(s) > cap then
      if p_strict then
        raise exception 'The address field "%" is too long (at most % characters)', k, cap using errcode = '22023';
      end if;
      s := left(s, cap);
    end if;
    tidy := tidy || jsonb_build_object(k, s);
  end loop;
  if tidy ? 'line1' or tidy ? 'raw' then
    return tidy;
  end if;
  if p_strict then
    raise exception 'The address needs at least its first line' using errcode = '22023';
  end if;
  return null;
end $$;

-- ─── 5. raising a request ──────────────────────────────────────────────────

-- The open request for this person, enrolment and kind, made if there is none. Returns { id, created }.
create or replace function public.outreach_request_open(
  p_kind text, p_prospect_id uuid, p_enrollment_id uuid, p_message_id uuid,
  p_source text, p_reason text, p_note text, p_person uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  prospect public.outreach_prospects;
  msg public.outreach_messages;
  enrol public.outreach_enrollments;
  existing public.outreach_requests;
  enrol_id uuid;
  subject_text text;
  new_id uuid;
begin
  select * into prospect from public.outreach_prospects where id = p_prospect_id;
  if prospect.id is null then
    raise exception 'That prospect no longer exists' using errcode = 'P0002';
  end if;
  select * into msg from public.outreach_messages where id = p_message_id and prospect_id = p_prospect_id;
  enrol_id := coalesce(p_enrollment_id, msg.enrollment_id);
  select * into enrol from public.outreach_enrollments where id = enrol_id and prospect_id = p_prospect_id;
  if enrol.id is null then
    enrol_id := null;
  end if;

  select * into existing from public.outreach_requests r
   where r.kind = p_kind and r.prospect_id = p_prospect_id
     and r.enrollment_id is not distinct from enrol_id
     and r.status in ('new', 'preparing', 'accepted', 'awaiting_address', 'address_received', 'needs_attention')
   order by r.created_at desc
   limit 1
   for update;
  if existing.id is not null then
    if nullif(btrim(p_note), '') is not null then
      update public.outreach_requests
         set notes = left(coalesce(notes || E'\n', '') || btrim(p_note), 4000)
       where id = existing.id;
    end if;
    return jsonb_build_object('id', existing.id, 'created', false);
  end if;

  subject_text := coalesce(
    nullif(btrim(enrol.thread_subject), ''),
    nullif(btrim(regexp_replace(coalesce(msg.subject, ''), '^\s*((re|fw|fwd|aw|sv|antw|odp)\s*:\s*)+', '', 'i')), ''));

  begin
    insert into public.outreach_requests (
      kind, source, reason, prospect_id, enrollment_id, message_id, mailbox_id,
      company, contact_name, contact_email, contact_phone, website, contact_city, contact_country,
      reply_received_at, thread_subject, gmail_thread_id, notes, created_by
    ) values (
      p_kind, p_source, left(coalesce(p_reason, ''), 600), p_prospect_id, enrol_id, msg.id,
      coalesce(msg.mailbox_id, enrol.mailbox_id),
      nullif(btrim(prospect.company), ''),
      nullif(btrim(concat_ws(' ', prospect.first_name, prospect.last_name)), ''),
      prospect.email, nullif(btrim(prospect.phone), ''), nullif(btrim(prospect.website), ''),
      nullif(btrim(prospect.city), ''), nullif(btrim(prospect.country), ''),
      msg.occurred_at, left(subject_text, 300),
      coalesce(msg.gmail_thread_id, enrol.gmail_thread_id),
      nullif(left(btrim(p_note), 4000), ''), p_person
    ) returning id into new_id;
  exception when unique_violation then
    -- someone raised the same request a moment ago: use theirs
    select r.id into new_id from public.outreach_requests r
     where r.kind = p_kind and r.prospect_id = p_prospect_id
       and r.enrollment_id is not distinct from enrol_id
       and r.status in ('new', 'preparing', 'accepted', 'awaiting_address', 'address_received', 'needs_attention')
     order by r.created_at desc limit 1;
    return jsonb_build_object('id', new_id, 'created', false);
  end;
  perform public.outreach_request_log(new_id, 'created', p_person,
    case when p_source = 'manual' then 'Raised by hand' else 'Raised from their reply' end, msg.id);
  return jsonb_build_object('id', new_id, 'created', true);
end $$;

-- Fills a request from what was understood of a reply: the excerpt, the summary, the specs, and (a sample request
-- still new) an address that came with it. Safe to run again for the same message. Tells the team ONCE that details
-- arrived after the first alert, and only while the request is still new. Returns { details_added }.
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
  new_specs jsonb := case when jsonb_typeof(an->'specs') = 'object' then an->'specs' end;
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

-- A sample request goes to "needs a look", with the reason in plain words, and the team is told once.
create or replace function public.outreach_request_to_attention(p_request uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
begin
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null or r.kind <> 'sample' or r.status not in ('accepted', 'awaiting_address') then
    return false;
  end if;
  update public.outreach_requests
     set status = 'needs_attention', attention_reason = left(p_reason, 400),
         pending_email = case when email_claimed_at is null then null else pending_email end,
         email_due_at = case when email_claimed_at is null then null else email_due_at end,
         reply_pending_at = null
   where id = r.id;
  perform public.outreach_request_log(r.id, 'needs_attention', null, p_reason);
  perform public.outreach_request_notify(
    r.id, 'request.sample.attention', 'Needs a look: ' || public.outreach_request_label(r) || ' (sample)', p_reason);
  return true;
end $$;

-- A reply from someone who asked for a sample that was accepted: is it the address? Safe to run again for the same
-- message (the reader of replies may revise its answer).
--   an address            -> address_received, queued emails cancelled, the team told
--   a question or a no    -> needs_attention, the team told
--   cannot tell (rules)   -> wait up to 15 minutes for the AI pass; then needs_attention (outreach_requests_tick)
--   cannot tell (AI)      -> needs_attention
--   anything else         -> ask once more in an hour, at most twice; then needs_attention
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
      if addr is not null then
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
  if r.status = 'accepted' then
    -- the first email has not gone yet; anything but an address can wait for it
    return;
  end if;

  -- awaiting_address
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

-- A reply the reader marked as interested raises the request(s); a reply to a sample request that was accepted is
-- read as the answer to it. Runs when a reply is saved AND when its analysis, intent, wants or text change, so the
-- AI pass can improve a request: everything here is safe to run again and never makes a second request.
-- It never fails the save of the reply it fires on (the 0078 pattern): a problem here is a warning in the log.
create or replace function public.outreach_messages_request_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prospect public.outreach_prospects;
  wants_quote boolean := coalesce('quote' = any (new.wants), false);
  wants_sample boolean := coalesce('sample' = any (new.wants), false);
  q public.outreach_requests;
  consumed boolean := false;
  kinds text[] := '{}';
  k text;
  outcome jsonb;
  req public.outreach_requests;
  detected text;
begin
  select * into prospect from public.outreach_prospects where id = new.prospect_id;
  if prospect.id is null or public.outreach_is_suppressed(prospect.email) then
    return new;
  end if;

  -- 1. an answer to a sample request that is waiting for an address
  for q in
    select * from public.outreach_requests x
     where x.prospect_id = new.prospect_id and x.kind = 'sample'
       and x.status in ('accepted', 'awaiting_address', 'needs_attention', 'address_received')
       and x.decided_at is not null and new.occurred_at >= x.decided_at
       and x.message_id is distinct from new.id
       and (x.status <> 'address_received' or x.delivery_message_id = new.id)
     order by x.created_at
  loop
    perform public.outreach_request_handle_reply(q.id, new);
    consumed := true;
  end loop;

  -- 2. interest
  if new.intent = 'interested' then
    if consumed then
      if wants_quote then
        kinds := array['quote'];
      end if;
    else
      -- interested with no specific ask is a quote request; a sample is asked for by name
      if wants_quote or not wants_sample then
        kinds := kinds || 'quote'::text;
      end if;
      if wants_sample then
        kinds := kinds || 'sample'::text;
      end if;
    end if;

    detected := nullif(btrim(new.analysis->>'summary'), '');
    foreach k in array kinds loop
      outcome := public.outreach_request_open(
        k, prospect.id, new.enrollment_id, new.id, 'reply_detected',
        'Replied: "' || left(regexp_replace(coalesce(nullif(btrim(new.body), ''), new.snippet, ''), '\s+', ' ', 'g'), 140) || '"'
          || coalesce(' (' || left(detected, 120) || ')', ''),
        null, null);
      perform public.outreach_request_apply((outcome->>'id')::uuid, new);
      if (outcome->>'created')::boolean then
        select * into req from public.outreach_requests where id = (outcome->>'id')::uuid;
        perform public.outreach_request_notify(
          req.id, 'request.' || k || '.new',
          case k when 'sample' then 'Sample request: ' else 'Quote request: ' end || public.outreach_request_label(req),
          coalesce(req.summary, nullif(left(btrim(coalesce(new.body, new.snippet)), 120), ''), 'Replied to your email'));
        update public.outreach_requests set last_notified_at = now() where id = req.id;
      end if;
    end loop;

    -- read again, and now it asks for a sample only: take back the quote request that was only assumed, if nobody has touched it
    if coalesce(new.analysis_source, 'rules') = 'ai' and not wants_quote and wants_sample then
      update public.outreach_requests
         set status = 'dismissed', dismissed_at = now(), dismiss_reason = 'Read again: they only ask for a sample'
       where kind = 'quote' and prospect_id = new.prospect_id and message_id = new.id
         and status = 'new' and assigned_to is null and last_notified_at is not null;
    end if;
  end if;
  return new;
exception when others then
  -- A request must never stop an incoming reply from being saved.
  raise warning 'outreach_messages_request_trg failed for message %: %', new.id, sqlerrm;
  return new;
end $$;

drop trigger if exists outreach_messages_request on public.outreach_messages;
drop trigger if exists outreach_messages_request_ins on public.outreach_messages;
drop trigger if exists outreach_messages_request_upd on public.outreach_messages;
create trigger outreach_messages_request_ins
  after insert on public.outreach_messages
  for each row
  when (new.direction = 'inbound' and new.kind = 'reply' and new.prospect_id is not null)
  execute function public.outreach_messages_request_trg();
create trigger outreach_messages_request_upd
  after update of intent, wants, analysis, body on public.outreach_messages
  for each row
  when (new.direction = 'inbound' and new.kind = 'reply' and new.prospect_id is not null
        and (old.intent is distinct from new.intent or old.wants is distinct from new.wants
             or old.analysis is distinct from new.analysis or old.body is distinct from new.body))
  execute function public.outreach_messages_request_trg();

-- When a request is sent or posted the team is told who did it.
create or replace function public.outreach_requests_status_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'sent' then
    perform public.outreach_request_notify(
      new.id, 'request.quote.sent',
      'Quote sent to ' || public.outreach_request_label(new) || ' by ' || coalesce(nullif(btrim(new.sent_by_name), ''), 'a colleague'),
      coalesce('Quotation ' || nullif(btrim(new.quotation_number), ''), 'Quotation') || ' went by email');
  elsif new.status = 'posted' then
    perform public.outreach_request_notify(
      new.id, 'request.sample.posted',
      'Sample posted to ' || public.outreach_request_label(new) || ' by ' || coalesce(nullif(btrim(new.posted_by_name), ''), 'a colleague'),
      coalesce(nullif(btrim(new.tracking_note), ''), 'No tracking note'));
  end if;
  return new;
exception when others then
  raise warning 'outreach_requests_status_trg failed for request %: %', new.id, sqlerrm;
  return new;
end $$;

drop trigger if exists outreach_requests_status on public.outreach_requests;
create trigger outreach_requests_status
  after update of status on public.outreach_requests
  for each row
  when (old.status is distinct from new.status and new.status in ('sent', 'posted'))
  execute function public.outreach_requests_status_trg();

-- ─── 6. the Worker's reader of replies, now keeping what it understood ─────

-- outreach_record_inbound exactly as 0084 has it, plus intent, wants and analysis in the insert (each tidied so a
-- value this function does not know can never stop a reply being saved).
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

-- The text of a reply, read from Gmail after the reply was saved (the saved snippet is only its first ~200
-- characters), and what the rules make of the whole of it. The analysis, intent and wants are only replaced
-- while the AI pass has not written its own. Never raises for a message that is not there.
create or replace function public.outreach_message_set_body(p jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  new_intent text := case when p->>'intent' in ('interested', 'not_interested', 'question', 'unclear') then p->>'intent' end;
  new_wants text[] := case when jsonb_typeof(p->'wants') = 'array'
    then array(select v.value from jsonb_array_elements_text(p->'wants') as v(value) where v.value in ('quote', 'sample')) end;
  analysis_ok boolean := jsonb_typeof(p->'analysis') = 'object' and octet_length((p->'analysis')::text) <= 20000;
begin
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

-- ─── 7. what the team can do (SECURITY DEFINER, each checks Billing edit, each returns the request) ───

-- Takes a request: a quote becomes "preparing" and is yours; a sample is just yours. Safe to repeat.
create or replace function public.outreach_request_assign(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
  was_mine boolean;
  was_new boolean;
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.status in ('sent', 'posted', 'declined', 'dismissed') then
    raise exception 'This request is already % and can''t be taken', r.status using errcode = '22023';
  end if;
  was_mine := r.assigned_to is not distinct from me;
  was_new := r.kind = 'quote' and r.status = 'new';
  update public.outreach_requests
     set assigned_to = me, assigned_name = me_name, status = case when was_new then 'preparing' else status end
   where id = r.id returning * into r;
  if was_new then
    perform public.outreach_request_log(r.id, 'preparing', me, 'Started on the quotation');
  elsif not was_mine then
    perform public.outreach_request_log(r.id, 'assigned', me, 'Took it');
  end if;
  return to_jsonb(r);
end $$;

-- Accepts or declines a sample request (a PHYSICAL sample, posted). Accepting queues the fixed email that asks where
-- to post it (the team has seen its text; the Worker sends it within a minute). If their first reply already gave
-- an address no email is needed. Declining may also tell them, with the fixed polite email. Safe to repeat the same
-- answer; the opposite answer once given is refused.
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
      update public.outreach_requests
         set status = 'accepted', decided_by = me, decided_by_name = me_name, decided_at = now(), decision_note = note,
             assigned_to = coalesce(assigned_to, me), assigned_name = coalesce(assigned_name, me_name),
             pending_email = 'address_request', email_due_at = now(), email_attempts = 0, email_error = null
       where id = r.id returning * into r;
      perform public.outreach_request_log(r.id, 'accepted', me, 'Accepted. An email asking where to post it goes out within a minute');
    end if;
  else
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

-- The delivery address, typed or pasted by a person (or filled in from a reply the reader could not read). Moves a
-- sample request to "address received" from new, accepted, awaiting_address or needs_attention; on one that
-- already has an address it corrects it. Strict about its fields (name, line1, line2, city, region, postal_code,
-- country, phone, raw) and their lengths. Safe to repeat.
create or replace function public.outreach_request_set_address(p_request uuid, p_address jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
  addr jsonb;
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  addr := public.outreach_address_clean(p_address, true);
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.kind <> 'sample' then
    raise exception 'Only a sample request has a delivery address' using errcode = '22023';
  end if;
  if r.status not in ('new', 'accepted', 'awaiting_address', 'needs_attention', 'address_received') then
    raise exception 'This request is %, so its address can no longer be changed', r.status using errcode = '22023';
  end if;
  if r.status = 'address_received' and r.delivery = addr then
    return to_jsonb(r);
  end if;
  update public.outreach_requests
     set status = 'address_received', delivery = addr, delivery_received_at = now(), delivery_source = 'team',
         decided_by = coalesce(decided_by, me), decided_by_name = coalesce(decided_by_name, me_name), decided_at = coalesce(decided_at, now()),
         assigned_to = coalesce(assigned_to, me), assigned_name = coalesce(assigned_name, me_name),
         attention_reason = null, reply_pending_at = null,
         pending_email = case when email_claimed_at is null then null else pending_email end,
         email_due_at = case when email_claimed_at is null then null else email_due_at end
   where id = r.id returning * into r;
  perform public.outreach_request_log(r.id, 'address_entered', me, 'Typed in by the team');
  return to_jsonb(r);
end $$;

-- The sample has been posted. Optionally with a tracking note, and (by default) a fixed email telling them it is on
-- its way. Only once the address is known. Safe to repeat: an email is never queued twice.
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
  update public.outreach_requests
     set status = 'posted', posted_at = now(), posted_by = me, posted_by_name = me_name, tracking_note = tracking,
         pending_email = case when coalesce(p_tell_them, true) then 'dispatch_notice' end,
         email_due_at = case when coalesce(p_tell_them, true) then now() end, email_attempts = 0, email_error = null
   where id = r.id returning * into r;
  perform public.outreach_request_log(r.id, 'posted', me,
    coalesce(tracking, 'No tracking note') || case when coalesce(p_tell_them, true) then '. They are being told it is on its way' else '. They were not told' end);
  return to_jsonb(r);
end $$;

-- Not a real request (or no longer wanted). Any open request; the end of it. Safe to repeat.
create or replace function public.outreach_request_dismiss(p_request uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
  why text := nullif(btrim(p_reason), '');
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  if char_length(coalesce(why, '')) > 500 then
    raise exception 'The reason is too long (500 characters at most)' using errcode = '22023';
  end if;
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.status = 'dismissed' then
    return to_jsonb(r);
  end if;
  if r.status in ('sent', 'posted', 'declined') then
    raise exception 'This request is already % and can''t be dismissed', r.status using errcode = '22023';
  end if;
  if r.sending_at is not null and r.sending_at > now() - interval '2 minutes' then
    raise exception 'The quote is being emailed right now. Give it a couple of minutes' using errcode = '22023';
  end if;
  update public.outreach_requests
     set status = 'dismissed', dismissed_at = now(), dismissed_by = me, dismissed_by_name = me_name, dismiss_reason = why,
         pending_email = case when email_claimed_at is null then null else pending_email end,
         email_due_at = case when email_claimed_at is null then null else email_due_at end,
         reply_pending_at = null, sending_at = null
   where id = r.id returning * into r;
  perform public.outreach_request_log(r.id, 'dismissed', me, why);
  return to_jsonb(r);
end $$;

-- Links a quote request to the Billing quotation made for it (p_quotation null takes the link off). Moves a new
-- request to preparing and gives it to you when nobody has it.
create or replace function public.outreach_request_link_quotation(p_request uuid, p_quotation uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
  q_number text;
  q_status text;
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can link a quotation' using errcode = '42501';
  end if;
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.kind <> 'quote' then
    raise exception 'Only a quote request has a quotation' using errcode = '22023';
  end if;
  if r.status not in ('new', 'preparing') then
    raise exception 'This request is %, so its quotation can no longer be changed', r.status using errcode = '22023';
  end if;
  if r.sending_at is not null then
    raise exception 'The quote is being emailed, so its quotation can''t be changed' using errcode = '22023';
  end if;

  if p_quotation is null then
    update public.outreach_requests set quotation_id = null, quotation_number = null where id = r.id returning * into r;
    perform public.outreach_request_log(r.id, 'quotation_unlinked', me, null);
    return to_jsonb(r);
  end if;
  select q.quotation_no, q.status into q_number, q_status from public.quotations q where q.id = p_quotation;
  if not found then
    raise exception 'That quotation no longer exists' using errcode = 'P0002';
  end if;
  if q_status in ('Cancelled', 'Rejected') then
    raise exception 'That quotation is %', lower(q_status) using errcode = '22023';
  end if;
  if r.quotation_id is distinct from p_quotation then
    perform public.outreach_request_log(r.id, 'quotation_linked', me, q_number);
  end if;
  update public.outreach_requests
     set quotation_id = p_quotation, quotation_number = q_number,
         status = 'preparing', assigned_to = coalesce(assigned_to, me),
         assigned_name = case when assigned_to is null then me_name else assigned_name end
   where id = r.id returning * into r;
  return to_jsonb(r);
end $$;

-- Raises a request by hand, from a reply: "Request a quote" / "Request a sample" on the Mail screen. Needs Outreach
-- edit as well as Billing edit. Returns the request, plus created = false when one was already open.
create or replace function public.outreach_request_create_manual(
  p_prospect uuid, p_enrollment uuid, p_message uuid, p_kind text, p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  prospect public.outreach_prospects;
  msg public.outreach_messages;
  outcome jsonb;
  req public.outreach_requests;
begin
  if not (public.outreach_can_edit() and public.app_can_edit('billing')) then
    raise exception 'Only people with Billing edit and Outreach edit access can raise a request' using errcode = '42501';
  end if;
  if p_kind not in ('quote', 'sample') then
    raise exception 'A request is for a quote or for a sample' using errcode = '22023';
  end if;
  if length(coalesce(p_note, '')) > 1000 then
    raise exception 'The note is too long (1000 characters at most)' using errcode = '22023';
  end if;
  select * into prospect from public.outreach_prospects where id = p_prospect;
  if prospect.id is null then
    raise exception 'That prospect no longer exists' using errcode = 'P0002';
  end if;
  select full_name into me_name from public.people where id = me;

  outcome := public.outreach_request_open(
    p_kind, p_prospect, p_enrollment, p_message, 'manual',
    'Requested by ' || coalesce(me_name, 'a colleague') || coalesce(': ' || nullif(btrim(p_note), ''), ''),
    p_note, me);
  select * into req from public.outreach_requests where id = (outcome->>'id')::uuid;
  if (outcome->>'created')::boolean then
    select * into msg from public.outreach_messages where id = p_message and prospect_id = p_prospect;
    if msg.id is not null then
      perform public.outreach_request_apply(req.id, msg);
    end if;
    perform public.outreach_request_notify(
      req.id, 'request.' || p_kind || '.new',
      case p_kind when 'sample' then 'Sample request: ' else 'Quote request: ' end || public.outreach_request_label(req),
      coalesce(nullif(left(btrim(p_note), 117), ''), 'Raised by ' || coalesce(me_name, 'a colleague')));
    update public.outreach_requests set last_notified_at = now() where id = req.id;
    select * into req from public.outreach_requests where id = req.id;
  end if;
  return to_jsonb(req) || jsonb_build_object('created', (outcome->>'created')::boolean);
end $$;

-- The team's own notes on a request.
create or replace function public.outreach_request_set_notes(p_request uuid, p_notes text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  if length(coalesce(p_notes, '')) > 4000 then
    raise exception 'The notes are too long (4000 characters at most)' using errcode = '22023';
  end if;
  update public.outreach_requests set notes = nullif(btrim(p_notes), '') where id = p_request returning * into r;
  if not found then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  return to_jsonb(r);
end $$;

-- The mailbox a request will be answered from: its address, sender name, signature and state, so the dialogs can show an email word for
-- word before it is sent. People with Billing but not Outreach cannot read outreach_mailboxes; this gives them only that.
create or replace function public.outreach_request_mailbox(p_request uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  mb public.outreach_mailboxes;
begin
  if not public.app_can_view('billing') then
    raise exception 'Only people with Billing access can see this' using errcode = '42501';
  end if;
  select * into r from public.outreach_requests where id = p_request;
  if r.id is null or r.mailbox_id is null then
    return null;
  end if;
  select * into mb from public.outreach_mailboxes where id = r.mailbox_id;
  if mb.id is null then
    return null;
  end if;
  return jsonb_build_object('email', mb.email, 'from_name', mb.from_name, 'signature', mb.signature, 'status', mb.status);
end $$;

-- A quote email that was started and never finished (the Worker stopped mid-send): after two minutes a person can
-- release it to try again. The warning says to look in the mailbox's Sent folder first.
create or replace function public.outreach_request_unlock_send(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  r public.outreach_requests;
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.sending_at is null then
    return to_jsonb(r);
  end if;
  if r.sending_at > now() - interval '2 minutes' then
    raise exception 'An email for this request is being sent right now. Give it a couple of minutes' using errcode = '22023';
  end if;
  update public.outreach_requests
     set sending_at = null, status = case when status = 'new' then 'preparing' else status end,
         send_error = 'A send started at ' || to_char(sending_at at time zone 'UTC', 'HH24:MI "UTC"') || ' and never finished. It was released; check the mailbox''s Sent folder before sending again.'
   where id = r.id returning * into r;
  perform public.outreach_request_log(r.id, 'send_released', me, 'An unfinished send was released');
  return to_jsonb(r);
end $$;

-- The team sent the quote some other way (from Gmail itself): close the request. A quote that is not mid-send.
create or replace function public.outreach_request_mark_sent(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := public.app_person_id();
  me_name text;
  r public.outreach_requests;
begin
  if not public.app_can_edit('billing') then
    raise exception 'Only people with Billing edit access can change a request' using errcode = '42501';
  end if;
  select full_name into me_name from public.people where id = me;
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.kind <> 'quote' then
    raise exception 'Only a quote request is marked as sent' using errcode = '22023';
  end if;
  if r.status = 'sent' then
    return to_jsonb(r);
  end if;
  if r.status not in ('new', 'preparing') then
    raise exception 'This request is %', r.status using errcode = '22023';
  end if;
  if r.sending_at is not null and r.sending_at > now() - interval '2 minutes' then
    raise exception 'An email for this request is being sent right now. Give it a couple of minutes' using errcode = '22023';
  end if;
  update public.outreach_requests
     set status = 'sent', sent_at = now(), sent_by = me, sent_by_name = me_name, sending_at = null,
         assigned_to = coalesce(assigned_to, me), assigned_name = coalesce(assigned_name, me_name)
   where id = r.id returning * into r;
  perform public.outreach_request_log(r.id, 'marked_sent', me, 'Sent by hand, outside the app');
  return to_jsonb(r);
end $$;

-- ─── 8. what the Worker needs to send a quote (service role only) ──────────

-- Everything the Worker needs to build the quote email, or why it can't be sent. { ok: true, ... } or { ok: false,
-- status, message } with a plain sentence. Read only: the Worker builds the message from this and only then takes
-- the request with outreach_request_begin_send.
create or replace function public.outreach_request_send_context(p_request uuid, p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  mb public.outreach_mailboxes;
  enrol public.outreach_enrollments;
  q_id uuid;
  q_number text;
  q_status text;
  reply_id text;
begin
  select * into r from public.outreach_requests where id = p_request;
  if r.id is null then
    return jsonb_build_object('ok', false, 'status', 404, 'message', 'That request no longer exists.');
  end if;
  if r.kind <> p_kind or p_kind <> 'quote' then
    return jsonb_build_object('ok', false, 'status', 400, 'message', 'Only a quote request is sent as a quote by email.');
  end if;
  if r.status = 'sent' then
    return jsonb_build_object('ok', false, 'status', 409, 'message',
      'This was already sent' || coalesce(' on ' || to_char(r.sent_at at time zone 'UTC', 'DD Mon YYYY "at" HH24:MI "UTC"'), '') || coalesce(' by ' || r.sent_by_name, '') || '. Nothing was sent again.');
  end if;
  if r.status = 'dismissed' then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'This request was dismissed, so nothing was sent.');
  end if;
  if r.sending_at is not null then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'This is being sent right now. Nothing was sent again; check its status in a minute.');
  end if;
  if coalesce(r.contact_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'This request has no valid email address to send to.');
  end if;
  if public.outreach_is_suppressed(r.contact_email) then
    return jsonb_build_object('ok', false, 'status', 409, 'message', r.contact_email || ' is on the do-not-contact list, so nothing can be sent to them.');
  end if;
  if r.quotation_id is null then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Link or prepare a quotation for this request first.');
  end if;
  select q.id, q.quotation_no, q.status into q_id, q_number, q_status from public.quotations q where q.id = r.quotation_id;
  if not found then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'The quotation linked to this request no longer exists. Link another one.');
  end if;
  if q_status in ('Cancelled', 'Rejected') then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Quotation ' || coalesce(q_number, '') || ' is ' || lower(q_status) || '. Link another quotation.');
  end if;
  if r.mailbox_id is null then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'This request has no mailbox to send from.');
  end if;
  select * into mb from public.outreach_mailboxes where id = r.mailbox_id;
  if mb.id is null then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'The mailbox this conversation came in on no longer exists.');
  end if;
  if mb.status not in ('active', 'paused') then
    return jsonb_build_object('ok', false, 'status', 409, 'message', mb.email || ' needs reconnecting before it can send. Open Outreach › Mailboxes and connect it again.');
  end if;

  select * into enrol from public.outreach_enrollments where id = r.enrollment_id;
  select m.gmail_message_id into reply_id from public.outreach_messages m where m.id = r.message_id;

  return jsonb_build_object(
    'ok', true,
    'request', jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'status', r.status, 'contact_email', r.contact_email, 'contact_name', r.contact_name,
      'company', r.company, 'thread_subject', r.thread_subject, 'gmail_thread_id', r.gmail_thread_id,
      'quotation_id', r.quotation_id, 'mailbox_id', r.mailbox_id),
    'mailbox', jsonb_build_object('id', mb.id, 'email', mb.email, 'from_name', mb.from_name, 'signature', mb.signature, 'status', mb.status),
    'quotation', jsonb_build_object('id', q_id, 'number', q_number, 'status', q_status),
    'rfc_message_ids', to_jsonb(coalesce(enrol.rfc_message_ids, '{}'::text[])),
    'reply_gmail_message_id', reply_id
  );
end $$;

-- Takes the quote for sending, in one guarded update: only an untaken new or preparing quote can be taken, so a
-- double click, or a second person pressing Send, finds it taken and sends nothing.
create or replace function public.outreach_request_begin_send(p_request uuid, p_kind text, p_person uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  who text;
begin
  select full_name into who from public.people where id = p_person;
  update public.outreach_requests
     set sending_at = now(), send_error = null,
         assigned_to = coalesce(assigned_to, p_person),
         assigned_name = case when assigned_to is null then who else assigned_name end
   where id = p_request and kind = 'quote' and p_kind = 'quote' and status in ('new', 'preparing') and sending_at is null;
  if found then
    return jsonb_build_object('ok', true);
  end if;
  select * into r from public.outreach_requests where id = p_request;
  return jsonb_build_object('ok', false, 'status', case when r.id is null then 404 else 409 end, 'message',
    case
      when r.id is null then 'That request no longer exists.'
      when r.kind <> 'quote' then 'Only a quote request is sent as a quote by email.'
      when r.status = 'sent' then 'This was already sent. Nothing was sent again.'
      when r.sending_at is not null then 'This is already being sent. Nothing was sent again.'
      else 'This request is ' || r.status || ', so nothing was sent.' end);
end $$;

-- Gmail definitely did not send it: the quote goes back to preparing, with the reason.
create or replace function public.outreach_request_release_send(p_request uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.outreach_requests
     set status = 'preparing', sending_at = null, send_error = nullif(left(btrim(p_error), 400), '')
   where id = p_request and kind = 'quote' and status in ('new', 'preparing') and sending_at is not null;
$$;

-- Records a quote Gmail accepted: the message row, the request marked sent, the quotation marked Sent (a Draft
-- only; an Accepted one is left as it is), the reply that started it marked handled, and the prospect marked
-- interested if they were still new, contacted or replied. One transaction, safe to run again: a request already
-- sent answers { ok, duplicate } and changes nothing.
create or replace function public.outreach_request_finish_send(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  person uuid := nullif(p->>'person_id', '')::uuid;
  person_name text;
  enrol public.outreach_enrollments;
  new_message uuid;
  q_number text;
begin
  select * into r from public.outreach_requests where id = (p->>'request_id')::uuid for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.status = 'sent' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'message_id', r.sent_message_id);
  end if;
  if r.kind <> 'quote' or r.sending_at is null or r.status not in ('new', 'preparing') then
    raise exception 'This request is %, so the email can''t be recorded against it', r.status using errcode = '22023';
  end if;

  select full_name into person_name from public.people where id = person;
  select * into enrol from public.outreach_enrollments where id = r.enrollment_id;

  insert into public.outreach_messages (
    mailbox_id, prospect_id, enrollment_id, sequence_id, direction, kind,
    from_email, to_email, subject, body, gmail_message_id, gmail_thread_id
  ) values (
    r.mailbox_id, r.prospect_id, r.enrollment_id, enrol.sequence_id, 'outbound', 'quote',
    p->>'from_email', p->>'to_email', p->>'subject', p->>'body', p->>'gmail_message_id', p->>'gmail_thread_id'
  ) returning id into new_message;

  if r.quotation_id is not null then
    update public.quotations
       set status = 'Sent', updated_at = now(), updated_by = coalesce(person_name, 'Outreach')
     where id = r.quotation_id and status = 'Draft';
    select q.quotation_no into q_number from public.quotations q where q.id = r.quotation_id;
  end if;

  update public.outreach_requests
     set status = 'sent', sent_at = now(), sent_by = person, sent_by_name = person_name, sent_message_id = new_message,
         sending_at = null, send_error = null, quotation_number = coalesce(q_number, quotation_number)
   where id = r.id;
  perform public.outreach_request_log(r.id, 'quote_sent', person, 'Quotation ' || coalesce(q_number, '') || ' emailed to ' || (p->>'to_email'), new_message);

  update public.outreach_messages set handled_at = now(), handled_by = person
   where id = r.message_id and handled_at is null;
  update public.outreach_prospects set status = 'interested'
   where id = r.prospect_id and status in ('new', 'contacted', 'replied');

  return jsonb_build_object('ok', true, 'duplicate', false, 'message_id', new_message);
end $$;

-- ─── 9. what the Worker needs to send the fixed emails (service role only) ──

-- One look at the requests that need something done, run by the Worker's pass: gives up on replies nobody could read
-- after 15 minutes, drops queued emails whose request has moved on, deals with sends that never finished, and
-- returns up to p_limit emails that are due (with what the Worker needs to send each).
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
     where x.kind = 'sample' and x.status = 'awaiting_address' and x.reply_pending_at < now() - interval '15 minutes'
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
         and (x.email_due_at is null or x.email_due_at <= now())
       order by x.email_due_at nulls first, x.created_at
       limit greatest(coalesce(p_limit, 5), 0)
    ) due;
  return jsonb_build_object('emails', out);
end $$;

-- Takes one queued email for sending, in one guarded update (the flag and the time). False means someone else has it,
-- or it is no longer wanted: send nothing.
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
     and (x.email_due_at is null or x.email_due_at <= now())
     and ((x.pending_email = 'address_request' and x.status = 'accepted')
       or (x.pending_email = 'address_reask' and x.status = 'awaiting_address')
       or (x.pending_email = 'decline_notice' and x.status = 'declined')
       or (x.pending_email = 'dispatch_notice' and x.status = 'posted'));
  return found;
end $$;

-- Records an automatic email Gmail accepted: the message row (kind sample), the request moved on (asking for the
-- address starts the wait for it), the counters, the timeline. Safe to run again: once recorded, the claim is gone
-- and a second call answers { duplicate } and changes nothing.
create or replace function public.outreach_request_email_sent(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  which text := p->>'email';
  enrol public.outreach_enrollments;
  new_message uuid;
begin
  select * into r from public.outreach_requests where id = (p->>'request_id')::uuid for update;
  if r.id is null then
    raise exception 'That request no longer exists' using errcode = 'P0002';
  end if;
  if r.pending_email is distinct from which or r.email_claimed_at is null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  select * into enrol from public.outreach_enrollments where id = r.enrollment_id;

  insert into public.outreach_messages (
    mailbox_id, prospect_id, enrollment_id, sequence_id, direction, kind,
    from_email, to_email, subject, body, gmail_message_id, gmail_thread_id
  ) values (
    r.mailbox_id, r.prospect_id, r.enrollment_id, enrol.sequence_id, 'outbound', 'sample',
    p->>'from_email', p->>'to_email', p->>'subject', p->>'body', p->>'gmail_message_id', p->>'gmail_thread_id'
  ) returning id into new_message;

  update public.outreach_requests
     set pending_email = null, email_due_at = null, email_claimed_at = null, email_attempts = 0, email_error = null,
         status = case when which in ('address_request', 'address_reask') and status in ('accepted', 'awaiting_address') then 'awaiting_address' else status end,
         address_requests_sent = case when which in ('address_request', 'address_reask') then least(address_requests_sent + 1, 10)::smallint else address_requests_sent end,
         last_address_request_at = case when which in ('address_request', 'address_reask') then now() else last_address_request_at end
   where id = r.id;
  perform public.outreach_request_log(r.id,
    case which when 'address_request' then 'address_email_sent' when 'address_reask' then 'address_reask_sent'
               when 'decline_notice' then 'decline_email_sent' else 'dispatch_email_sent' end,
    null, 'Emailed ' || (p->>'to_email'), new_message);

  if which = 'address_request' then
    update public.outreach_messages set handled_at = now() where id = r.message_id and handled_at is null;
    update public.outreach_prospects set status = 'interested' where id = r.prospect_id and status in ('new', 'contacted', 'replied');
  end if;
  return jsonb_build_object('ok', true, 'duplicate', false, 'message_id', new_message);
end $$;

-- An automatic email that did not go out. p_outcome:
--   refused  Gmail answered and did not send it: try again in a few minutes, three times at most
--   unusable the mailbox is not connected, or there is no thread to answer: a person is told, in plain words
--   unknown  the answer never came, so it may have gone out: keep the claim (a person looks in 30 minutes)
create or replace function public.outreach_request_email_failed(p_request uuid, p_email text, p_outcome text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.outreach_requests;
  why text := left(coalesce(nullif(btrim(p_reason), ''), 'The email could not be sent'), 300);
  giving_up boolean;
begin
  select * into r from public.outreach_requests where id = p_request for update;
  if r.id is null or r.pending_email is distinct from p_email then
    return;
  end if;
  if p_outcome = 'unknown' then
    perform public.outreach_request_log(r.id, 'email_unknown', null, why);
    return;
  end if;
  giving_up := p_outcome = 'unusable' or r.email_attempts + 1 >= 3;
  if not giving_up then
    update public.outreach_requests
       set email_claimed_at = null, email_attempts = email_attempts + 1, email_error = why,
           email_due_at = now() + make_interval(mins => 5 * (email_attempts + 1))
     where id = r.id;
    perform public.outreach_request_log(r.id, 'email_failed', null, why);
    return;
  end if;
  update public.outreach_requests
     set pending_email = null, email_due_at = null, email_claimed_at = null, email_error = why
   where id = r.id;
  perform public.outreach_request_log(r.id, 'email_failed', null, why);
  if r.status in ('accepted', 'awaiting_address') then
    perform public.outreach_request_to_attention(r.id, 'The email to ' || r.contact_email || ' could not be sent: ' || why);
  else
    perform public.outreach_request_notify(r.id, 'request.sample.attention', 'Needs a look: ' || public.outreach_request_label(r) || ' (sample)',
      'The email to ' || r.contact_email || ' could not be sent: ' || why);
  end if;
end $$;

-- ─── 10. who can reach what ────────────────────────────────────────────────

alter table public.outreach_requests enable row level security;
alter table public.outreach_request_events enable row level security;

drop policy if exists "require_known_issuer" on public.outreach_requests;
create policy "require_known_issuer" on public.outreach_requests as restrictive for all to authenticated
  using ((select public.app_issuer_ok()));
drop policy if exists "billing read" on public.outreach_requests;
create policy "billing read" on public.outreach_requests for select to authenticated
  using ((select public.app_can_view('billing')));

drop policy if exists "require_known_issuer" on public.outreach_request_events;
create policy "require_known_issuer" on public.outreach_request_events as restrictive for all to authenticated
  using ((select public.app_issuer_ok()));
drop policy if exists "billing read" on public.outreach_request_events;
create policy "billing read" on public.outreach_request_events for select to authenticated
  using ((select public.app_can_view('billing')));

revoke all on public.outreach_requests, public.outreach_request_events from anon, authenticated;
grant select on public.outreach_requests, public.outreach_request_events to authenticated;
grant all on public.outreach_requests, public.outreach_request_events to service_role;

-- The staff functions check Billing edit themselves; everything else is the Worker's or the database's own.
revoke all on function public.outreach_request_assign(uuid) from public, anon;
revoke all on function public.outreach_request_decide(uuid, boolean, boolean, text) from public, anon;
revoke all on function public.outreach_request_set_address(uuid, jsonb) from public, anon;
revoke all on function public.outreach_request_mark_posted(uuid, text, boolean) from public, anon;
revoke all on function public.outreach_request_dismiss(uuid, text) from public, anon;
revoke all on function public.outreach_request_link_quotation(uuid, uuid) from public, anon;
revoke all on function public.outreach_request_create_manual(uuid, uuid, uuid, text, text) from public, anon;
revoke all on function public.outreach_request_set_notes(uuid, text) from public, anon;
revoke all on function public.outreach_request_unlock_send(uuid) from public, anon;
revoke all on function public.outreach_request_mark_sent(uuid) from public, anon;
revoke all on function public.outreach_request_mailbox(uuid) from public, anon;
grant execute on function public.outreach_request_assign(uuid) to authenticated;
grant execute on function public.outreach_request_decide(uuid, boolean, boolean, text) to authenticated;
grant execute on function public.outreach_request_set_address(uuid, jsonb) to authenticated;
grant execute on function public.outreach_request_mark_posted(uuid, text, boolean) to authenticated;
grant execute on function public.outreach_request_dismiss(uuid, text) to authenticated;
grant execute on function public.outreach_request_link_quotation(uuid, uuid) to authenticated;
grant execute on function public.outreach_request_create_manual(uuid, uuid, uuid, text, text) to authenticated;
grant execute on function public.outreach_request_set_notes(uuid, text) to authenticated;
grant execute on function public.outreach_request_unlock_send(uuid) to authenticated;
grant execute on function public.outreach_request_mark_sent(uuid) to authenticated;
grant execute on function public.outreach_request_mailbox(uuid) to authenticated;

revoke all on function public.outreach_request_send_context(uuid, text) from public, anon, authenticated;
revoke all on function public.outreach_request_begin_send(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.outreach_request_release_send(uuid, text) from public, anon, authenticated;
revoke all on function public.outreach_request_finish_send(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_requests_tick(integer) from public, anon, authenticated;
revoke all on function public.outreach_request_claim_email(uuid, text) from public, anon, authenticated;
revoke all on function public.outreach_request_email_sent(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_request_email_failed(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.outreach_message_set_body(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_record_inbound(jsonb) from public, anon, authenticated;
grant execute on function public.outreach_request_send_context(uuid, text) to service_role;
grant execute on function public.outreach_request_begin_send(uuid, text, uuid) to service_role;
grant execute on function public.outreach_request_release_send(uuid, text) to service_role;
grant execute on function public.outreach_request_finish_send(jsonb) to service_role;
grant execute on function public.outreach_requests_tick(integer) to service_role;
grant execute on function public.outreach_request_claim_email(uuid, text) to service_role;
grant execute on function public.outreach_request_email_sent(jsonb) to service_role;
grant execute on function public.outreach_request_email_failed(uuid, text, text, text) to service_role;
grant execute on function public.outreach_message_set_body(jsonb) to service_role;
grant execute on function public.outreach_record_inbound(jsonb) to service_role;

revoke all on function public.outreach_billing_editors() from public, anon, authenticated;
revoke all on function public.outreach_request_notify(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.outreach_request_log(uuid, text, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.outreach_request_label(public.outreach_requests) from public, anon, authenticated;
revoke all on function public.outreach_specs_richness(jsonb) from public, anon, authenticated;
revoke all on function public.outreach_address_clean(jsonb, boolean) from public, anon, authenticated;
revoke all on function public.outreach_request_open(text, uuid, uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.outreach_request_apply(uuid, public.outreach_messages) from public, anon, authenticated;
revoke all on function public.outreach_request_to_attention(uuid, text) from public, anon, authenticated;
revoke all on function public.outreach_request_handle_reply(uuid, public.outreach_messages) from public, anon, authenticated;
revoke all on function public.outreach_messages_request_trg() from public, anon, authenticated;
revoke all on function public.outreach_requests_status_trg() from public, anon, authenticated;
