// usage: node shot.cjs <scenario> <startPath> <profile> <name> [width] [height] [variants] [theme] [budget]
const { spawnSync } = require("child_process");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE = require("path").join(require("os").tmpdir(), "kazi-requests-browser-profile");
const path = require("path");
const here = __dirname;
const [scenario, startPath = "/billing", profile = "admin", name = "shot", w = "1280", h = "900", variant = "", theme = "light", budget = "40000"] = process.argv.slice(2);
const hash = encodeURIComponent(`${scenario}|${startPath}|${profile}|${variant}|${theme}`);
const base = "file:///" + here.replace(/\\/g, "/") + "/out/";
const phone = Number(w) < 520;
const url = phone ? `${base}phone.html?w=${w}&h=${h}&hash=${hash}` : `${base}index.html#${hash}`;
const out = path.join(here, "out", `${name}.png`);
const r = spawnSync(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", `--window-size=${phone ? 520 : w},${h}`,
  "--user-data-dir=" + PROFILE, "--virtual-time-budget=" + budget, "--run-all-compositor-stages-before-draw",
  "--screenshot=" + out, url,
], { encoding: "utf8", timeout: 120000 });
console.log("status", r.status, out, (r.stderr || "").split("\n").filter((l) => /error|fail/i.test(l)).slice(0, 3).join(" | "));
