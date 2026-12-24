-- Undo of 0091_outreach_autopilot.sql. Roll the Worker and the page back first: the new ones read what this removes.
-- The autopilot's follow up is paused, not deleted, so its sent mail and conversations stay. An email draft with no printed letter goes back
-- to 'researched' (its text stays). Not put back: the /quiz addresses, the mailbox limits that were above 20, and letters that had
-- stopped at "no postal address".
do $$
begin
  if to_regclass('public.outreach_autopilot') is not null then
    update public.outreach_sequences set status = 'paused' where id = (select sequence_id from public.outreach_autopilot where id) and status = 'active';
  end if;
end $$;
drop function if exists public.outreach_pipeline_counts();
drop view if exists public.outreach_pipeline;
drop function if exists public.outreach_autopilot_tick();
drop function if exists public.outreach_autopilot_set(boolean, integer, boolean);
drop function if exists public.outreach_email_review(uuid[], text);
drop function if exists public.outreach_autopilot_enroll();
drop function if exists public.outreach_autopilot_sequence();

create or replace function public.outreach_letters_add(p_prospects uuid[] default null)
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
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can start letters' using errcode = '42501';
  end if;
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
        -- The slug or the code was taken a moment ago by a call that hadn't finished when we looked: pick again.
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

drop function if exists public.outreach_letters_start(uuid[]);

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
       and coalesce(e.mailbox_id, s.mailbox_id) = p_mailbox_id
     order by (e.last_step_position > 0) desc, e.next_send_at
     limit p_limit
  ) due;
$$;

drop table if exists public.outreach_autopilot;
drop trigger if exists outreach_letters_guard_email on public.outreach_letters;
drop function if exists public.outreach_letters_guard_email();
alter table public.outreach_sequences drop column if exists all_mailboxes;
update public.outreach_letters set status = 'researched' where status = 'drafted';
alter table public.outreach_letters drop constraint if exists outreach_letters_status_check;
alter table public.outreach_letters add constraint outreach_letters_status_check check (status in (
  'new', 'failed', 'no_facts', 'no_address', 'inactive', 'researched', 'written', 'needs_edit', 'approved', 'rejected', 'posted'
));
alter table public.outreach_letters
  drop column if exists email_review,
  drop column if exists email_reviewed_by,
  drop column if exists email_reviewed_at,
  drop column if exists email_auto_approved;
alter table public.outreach_mailboxes alter column daily_limit set default 40;
update public.outreach_letter_settings set daily_ai_limit = 1000 where daily_ai_limit > 1000;
alter table public.outreach_letter_settings drop constraint if exists outreach_letter_settings_daily_ai_limit_check;
alter table public.outreach_letter_settings add constraint outreach_letter_settings_daily_ai_limit_check check (daily_ai_limit between 1 and 1000);
alter table public.outreach_letter_settings
  drop column if exists write_letters,
  alter column qr_url set default 'https://kazimanufacturing.com/quiz/?utm_source=letter&utm_campaign=letters',
  alter column landing_url set default 'https://kazimanufacturing.com/quiz/?utm_source=letter&utm_campaign={campaign}&utm_content={slug}';
