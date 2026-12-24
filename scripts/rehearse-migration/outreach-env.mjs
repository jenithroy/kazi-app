// A scratch database with the Outreach tables (0084), the follow ups (0087), the requests (0088) and the hardening (0090) on it, the people and
// permissions the other rehearsals use, a few prospects, a mailbox and its credentials: what the Worker tests talk to. In memory; never the live
// database. (The Worker reads outreach_messages.body_attempts, which 0090 adds: it is applied with the requests, as it is on the live database.)
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { buildEnv } from "./env.mjs";

const REPO = fileURLToPath(new URL("../../supabase/", import.meta.url));
const read = (p) => fs.readFileSync(REPO + p, "utf8").replace(/\r\n/g, "\n");

export const IDS = {
  dina: "00000000-0000-0000-0000-0000000000d1", // director: edits Billing and Outreach
  nabin: "00000000-0000-0000-0000-0000000000a1", // Nepal admin: edits Billing, no Outreach tab
  sita: "00000000-0000-0000-0000-0000000000b1", // staff: only looks at Billing
  mailbox: "22222222-0000-0000-0000-000000000001",
  sequence: "33333333-0000-0000-0000-000000000001",
  quotation: "55555555-0000-0000-0000-000000000001",
};
export const SUBS = { dina: "uid-director", nabin: "uid-admin", sita: "uid-staff" };

/**
 * @param applyRequests  false: only 0084
 * @param through        "0088": stop before the hardening (what the database was before 0090); "0090": with it; "0091": also the autopilot (needs letters)
 * @param letters        also apply the letters (0086) and their single QR code (0089), in order, so the whole run 0084 to 0090 is on the database
 * @returns the scratch database, with everything applied
 */
export async function buildOutreachEnv({ applyRequests = true, through = "0090", letters = false } = {}) {
  const db = await buildEnv();
  const BASELINE = read("migrations/0000_baseline.sql");
  const M0049 = read("migrations/0049_marketing_tabs.sql");
  await db.exec(BASELINE.match(/^create table if not exists quotations \(\n[\s\S]*?^\);/m)[0]);
  await db.exec(`alter table quotations add constraint quotations_pkey primary key (id); alter table quotations add constraint quotations_quotation_no_key unique (quotation_no);`);
  await db.exec(M0049.match(/create table if not exists marketing_tabs \([\s\S]*?\);\n\ncreate table if not exists position_marketing_tabs \([\s\S]*?\);/)[0]);
  for (const f of ["app_can_view_marketing_tab", "app_can_edit_marketing_tab"]) {
    await db.exec(M0049.match(new RegExp(`create or replace function public\\.${f}\\([\\s\\S]*?\\$function\\$;`))[0]);
  }
  await db.exec(`
    grant select, insert, update, delete on quotations, marketing_tabs, position_marketing_tabs to authenticated, service_role;
    create table mobile_notifications (
      id uuid primary key default gen_random_uuid(), recipient_email text not null, recipient_id uuid references people(id),
      type text not null default 'info', event_type text not null default '', section text not null default 'dashboard',
      title text not null default 'Update', body text not null default '', deep_link text,
      actor_name text not null default 'Someone', read boolean not null default false, created_at timestamptz not null default now());
    insert into sections (id, label, sort_order) values ('marketing','Marketing',5), ('billing','Billing',6);
    insert into position_permissions (position_id, section_id, can_view, can_edit) values
      ('director','marketing',true,true), ('director','billing',true,true),
      ('nepal_admin','marketing',false,false), ('nepal_admin','billing',true,true),
      ('staff','marketing',false,false), ('staff','billing',true,false)
      on conflict (position_id, section_id) do update set can_view = excluded.can_view, can_edit = excluded.can_edit;
  `);
  await db.exec(read("migrations/0084_outreach.sql"));
  if (letters && applyRequests) await db.exec(read("migrations/0086_outreach_letters.sql"));
  await db.exec(`insert into position_marketing_tabs (position_id, tab_id, can_view, can_edit) values ('nepal_admin','outreach',false,false) on conflict do nothing`);
  if (applyRequests) {
    await db.exec(read("migrations/0087_outreach_followups.sql"));
    await db.exec(read("migrations/0088_outreach_requests.sql"));
    if (letters) await db.exec(read("migrations/0089_outreach_letters_single_qr.sql"));
    if (through !== "0088") await db.exec(read("migrations/0090_outreach_hardening.sql"));
    if (through === "0091") await db.exec(read("migrations/0091_outreach_autopilot.sql"));
  }
  await db.exec(`
    insert into outreach_mailboxes (id, email, from_name, signature, status, gmail_history_id)
      values ('${IDS.mailbox}', 'sam@kazi.test', 'Sam Rai', 'Sam Rai' || chr(10) || 'Kazi Manufacturing', 'active', '100');
    insert into outreach_sequences (id, name, mailbox_id) values ('${IDS.sequence}', 'Hoodies', '${IDS.mailbox}');
    insert into quotations (id, quotation_no, client_name, status) values ('${IDS.quotation}', 'QT-041', 'Northbound Apparel', 'Draft');
  `);
  return db;
}

/** A prospect with a thread already going (our first email sent, a Message-ID kept for threading). */
export async function addProspect(db, n, extra = {}) {
  const id = `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
  const enrollment = `44444444-0000-0000-0000-${String(n).padStart(12, "0")}`;
  const p = { email: `anna${n}@northbound${n}.test`, first_name: "Anna", last_name: "Kowalski", company: `Northbound ${n}`, thread: `thread-${n}`, subject: "Hoodies for Northbound", ...extra };
  await db.query(
    `insert into outreach_prospects (id, email, first_name, last_name, company, status) values ($1, $2, $3, $4, $5, 'contacted')`,
    [id, p.email, p.first_name, p.last_name, p.company],
  );
  await db.query(
    `insert into outreach_enrollments (id, sequence_id, prospect_id, mailbox_id, status, last_step_position, gmail_thread_id, thread_subject, rfc_message_ids, last_sent_at)
     values ($1, $2, $3, $4, 'active', 1, $5, $6, $7, now())`,
    [enrollment, IDS.sequence, id, IDS.mailbox, p.thread, p.subject, [`<first-${n}@kazi.test>`]],
  );
  return { id, enrollment, ...p };
}
