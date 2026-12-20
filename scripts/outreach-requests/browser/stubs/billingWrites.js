// Billing's writes, reduced to the one the requests flow uses: saving a new quotation puts it in the same in-memory rows.
import { db } from "./supabase.js";

export async function saveDoc({ tab, form, editingId }) {
  await new Promise((r) => setTimeout(r, 40));
  const number = `QT-${String(20 + db.quotations.length).padStart(3, "0")}`;
  const id = `qn-${db.quotations.length}`;
  (window.__saved ??= []).push({ tab, clientName: form.clientName, clientPhone: form.clientPhone, clientAddress: form.clientAddress, note: form.note, id, number, failed: Boolean(window.__saveFail) });
  if (window.__saveFail) return { ok: false, message: window.__saveFail };
  if (!editingId && tab === "quotation") {
    db.quotations.unshift({ id, quotationNumber: number, clientName: form.clientName, status: "Draft", date: "2026-12-20", totalNPR: 95000, currency: "NPR", updatedAt: new Date().toISOString(), items: [] });
  }
  return { ok: true, number, warning: "", id };
}
export const cancelDoc = async () => ({ ok: true });
export const convertToInvoice = async () => ({ ok: true, number: "INV-099" });
export const renumberSeries = async () => ({ ok: true });
export const setDocStatus = async () => ({ ok: true });
export const loadPayments = async () => [];
export const recordPayment = async () => ({ ok: true });
export const deletePayment = async () => ({ ok: true });
