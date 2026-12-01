-- ============================================================================
-- 0076_change_log.undo.sql
--
-- Takes back 0076_change_log.sql: the recorder comes off every table, so nothing more is written down.
-- The history already collected is KEPT (the table, its view and who may read it): it cannot be made again once dropped. An empty table
-- is removed altogether. Safe to run when the migration was never applied.
-- ============================================================================

begin;

do $undo$
declare
  t record;
  n bigint;
begin
  for t in
    select c.relname, g.tgname
      from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace ns on ns.oid = c.relnamespace
     where ns.nspname = 'public' and g.tgname in ('zz_change_log', 'zz_change_log_truncate')
  loop
    execute format('drop trigger if exists %I on public.%I', t.tgname, t.relname);
  end loop;

  drop function if exists public.change_log_attach();
  drop function if exists public.change_log_record();
  drop function if exists public.change_log_clean(text, jsonb);

  if to_regclass('public.change_log') is not null then
    execute 'select count(*) from public.change_log' into n;
    if n = 0 then
      drop view if exists public.change_log_facets;
      drop table public.change_log;
      drop function if exists public.change_log_frozen();
    else
      raise notice 'change_log holds % entries and is kept.', n;
    end if;
  end if;
end $undo$;

commit;
