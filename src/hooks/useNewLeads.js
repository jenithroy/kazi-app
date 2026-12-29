/**
 * How many leads nobody has looked at yet (status "new"), for the menu: both websites' (migration 0094) and Meta's lead forms.
 * A table this person cannot read, or one that is not there yet, counts as none.
 */
import { useEffect, useState } from "react";
import { subscribe, supabase } from "../lib/db";

const AGAIN = 2 * 60 * 1000;                  // looked at again every two minutes too: not every table is in the live feed
const newIn = (table) => supabase.from(table).select("id", { count: "exact", head: true }).eq("status", "new");

export default function useNewLeads(enabled) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    let timer = 0;
    const load = async () => {
      const answers = await Promise.allSettled([newIn("leads"), newIn("meta_leads")]);
      if (live) setCount(answers.reduce((sum, a) => sum + (a.status === "fulfilled" && !a.value.error ? a.value.count || 0 : 0), 0));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 800); };
    load();
    const offs = ["leads", "meta_leads"].map((c) => subscribe(c, later));
    const every = setInterval(() => { if (!document.hidden) load(); }, AGAIN);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(every);
      offs.forEach((off) => off());
    };
  }, [enabled]);

  return enabled ? count : 0;
}
