// usage: node run.cjs <scenario> <startPath> <profile> [variants] [theme]    (WIN=1280,1000 sets the window)
const { spawnSync } = require("child_process");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE = require("path").join(require("os").tmpdir(), "kazi-requests-browser-profile");
const fs = require("fs");
const path = require("path");
const here = __dirname;
const [scenario, startPath = "/billing", profile = "admin", variant = "", theme = "light"] = process.argv.slice(2);
const hash = encodeURIComponent(`${scenario}|${startPath}|${profile}|${variant}|${theme}`);
const base = "file:///" + here.replace(/\\/g, "/") + "/out/";
const url = process.env.PHONE ? `${base}phone.html?w=${process.env.PHONE}&h=${process.env.PHONE_H || 2200}&hash=${hash}` : `${base}index.html#${hash}`;
const dom = path.join(here, "out", `dom-${scenario}.html`);
const r = spawnSync(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--window-size=" + (process.env.PHONE ? "520," + (process.env.PHONE_H || 2200) : process.env.WIN || "1280,1000"),
  "--user-data-dir=" + PROFILE, "--virtual-time-budget=" + (process.env.BUDGET || "90000"), "--run-all-compositor-stages-before-draw",
  "--dump-dom", url,
], { encoding: "utf8", timeout: 170000, maxBuffer: 64 * 1024 * 1024 });
fs.writeFileSync(dom, r.stdout || "");
const m = /<pre id="report"[^>]*>([\s\S]*?)<\/pre>/.exec(r.stdout || "");
if (!m) { console.log("NO REPORT. status", r.status, "signal", r.signal, "stderr:", (r.stderr || "").slice(0, 600)); process.exit(1); }
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const report = JSON.parse(decode(m[1]));
let bad = 0;
for (const s of report.results) {
  if (s.status !== "ok") bad += 1;
  console.log(`[${s.status}] ${s.name}${s.note ? "\n      " + s.note : ""}`);
  for (const l of s.logs) console.log("      LOG " + l.slice(0, 300));
}
console.log("---- last logs ----");
console.log(report.logsTail.filter((l) => !/Future Flag/.test(l)).slice(-14).join("\n"));
console.log("---- writes ----");
console.log(JSON.stringify(report.writes).slice(0, 700));
console.log("confirms:", JSON.stringify(report.confirms).slice(0, 900));
console.log("downloads:", JSON.stringify(report.downloads).slice(0, 600));
console.log(bad ? `${bad} step(s) not ok` : "all steps ok");

