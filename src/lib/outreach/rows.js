// The first `limit` rows of a list, for the screens that load more as they are scrolled. One request hands out only so many rows (Supabase
// stops at 1,000, outreach_mail_list at 200), so a longer list is read in turns.

/** `read(from, size)` resolves to { rows, total }. Resolves to the same, with up to `limit` rows. */
export async function firstRows(read, limit, step) {
  const rows = [];
  let total = 0;
  while (rows.length < limit) {
    const size = Math.min(step, limit - rows.length);
    const next = await read(rows.length, size);
    rows.push(...next.rows);
    total = next.total;
    if (next.rows.length < size) break;
  }
  return { rows, total };
}
