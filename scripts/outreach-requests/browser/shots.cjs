// usage: node shots.cjs "scenario|name|width|height|profile|variants|theme|startPath" ...   (width under 520 is drawn through the phone frame)
const { spawnSync } = require("child_process");
const path = require("path");
for (const spec of process.argv.slice(2)) {
  const [scenario, name, w = "1280", h = "900", profile = "admin", variants = "", theme = "light", startPath = "/billing"] = spec.split("|");
  const r = spawnSync("node", [path.join(__dirname, "shot.cjs"), scenario, startPath, profile, name, w, h, variants, theme], { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  console.log(`${name}: ${/status 0/.test(r.stdout) ? "ok" : r.stdout.slice(0, 200)}`);
}
