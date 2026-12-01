-- ============================================================================
-- 0076_change_log.sql
--
-- A full history of data changes, written by the DATABASE. The activity log (0032) is written by the web app, so it knows that somebody saved
-- an invoice but not what changed, and it misses whatever does not go through the app. This one is a trigger on every table: each row that is
-- added, changed or deleted is kept in `change_log` with the values before and after, whoever did it and however (the app, the server, the SQL
-- editor). It starts from the moment this is applied; nothing earlier can be recovered.
--
-- Shown on Usage & Activity ("Data changes"). READ BY THE TOP TIER ONLY: it holds salaries, bank details and client records.
--
-- Kept out on purpose:
--   * the text of messages and notifications (tables named *messages / *notifications): who, when and which row are kept, the words are not.
--     Copying chats here would go round the consent gate on the conversation record (0069). The Instagram bot's reasons for scoring a chat
--     are treated the same way.
--   * passwords, tokens, keys, push endpoints: shown as [hidden].
--   * any single value over 20,000 characters, and pictures stored as data: text: replaced by their size and a fingerprint (the database is
--     small and a tech pack picture saved ten times would fill it).
--   * an update that changes nothing but bookkeeping times (updated_at, synced_at, last_read_at ...).
--   * activity_events (a log already), comm_events (a record already, with its own erasure that a copy here would defeat), meta_ad_insights
--     and meta_sync_runs (Meta's figures, fetched again every half hour), ig_bot_seen_mids and ig_bot_sent_mids (the bot's list of message
--     ids it has dealt with). An ad whose only change is a refreshed thumbnail address is not noted either.
--
-- A change is never refused because its history could not be written: the row is then noted as "not captured".
--
-- A NEW TABLE is not covered until its migration ends with:   select public.change_log_attach();
--
-- Undo: supabase/undo/0076_change_log.undo.sql (stops the recording and keeps the history).
-- ============================================================================

begin;

-- --- 1. The history --------------------------------------------------------

create table if not exists public.change_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default clock_timestamp(),
  tx          bigint      not null default txid_current(),
  table_name  text        not null,
  op          text        not null check (op in ('insert', 'update', 'delete', 'truncate')),
  row_key     text,                       -- the row's primary key
  label       text,                       -- what a person would call it: an invoice number, a name
  changed     text[],                     -- updates: which columns
  old_values  jsonb,                      -- update: those columns before.  delete: the whole row
  new_values  jsonb,                      -- update: those columns after.   insert: the whole row
  person_id   uuid,                       -- no foreign key: history outlives the person, and must never be edited by a cascade
  person_name text,
  via         text        not null default 'database' check (via in ('app', 'server', 'visitor', 'database')),
  note        text
);

create index if not exists change_log_table_idx  on public.change_log (table_name, id desc);
create index if not exists change_log_person_idx on public.change_log (person_id, id desc);
create index if not exists change_log_at_idx     on public.change_log (at desc);
create index if not exists change_log_row_idx    on public.change_log (table_name, row_key);


-- --- 2. What may be written down ------------------------------------------

create or replace function public.change_log_clean(p_table text, p_row jsonb)
returns jsonb
language sql immutable
set search_path = public, pg_temp
as $fn$
  select coalesce(jsonb_object_agg(e.key,
    case
      when e.value = 'null'::jsonb then e.value
      when e.key ~* '(token|secret|passw|api_?key|private_?key|p256dh|endpoint|ip_hash)' or lower(e.key) in ('auth', 'auth_key')
        then to_jsonb('[hidden]'::text)
      when p_table = 'ig_bot_threads' and e.key = 'value_reasons' then to_jsonb('[private]'::text)
      when p_table ~ '(^|_)(messages?|notifications?)$'
           and not (e.key = 'id' or e.key ~ '_(id|at)$' or e.key in ('kind', 'role', 'deleted', 'seq', 'attachment_kind', 'model', 'cost_usd', 'type', 'event_type', 'section', 'read'))
        then to_jsonb('[private]'::text)
      when length(e.value::text) > 20000 or e.value::text like '"data:%'
        then to_jsonb(format('[large value: %s characters, fingerprint %s]', length(e.value::text), left(md5(e.value::text), 12)))
      else e.value
    end), '{}'::jsonb)
  from jsonb_each(p_row) e
$fn$;


-- --- 3. The recorder -------------------------------------------------------

create or replace function public.change_log_record()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  noise  text[] := array['updated_at', 'last_updated', 'synced_at', 'last_synced_at', 'last_checked_at', 'last_ok_at',
                         'last_seen_at', 'last_read_at', 'last_message_at', 'last_active_at'];
  o      jsonb;
  n      jsonb;
  seen   jsonb;
  cols   text[];
  rkey   text;
  who    uuid;
  whoami text;
  asrole text := current_setting('role', true);
  how    text;
begin
  how := case asrole when 'authenticated' then 'app' when 'service_role' then 'server' when 'anon' then 'visitor' else 'database' end;

  -- Everything below is inside its own block: a fault in the bookkeeping must never refuse somebody's save.
  begin
    begin
      who := public.app_person_id();
      if who is not null then
        select p.full_name into whoami from public.people p where p.id = who;
      end if;
    exception when others then
      who := null;       -- a token that is not a person's (the server's key)
    end;

    if tg_op = 'TRUNCATE' then
      insert into public.change_log (table_name, op, person_id, person_name, via, note)
      values (tg_table_name, 'truncate', who, whoami, how, 'Every row in the table was removed.');
      return null;
    end if;

    if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
    if tg_op <> 'DELETE' then n := to_jsonb(new); end if;

    if tg_op = 'UPDATE' then
      select array_agg(k order by k) into cols from jsonb_object_keys(n) k where (n -> k) is distinct from (o -> k);
      if tg_table_name = 'reddit_lead_settings' then        -- the half-hourly check writes where it got to
        noise := noise || array['watermarks', 'last_status', 'last_error', 'last_fetched', 'last_saved'];
      end if;
      if tg_table_name = 'meta_ads' then                    -- Meta hands out a new thumbnail address on each fetch
        noise := noise || array['creative_thumbnail_url'];
      end if;
      if cols is null or cols <@ noise then return null; end if;
    end if;

    select string_agg(coalesce(n, o) ->> k.col, ' / ' order by k.i) into rkey
      from unnest(tg_argv) with ordinality as k(col, i);

    seen := public.change_log_clean(tg_table_name, coalesce(n, o));

    -- compared above on the real values; cleaned here, so a changed secret or message still shows as changed
    if o is not null then o := public.change_log_clean(tg_table_name, o); end if;
    if n is not null then n := public.change_log_clean(tg_table_name, n); end if;
    if tg_op = 'UPDATE' then
      select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into o, n from unnest(cols) k;
    end if;

    insert into public.change_log (table_name, op, row_key, label, changed, old_values, new_values, person_id, person_name, via)
    values (
      tg_table_name, lower(tg_op), rkey,
      left((select v.val from unnest(array['invoice_no', 'challan_no', 'quotation_no', 'expense_ref', 'order_no', 'br_ref', 'item_ref',
                                           'batch_ref', 'qc_ref', 'style_no', 'full_name', 'client_name', 'customer_name', 'name', 'title',
                                           'label', 'expense_item', 'item', 'description', 'legacy_staff_name', 'email'])
              with ordinality as f(col, i), lateral (select seen ->> f.col as val) v
             where nullif(btrim(v.val), '') is not null and v.val not in ('[hidden]', '[private]')
             order by f.i limit 1), 200),
      cols, o, n, who, whoami, how
    );
  exception when others then
    begin
      insert into public.change_log (table_name, op, via, note)
      values (tg_table_name, lower(tg_op), how, left('Not captured: ' || sqlerrm, 500));
    exception when others then
      raise warning 'change_log could not record a % on %: %', tg_op, tg_table_name, sqlerrm;
    end;
  end;
  return null;
end $fn$;


-- --- 4. Put the recorder on every table ------------------------------------

create or replace function public.change_log_attach()
returns setof text
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  t    record;
  args text;
begin
  for t in
    select c.oid, c.relname
      from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
       and c.relname not in ('change_log', 'activity_events', 'comm_events', 'meta_ad_insights', 'meta_sync_runs',
                             'ig_bot_seen_mids', 'ig_bot_sent_mids')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
     order by c.relname
  loop
    select coalesce(string_agg(quote_literal(a.attname), ', ' order by k.i), '') into args
      from pg_index x
      cross join lateral unnest(x.indkey) with ordinality as k(num, i)
      join pg_attribute a on a.attrelid = x.indrelid and a.attnum = k.num
     where x.indrelid = t.oid and x.indisprimary;

    -- "create or replace": only blocks writes for the moment it takes, never reads
    execute format('create or replace trigger zz_change_log after insert or update or delete on public.%I for each row execute function public.change_log_record(%s)',
                   t.relname, args);
    execute format('create or replace trigger zz_change_log_truncate after truncate on public.%I for each statement execute function public.change_log_record()',
                   t.relname);
    return next t.relname;
  end loop;
end $fn$;


-- --- 5. Nobody rewrites history; the top tier reads it ----------------------

create or replace function public.change_log_frozen()
returns trigger
language plpgsql
as $fn$
begin
  raise exception 'The change history cannot be edited or deleted.' using errcode = 'check_violation';
end $fn$;

drop trigger if exists change_log_frozen on public.change_log;
create trigger change_log_frozen before update or delete or truncate on public.change_log
  for each statement execute function public.change_log_frozen();

alter table public.change_log enable row level security;

drop policy if exists "require_known_issuer" on public.change_log;
create policy "require_known_issuer" on public.change_log
  as restrictive for all to authenticated
  using ((select public.app_issuer_ok()));

drop policy if exists "change_log_top_tier_read" on public.change_log;
create policy "change_log_top_tier_read" on public.change_log
  as permissive for select to authenticated
  using ((select public.app_tier()) >= 4);

revoke all on public.change_log from public, anon, authenticated, service_role;
grant select on public.change_log to authenticated, service_role;

revoke all on function public.change_log_record()            from public, anon, authenticated, service_role;
revoke all on function public.change_log_attach()            from public, anon, authenticated, service_role;
revoke all on function public.change_log_frozen()            from public, anon, authenticated, service_role;
revoke all on function public.change_log_clean(text, jsonb)  from public, anon, authenticated, service_role;

-- what the page's filters offer: which kinds of record and which people appear, and how often
create or replace view public.change_log_facets as
  select table_name, person_id::text as person_id, max(person_name) as person_name, via, count(*) as changes, max(at) as last_at
    from public.change_log
   group by table_name, person_id, via;
alter view public.change_log_facets set (security_invoker = on);
revoke all on public.change_log_facets from public, anon, authenticated, service_role;
grant select on public.change_log_facets to authenticated, service_role;

select public.change_log_attach();

commit;
