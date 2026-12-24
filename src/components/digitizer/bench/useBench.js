/**
 * What the page remembers beside the design: which tab is open, whether the files are on show, whether the picture is being placed by hand. The editor below it still works in three
 * modes (the picture, the shapes, the stitches being sewn); here nobody has to know them: the mode follows from what is going on. Gives back the same `api`, with `bench` added.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const TABS = ["picture", "draw", "patterns", "words", "shape", "colours", "hoop"];

export function useBench(api, stageRef) {
  const [files, setFiles] = useState(false), [placing, setPlacing] = useState(false), [narrow, setNarrow] = useState(false), [low, setLow] = useState(false), [focus, setFocus] = useState(0);
  const { mode, sim, stitches, selection, prefs, setPrefs, setMode, setCrop, setTool, stopSim } = api;
  const tab = prefs.benchTab === undefined ? "picture" : prefs.benchTab, openTab = useCallback((id) => setPrefs({ benchTab: id }), [setPrefs]);

  const imported = !!stitches && !!stitches.imported, watching = sim.playing || sim.pos != null;
  const want = imported || watching || (files && !!api.design.settings?.split) ? "stitches" : "design";
  useEffect(() => {
    if (placing) { if (mode !== "picture") setPlacing(false); return; } // (something else was asked for: the picture stays where it is)
    if (mode !== want) setMode(want);
  }, [placing, mode, want, setMode]);

  // A shape chosen while the sewing is being watched: the person wants to change it.
  const before = useRef(selection);
  useEffect(() => {
    if (selection !== before.current && selection.length && watching && !imported) stopSim();
    before.current = selection;
  }, [selection, watching, imported, stopSim]);

  const { pictureCount, textRequest } = api;
  useEffect(() => { if (pictureCount) { openTab("picture"); setFiles(false); } }, [pictureCount, openTab]);
  useEffect(() => { if (textRequest) { openTab("words"); setFiles(false); setFocus((n) => n + 1); } }, [textRequest, openTab]);

  const place = useCallback((crop = false) => { stopSim(); setPlacing(true); setTool("select"); setCrop(crop); setMode("picture"); }, [stopSim, setTool, setCrop, setMode]);
  const placed = useCallback(() => { setPlacing(false); setCrop(false); setMode("design"); }, [setCrop, setMode]);

  const bench = useMemo(() => ({ tab, openTab, files, setFiles, placing, place, placed, watching, imported, narrow, setNarrow, low, setLow, focus }), [tab, openTab, files, placing, place, placed, watching, imported, narrow, low, focus]);
  return {
    ...api,
    bench,
    setTool: (t) => { if (watching) stopSim(); if (placing) placed(); setTool(t); },
    setCrop: (yes) => (yes ? place(true) : placed()),
    startPicking: () => { if (watching) stopSim(); api.startPicking(); },
    startTracing: () => { if (watching) stopSim(); api.startTracing(); },
    // Making it as big as the hoop changes its size: afterwards all of it is shown.
    fitToHoop: async () => { await api.fitToHoop(); setTimeout(() => stageRef.current?.fitHoop(), 80); },
  };
}
