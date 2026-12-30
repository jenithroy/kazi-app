-- ============================================================================
-- 0097_close_owner_views.sql
--
-- Four views ran with their owner's rights, so row level security did not apply through them, and anybody can make a
-- sign-in with this project's public key. Such a sign-in, on nobody's staff record, could read and change the company's
-- accounts, change the two lists of page tabs, and read the staff's names and e-mails.
--
--   fs_accounts        runs as the caller: the accounts table's own rules apply (Accounting view to read, edit to write).
--   my_marketing_tabs  read only. Not run as the caller: the tab tables' read rule uses auth.uid(), which fails on a
--   my_messenger_tabs  Firebase id, so staff who sign in that way would have lost their tabs.
--   fs_employees       still runs as its owner (it shows colleagues and blanks pay), and now gives rows to staff only.
--
-- Safe to run twice. Undo: supabase/undo/0097_close_owner_views.undo.sql
-- ============================================================================

alter view public.fs_accounts set (security_invoker = on);

revoke insert, update, delete, truncate on public.my_marketing_tabs, public.my_messenger_tabs from anon, authenticated;

create or replace view public.fs_employees with (security_invoker = off) as
 SELECT pe.id::text AS id,
    pe.full_name AS name,
    pe.email::text AS email,
    COALESCE(po.label, ''::text) AS role,
    pe.position_id AS "positionId",
    pe.status,
    pe.location,
    pe.department,
    pe.reports_to::text AS "reportsTo",
    pe.is_production_worker AS "isProductionWorker",
    to_char(pe.schedule_start::interval, 'HH24:MI'::text) AS "scheduleStart",
    to_char(pe.schedule_end::interval, 'HH24:MI'::text) AS "scheduleEnd",
    pe.schedule_working_days AS "scheduleWorkingDays",
    pe.schedule_day_overrides AS "scheduleDayOverrides",
    pe.schedule_note AS "scheduleNote",
    pe.legacy_firebase_uid AS uid,
    pe.created_at AS "createdAt",
    pe.updated_at AS "updatedAt",
        CASE
            WHEN vis.sensitive THEN pe.phone
            ELSE NULL::text
        END AS phone,
        CASE
            WHEN vis.sensitive THEN pe.address
            ELSE NULL::text
        END AS address,
        CASE
            WHEN vis.sensitive THEN pe.basic_salary_npr
            ELSE NULL::numeric
        END AS "basicSalaryNPR",
        CASE
            WHEN vis.sensitive THEN pe.bank_name
            ELSE NULL::text
        END AS "bankName",
        CASE
            WHEN vis.sensitive THEN pe.bank_branch
            ELSE NULL::text
        END AS "bankBranch",
        CASE
            WHEN vis.sensitive THEN pe.bank_account
            ELSE NULL::text
        END AS "bankAccount",
        CASE
            WHEN vis.sensitive THEN pe.pan_number
            ELSE NULL::text
        END AS "panNumber",
        CASE
            WHEN vis.sensitive THEN pe.join_date
            ELSE NULL::date
        END AS "joinDate",
        CASE
            WHEN vis.sensitive THEN pe.telegram_id
            ELSE NULL::bigint
        END AS "telegramId",
    pe.location AS region
   FROM people pe
     LEFT JOIN positions po ON po.id = pe.position_id
     CROSS JOIN LATERAL ( SELECT pe.id = (( SELECT app_person_id() AS app_person_id)) OR ( SELECT app_can_view('employees'::text) AS app_can_view) AND (( SELECT app_tier() AS app_tier)) >= 2 AS sensitive) vis
  WHERE current_user in ('postgres', 'service_role', 'supabase_admin') OR (SELECT public.app_person_id()) IS NOT NULL;
