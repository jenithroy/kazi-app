# Embroidery engine for the app

The Embroidery screen (`src/screens/digitizer/`) runs **the website's own engine**: the same tracer, stitch engine, file writers and
defaults as `/digitizer` on the site, so a picture gives the same stitches on the phone as in the browser.

How: `entry.js` (here) is glue that does what the page's `useDigitizer.js` does (place the picture, convert it, fit it to the hoop, make
stitches, keep the colour choices, write the file) as plain functions. `build-embroidery-engine.mjs` bundles it with the web repo's
`src/lib/embroidery` and `src/lib/digitizer` into `assets/embroidery/engine.js.txt`. The app loads that text into a hidden WebView
(`src/lib/embroidery/engine-surface.tsx`; an iframe on the web build) and talks to it with messages (`engine-client.ts`).

## When the website's engine changes

```
node scripts/build-embroidery-engine.mjs            # expects the web repo at ../kazi-app (or pass its folder)
```

Commit the new `assets/embroidery/engine.js.txt`. Its first line says which web commit it was built from. It uses the web repo's own
esbuild and clipper-lib, so this repo has no extra dependency. If the page's flow in `useDigitizer.js` changes (not just the engine),
change `entry.js` to match.

## Looking at it without a phone

`expo start --web` with the Supabase variables blank gives the app on mock data; on the web the engine runs in an iframe, so the whole
screen works in a desktop browser (choose a picture with the browser's file chooser, the file downloads).
