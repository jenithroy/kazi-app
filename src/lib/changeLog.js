/**
 * Reading the change history (migration 0076): every row added, changed or deleted in the database, with the values before and after.
 * The database writes it with triggers, so nothing in the app records anything here, and only the top tier can read it.
 */
import { supabase } from "../supabase";

export const PAGE_SIZE = 50;

/* The record types by the name a person would use. A table missing here is named from its own name. */
const TABLE_NAMES = {
  accounts: "Account", attendance: "Attendance record", bank_transactions: "Bank transaction", budget_requests: "Budget request",
  challans: "Challan", chat_members: "Chat member", chat_messages: "Chat message", chat_threads: "Chat thread", clock_ins: "Clock-in",
  content_calendar: "Calendar entry", content_posts: "Content post", counters: "Number counter", customers: "Customer",
  expenses: "Expense", inventory_items: "Stock item", invoices: "Invoice", journal_entries: "Journal entry", lead_emails: "Lead email",
  line_items: "Line item", meta_leads: "Ad lead", messages: "Message", order_assignments: "Dispatch assignment", order_costs: "Order costing",
  order_notes: "Order note", order_piece_work: "Piece work", order_stage_history: "Order stage", orders: "Order", overtime_approvals: "Overtime approval",
  overtime_requests: "Overtime request", patterns: "Pattern", payments: "Payment", payroll: "Payroll", people: "Employee",
  person_permission_overrides: "Personal permission", position_finance_tabs: "Finance tab permission", position_permissions: "Role permission",
  positions: "Role", product_costs: "Product cost", production_batches: "Production batch", purchases: "Purchase", quotations: "Quotation",
  sections: "Page", stock_movements: "Stock movement", tasks: "Task", vat_bills: "VAT bill", workers: "Worker",
};

const words = (s) => String(s || "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export const tableName = (table) => TABLE_NAMES[table] || words(table);
export const fieldName = (column) => words(column).replace(/\bnpr\b/i, "NPR").replace(/\bpan\b/i, "PAN").replace(/\bvat\b/i, "VAT").replace(/\bid\b/i, "ID");

/* Who a change came from when it was not a signed-in person. */
const SOURCES = { server: "Automatic (server)", database: "Direct database edit", visitor: "Website visitor", app: "Unknown person" };

export const whoName = (row) => row.person_name || SOURCES[row.via] || "Unknown";
/** One value for the "Changed by" filter: a person, or where an unsigned change came from. */
export const whoKey = (row) => row.person_id || `via:${row.via}`;

/** True when the history is not in the database yet (the migration has not been applied). */
export const isMissing = (err) => ["42P01", "PGRST205"].includes(err?.code);

/** One page of the history, newest first. `beforeId` continues after the last row already on screen. */
export async function fetchChanges({ since = null, table = "", who = "", op = "all", query = "", beforeId = null } = {}) {
  let q = supabase.from("change_log").select("*").order("id", { ascending: false }).limit(PAGE_SIZE);
  if (since) q = q.gte("at", since);
  if (table) q = q.eq("table_name", table);
  if (who.startsWith("via:")) q = q.is("person_id", null).eq("via", who.slice(4));
  else if (who) q = q.eq("person_id", who);
  if (op === "delete") q = q.in("op", ["delete", "truncate"]);
  else if (op !== "all") q = q.eq("op", op);
  // the characters that mean something inside an `or` filter are taken out of what was typed
  const text = query.replace(/[,()*%\\"]/g, " ").trim();
  if (text) q = q.or(`label.ilike."*${text}*",row_key.eq."${text}"`);
  if (beforeId) q = q.lt("id", beforeId);

  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

/** Which record types and people appear in the history, with how many changes each: what the filters offer. */
export async function fetchChangeFacets() {
  const { data, error } = await supabase.from("change_log_facets").select("*");
  if (error) throw error;
  return data || [];
}
