-- ============================================================================
-- 0091_outreach_autopilot.sql
--
-- Outreach runs as one line: a prospect comes in, the Worker reads their website and drafts an email, a person approves it (or, after the
-- first few, it is approved by rule), it is sent from whichever connected mailbox has room, followed up, and stopped by a reply.
--
--   1. Settings: the QR code and landing page go to the website's front page (the quiz is gone); printed letters become an extra that is
--      off by default; the daily AI limit may be set higher than 1,000 (its value is not changed).
--   2. Mailboxes: 20 emails in 24 hours is the default, and mailboxes set higher than 20 are brought down to it.
--   3. An email draft no longer needs a postal address: letters gain the status 'drafted' (an email, no printed letter), and each draft has
--      its own review (approved or skipped), separate from the printed letter's.
--   4. A follow up can send from every connected mailbox (all_mailboxes). A prospect keeps the mailbox that sent their first email.
--   5. outreach_autopilot (one row): on or off, and how many drafts a person approves first. OFF when this migration has run.
--   6. outreach_pipeline and outreach_pipeline_counts(): where every prospect stands, for the one page.
--
-- Changes existing rows: the settings row and unposted letters' landing address (only where they point at /quiz), mailbox limits above 20,
-- and letters stopped only for want of a postal address (they become 'researched'). Safe to run twice. Needs 0084 and 0086 to 0090.
-- Undo: supabase/undo/0091_outreach_autopilot.undo.sql.
-- ============================================================================

-- ─── 1. Settings ─────────────────────────────────────────────────────────

alter table public.outreach_letter_settings
  add column if not exists write_letters boolean not null default false;
alter table public.outreach_letter_settings
  alter column qr_url set default 'https://kazimanufacturing.com/?utm_source=letter&utm_campaign=letters',
  alter column landing_url set default 'https://kazimanufacturing.com/?utm_source=letter&utm_campaign={campaign}&utm_content={slug}';
update public.outreach_letter_settings
   set qr_url = regexp_replace(qr_url, '^(https://(www\.)?kazimanufacturing\.com)/quiz/?', '\1/'),
       landing_url = regexp_replace(landing_url, '^(https://(www\.)?kazimanufacturing\.com)/quiz/?', '\1/')
 where qr_url ~ '^https://(www\.)?kazimanufacturing\.com/quiz' or landing_url ~ '^https://(www\.)?kazimanufacturing\.com/quiz';
update public.outreach_letters
   set landing_url = regexp_replace(landing_url, '^(https://(www\.)?kazimanufacturing\.com)/quiz/?', '\1/')
 where status <> 'posted' and landing_url ~ '^https://(www\.)?kazimanufacturing\.com/quiz';

alter table public.outreach_letter_settings drop constraint if exists outreach_letter_settings_daily_ai_limit_check;
alter table public.outreach_letter_settings
  add constraint outreach_letter_settings_daily_ai_limit_check check (daily_ai_limit between 1 and 20000);
grant update (write_letters) on public.outreach_letter_settings to authenticated;

-- ─── 2. Mailboxes ────────────────────────────────────────────────────────

alter table public.outreach_mailboxes alter column daily_limit set default 20;
-- Only on the first run: once the autopilot table is there, a limit somebody has raised since is theirs.
do $$
begin
  if to_regclass('public.outreach_autopilot') is null then
    update public.outreach_mailboxes set daily_limit = 20 where daily_limit > 20;
  end if;
end $$;

-- ─── 3. Drafts and their review ──────────────────────────────────────────

alter table public.outreach_letters drop constraint if exists outreach_letters_status_check;
alter table public.outreach_letters add constraint outreach_letters_status_check check (status in (
  'new', 'failed', 'no_facts', 'no_address', 'inactive', 'researched', 'drafted', 'written', 'needs_edit', 'approved', 'rejected', 'posted'
));
alter table public.outreach_letters
  -- null = waiting for someone to read it
  add column if not exists email_review text check (email_review in ('approved', 'skipped')),
  add column if not exists email_reviewed_by uuid references public.people(id) on delete set null,
  add column if not exists email_reviewed_at timestamptz,
  -- approved by the autopilot's rule, not by a person
  add column if not exists email_auto_approved boolean not null default false;

update public.outreach_letters
   set status = 'researched', status_detail = null
 where status = 'no_address' and jsonb_array_length(facts) > 0;

-- What was approved is what is sent: the text of an approved draft can't change until it is taken back.
create or replace function public.outreach_letters_guard_email()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.email_subject, new.email_body) is distinct from (old.email_subject, old.email_body) then
    if old.email_review = 'approved' and new.email_review = 'approved' then
      raise exception 'This email is approved. Take it back before changing it.' using errcode = '22023';
    end if;
    new.email_review := null;
    new.email_reviewed_by := null;
    new.email_reviewed_at := null;
    new.email_auto_approved := false;
  end if;
  return new;
end;
$$;
drop trigger if exists outreach_letters_guard_email on public.outreach_letters;
create trigger outreach_letters_guard_email before update on public.outreach_letters
  for each row execute function public.outreach_letters_guard_email();

-- ─── 4. A follow up that sends from every mailbox ────────────────────────

alter table public.outreach_sequences add column if not exists all_mailboxes boolean not null default false;

-- As in 0084, except the mailbox: a prospect who has had an email stays with its mailbox, and one who hasn't, in a follow up with
-- all_mailboxes, is due from whichever mailbox asks. The Worker goes through the mailboxes one after another in one run, and a send
-- records the mailbox, so two mailboxes never take the same prospect.
create or replace function public.outreach_due_enrollments(p_mailbox_id uuid, p_limit integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(row_to_json(due)), '[]'::jsonb)
  from (
    select e.id as enrollment_id,
           e.last_step_position,
           e.gmail_thread_id,
           e.thread_subject,
           e.rfc_message_ids,
           e.mailbox_id as thread_mailbox_id,
           s.id as sequence_id,
           s.timezone,
           s.send_days,
           to_char(s.send_from, 'HH24:MI') as send_from,
           to_char(s.send_until, 'HH24:MI') as send_until,
           s.unsubscribe_link,
           st.position as step_position,
           st.subject as step_subject,
           st.body as step_body,
           jsonb_build_object(
             'id', p.id, 'email', p.email, 'first_name', p.first_name, 'last_name', p.last_name,
             'company', p.company, 'title', p.title, 'website', p.website, 'phone', p.phone,
             'linkedin_url', p.linkedin_url, 'city', p.city, 'country', p.country, 'fields', p.fields,
             'status', p.status
           ) as prospect
      from public.outreach_enrollments e
      join public.outreach_sequences s on s.id = e.sequence_id and s.status = 'active'
      join public.outreach_prospects p on p.id = e.prospect_id
      left join public.outreach_steps st on st.sequence_id = s.id and st.position = e.last_step_position + 1
     where e.status = 'active'
       and e.next_send_at <= now()
       and (coalesce(e.mailbox_id, s.mailbox_id) = p_mailbox_id
            or (s.all_mailboxes and e.mailbox_id is null and e.last_step_position = 0))
     order by (e.last_step_position > 0) desc, e.next_send_at
     limit p_limit
  ) due;
$$;

-- ─── 5. The autopilot ────────────────────────────────────────────────────

create table if not exists public.outreach_autopilot (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  -- The follow up it sends with; made the first time it is needed. Its emails are edited like any other follow up's.
  sequence_id uuid references public.outreach_sequences(id) on delete set null,
  -- A person approves this many drafts; after that, drafts with no problems are approved by rule.
  review_first integer not null default 20 check (review_first between 0 and 1000),
  -- On: every draft waits for a person, whatever review_first says.
  review_all boolean not null default false,
  last_tick_at timestamptz,
  last_tick jsonb,
  updated_at timestamptz not null default now()
);
insert into public.outreach_autopilot (id) values (true) on conflict (id) do nothing;
drop trigger if exists outreach_autopilot_touch on public.outreach_autopilot;
create trigger outreach_autopilot_touch before update on public.outreach_autopilot
  for each row execute function public.outreach_touch_updated_at();

alter table public.outreach_autopilot enable row level security;
drop policy if exists "require_known_issuer" on public.outreach_autopilot;
create policy "require_known_issuer" on public.outreach_autopilot as restrictive for all to authenticated using ((select app_issuer_ok()));
drop policy if exists "outreach read" on public.outreach_autopilot;
create policy "outreach read" on public.outreach_autopilot for select to authenticated using ((select outreach_can_view()));
revoke all on public.outreach_autopilot from anon, authenticated;
grant select on public.outreach_autopilot to authenticated;
grant all on public.outreach_autopilot to service_role;

-- The autopilot's follow up, made if there is none: the drafted email, then two short follow-ups on day 3 and day 7.
create or replace function public.outreach_autopilot_sequence()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_seq uuid;
begin
  -- The row lock makes two people pressing at once share one follow up.
  select a.sequence_id into v_seq from public.outreach_autopilot a where a.id for update;
  if v_seq is not null and exists (select 1 from public.outreach_sequences s where s.id = v_seq and s.status <> 'archived') then
    return v_seq;
  end if;
  insert into public.outreach_sequences (name, status, all_mailboxes, unsubscribe_link)
    values ('Autopilot', 'paused', true, true) returning id into v_seq;
  insert into public.outreach_steps (sequence_id, position, wait_days, subject, body) values
    (v_seq, 1, 0, '{{ai_subject}}', '{{ai_body}}'),
    (v_seq, 2, 3, null,
     E'Hi {{first_name|there}},\n\nI wanted to check my last note reached you. If a small run of custom embroidered hoodies could be useful for {{company|your team}}, reply and I''ll send a few examples.\n\n{{sender_first_name}}'),
    (v_seq, 3, 4, null,
     E'Hi {{first_name|there}},\n\nThis is my last note, so I don''t fill your inbox. If hoodies come up later in the year, reply to this email and I''ll pick it up from there.\n\n{{sender_first_name}}');
  update public.outreach_autopilot set sequence_id = v_seq where id;
  return v_seq;
end;
$$;

-- Puts approved drafts into the autopilot's follow up. Anyone who may not be emailed (do-not-contact, already replied, in another follow
-- up) is left out by the same rules as outreach_enroll. Returns how many went in.
create or replace function public.outreach_autopilot_enroll()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_seq uuid := public.outreach_autopilot_sequence();
  l record;
  v_rows integer;
  v_count integer := 0;
begin
  for l in
    select le.id, le.prospect_id, le.email_subject, le.email_body, le.email_reviewed_by
      from public.outreach_letters le
      join public.outreach_prospects p on p.id = le.prospect_id
     where le.email_review = 'approved'
       and p.status in ('new', 'contacted')
       and not public.outreach_is_suppressed(p.email)
       and not exists (
         select 1 from public.outreach_enrollments e
          where e.prospect_id = p.id and (e.sequence_id = v_seq or e.status in ('active', 'paused', 'error'))
       )
     order by le.email_reviewed_at
     for update of le
  loop
    insert into public.outreach_enrollments (sequence_id, prospect_id, enrolled_by)
      values (v_seq, l.prospect_id, l.email_reviewed_by) on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      update public.outreach_prospects
         set fields = fields || jsonb_build_object('ai_subject', l.email_subject, 'ai_body', l.email_body)
       where id = l.prospect_id;
      update public.outreach_letters set email_used_at = now() where id = l.id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- What a person decides about email drafts. Returns how many changed.
--   approve  a clean draft goes into the autopilot's follow up. It is sent while the autopilot is on.
--   skip     never send it.
--   reset    back to waiting. An approved email that hasn't gone out yet is pulled out of the follow up; one that has (or that the Worker
--            is sending right now) stays as it is.
create or replace function public.outreach_email_review(p_letters uuid[], p_action text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer := 0;
  v_seq uuid;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can review emails' using errcode = '42501';
  end if;
  if p_action = 'approve' then
    update public.outreach_letters
       set email_review = 'approved', email_reviewed_by = public.app_person_id(), email_reviewed_at = now(), email_auto_approved = false
     where id = any (p_letters) and email_review is distinct from 'approved'
       and coalesce(btrim(email_subject), '') <> '' and coalesce(btrim(email_body), '') <> '' and cardinality(email_problems) = 0;
    get diagnostics v_count = row_count;
    perform public.outreach_autopilot_enroll();
  elsif p_action = 'skip' then
    update public.outreach_letters
       set email_review = 'skipped', email_reviewed_by = public.app_person_id(), email_reviewed_at = now(), email_auto_approved = false
     where id = any (p_letters) and email_review is null;
    get diagnostics v_count = row_count;
  elsif p_action = 'reset' then
    select sequence_id into v_seq from public.outreach_autopilot where id;
    delete from public.outreach_enrollments e
     using public.outreach_letters l
     where l.id = any (p_letters) and l.email_review = 'approved' and e.prospect_id = l.prospect_id and e.sequence_id = v_seq
       and e.last_step_position = 0 and e.status in ('active', 'paused', 'error')
       -- the Worker puts next_send_at half an hour ahead while it sends
       and e.next_send_at <= now()
       -- "sent but couldn't be recorded": it did go out
       and coalesce(e.status_detail, '') not like 'This email was sent%';
    update public.outreach_letters l
       set email_review = null, email_reviewed_by = null, email_reviewed_at = null, email_auto_approved = false, email_used_at = null
     where l.id = any (p_letters) and l.email_review is not null
       and not exists (select 1 from public.outreach_enrollments e where e.prospect_id = l.prospect_id and e.sequence_id = v_seq);
    get diagnostics v_count = row_count;
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  return v_count;
end;
$$;

-- Switches the autopilot and its review rule. Arguments left null stay as they are. Returns the row.
create or replace function public.outreach_autopilot_set(p_enabled boolean default null, p_review_first integer default null, p_review_all boolean default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_seq uuid;
  v_box uuid;
  v_row public.outreach_autopilot;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can change the autopilot' using errcode = '42501';
  end if;
  if p_enabled then
    select id into v_box from public.outreach_mailboxes where status = 'active' order by created_at limit 1;
    if v_box is null then
      raise exception 'Connect a mailbox first' using errcode = '22023';
    end if;
    if not exists (select 1 from public.outreach_letter_settings where id and btrim(sender_name) <> '') then
      raise exception 'Set the sender''s name first' using errcode = '22023';
    end if;
  end if;
  v_seq := public.outreach_autopilot_sequence();
  update public.outreach_autopilot
     set enabled = coalesce(p_enabled, enabled),
         review_first = coalesce(p_review_first, review_first),
         review_all = coalesce(p_review_all, review_all)
   where id returning * into v_row;
  if p_enabled is not null then
    update public.outreach_sequences
       set status = case when p_enabled then 'active' else 'paused' end, mailbox_id = coalesce(v_box, mailbox_id)
     where id = v_seq;
  end if;
  return to_jsonb(v_row);
end;
$$;

-- Starts a draft for each given prospect (every prospect, when null) that has a website and none yet. outreach_letters_add (0086) without the
-- permission check, so the schedule can do it too; the check is in the function people call, below.
create or replace function public.outreach_letters_start(p_prospects uuid[] default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  p record;
  v_base text;
  v_slug text;
  v_code text;
  v_rows integer;
  v_tries integer;
  v_added integer := 0;
begin
  for p in
    select pr.id, pr.email, pr.company, pr.email_domain
      from public.outreach_prospects pr
     where (p_prospects is null or pr.id = any (p_prospects))
       and coalesce(btrim(pr.website), '') <> ''
       and pr.status not in ('customer', 'not_interested', 'bounced', 'unsubscribed')
       and not public.outreach_is_suppressed(pr.email)
       and not exists (select 1 from public.outreach_letters l where l.prospect_id = pr.id)
     order by pr.created_at
  loop
    v_base := left(btrim(regexp_replace(lower(coalesce(nullif(btrim(p.company), ''), split_part(p.email_domain, '.', 1))), '[^a-z0-9]+', '-', 'g'), '-'), 40);
    if v_base = '' then
      v_base := 'letter';
    end if;
    v_slug := v_base;
    v_tries := 0;
    loop
      while exists (select 1 from public.outreach_letters where slug = v_slug) loop
        v_slug := v_base || '-' || substr(md5(random()::text), 1, 4);
      end loop;
      loop
        v_code := public.outreach_letter_code();
        exit when not exists (select 1 from public.outreach_letters where code = v_code);
      end loop;
      begin
        insert into public.outreach_letters (prospect_id, slug, code) values (p.id, v_slug, v_code)
          on conflict (prospect_id) do nothing;
        get diagnostics v_rows = row_count;
        exit;
      exception when unique_violation then
        v_tries := v_tries + 1;
        if v_tries >= 5 then
          raise;
        end if;
        v_slug := v_base || '-' || substr(md5(random()::text), 1, 4);
      end;
    end loop;
    v_added := v_added + v_rows;
  end loop;
  return v_added;
end;
$$;

create or replace function public.outreach_letters_add(p_prospects uuid[] default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can start letters' using errcode = '42501';
  end if;
  return public.outreach_letters_start(p_prospects);
end;
$$;

-- The schedule's part, every few minutes: start drafts for new prospects, approve by rule, put approved ones in the follow up. The Worker
-- then researches and writes the next draft. Does nothing while the autopilot is off.
create or replace function public.outreach_autopilot_tick()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a public.outreach_autopilot;
  v_box uuid;
  v_started integer;
  v_approved integer := 0;
  v_enrolled integer;
  v_out jsonb;
begin
  select * into a from public.outreach_autopilot where id;
  if not a.enabled then
    return jsonb_build_object('enabled', false);
  end if;
  v_started := public.outreach_letters_start(null);
  if not a.review_all
     and (select count(*) from public.outreach_letters where email_review = 'approved' and not email_auto_approved) >= a.review_first then
    update public.outreach_letters
       set email_review = 'approved', email_reviewed_at = now(), email_auto_approved = true
     where email_review is null and coalesce(btrim(email_subject), '') <> '' and coalesce(btrim(email_body), '') <> ''
       and cardinality(email_problems) = 0;
    get diagnostics v_approved = row_count;
  end if;
  v_enrolled := public.outreach_autopilot_enroll();
  -- Disconnecting a mailbox pauses the follow ups that name it; this one goes on with the mailboxes that are left.
  select id into v_box from public.outreach_mailboxes where status = 'active' order by created_at limit 1;
  if v_box is not null then
    update public.outreach_sequences s set status = 'active', mailbox_id = v_box
     where s.id = (select sequence_id from public.outreach_autopilot where id)
       and (s.status <> 'active' or s.mailbox_id is null
            or not exists (select 1 from public.outreach_mailboxes m where m.id = s.mailbox_id and m.status = 'active'));
  end if;
  v_out := jsonb_build_object('enabled', true, 'started', v_started, 'approved', v_approved, 'enrolled', v_enrolled);
  update public.outreach_autopilot set last_tick_at = now(), last_tick = v_out where id;
  return v_out;
end;
$$;

-- ─── 6. Where every prospect stands ──────────────────────────────────────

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

create or replace function public.outreach_pipeline_counts()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb)
    from (select stage, count(*) as n from public.outreach_pipeline group by stage) c;
$$;

revoke all on public.outreach_pipeline from anon, authenticated;
grant select on public.outreach_pipeline to authenticated, service_role;

revoke all on function public.outreach_letters_guard_email() from public, anon, authenticated;
revoke all on function public.outreach_autopilot_sequence() from public, anon, authenticated;
revoke all on function public.outreach_autopilot_enroll() from public, anon, authenticated;
revoke all on function public.outreach_letters_start(uuid[]) from public, anon, authenticated;
revoke all on function public.outreach_autopilot_tick() from public, anon, authenticated;
revoke all on function public.outreach_email_review(uuid[], text) from public, anon;
revoke all on function public.outreach_autopilot_set(boolean, integer, boolean) from public, anon;
revoke all on function public.outreach_pipeline_counts() from public, anon;
grant execute on function public.outreach_autopilot_tick() to service_role;
grant execute on function public.outreach_email_review(uuid[], text) to authenticated;
grant execute on function public.outreach_autopilot_set(boolean, integer, boolean) to authenticated;
grant execute on function public.outreach_pipeline_counts() to authenticated, service_role;
