-- ============================================================================
-- 0085_piece_workers.sql
--
-- Workers who are paid per piece, and the record of the pieces they make.
--
-- The factory pays its cutters, stitchers and finishers by the piece, at a price that is set for each
-- order (and each step of it), not a monthly salary. They are not people who sign in, so they are not
-- rows of `people`: they have a list of their own (Employees page, under the team) and are handed work
-- in the Production page's order card, in the three steps they work in: Cutting, Stitching and
-- Finishing & Pressing.
--
--   workers            who they are: name, phone, which of the three steps they usually do, notes, and
--                      Active / Inactive (a worker with work on record is made inactive, never deleted).
--   order_piece_work   one row per worker per step of an order: the price per piece for that order and
--                      the pieces done so far. The order's own `quantity` is the total they are counted
--                      against, so the pieces counted for a step can never add up to more than the order.
--   order_piece_log    what happened to those rows, written by the DATABASE (triggers below), never by the
--                      app: who handed the work over, who changed the pieces from what to what, who changed
--                      the price, who took a worker off. Append-only. This is what the order card shows as
--                      "who did it", the way the stage history shows who moved the order.
--
-- Who may do what (no new page, nothing to grant in the Admin Panel; it follows the pages that already exist):
--   look at workers      anyone who can open Employees, Production or Orders
--   add / change workers anyone who can edit Employees, Production or Orders
--   piece work and log   look: Production or Orders. change (piece work only): edit Production or Orders.
--                        Nobody changes the log from the app; only the triggers write it.
--
-- Who did it is stamped by the database from the caller's token (like activity_events, 0032), never taken
-- from what the app sends, and kept as a name too, so the record still reads after someone is renamed or leaves.
-- The change history (0076) also gets these tables, so the top tier sees every value before and after.
--
-- ADDITIVE ONLY: three tables, three views, helper functions and triggers. No existing table, policy,
-- view or function is touched, so the website, the Worker and the mobile app are unaffected.
-- Safe to run twice. Undo: supabase/undo/0085_piece_workers.undo.sql.
-- Rehearsed first: scripts/rehearse-migration/0085.test.mjs.
-- ============================================================================

begin;

-- --- 1. Who may use it ------------------------------------------------------

create or replace function public.piece_work_can_view()
 returns boolean
 language sql
 stable
 set search_path to 'public'
as $$
  select app_can_view('production') or app_can_view('orders');
$$;

create or replace function public.piece_work_can_edit()
 returns boolean
 language sql
 stable
 set search_path to 'public'
as $$
  select app_can_edit('production') or app_can_edit('orders');
$$;

-- The Employees page lists the workers too, and so does the hand-over in the order card.
create or replace function public.workers_can_view()
 returns boolean
 language sql
 stable
 set search_path to 'public'
as $$
  select piece_work_can_view() or app_can_view('employees');
$$;

create or replace function public.workers_can_edit()
 returns boolean
 language sql
 stable
 set search_path to 'public'
as $$
  select piece_work_can_edit() or app_can_edit('employees');
$$;

revoke all on function public.piece_work_can_view(), public.piece_work_can_edit(),
  public.workers_can_view(), public.workers_can_edit() from public, anon;
grant execute on function public.piece_work_can_view(), public.piece_work_can_edit(),
  public.workers_can_view(), public.workers_can_edit() to authenticated, service_role;


-- --- 2. Workers -------------------------------------------------------------

create table if not exists public.workers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (btrim(full_name) <> '' and char_length(full_name) <= 120),
  phone text check (phone is null or char_length(phone) <= 40),
  -- the steps they usually work in; empty means "any". It only orders the list when work is handed over.
  stages text[] not null default '{}'
    check (stages <@ array['Cutting', 'Stitching', 'Finishing & Pressing']::text[]),
  notes text check (notes is null or char_length(notes) <= 1000),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  -- stamped by the database (trigger below); kept as a name as well so it still reads if the person is removed
  created_by uuid references public.people(id) on delete set null,
  created_by_name text,
  updated_by uuid references public.people(id) on delete set null,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One person per name (any capitals, any stray spaces): two people who really share a name are told apart in it ("Ram (cutter)").
create unique index if not exists workers_full_name_key on public.workers (lower(btrim(full_name)));

create or replace function public.workers_stamp()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  pid   uuid;
  pname text;
begin
  begin pid := app_person_id(); exception when others then pid := null; end;
  if pid is not null then select pe.full_name into pname from people pe where pe.id = pid; end if;

  new.full_name := btrim(new.full_name);
  new.phone     := nullif(btrim(coalesce(new.phone, '')), '');
  new.notes     := nullif(btrim(coalesce(new.notes, '')), '');

  if tg_op = 'INSERT' then
    new.created_at      := now();
    new.created_by      := pid;
    new.created_by_name := pname;
  else
    new.created_at      := old.created_at;
    new.created_by      := old.created_by;
    new.created_by_name := old.created_by_name;
  end if;
  new.updated_at      := now();
  new.updated_by      := pid;
  new.updated_by_name := pname;
  return new;
end $fn$;

drop trigger if exists workers_stamp on public.workers;
create trigger workers_stamp
  before insert or update on public.workers
  for each row execute function public.workers_stamp();


-- --- 3. The pieces a worker makes, order by order ---------------------------

create table if not exists public.order_piece_work (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  stage text not null check (stage in ('Cutting', 'Stitching', 'Finishing & Pressing')),
  -- a worker who has work on record cannot be deleted (make them inactive): the pay record must stay readable
  worker_id uuid not null references public.workers(id) on delete restrict,
  -- what this worker is paid for each piece of this order at this step (it differs by order)
  rate_per_piece numeric(12, 2) not null check (rate_per_piece >= 0),
  pieces_done integer not null default 0 check (pieces_done >= 0),
  created_by uuid references public.people(id) on delete set null,
  created_by_name text,
  updated_by uuid references public.people(id) on delete set null,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_piece_work_one_per_worker unique (order_id, stage, worker_id)
);

create index if not exists order_piece_work_order_idx  on public.order_piece_work (order_id);
create index if not exists order_piece_work_worker_idx on public.order_piece_work (worker_id);

-- Stamps who and when, keeps the row about the same job, and refuses more pieces than the order has.
create or replace function public.order_piece_work_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  pid    uuid;
  pname  text;
  qty    numeric;
  others bigint;
begin
  begin pid := app_person_id(); exception when others then pid := null; end;
  if pid is not null then select pe.full_name into pname from people pe where pe.id = pid; end if;

  if tg_op = 'UPDATE' then
    if new.order_id  is distinct from old.order_id
    or new.stage     is distinct from old.stage
    or new.worker_id is distinct from old.worker_id then
      raise exception 'The order, the step and the worker of piece work cannot be changed. Take the worker off and hand the work over again, so the record says so.'
        using errcode = 'check_violation';
    end if;
    new.created_at      := old.created_at;
    new.created_by      := old.created_by;
    new.created_by_name := old.created_by_name;
  else
    new.created_at      := now();
    new.created_by      := pid;
    new.created_by_name := pname;
  end if;
  new.updated_at      := now();
  new.updated_by      := pid;
  new.updated_by_name := pname;

  -- The pieces counted for one step of an order, across every worker, cannot pass the order's quantity.
  -- Checked only when the count moves: an order whose quantity was lowered afterwards can still have its price corrected.
  if tg_op = 'INSERT' or new.pieces_done is distinct from old.pieces_done then
    select o.quantity into qty from orders o where o.id = new.order_id;
    if coalesce(qty, 0) > 0 then
      select coalesce(sum(w.pieces_done), 0) into others
        from order_piece_work w
       where w.order_id = new.order_id and w.stage = new.stage and w.id <> new.id;
      if others + new.pieces_done > qty then
        raise exception 'This order has % pieces. % are already counted for %, so only % more can be added.',
          round(qty)::bigint, others, new.stage, greatest(round(qty)::bigint - others, 0)
          using errcode = 'check_violation';
      end if;
    end if;
  end if;
  return new;
end $fn$;

drop trigger if exists order_piece_work_guard on public.order_piece_work;
create trigger order_piece_work_guard
  before insert or update on public.order_piece_work
  for each row execute function public.order_piece_work_guard();


-- --- 4. The record of what happened to it -----------------------------------
--
-- No foreign keys: the history outlives the order, the worker and the person (a deleted order takes its piece
-- work with it, and the log must still say what that work was). Names are copied in for the same reason.

create table if not exists public.order_piece_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  order_id uuid not null,
  order_no text,
  stage text not null,
  piece_work_id uuid,
  worker_id uuid,
  worker_name text,
  -- assigned: handed over to the worker. pieces / rate: that number changed. removed: taken off the order.
  kind text not null check (kind in ('assigned', 'pieces', 'rate', 'removed')),
  pieces_before integer,
  pieces_after integer,
  rate_before numeric(12, 2),
  rate_after numeric(12, 2),
  -- who did it: set by the database from the token
  person_id uuid,
  person_name text,
  via text not null default 'app' check (via in ('app', 'server', 'database'))
);

create index if not exists order_piece_log_order_idx  on public.order_piece_log (order_id, id desc);
create index if not exists order_piece_log_worker_idx on public.order_piece_log (worker_id, id desc);

create or replace function public.order_piece_work_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  r      public.order_piece_work;
  who    uuid;
  whoami text;
  how    text := case current_setting('role', true)
                   when 'authenticated' then 'app' when 'service_role' then 'server' else 'database' end;
  ono    text;
  wname  text;
begin
  begin who := app_person_id(); exception when others then who := null; end;
  if who is not null then select pe.full_name into whoami from people pe where pe.id = who; end if;

  if tg_op = 'DELETE' then r := old; else r := new; end if;
  select o.order_no into ono from orders o where o.id = r.order_id;       -- gone, when the order itself was deleted
  select w.full_name into wname from workers w where w.id = r.worker_id;

  if tg_op = 'INSERT' then
    insert into order_piece_log (order_id, order_no, stage, piece_work_id, worker_id, worker_name, kind,
                                 pieces_after, rate_after, person_id, person_name, via)
    values (r.order_id, ono, r.stage, r.id, r.worker_id, wname, 'assigned',
            new.pieces_done, new.rate_per_piece, who, whoami, how);
  elsif tg_op = 'UPDATE' then
    if new.pieces_done is distinct from old.pieces_done then
      insert into order_piece_log (order_id, order_no, stage, piece_work_id, worker_id, worker_name, kind,
                                   pieces_before, pieces_after, person_id, person_name, via)
      values (r.order_id, ono, r.stage, r.id, r.worker_id, wname, 'pieces',
              old.pieces_done, new.pieces_done, who, whoami, how);
    end if;
    if new.rate_per_piece is distinct from old.rate_per_piece then
      insert into order_piece_log (order_id, order_no, stage, piece_work_id, worker_id, worker_name, kind,
                                   rate_before, rate_after, person_id, person_name, via)
      values (r.order_id, ono, r.stage, r.id, r.worker_id, wname, 'rate',
              old.rate_per_piece, new.rate_per_piece, who, whoami, how);
    end if;
  else
    insert into order_piece_log (order_id, order_no, stage, piece_work_id, worker_id, worker_name, kind,
                                 pieces_before, rate_before, person_id, person_name, via)
    values (r.order_id, ono, r.stage, r.id, r.worker_id, wname, 'removed',
            old.pieces_done, old.rate_per_piece, who, whoami, how);
  end if;
  return null;
end $fn$;

-- A change that cannot be written down is not made: the record is the point of this table.
drop trigger if exists order_piece_work_log on public.order_piece_work;
create trigger order_piece_work_log
  after insert or update or delete on public.order_piece_work
  for each row execute function public.order_piece_work_log();

-- Nobody rewrites it: not through the app, and not by accident from the SQL editor.
create or replace function public.order_piece_log_frozen()
returns trigger
language plpgsql
as $fn$
begin
  raise exception 'The piece-work history cannot be edited or deleted.' using errcode = 'check_violation';
end $fn$;

drop trigger if exists order_piece_log_frozen on public.order_piece_log;
create trigger order_piece_log_frozen
  before update or delete or truncate on public.order_piece_log
  for each statement execute function public.order_piece_log_frozen();

revoke all on function public.workers_stamp(), public.order_piece_work_guard(),
  public.order_piece_work_log(), public.order_piece_log_frozen()
  from public, anon, authenticated, service_role;


-- --- 5. Access --------------------------------------------------------------

alter table public.workers          enable row level security;
alter table public.order_piece_work enable row level security;
alter table public.order_piece_log  enable row level security;

drop policy if exists "require_known_issuer" on public.workers;
create policy "require_known_issuer" on public.workers
  as restrictive for all to authenticated
  using ((select app_issuer_ok()));
drop policy if exists "workers_read" on public.workers;
create policy "workers_read" on public.workers
  as permissive for select to authenticated
  using ((select workers_can_view()));
drop policy if exists "workers_write" on public.workers;
create policy "workers_write" on public.workers
  as permissive for all to authenticated
  using ((select workers_can_edit()))
  with check ((select workers_can_edit()));

drop policy if exists "require_known_issuer" on public.order_piece_work;
create policy "require_known_issuer" on public.order_piece_work
  as restrictive for all to authenticated
  using ((select app_issuer_ok()));
drop policy if exists "piece_work_read" on public.order_piece_work;
create policy "piece_work_read" on public.order_piece_work
  as permissive for select to authenticated
  using ((select piece_work_can_view()));
drop policy if exists "piece_work_write" on public.order_piece_work;
create policy "piece_work_write" on public.order_piece_work
  as permissive for all to authenticated
  using ((select piece_work_can_edit()))
  with check ((select piece_work_can_edit()));

drop policy if exists "require_known_issuer" on public.order_piece_log;
create policy "require_known_issuer" on public.order_piece_log
  as restrictive for all to authenticated
  using ((select app_issuer_ok()));
-- read only: there is no policy that lets the app write the log, and the table grants below agree
drop policy if exists "piece_log_read" on public.order_piece_log;
create policy "piece_log_read" on public.order_piece_log
  as permissive for select to authenticated
  using ((select piece_work_can_view()));

revoke all on public.workers, public.order_piece_work, public.order_piece_log from public, anon;
revoke all on public.order_piece_log from authenticated, service_role;
grant select, insert, update, delete on public.workers, public.order_piece_work to authenticated, service_role;
grant select on public.order_piece_log to authenticated, service_role;


-- --- 6. What the app reads --------------------------------------------------
--
-- Same shape as every other fs_* view: camelCase keys, ids as text. Security invoker, so the policies above decide
-- what a caller gets. scripts/gen-schema-map.cjs reads the column behind each key out of these definitions.

create or replace view public.fs_workers as
  select w.id::text as id,
    w.full_name       as name,
    w.phone,
    w.stages,
    w.notes,
    w.status,
    w.created_by_name as "createdBy",
    w.updated_by_name as "updatedBy",
    w.created_at      as "createdAt",
    w.updated_at      as "updatedAt"
  from public.workers w;
alter view public.fs_workers set (security_invoker = on);

create or replace view public.fs_order_piece_work as
  select pw.id::text as id,
    pw.order_id::text  as "orderId",
    o.order_no         as "orderNo",
    o.customer_name    as "customerName",
    o.style_name       as "styleName",
    o.quantity         as "orderQuantity",
    pw.stage,
    pw.worker_id::text as "workerId",
    wk.full_name       as "workerName",
    pw.rate_per_piece  as "ratePerPiece",
    pw.pieces_done     as "piecesDone",
    pw.created_by_name as "createdBy",
    pw.updated_by_name as "updatedBy",
    pw.created_at      as "createdAt",
    pw.updated_at      as "updatedAt"
  from public.order_piece_work pw
  join public.orders  o  on o.id  = pw.order_id
  join public.workers wk on wk.id = pw.worker_id;
alter view public.fs_order_piece_work set (security_invoker = on);

create or replace view public.fs_order_piece_log as
  select l.id::text as id,
    l.at,
    l.order_id::text      as "orderId",
    l.order_no            as "orderNo",
    l.stage,
    l.piece_work_id::text as "pieceWorkId",
    l.worker_id::text     as "workerId",
    l.worker_name         as "workerName",
    l.kind,
    l.pieces_before       as "piecesBefore",
    l.pieces_after        as "piecesAfter",
    l.rate_before         as "rateBefore",
    l.rate_after          as "rateAfter",
    l.person_id::text     as "personId",
    l.person_name         as "personName",
    l.via
  from public.order_piece_log l;
alter view public.fs_order_piece_log set (security_invoker = on);

revoke all on public.fs_workers, public.fs_order_piece_work, public.fs_order_piece_log from public, anon;
grant select on public.fs_workers, public.fs_order_piece_work, public.fs_order_piece_log to authenticated, service_role;


-- --- 7. Live updates --------------------------------------------------------
--
-- Two people in the same order card see each other's piece counts without reloading. Realtime applies the
-- same row-level security as a read, so nobody is pushed a row they could not have queried.

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['order_piece_work', 'workers']
    loop
      if not exists (
        select 1 from pg_publication_tables
         where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;


-- --- 8. The change history (0076) -------------------------------------------
--
-- 0076 only covers a table once it has been told to. Told here for the two tables people write to, exactly as
-- change_log_attach() would, rather than by running it again: that would also reach every table made since, which is
-- not this migration's business. order_piece_log is left out, like activity_events: it is a history already.

do $$
declare
  t text;
begin
  if to_regprocedure('public.change_log_record()') is null then
    return;                                  -- 0076 is not applied here; nothing to attach to
  end if;
  foreach t in array array['workers', 'order_piece_work']
  loop
    execute format('create or replace trigger zz_change_log after insert or update or delete on public.%I for each row execute function public.change_log_record(%L)', t, 'id');
    execute format('create or replace trigger zz_change_log_truncate after truncate on public.%I for each statement execute function public.change_log_record()', t);
  end loop;
end $$;

comment on table public.workers is 'People paid per piece (not staff, they do not sign in). Listed on Employees, handed work in the order card.';
comment on table public.order_piece_work is 'One worker, one step (Cutting, Stitching or Finishing & Pressing) of one order: the price per piece and the pieces done.';
comment on table public.order_piece_log is 'Append-only record of piece work, written by triggers: who handed work over, who changed the pieces or the price, who took a worker off.';

commit;
