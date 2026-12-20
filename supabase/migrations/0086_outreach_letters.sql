-- ============================================================================
-- 0086_outreach_letters.sql
--
-- Letters in Marketing > Outreach. For a prospect with a website, a model reads
-- the business's own pages, keeps only facts it can quote word for word, and
-- writes a short personal letter (and a matching email). Staff review it. An
-- approved letter is drawn in a handwriting style by the browser, printed with
-- a QR code, and posted. Ported from the website's 011_letters.sql, without
-- Scribeless and without the quiz pipeline.
--
-- ADDITIVE ONLY. Creates new outreach_letter* tables, a daily AI-call counter
-- and a few functions. No existing table, policy, grant or function is
-- altered, so the website, the Worker's other routes and the mobile app are
-- unaffected. Safe to run twice. Undo: supabase/undo/0086_outreach_letters.undo.sql.
--
-- Who may use it: the same Outreach permissions as 0084.
--   see letters and settings   outreach_can_view()
--   start, review, mark posted outreach_can_edit()
--   change the settings        outreach_is_admin()
-- The model calls and the page reading run in the Worker (service role), which
-- writes the results. People never write a letter's text straight into the table:
-- the Worker checks it against the house rules first.
-- ============================================================================

-- ─── settings (one row) ──────────────────────────────────────────────────

create table if not exists public.outreach_letter_settings (
  id boolean primary key default true check (id),
  -- OpenRouter model ids. The first is tried first; each fallback is tried when the one before
  -- is rate limited, down or returns something that isn't JSON. ":free" models cost nothing but are often busy, so there are several.
  -- (Not "openrouter/free": that router can hand the job to a 1.7B model that answers nothing useful.)
  model text not null default 'nvidia/nemotron-3.5-super-vl:free'
    check (model ~ '^[A-Za-z0-9._~/:-]{3,100}$'),
  fallback_models text[] not null default array['prime-intellect/intellect-4:free', 'z-ai/glm-5.3:free', 'google/gemma-4-31b-it:free', 'recursive/flint-v1.1:free']
    check (cardinality(fallback_models) <= 4 and array_to_string(fallback_models, ',') ~ '^[A-Za-z0-9._~/:,-]*$'),
  campaign text not null default 'letters' check (campaign ~ '^[a-z0-9-]{1,40}$'),
  -- Where a scan lands. {slug} and {campaign} are filled in per letter.
  landing_url text not null
    default 'https://kazimanufacturing.com/quiz/?utm_source=letter&utm_campaign={campaign}&utm_content={slug}'
    check (landing_url ~ '^https://' and landing_url like '%{slug}%' and char_length(landing_url) <= 400),
  -- The QR code holds <scan_base_url>/l/<code>; that address counts the scan, then forwards to landing_url.
  scan_base_url text not null default 'https://kazimfg.com.np' check (scan_base_url ~ '^https://[^/[:space:]?#]+$'),
  sender_name text not null default '' check (char_length(sender_name) <= 80),
  sender_company text not null default 'Kazi Manufacturing' check (char_length(sender_company) <= 80),
  -- How the letter is drawn (the browser does it): a preset key, ink and paper.
  hand_style text not null default 'caveat' check (hand_style ~ '^[a-z0-9-]{1,40}$'),
  ink text not null default 'blue' check (ink in ('blue', 'black')),
  page_size text not null default 'a5' check (page_size in ('a5', 'a4')),
  write_emails boolean not null default true,
  -- When on, a run every few minutes researches and writes new letters by itself, up to daily_ai_limit
  -- model calls a day (the free OpenRouter allowance is 50 a day until credit is bought).
  auto_write boolean not null default false,
  daily_ai_limit integer not null default 40 check (daily_ai_limit between 1 and 1000),
  updated_at timestamptz not null default now()
);

insert into public.outreach_letter_settings (id) values (true) on conflict (id) do nothing;

-- ─── letters (one per prospect) ──────────────────────────────────────────

-- A short random code for the QR address: lower case, no look-alike characters. The characters come from the
-- bytes of a random uuid (gen_random_uuid uses the server's secure random source), not from random(), so a code
-- can't be worked out from the ones before it. Bytes 6 and 8 of a version 4 uuid are fixed in part (version and
-- variant bits), so they are left out.
create or replace function public.outreach_letter_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  bytes constant bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  picks constant integer[] := array[0, 1, 2, 3, 4, 5, 7, 9];
  pick integer;
  result text := '';
begin
  foreach pick in array picks loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, pick) % length(alphabet)), 1);
  end loop;
  return result;
end;
$$;

-- Deleting a prospect deletes its letter too, with the letter's text and its scan counts (on delete cascade).
create table if not exists public.outreach_letters (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null unique references public.outreach_prospects(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,48}$'),
  code text not null unique check (code ~ '^[a-z0-9]{8}$'),
  -- new -> researched -> written | needs_edit -> approved | rejected -> posted
  -- Research can also end in no_facts, no_address or inactive (company dissolved), or failed.
  status text not null default 'new' check (status in (
    'new', 'failed', 'no_facts', 'no_address', 'inactive', 'researched', 'written', 'needs_edit',
    'approved', 'rejected', 'posted'
  )),
  status_detail text check (status_detail is null or char_length(status_detail) <= 400),
  -- How often the automatic pass has failed on this letter for the letter's own reasons (a model that can't make anything of its page,
  -- a site that never answers). At 3 the pass marks the letter failed and leaves it alone; a success sets it back to 0. A person's own
  -- Research or Write never adds to it.
  auto_attempts smallint not null default 0 check (auto_attempts between 0 and 20),
  -- [{ fact, quote, url }]: every quote was found word for word on the page it cites.
  facts jsonb not null default '[]'::jsonb check (jsonb_typeof(facts) = 'array'),
  -- { firstName, lastName, role, source: website | companies_house | prospect, url }
  recipient jsonb check (recipient is null or jsonb_typeof(recipient) = 'object'),
  -- { address1, address2, city, postalCode, country, source, url }
  address jsonb check (address is null or jsonb_typeof(address) = 'object'),
  pages text[] not null default '{}',
  body text check (body is null or char_length(body) <= 2000),
  problems text[] not null default '{}',
  -- The same facts as a plain email. "Use in emails" copies these into the prospect's fields
  -- ai_subject and ai_body, which a sequence step can use as {{ai_subject}} and {{ai_body}}.
  email_subject text check (email_subject is null or char_length(email_subject) <= 200),
  email_body text check (email_body is null or char_length(email_body) <= 3000),
  email_problems text[] not null default '{}',
  email_used_at timestamptz,
  landing_url text check (landing_url is null or char_length(landing_url) <= 600),
  -- Fixed at creation, so the same letter is drawn the same way every time it is opened.
  seed integer not null default (floor(random() * 2147483646) + 1)::integer,
  researched_at timestamptz,
  written_at timestamptz,
  reviewed_by uuid references public.people(id) on delete set null,
  reviewed_at timestamptz,
  posted_by uuid references public.people(id) on delete set null,
  posted_at timestamptz,
  scan_count integer not null default 0,
  first_scan_at timestamptz,
  last_scan_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint outreach_letters_sendable check (
    status not in ('approved', 'posted')
    or (body is not null and address is not null and landing_url is not null and cardinality(problems) = 0)
  )
);

-- For a database where an earlier run of this migration already made the table without the column.
alter table public.outreach_letters
  add column if not exists auto_attempts smallint not null default 0 check (auto_attempts between 0 and 20);

create index if not exists outreach_letters_status on public.outreach_letters (status, created_at);

-- ─── bookkeeping (service role writes; staff can read) ───────────────────

-- Model calls made each day (UTC, which is when OpenRouter resets its free allowance).
create table if not exists public.outreach_ai_usage (
  day date primary key,
  calls integer not null default 0 check (calls >= 0)
);

-- The lease and last result of the automatic letter run (every 3 minutes), like outreach_worker_state.
create table if not exists public.outreach_letter_state (
  id boolean primary key default true check (id),
  locked_until timestamptz,
  last_run_at timestamptz,
  last_run_summary jsonb,
  last_error text
);

insert into public.outreach_letter_state (id) values (true) on conflict (id) do nothing;

drop trigger if exists outreach_letters_touch on public.outreach_letters;
create trigger outreach_letters_touch before update on public.outreach_letters
  for each row execute function public.outreach_touch_updated_at();
drop trigger if exists outreach_letter_settings_touch on public.outreach_letter_settings;
create trigger outreach_letter_settings_touch before update on public.outreach_letter_settings
  for each row execute function public.outreach_touch_updated_at();

-- ─── functions people call ───────────────────────────────────────────────

-- Starts a letter for each given prospect (or every prospect with a website, when p_prospects is
-- null) that doesn't have one, skipping the do-not-contact list and prospects who are customers,
-- not interested, bounced or unsubscribed. Returns how many were started.
-- Two people pressing Start at the same moment: a prospect that got its letter from the other call
-- in between is skipped, not an error, and only letters this call really made are counted.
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

-- Approves or rejects written letters. Only a clean written letter can be approved. A rejected
-- letter can be approved again, and an approved one rejected, until it is marked posted.
create or replace function public.outreach_letters_review(p_letters uuid[], p_approve boolean)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can review letters' using errcode = '42501';
  end if;
  update public.outreach_letters
     set status = case when p_approve then 'approved' else 'rejected' end,
         reviewed_by = public.app_person_id(),
         reviewed_at = now()
   where id = any (p_letters)
     and (
       (p_approve and status in ('written', 'rejected') and cardinality(problems) = 0
          and body is not null and address is not null and landing_url is not null)
       or (not p_approve and status in ('written', 'needs_edit', 'approved'))
     );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- After the letters have been printed and posted. p_posted = false puts them back to approved; null counts as true.
create or replace function public.outreach_letters_mark_posted(p_letters uuid[], p_posted boolean default true)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can mark letters as posted' using errcode = '42501';
  end if;
  if coalesce(p_posted, true) then
    update public.outreach_letters
       set status = 'posted', posted_at = now(), posted_by = public.app_person_id()
     where id = any (p_letters) and status = 'approved';
  else
    update public.outreach_letters
       set status = 'approved', posted_at = null, posted_by = null
     where id = any (p_letters) and status = 'posted';
  end if;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Copies a clean email draft into the prospect's fields (ai_subject, ai_body), so a sequence
-- step written with {{ai_subject}} and {{ai_body}} sends it. Returns false when there is nothing
-- clean to copy.
create or replace function public.outreach_letter_use_email(p_letter uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l record;
begin
  if not public.outreach_can_edit() then
    raise exception 'Only people with Outreach edit access can use an email draft' using errcode = '42501';
  end if;
  select id, prospect_id, email_subject, email_body, email_problems into l
    from public.outreach_letters where id = p_letter;
  if not found
     or coalesce(btrim(l.email_subject), '') = ''
     or coalesce(btrim(l.email_body), '') = ''
     or cardinality(l.email_problems) > 0 then
    return false;
  end if;
  update public.outreach_prospects
     set fields = fields || jsonb_build_object('ai_subject', l.email_subject, 'ai_body', l.email_body)
   where id = l.prospect_id;
  update public.outreach_letters set email_used_at = now() where id = p_letter;
  return true;
end;
$$;

-- ─── functions only the Worker calls (service role) ──────────────────────

-- A QR scan: counts it and returns where to send the visitor. An unknown code (or a letter that
-- isn't approved yet) gets the landing site's front page instead of an error.
create or replace function public.outreach_letter_scan(p_code text)
returns text
language sql
volatile
set search_path = ''
as $$
  with hit as (
    update public.outreach_letters
       set scan_count = scan_count + 1,
           first_scan_at = coalesce(first_scan_at, now()),
           last_scan_at = now()
     where code = lower(btrim(p_code)) and status in ('approved', 'posted')
    returning landing_url
  )
  select coalesce(
    (select landing_url from hit),
    (select regexp_replace(landing_url, '^(https://[^/?#]+).*$', '\1') from public.outreach_letter_settings where id)
  );
$$;

create or replace function public.outreach_ai_count(p_n integer default 1)
returns integer
language sql
volatile
set search_path = ''
as $$
  insert into public.outreach_ai_usage (day, calls)
  values ((now() at time zone 'utc')::date, greatest(p_n, 0))
  on conflict (day) do update set calls = public.outreach_ai_usage.calls + greatest(p_n, 0)
  returning calls;
$$;

-- A lease, so overlapping every-minute runs never write the same letter twice.
create or replace function public.outreach_letters_claim(p_seconds integer)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
begin
  update public.outreach_letter_state
     set locked_until = now() + make_interval(secs => p_seconds)
   where id and (locked_until is null or locked_until < now());
  return found;
end;
$$;

create or replace function public.outreach_letters_finish(p_summary jsonb, p_error text)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.outreach_letter_state
     set locked_until = null, last_run_at = now(), last_run_summary = p_summary, last_error = p_error
   where id;
$$;

-- ─── row level security ──────────────────────────────────────────────────

alter table public.outreach_letter_settings enable row level security;
alter table public.outreach_letters enable row level security;
alter table public.outreach_ai_usage enable row level security;
alter table public.outreach_letter_state enable row level security;

do $$
declare t text;
begin
  foreach t in array array['outreach_letter_settings', 'outreach_letters', 'outreach_ai_usage', 'outreach_letter_state'] loop
    execute format('drop policy if exists "require_known_issuer" on public.%I', t);
    execute format('create policy "require_known_issuer" on public.%I as restrictive for all to authenticated using ((select app_issuer_ok()))', t);
  end loop;
end $$;

drop policy if exists "outreach read" on public.outreach_letter_settings;
create policy "outreach read" on public.outreach_letter_settings for select to authenticated
  using ((select outreach_can_view()));
drop policy if exists "outreach admin change" on public.outreach_letter_settings;
create policy "outreach admin change" on public.outreach_letter_settings for update to authenticated
  using ((select outreach_is_admin())) with check ((select outreach_is_admin()));

drop policy if exists "outreach read" on public.outreach_letters;
create policy "outreach read" on public.outreach_letters for select to authenticated
  using ((select outreach_can_view()));

drop policy if exists "outreach read" on public.outreach_ai_usage;
create policy "outreach read" on public.outreach_ai_usage for select to authenticated
  using ((select outreach_can_view()));

drop policy if exists "outreach read" on public.outreach_letter_state;
create policy "outreach read" on public.outreach_letter_state for select to authenticated
  using ((select outreach_can_view()));

-- ─── grants: nothing for anon; letters are written only by the functions above and the Worker ─

revoke all on public.outreach_letter_settings, public.outreach_letters, public.outreach_ai_usage,
  public.outreach_letter_state from anon, authenticated;
grant select on public.outreach_letter_settings, public.outreach_letters, public.outreach_ai_usage,
  public.outreach_letter_state to authenticated;
grant update (model, fallback_models, campaign, landing_url, scan_base_url, sender_name, sender_company,
  hand_style, ink, page_size, write_emails, auto_write, daily_ai_limit)
  on public.outreach_letter_settings to authenticated;
grant all on public.outreach_letter_settings, public.outreach_letters, public.outreach_ai_usage,
  public.outreach_letter_state to service_role;

revoke all on function public.outreach_letter_code() from public, anon, authenticated;
revoke all on function public.outreach_letters_add(uuid[]) from public, anon;
revoke all on function public.outreach_letters_review(uuid[], boolean) from public, anon;
revoke all on function public.outreach_letters_mark_posted(uuid[], boolean) from public, anon;
revoke all on function public.outreach_letter_use_email(uuid) from public, anon;
grant execute on function public.outreach_letter_code() to service_role;
grant execute on function public.outreach_letters_add(uuid[]) to authenticated;
grant execute on function public.outreach_letters_review(uuid[], boolean) to authenticated;
grant execute on function public.outreach_letters_mark_posted(uuid[], boolean) to authenticated;
grant execute on function public.outreach_letter_use_email(uuid) to authenticated;

revoke all on function public.outreach_letter_scan(text) from public, anon, authenticated;
revoke all on function public.outreach_ai_count(integer) from public, anon, authenticated;
revoke all on function public.outreach_letters_claim(integer) from public, anon, authenticated;
revoke all on function public.outreach_letters_finish(jsonb, text) from public, anon, authenticated;
grant execute on function public.outreach_letter_scan(text) to service_role;
grant execute on function public.outreach_ai_count(integer) to service_role;
grant execute on function public.outreach_letters_claim(integer) to service_role;
grant execute on function public.outreach_letters_finish(jsonb, text) to service_role;
