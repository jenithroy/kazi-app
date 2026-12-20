-- Undo 0085_piece_workers.sql. Deletes ALL workers, piece work and the piece-work history.
-- The change history (change_log, 0076) keeps what it already holds about these tables; only its recording on them stops.
begin;

drop view if exists public.fs_order_piece_log, public.fs_order_piece_work, public.fs_workers;
drop table if exists public.order_piece_log, public.order_piece_work, public.workers cascade;

drop function if exists public.order_piece_work_log(), public.order_piece_work_guard(), public.order_piece_log_frozen(),
  public.workers_stamp(), public.workers_can_edit(), public.workers_can_view(),
  public.piece_work_can_edit(), public.piece_work_can_view();

commit;
