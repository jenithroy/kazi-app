-- Undo of 0097_close_owner_views.sql. Running this reopens the four views to any sign-in.
alter view public.fs_accounts reset (security_invoker);
grant insert, update, delete on public.my_marketing_tabs, public.my_messenger_tabs to authenticated;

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
     CROSS JOIN LATERAL ( SELECT pe.id = (( SELECT app_person_id() AS app_person_id)) OR ( SELECT app_can_view('employees'::text) AS app_can_view) AND (( SELECT app_tier() AS app_tier)) >= 2 AS sensitive) vis;
