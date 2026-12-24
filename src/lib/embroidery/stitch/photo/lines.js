/**
 * A photograph as satin rows: lines a few millimetres apart that swell where the picture is dark and thin to a single thread where it is light.
 */

/** The middle lines: a point for every stitch with the direction across them, straight, waved, or one spiral from the middle. */
function middles(box, s) {
  const step = s.step / 2, out = [], cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2, r = Math.hypot(box[2] - box[0], box[3] - box[1]) / 2;
  if (s.way === "spiral") {
    const line = [];
    for (let a = 0; ; ) { const R = (s.gap * a) / (2 * Math.PI); if (R > r) break; line.push([cx + R * Math.cos(a), cy + R * Math.sin(a), Math.cos(a), Math.sin(a)]); a += step / Math.max(0.7, R); }
    return [line];
  }
  const a = (s.angle * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), wave = s.way === "waves" ? 1 : 0;
  // (as many whole rows as fit, so that the first and the last lie against the edge and not across it)
  const tall = Math.abs(uy) * (box[2] - box[0]) + Math.abs(ux) * (box[3] - box[1]), fit = Math.max(1, Math.round(tall / s.gap)), gap = tall / fit, n = Math.ceil(r / gap) + 2 * wave, off = fit % 2 ? 0 : 0.5, long = gap * 9, high = gap * 1.2;
  for (let k = -n; k <= n; k++) {
    const line = [];
    for (let u = -r; u <= r; u += step) {
      const w = wave * high * Math.sin((u * 2 * Math.PI) / long), t = wave * high * ((2 * Math.PI) / long) * Math.cos((u * 2 * Math.PI) / long), v = (k + off) * gap + w, l = Math.hypot(1, t);
      line.push([cx + ux * u - uy * v, cy + uy * u + ux * v, (-ux * t - uy) / l, (-uy * t + ux) / l]);
    }
    out.push(line);
  }
  return out;
}

export function lightLines(pic, rings, s, inside, box) {
  const most = s.gap * (s.widest / 100), low = s.leave / 100, bend = 2 ** (-s.weight / 50), runs = [];
  let run = [], left = false, back = false;
  const cut = () => { if (run.length > 2) runs.push(run); run = []; };
  /** From the middle of a row as far across it as the shape goes. */
  const reach = (x, y, dx, dy) => {
    if (inside(x + dx, y + dy)) return [x + dx, y + dy];
    let a = 0, b = 1;
    for (let k = 0; k < 6; k++) { const m = (a + b) / 2; if (inside(x + dx * m, y + dy * m)) a = m; else b = m; }
    return [x + dx * a, y + dy * a];
  };
  for (const line of middles(box, s)) {
    // along one row and back along the next
    const pts = [];
    for (const [x, y, nx, ny] of line) {
      if (!inside(x, y)) { pts.push(null); continue; }
      const d = pic.dark(x, y, s.gap * 0.8);
      pts.push(d < 0 ? null : [x, y, nx, ny, d <= low ? -1 : most * ((d - low) / (1 - low)) ** (1.3 * bend)]);
    }
    if (back) pts.reverse();
    let since = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p || (p[4] < 0 && s.pale === "nothing")) { if (run.length) cut(); continue; }
      const [x, y, nx, ny, w] = p;
      if (w < 0.7) {
        // a single thread
        const q = run[run.length - 1], d = q ? Math.hypot(x - q[0], y - q[1]) : 9;
        if (d >= 2.2 || since) { if (d > 6 && q) cut(); run.push([x, y]); }
        since = 0;
        continue;
      }
      since = 1;
      left = !left;
      const h = (w / 2) * (left ? 1 : -1), to = reach(x, y, nx * h, ny * h), q = run[run.length - 1];
      if (q && Math.hypot(to[0] - q[0], to[1] - q[1]) > 7) {
        if (Math.hypot(x - q[0], y - q[1]) > s.gap * 2.5) cut();
      }
      run.push(to);
    }
    if (s.way !== "spiral") back = !back;
  }
  cut();
  return runs;
}
