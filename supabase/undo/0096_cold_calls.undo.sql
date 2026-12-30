-- Undo of 0096_cold_calls.sql. The call log is lost with its table. Addresses already put on the do-not-contact list stay on it.
drop policy if exists "cold calls read" on public.outreach_prospects;
drop table if exists public.outreach_calls;
drop function if exists public.outreach_calls_apply();
delete from position_permissions where section_id = 'cold_calls';
delete from person_permission_overrides where section_id = 'cold_calls';
delete from sections where id = 'cold_calls';
