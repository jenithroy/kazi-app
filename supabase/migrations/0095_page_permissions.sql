-- ============================================================================
-- 0095_page_permissions.sql
--
-- Three things that had no switch of their own in the Admin Panel get one.
--
--   sections 'leads'              Sales > Leads. Until now it followed Sales (and Orders for edit).
--   marketing_tabs 'reddit_leads' Marketing > Reddit Leads. Until now it followed Marketing.
--                                 Like Meta Ads and Outreach it needs Marketing as well.
--   sections 'leaderboard'        The Leaderboard. Until now everyone signed in had it.
--
-- Nobody loses anything on the day: each role starts with what it could already do.
-- A role made after this starts with none of the three, like any other page (super admins
-- get all three, through the triggers of 0028 and 0049).
--
-- The database asks the new switches too, so switching one off shuts the data and not
-- only the menu.
--
-- Safe to run twice: a second run changes no switch already set. Run it BEFORE the app
-- that reads these switches goes live, or Leads, Reddit Leads and the Leaderboard are
-- hidden from everyone below super admin until it runs.
-- Undo: supabase/undo/0095_page_permissions.undo.sql
-- ============================================================================

-- --- 1. The switches, and who starts with them ---------------------------------------------
insert into sections (id, label, aliases, is_personal, sort_order)
values ('leads', 'Leads', '{}', false, 27),
       ('leaderboard', 'Leaderboard', '{}', false, 28)
on conflict (id) do update
  set label      = excluded.label,
      aliases    = excluded.aliases,
      sort_order = excluded.sort_order;

-- Leads: whoever could open the page (Sales). Edit where they could mark a lead (Sales or Orders edit).
insert into position_permissions (position_id, section_id, can_view, can_edit)
select s.position_id, 'leads', true, s.can_edit or coalesce(o.can_edit, false)
  from position_permissions s
  left join position_permissions o on o.position_id = s.position_id and o.section_id = 'orders'
 where s.section_id = 'sales' and s.can_view
on conflict (position_id, section_id) do nothing;

insert into position_permissions (position_id, section_id, can_view, can_edit)
select id, 'leaderboard', true, false from positions
on conflict (position_id, section_id) do nothing;

insert into marketing_tabs (id, label, sort_order)
values ('reddit_leads', 'Reddit Leads', 4)
on conflict (id) do update
  set label = excluded.label, sort_order = excluded.sort_order;

insert into position_marketing_tabs (position_id, tab_id, can_view, can_edit)
select position_id, 'reddit_leads', can_view, can_edit
  from position_permissions
 where section_id = 'marketing' and can_view
on conflict (position_id, tab_id) do nothing;

-- --- 2. Leads ------------------------------------------------------------------------------
drop policy if exists leads_read on public.leads;
create policy leads_read on public.leads for select to authenticated
  using ((select public.app_can_view('leads')));
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated
  using ((select public.app_can_edit('leads')))
  with check ((select public.app_can_edit('leads')));
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated
  using ((select public.app_can_edit('leads')));

-- Meta's lead-form leads are listed on the same page. Meta Ads keeps its own policies (0053).
do $$
begin
  if to_regclass('public.meta_leads') is not null then
    drop policy if exists meta_leads_sales_read on public.meta_leads;
    drop policy if exists meta_leads_sales_write on public.meta_leads;
    drop policy if exists meta_leads_page_read on public.meta_leads;
    create policy meta_leads_page_read on public.meta_leads
      for select to authenticated using ((select public.app_can_view('leads')));
    drop policy if exists meta_leads_page_write on public.meta_leads;
    create policy meta_leads_page_write on public.meta_leads
      for update to authenticated
      using ((select public.app_can_edit('leads'))) with check ((select public.app_can_edit('leads')));
  end if;
end $$;

-- The files sent with a request: the Sales page still opens them on orders, and Leads now does too.
drop policy if exists website_leads_read on storage.objects;
create policy website_leads_read on storage.objects
  for select to authenticated
  using (bucket_id = 'website-orders' and ((select public.app_can_view('sales')) or (select public.app_can_view('leads'))));

-- --- 3. Reddit Leads -----------------------------------------------------------------------
create or replace function public.reddit_can_view()
 returns boolean
 language sql
 stable
 set search_path to 'public'
as $$
  select app_can_view('marketing') and app_can_view_marketing_tab('reddit_leads');
$$;

create or replace function public.reddit_can_edit()
 returns boolean
 language sql
 stable
 set search_path to 'public'
as $$
  select app_can_edit('marketing') and app_can_edit_marketing_tab('reddit_leads');
$$;

revoke all on function public.reddit_can_view(), public.reddit_can_edit() from public, anon;
grant execute on function public.reddit_can_view(), public.reddit_can_edit() to authenticated, service_role;

drop policy if exists "read" on public.reddit_leads;
create policy "read" on public.reddit_leads for select to authenticated
  using ((select public.reddit_can_view()));
drop policy if exists "change" on public.reddit_leads;
create policy "change" on public.reddit_leads for update to authenticated
  using ((select public.reddit_can_edit())) with check ((select public.reddit_can_edit()));

drop policy if exists "read" on public.lead_emails;
create policy "read" on public.lead_emails for select to authenticated
  using ((select public.reddit_can_view()));
drop policy if exists "add" on public.lead_emails;
create policy "add" on public.lead_emails for insert to authenticated
  with check ((select public.reddit_can_edit()));
drop policy if exists "change" on public.lead_emails;
create policy "change" on public.lead_emails for update to authenticated
  using ((select public.reddit_can_edit())) with check ((select public.reddit_can_edit()));
drop policy if exists "remove" on public.lead_emails;
create policy "remove" on public.lead_emails for delete to authenticated
  using ((select public.reddit_can_edit()) and not do_not_email);

drop policy if exists "read" on public.reddit_lead_settings;
create policy "read" on public.reddit_lead_settings for select to authenticated
  using ((select public.reddit_can_view()));
drop policy if exists "change" on public.reddit_lead_settings;
create policy "change" on public.reddit_lead_settings for update to authenticated
  using ((select public.reddit_can_edit())) with check ((select public.reddit_can_edit()));

-- --- 4. The Leaderboard --------------------------------------------------------------------
-- 0064's function, with one more condition: the caller may see the Leaderboard.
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
     and app_can_view('leaderboard')
     and coalesce(w.m, 0) + coalesce(x.m, 0) > 0
   order by 4 desc, pe.full_name
   limit greatest(coalesce(p_limit, 50), 1);
$$;
