/**
 * Putting finished orders away and bringing them back (migration 0067).
 *
 * One call to `archive_orders()` in the database, which only touches closed orders and only for someone who may edit
 * orders. It answers with how many orders really changed: an order already in the state asked for is not counted, so
 * a bulk archive of a list somebody else has just archived says so instead of pretending.
 */
import { supabase } from "../supabase";
import { logWrite } from "./activity";

/** Archive (`archive` true) or bring back the orders with these ids. Resolves to how many changed. */
export async function archiveOrders(ids, archive = true) {
  if (!ids.length) return 0;
  const { data, error } = await supabase.rpc("archive_orders", { p_ids: ids, p_archive: archive });
  if (error) throw error;
  ids.forEach((id) => logWrite("orders", archive ? "archive" : "unarchive", id));
  return Number(data) || 0;
}
