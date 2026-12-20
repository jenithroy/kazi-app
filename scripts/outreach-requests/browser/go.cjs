// usage: node go.cjs [--build] "name|path|profile|variants|theme" ...   runs each scenario in headless Chrome and prints its steps
const { spawnSync } = require("child_process");
const path = require("path");
const args = process.argv.slice(2);
if (args[0] === "--build") {
  args.shift();
  const b = spawnSync("node", [path.join(__dirname, "build.cjs")], { encoding: "utf8" });
  console.log((b.stdout + b.stderr).trim());
  if (b.status !== 0) process.exit(1);
}
let failed = 0;
for (const spec of args) {
  const [name, startPath = "/billing", profile = "admin", variants = "", theme = "light"] = spec.split("|");
  const r = spawnSync("node", [path.join(__dirname, "run.cjs"), name, startPath, profile, variants, theme], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  const lines = (r.stdout || "").split("\n");
  console.log(`=== ${spec}`);
  for (const line of lines) {
    if (/^(---- |confirms:|downloads:|\[\]$|$)/.test(line)) continue;
    if (/^\s+LOG /.test(line) && /Future Flag|act\(/.test(line)) continue;
    console.log(line.slice(0, 400));
  }
  if (/FAIL|NO REPORT|not ok/.test(r.stdout || "")) failed += 1;
}
console.log(failed ? `${failed} scenario(s) with problems` : "ALL SCENARIOS OK");
