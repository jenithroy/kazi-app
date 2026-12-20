import { useCallback, useMemo, useState } from "react";
import { Avatar, Icons, hueFromName } from "../ui";
import { EmptyNote, Tile } from "../bento/Bento";
import DataTable, { TwoLine } from "../table/DataTable";
import { FindBar } from "../filters/FilterMenu";
import useFilters from "../filters/useFilters";
import useWorkersData from "../../hooks/useWorkersData";
import { Strip, useStrip } from "./parts";
import WorkerCard from "./WorkerCard";
import { PIECE_STAGES, dayText, isActiveWorker, usualWork } from "../../lib/pieceWork";
import { stageShort } from "../../lib/production";
import { plural } from "../../lib/employees";

const nameOf = (w) => String(w?.name || "").trim() || "Unnamed";
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: "base" });
/** Active first, then by name. */
const order = (rows) => rows.slice().sort((a, b) => (isActiveWorker(b) - isActiveWorker(a)) || byName(a, b));

/** Who is listed: Active | Inactive | All and what was typed in the search (name, phone, notes, the steps they do). */
function pick(rows, { status, query }) {
  const q = String(query || "").trim().toLowerCase();
  return rows.filter((w) => {
    if (status === "active" && !isActiveWorker(w)) return false;
    if (status === "inactive" && isActiveWorker(w)) return false;
    if (!q) return true;
    return [w.name, w.phone, w.notes, usualWork(w)].some((v) => String(v || "").toLowerCase().includes(q));
  });
}

function columnsFor() {
  return [
    {
      id: "who", label: "Worker", grow: true, min: 200, max: 400, sort: (w) => nameOf(w).toLowerCase(),
      render: (w, { dropped }) => (
        <TwoLine
          lead={<Avatar name={nameOf(w)} src={null} hue={hueFromName(nameOf(w))} size={30} />}
          main={nameOf(w)}
          sub={[usualWork(w), dropped.has("status") && !isActiveWorker(w) ? "Inactive" : ""].filter(Boolean).join(" · ")}
        />
      ),
    },
    {
      id: "phone", label: "Phone", width: 150, drop: 3, sort: (w) => String(w.phone || "").toLowerCase(),
      render: (w) => (w.phone ? <span className="em-plain">{w.phone}</span> : <span className="dt-dim">—</span>),
    },
    {
      id: "added", label: "Added", width: 150, drop: 4, first: "desc", sort: (w) => w.createdAt || "",
      render: (w) => (w.createdAt
        ? <span className="em-lines"><b>{dayText(w.createdAt)}</b>{w.createdBy ? <span>by {w.createdBy}</span> : null}</span>
        : <span className="dt-dim">—</span>),
    },
    {
      id: "status", label: "Status", width: 92, drop: 2, sort: (w) => (isActiveWorker(w) ? 0 : 1),
      render: (w) => (isActiveWorker(w) ? <span className="kb-tag kb-tag--good">Active</span> : <span className="kb-tag kb-tag--bad">Inactive</span>),
    },
  ];
}

/**
 * The people paid per piece, as a pane of its own under the team on the Employees page: a search and a Filters button (Active | Inactive |
 * All, and the step they work at), a table that opens each worker in a card, and "Add worker". They are not employees: they do not sign in
 * and have no position, pay or hours here; the price of a piece is set per order when work is handed over in Production (migration 0085).
 *
 * Everyone who can edit Employees or Production can add and change workers (the database says so too: `canEdit` is only the page's
 * courtesy). `canSeeWork` is whether the viewer may read piece work, which the worker's card lists. When the database has no workers
 * table yet the pane says so and the team above works as before.
 */
export default function WorkersSection({ canEdit, canSeeWork }) {
  const { rows, state, stale, reload, patch, drop } = useWorkersData();
  const [status, setStatus] = useState("active");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [strip, offer, clearStrip] = useStrip();

  const ready = state === "ready";
  const counts = useMemo(() => ({
    active: rows.filter(isActiveWorker).length,
    inactive: rows.filter((w) => !isActiveWorker(w)).length,
    all: rows.length,
  }), [rows]);

  const searched = useMemo(() => pick(rows, { status, query }), [rows, status, query]);
  const filterDefs = useMemo(() => [
    {
      id: "view", label: "Which workers", kind: "chips", controlled: { value: status, set: setStatus },
      options: [
        { value: "active", label: "Active", count: counts.active },
        { value: "inactive", label: "Inactive", count: counts.inactive },
        { value: "all", label: "All", count: counts.all },
      ],
    },
    {
      id: "step", label: "Works at", kind: "chips", test: (w, v) => (w.stages || []).includes(v),
      options: [{ value: "", label: "Any step" }, ...PIECE_STAGES.map((s) => ({ value: s, label: stageShort(s) }))],
    },
  ], [status, counts]);
  const tf = useFilters(filterDefs, searched);
  const { clear: clearFilters } = tf;
  const list = useMemo(() => order(tf.rows), [tf.rows]);
  const filtered = Boolean(query) || tf.count > 0;
  const columns = useMemo(columnsFor, []);

  const openRow = openId ? rows.find((w) => w.id === openId) || null : null;
  // a worker who has gone (deleted by somebody else) closes their card
  if (openId && ready && !openRow) setOpenId(null);

  const afterSaved = useCallback(async (res) => {
    if (res.unchanged) return;
    patch(res.row);
    await reload();
    offer(`Saved ${nameOf(res.row)}.`);
  }, [patch, reload, offer]);

  const afterCreated = useCallback(async (res) => {
    patch(res.row);
    setStatus(res.row.status === "Inactive" ? "inactive" : "active");
    setQuery("");
    clearFilters();
    await reload();
    offer(`Added ${nameOf(res.row)}. Hand them work from an order's card in Production.`);
  }, [patch, reload, offer, clearFilters]);

  const afterRemoved = useCallback(async (w) => {
    drop(w.id);
    await reload();
    offer(`Deleted ${nameOf(w)}.`);
  }, [drop, reload, offer]);

  const note = ready
    ? filtered ? `${list.length} of ${counts[status]}` : `${counts.active} active${counts.inactive > 0 ? ` · ${counts.inactive} inactive` : ""}`
    : undefined;

  return (
    <>
      <Tile
        area="workers"
        icon={<Icons.Production size={14} sw={1.8} />}
        title="Workers"
        note={note}
        align="top"
        loading={state === "loading"}
        className="em-pane em-workers"
      >
        <p className="em-note em-note--lead">Paid per piece, not a salary. They do not sign in: they are handed Cutting, Stitching or Finishing from an order's card in Production, at the price set for that order.</p>

        {state === "missing" ? (
          <div className="dt-empty">
            <EmptyNote icon={<Icons.Production size={22} sw={1.5} />}>Workers are not switched on in the database yet. The update 0085_piece_workers.sql has to be applied first.</EmptyNote>
          </div>
        ) : state === "error" ? (
          <div className="dt-empty">
            <EmptyNote icon={<Icons.Alert size={22} sw={1.5} />}>The workers could not load.</EmptyNote>
            <div className="em-retry"><button type="button" className="kb-btn kb-btn--ghost" onClick={reload}>Try again</button></div>
          </div>
        ) : (
          <>
            <span className="em-sr" role="status">{ready ? `${list.length} of ${counts[status]} ${plural(counts[status], "worker", "workers")} shown` : ""}</span>
            <div className="em-tools fn-barrow">
              <FindBar
                filters={tf} value={query} onChange={setQuery} placeholder="Search workers" name="workers"
                label="Search workers by name, phone, notes or the step they do"
              />
              {canEdit && (
                <button type="button" className="kb-btn kb-btn--primary em-newbtn em-tools-add" disabled={!ready} onClick={() => setCreating(true)}>
                  <Icons.Plus size={13} sw={2.2} aria-hidden="true" /> Add worker
                </button>
              )}
            </div>
            {!canEdit && <p className="em-note">View only. Adding or changing workers needs edit rights on Employees or Production.</p>}
            {stale && <p className="em-note" role="status">{stale}</p>}

            {ready && list.length === 0 ? (
              <div className="dt-empty">
                <EmptyNote icon={<Icons.Production size={22} sw={1.5} />}>
                  {counts.all === 0
                    ? "No workers yet. Add the people who are paid per piece: cutters, stitchers and finishers."
                    : filtered ? "Nobody matches that." : status === "inactive" ? "Nobody is inactive." : "Nobody is active."}
                </EmptyNote>
              </div>
            ) : (
              <DataTable
                label="Workers"
                rows={list}
                rowKey={(w) => w.id}
                columns={columns}
                onOpen={(w) => setOpenId(w.id)}
                rowLabel={(w) => `Open ${nameOf(w)}, ${usualWork(w)}, ${isActiveWorker(w) ? "active" : "inactive"}`}
                activeKey={openId || undefined}
              />
            )}
            <Strip strip={strip} onClose={clearStrip} />
          </>
        )}
      </Tile>

      {openRow && (
        <WorkerCard
          key={openRow.id} row={openRow} workers={rows} canEdit={canEdit} canSeeWork={canSeeWork}
          onSaved={afterSaved} onRemoved={afterRemoved} onClose={() => setOpenId(null)}
        />
      )}
      {creating && (
        <WorkerCard key="new" row={null} workers={rows} canEdit={canEdit} canSeeWork={false} onCreated={afterCreated} onClose={() => setCreating(false)} />
      )}
    </>
  );
}
