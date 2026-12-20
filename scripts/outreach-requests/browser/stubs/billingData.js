// What the Billing page reads, from the same in-memory rows the supabase stand-in serves (quotations); the other lists are small fixed ones.
import { useCallback, useEffect, useState } from "react";
import { db, has } from "./supabase.js";

let firstRead = has("billingslow");      // the "billingslow" variant: the first read of the documents takes a few seconds, as on a slow line

const invoices = [
  { id: "i1", invoiceNumber: "INV-031", clientName: "Cedar Clothing", date: "2026-12-10", fiscalYear: "2083/84", status: "Paid", totalNPR: 120000, subtotalNPR: 106200, vatAmountNPR: 13800, currency: "NPR", amountPaid: 120000, region: "uk", items: [] },
  { id: "i2", invoiceNumber: "INV-032", clientName: "Delta Denim", date: "2026-12-12", fiscalYear: "2083/84", status: "Sent", totalNPR: 56500, subtotalNPR: 50000, vatAmountNPR: 6500, currency: "NPR", amountPaid: 0, region: "uk", items: [] },
];

export default function useBillingData() {
  const [state, setState] = useState({ status: "loading" });
  const reload = useCallback(async () => {
    const wait = firstRead ? 4000 : 20;
    firstRead = false;
    await new Promise((r) => setTimeout(r, wait));
    setState({ status: "ready", at: Date.now() });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return {
    invoices: state.status === "ready" ? invoices : [], challans: [],
    quotations: state.status === "ready" ? db.quotations.map((q) => ({ ...q, region: "uk" })) : [],
    inventoryItems: [], customers: [{ id: "c1", name: "Northbound Apparel" }, { id: "c2", name: "Another Client Ltd" }],     // untagged: on screen in either region
    status: state.status, failed: [], reload, addCustomer: () => {},
  };
}
