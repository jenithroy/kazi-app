-- Undo of 0077_library_ids.sql: IDs are no longer checked. The "code" column, what was typed in it and the views stay, so no data is
-- lost and an app that reads "code" keeps working. Running 0077 again turns the checks back on (it fails if a repeat was typed meanwhile).

begin;

drop trigger if exists library_code_guard on public.fabrics;
drop trigger if exists library_code_guard on public.samples;
drop trigger if exists library_code_guard on public.patterns;
drop function if exists public.library_code_guard();

drop index if exists public.fabrics_code_key;
drop index if exists public.samples_code_key;
drop index if exists public.patterns_code_key;

commit;
