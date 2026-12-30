-- ============================================================================
-- 0096_cold_calls.sql
--
-- A page for the person who phones brands: Marketing > Outreach > Cold calls.
--
--   sections 'cold_calls'  Its own switch in the Admin Panel, so a caller needs none of Outreach's email screens.
--   outreach_calls         One row for each call: what happened, a note, when to call back. A brand's latest row
--                          is its call status. It is apart from outreach_prospects.status, which the emails drive.
--
-- A caller reads the brands that have a phone number and writes call rows only: nothing else of Outreach.
-- 'not_interested' also puts the brand's address on the do-not-contact list (0084), which ends its emails.
--
-- ADDITIVE ONLY. Safe to run twice. Undo: supabase/undo/0096_cold_calls.undo.sql
-- ============================================================================

insert into sections (id, label, aliases, is_personal, sort_order)
values ('cold_calls', 'Cold Calls', '{}', false, 29)
on conflict (id) do update
  set label = excluded.label, aliases = excluded.aliases, sort_order = excluded.sort_order;

-- Who starts with it: directors and system admins (tier 4 up) and whoever already runs Outreach.
insert into position_permissions (position_id, section_id, can_view, can_edit)
select id, 'cold_calls', true, true from positions where tier >= 4
union
select position_id, 'cold_calls', true, true from position_marketing_tabs where tab_id = 'outreach' and can_edit
on conflict (position_id, section_id) do nothing;

create table if not exists public.outreach_calls (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.outreach_prospects(id) on delete cascade,
  outcome text not null check (outcome in ('no_answer', 'call_back', 'contacted', 'interested', 'not_interested', 'wrong_number')),
  note text check (char_length(note) <= 2000),
  callback_on date,
  called_by uuid default public.app_person_id() references public.people(id) on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists outreach_calls_prospect on public.outreach_calls (prospect_id, created_at desc);

alter table public.outreach_calls enable row level security;
revoke all on public.outreach_calls from anon, authenticated, public;
grant select, insert on public.outreach_calls to authenticated;
grant all on public.outreach_calls to service_role;

drop policy if exists "require_known_issuer" on public.outreach_calls;
create policy "require_known_issuer" on public.outreach_calls as restrictive for all to authenticated
  using ((select public.app_issuer_ok()));

drop policy if exists "calls read" on public.outreach_calls;
create policy "calls read" on public.outreach_calls for select to authenticated
  using ((select public.app_can_view('cold_calls')) or (select public.outreach_can_view()));

drop policy if exists "calls add" on public.outreach_calls;
create policy "calls add" on public.outreach_calls for insert to authenticated
  with check (
    (select public.app_can_edit('cold_calls'))
    and called_by = (select public.app_person_id())
    and exists (select 1 from public.outreach_prospects p where p.id = prospect_id and coalesce(btrim(p.phone), '') <> '')
  );

drop policy if exists "cold calls read" on public.outreach_prospects;
create policy "cold calls read" on public.outreach_prospects for select to authenticated
  using ((select public.app_can_view('cold_calls')) and coalesce(btrim(phone), '') <> '');

-- SECURITY DEFINER: a caller has no rights on the do-not-contact list.
create or replace function public.outreach_calls_apply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.outreach_suppressions (value, reason, note, created_by)
  select p.email, 'not_interested', 'Said no on a phone call', new.called_by
    from public.outreach_prospects p
   where p.id = new.prospect_id
  on conflict (value) do nothing;
  return null;
end;
$$;
revoke all on function public.outreach_calls_apply() from public, anon, authenticated;

drop trigger if exists outreach_calls_apply on public.outreach_calls;
create trigger outreach_calls_apply after insert on public.outreach_calls
  for each row when (new.outcome = 'not_interested') execute function public.outreach_calls_apply();
