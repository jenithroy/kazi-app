-- ============================================================================
-- 0095_page_permissions.undo.sql
--
-- Puts the rules back as 0064 and 0094 left them: Leads follows Sales and Orders, Reddit Leads
-- follows Marketing, and the Leaderboard is everyone's. The three switches and who had them
-- are removed. Nothing else is touched. Safe to run twice.
--
-- Put the old app back first: the new one hides all three pages without these switches.
-- ============================================================================

-- --- Leads (0094) ---
drop policy if exists leads_read on public.leads;
create policy leads_read on public.leads for select to authenticated
  using ((select public.app_can_view('sales')) or (select public.app_can_view('orders')));
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using ((select public.app_can_edit('sales')) or (select public.app_can_edit('orders')))
  with check ((select public.app_can_edit('sales')) or (select public.app_can_edit('orders')));
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using ((select public.app_can_edit('sales')) or (select public.app_can_edit('orders')));

do $$
begin
  if to_regclass('public.meta_leads') is not null then
    drop policy if exists meta_leads_page_read on public.meta_leads;
    drop policy if exists meta_leads_page_write on public.meta_leads;
  end if;
end $$;

do $$
begin
  if to_regclass('public.meta_leads') is not null then
    drop policy if exists meta_leads_sales_read on public.meta_leads;
    create policy meta_leads_sales_read on public.meta_leads
      for select to authenticated using ((select public.app_can_view('sales')));
    drop policy if exists meta_leads_sales_write on public.meta_leads;
    create policy meta_leads_sales_write on public.meta_leads
      for update to authenticated
      using ((select public.app_can_edit('sales'))) with check ((select public.app_can_edit('sales')));
  end if;
end $$;

drop policy if exists website_leads_read on storage.objects;
create policy website_leads_read on storage.objects
  for select to authenticated
  using (bucket_id = 'website-orders' and (select public.app_can_view('sales')));

-- --- Reddit Leads (0064) ---
drop policy if exists "read" on public.reddit_leads;
create policy "read" on public.reddit_leads
  as permissive for select to authenticated
  using (app_can_view('marketing'));

drop policy if exists "change" on public.reddit_leads;
create policy "change" on public.reddit_leads
  as permissive for update to authenticated
  using (app_can_edit('marketing'))
  with check (app_can_edit('marketing'));

drop policy if exists "read" on public.lead_emails;
create policy "read" on public.lead_emails
  as permissive for select to authenticated
  using (app_can_view('marketing'));

drop policy if exists "add" on public.lead_emails;
create policy "add" on public.lead_emails
  as permissive for insert to authenticated
  with check (app_can_edit('marketing'));

drop policy if exists "change" on public.lead_emails;
create policy "change" on public.lead_emails
  as permissive for update to authenticated
  using (app_can_edit('marketing'))
  with check (app_can_edit('marketing'));

drop policy if exists "remove" on public.lead_emails;
create policy "remove" on public.lead_emails
  as permissive for delete to authenticated
  using (app_can_edit('marketing') and not do_not_email);

drop policy if exists "read" on public.reddit_lead_settings;
create policy "read" on public.reddit_lead_settings
  as permissive for select to authenticated
  using (app_can_view('marketing'));

drop policy if exists "change" on public.reddit_lead_settings;
create policy "change" on public.reddit_lead_settings
  as permissive for update to authenticated
  using (app_can_edit('marketing'))
  with check (app_can_edit('marketing'));

drop function if exists public.reddit_can_view();
drop function if exists public.reddit_can_edit();

-- --- The Leaderboard (0064) ---
create or replace function public.work_hours_leaderboard(p_from date, p_to date, p_limit integer default 50)
returns table (rank integer, person_id uuid, name text, minutes integer, overtime_minutes integer, days integer)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with clocked as (
    -- one clocked day per person: first in, last out, and only a day that was closed
    select k.person_id, k.date, min(k.clocked_in_at) as t_in, max(k.clocked_out_at) as t_out
      from clock_ins k
     where k.date between p_from and p_to and k.clocked_out_at is not null
     group by k.person_id, k.date
  ),
  credit as (
    -- the time they were in that falls inside their own hours that day
    select c.person_id,
           greatest(0, floor(extract(epoch from (
             least(c.t_out, (c.date + sh.s_end) at time zone 'Asia/Kathmandu')
           - greatest(c.t_in, (c.date + sh.s_start) at time zone 'Asia/Kathmandu')
           )) / 60))::integer as m
      from clocked c
      cross join lateral work_shift(c.person_id, c.date) sh
    union all
    -- a day somebody marked by hand with no clock-in at all: its hours, never more than their own hours
    select a.person_id,
           least(round(a.hours * 60), greatest(0, floor(extract(epoch from (sh.s_end - sh.s_start)) / 60)))::integer
      from attendance a
      cross join lateral work_shift(a.person_id, a.date) sh
     where a.date between p_from and p_to
       and a.status in ('Present', 'Late', 'Half-day')
       and not exists (select 1 from clock_ins k where k.person_id = a.person_id and k.date = a.date)
  ),
  worked as (
    select person_id, sum(m)::integer as m, count(*) filter (where m > 0)::integer as d from credit group by person_id
  ),
  extra as (
    select o.person_id, sum(o.minutes)::integer as m
      from overtime_days o
     where o.date between to_char(p_from, 'YYYY-MM-DD') and to_char(p_to, 'YYYY-MM-DD')
     group by o.person_id
  )
  select (rank() over (order by coalesce(w.m, 0) + coalesce(x.m, 0) desc))::integer,
         pe.id,
         pe.full_name,
         (coalesce(w.m, 0) + coalesce(x.m, 0))::integer,
         coalesce(x.m, 0)::integer,
         coalesce(w.d, 0)::integer
    from people pe
    left join worked w on w.person_id = pe.id
    left join extra x on x.person_id = pe.id
   where pe.status = 'Active'
     and app_person_id() is not null and app_issuer_ok()
     and coalesce(w.m, 0) + coalesce(x.m, 0) > 0
   order by 4 desc, pe.full_name
   limit greatest(coalesce(p_limit, 50), 1);
$$;

-- --- The switches ---
delete from position_marketing_tabs where tab_id = 'reddit_leads';
delete from marketing_tabs where id = 'reddit_leads';
delete from position_permissions where section_id in ('leads', 'leaderboard');
delete from person_permission_overrides where section_id in ('leads', 'leaderboard');
delete from sections where id in ('leads', 'leaderboard');
