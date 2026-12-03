/**
 * A monthly payroll run is one budget requirement for the directors to approve, not one per person. The request is kept in step with
 * the month's payroll records: while it is still Pending its amount and list follow them; once someone has decided it, it is left alone
 * (a later change to the month then needs a new request, and the page says so).
 *
 * A salary slip edited from a record is written back to that record (saveSlipRecord), then the request is brought up to date.
 */
import { fetchAll, insertRow, updateRow, supabase } from "./db";
import { updateChecked } from "./financeWrites";
import { MONTHS } from "./finance";

const monthNumber = (name) => {
  const i = MONTHS.findIndex((m) => m.toLowerCase() === String(name || "").toLowerCase());
  return i < 0 ? "00" : String(i + 1).padStart(2, "0");
};

/** The key one run has in budget_requests.payroll_period: "2026-07". */
export const payrollPeriodKey = (month, year) => `${Number(year)}-${monthNumber(month)}`;

const money = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

/**
 * Brings the month's budget requirement up to date with its payroll records. Returns the budget row (with its invoice number), or
 * { skipped: "decided" } when the request has already been approved or rejected, or { skipped: "no records" } when there are none.
 */
export async function syncPayrollRequest({ month, year, profile }) {
  const period = payrollPeriodKey(month, year);
  const all = await fetchAll("finance_payroll");
  const records = all
    .filter((r) => String(r.month).toLowerCase() === String(month).toLowerCase() && Number(r.year) === Number(year))
    .sort((a, b) => String(a.staffName || "").localeCompare(String(b.staffName || "")));
  if (!records.length) return { skipped: "no records" };

  const total = records.reduce((sum, r) => sum + (Number(r.netNPR) || 0), 0);
  const lines = records.map((r) => `${r.staffName || "Unnamed"}: NPR ${money(r.netNPR)}`);
  const body = {
    title: `Payroll · ${month} ${year}`,
    category: "Payroll",
    quantity: `${records.length} ${records.length === 1 ? "person" : "people"}`,
    notes: `Net pay for ${month} ${year}, one line a person:\n${lines.join("\n")}`,
    urgency: "Medium",
    amountNPR: Math.round(total),
    region: "nepal",
  };

  // a declined request does not count: a month whose request was rejected gets a new one (migration 0082)
  const { data: existing, error } = await supabase
    .from("budget_requests").select("id,status").eq("payroll_period", period).neq("status", "Rejected").maybeSingle();
  if (error) throw error;

  if (!existing) {
    return insertRow("budget_requests", {
      ...body,
      type: "requirement",
      status: "Pending",
      payrollPeriod: period,
      requestedBy: profile?.name || "Unknown",
      requestedByRole: profile?.displayRole || profile?.role || "",
      requested_by_id: profile?.personId ?? profile?.id ?? null,
    });
  }
  if (existing.status !== "Pending") return { skipped: "decided" };
  return updateRow("budget_requests", existing.id, body);
}

/**
 * Saves a slip's figures onto its payroll record, the way the slip shows them: the lines, the tax, the three totals. Then the month's
 * request follows. `slip` is the modal's values with its computed totals (lib/salarySlip.js slipTotals).
 */
export async function saveSlipRecord({ recordId, slip, profile }) {
  await updateChecked("finance_payroll", recordId, {
    basicNPR: Number(slip.basicSalary) || 0,
    bonusNPR: Number(slip.allowances) || 0,
    overtimeNPR: Number(slip.otSalary) || 0,
    receivableDueNPR: Number(slip.receivableDue) || 0,
    advanceNPR: Number(slip.advance) || 0,
    tdsNPR: Number(slip.computedTax) || 0,
    tdsRatePct: Number(slip.taxRatePct) || 0,
    lateDeductionNPR: Number(slip.leaveDayDeduction) || 0,
    pfDeductionNPR: Number(slip.otherPayment) || 0,
    grossNPR: Number(slip.totalEarnings) || 0,
    totalDeductionsNPR: Number(slip.totalDeductions) || 0,
    netNPR: Number(slip.netSalary) || 0,
    loggedBy: profile?.name || "Unknown",
  });
  return syncPayrollRequest({ month: slip.month, year: slip.year, profile });
}
