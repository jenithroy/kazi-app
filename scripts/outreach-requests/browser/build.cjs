const { createRequire } = require("module");
const fs = require("fs");
const REPO = require("path").resolve(__dirname, "../../..").replace(/\\/g, "/");
const req = createRequire(REPO + "/package.json");
const { build } = req("esbuild");
fs.mkdirSync(__dirname + "/out", { recursive: true });
const here = __dirname.replace(/\\/g, "/");

// Only the modules that would reach the network or the real session are replaced; everything else is the app's real code
// (the Billing page, the Requests tab, the pop-up and its cards, the document card, the shared table and card components, the request client).
const stubs = {
  name: "stubs",
  setup(b) {
    const inRepo = (a) => a.importer.replace(/\\/g, "/").startsWith(REPO + "/src/");
    b.onResolve({ filter: /(^|\/)supabase$/ }, (a) => (a.path.startsWith(".") && inRepo(a) ? { path: here + "/stubs/supabase.js" } : undefined));
    b.onResolve({ filter: /(^|\/)AuthContext$/ }, () => ({ path: here + "/stubs/auth.js" }));
    b.onResolve({ filter: /hooks\/useBillingData$/ }, () => ({ path: here + "/stubs/billingData.js" }));
    b.onResolve({ filter: /lib\/billingWrites$/ }, () => ({ path: here + "/stubs/billingWrites.js" }));
    b.onResolve({ filter: /(^|\/)workerApi$/ }, (a) => (a.path.startsWith(".") ? { path: here + "/stubs/workerApi.js" } : undefined));
    b.onResolve({ filter: /lib\/share\/document\.jsx$/ }, () => ({ path: here + "/stubs/document.jsx" }));
  },
};

build({
  entryPoints: [here + "/entry.jsx"],
  outfile: here + "/out/bundle.js",
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".js": "jsx", ".png": "dataurl", ".svg": "dataurl", ".woff2": "dataurl", ".woff": "dataurl", ".ttf": "dataurl", ".jpg": "dataurl" },
  nodePaths: [REPO + "/node_modules"],
  define: { "process.env.NODE_ENV": '"development"', "import.meta.env": "{}", "import.meta.env.DEV": "true" },
  plugins: [stubs],
  logLevel: "warning",
  sourcemap: false,
}).then(
  () => {
    fs.writeFileSync(here + "/out/index.html", `<!doctype html><html data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="bundle.css"></head><body><div id="root"></div><script src="bundle.js"></script></body></html>`);
    fs.writeFileSync(here + "/out/phone.html", `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#888}iframe{border:0;display:block;background:#fff}</style></head><body><iframe id="f"></iframe><script>
const q = new URLSearchParams(location.search);
const f = document.getElementById("f");
f.style.width = (q.get("w") || "390") + "px";
f.style.height = (q.get("h") || "2000") + "px";
f.src = "index.html#" + q.get("hash");
addEventListener("message", (e) => { if (!e.data || !e.data.report) return; const pre = document.createElement("pre"); pre.id = "report"; pre.hidden = true; pre.textContent = e.data.report; document.body.appendChild(pre); });
</script></body></html>`);
    console.log("built");
  },
  (e) => { console.error(e.message); process.exit(1); },
);
