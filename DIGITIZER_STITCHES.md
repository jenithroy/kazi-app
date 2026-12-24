# Digitizer: every stitch and tool (build plan)

Approved 2026-12-23: browser only, built and tested on the owner's laptop first. Earlier work and the reasons behind the
current engine are in `DIGITIZER_PLAN.md` and `src/lib/embroidery/README.md`.

**Goal:** the Digitizer offers the stitch types, picture tools and editing tools of a full desktop digitizing program, in the
browser, and stays usable on a computer much slower than the one it was built on.

**Architecture:** every new stitch is a small module: a shape and its settings go in, a needle path comes out. A registry lists
them, and the settings panel is drawn from the same list, so a stitch is added in one place. The stitches the engine already had
(auto, tatami, satin, running, bean) keep their own code and must give the same result as before.

**Tech stack:** plain ES modules, `clipper-lib`, Web Workers, React 18, Canvas 2D (WebGL for the thread preview). No new packages.

## Rules for all of it

- Original work: our own names, patterns, motifs, icons and code. Nothing from Hatch goes in: no code, artwork, motif or font
  files, help text or decompiled output. Nothing from Ink/Stitch or PEmbroider either (licences).
- `src/lib/embroidery` has no DOM, React or Node imports.
- A design made before this change gives exactly the same stitches (checked by fingerprint).
- No stitch over 12.1 mm in any file. No crowded needle holes on the test shapes. A dense fill covers at least 93% of its shape.
- A 300 mm photo is stitched in under 15 s on the build laptop. Changing one shape does not stitch the others again.
- Settings from a damaged file are held to a safe range, so no value can make the engine run for ever.
- Nothing is committed until the owner asks.

## Most likely to go wrong (each has a test)

1. A shape too small or thin for the chosen stitch: it is still sewn (plainly) or a message says why not. Never silently empty.
2. A shape with holes, or cut in two by a hole: no stitch lies across the hole.
3. A design saved with a stitch type this version does not know: opens, and is sewn as "auto".
4. A shape scaled or turned after its settings were chosen: spacing stays in real millimetres.
5. The same design stitched twice, or after undo: identical stitches.

## Files

New folder `src/lib/embroidery/stitch/types/`:

| File | What it holds |
|---|---|
| `index.js` | the registry: `FILL_STITCHES`, `LINE_STITCHES`, `fillStitch(id)`, `lineStitch(id)`, `settingsFor(type, own)`; `when` on a setting says when it counts, and the panel leaves it out otherwise |
| `region.js` | `Region`: is a point inside, where does a line cross the edge, cut a line to the shape, find a way through it |
| `sweep.js` | joins cut rows into as few continuous paths as possible |
| `rows.js` | zigzag, wide satin, embossed, gradient, feathered, hand look, raised |
| `rings.js` | contour, spiral, ripple |
| `flow.js` | radial, curved, turning |
| `lattice.js`, `graph.js` | nets and line patterns, cross stitch; a way along every line of a net without lifting the needle |
| `meander.js` | stipple |
| `motif.js` | motif fill, knots |
| `lines.js` | backstitch, stem, zigzag, square, blanket, motif, knots, thick and thin, double, raised satin |
| `cloth.js` | sewn in steps, with a stop of the machine between them: appliqué, cutwork, cords; and buttonholes |
| `art/*.js` | our own patterns and motifs, as numbers |
| `samples.js` | the small sewn picture of each stitch for the gallery |
| `selftest.mjs` | the checks for all of them, and for the stitch memory |

New folder `src/lib/embroidery/stitch/photo/`: a picture sewn as a photograph. `picture.js` (the picture on the cloth, and choosing threads for it), `threads.js`,
`oneline.js`, `lines.js`, `cross.js` (the four styles), `rows.js`, `index.js` (the list of styles and their settings), `selftest.mjs`.

Beside them: `stitch/memory.js` (what has not changed is not stitched again), `stitch/threadPicture.js` (stitches drawn as thread, for samples and
photo previews), `lib/digitizer/areas.js` (the areas of a picture, for picking them). On the page: `StitchPicker.jsx`, `StitchSettings.jsx`, `PickBar.jsx`,
`PhotoPanel.jsx`, `usePhoto.js`, `threadGL.js` (threads drawn by the graphics card).

Editing (step 11). In `lib/digitizer/`: `points.js` (points and curves of an outline), `shapes.js` (join, cut out, knife, borders, backing), `lettering.js` (words on an arc, a circle, a
wave, a drawn line, or in a form), `glyphs.js` (outlines of drawn letters), `cloth.js` (pieces of cloth, holes and cords under the stitches; what to do at each stop; the drawing for a
cutting machine). In the engine: `corners.js` (satin round corners), `paint.js` (cloth in pictures of thread). On the page: `stagePoints.js`, `stageKnife.js`, `usePoints.js`, `useShapes.js`,
`PointsBar.jsx`, `KnifeBar.jsx`, `ShapeTools.jsx`, `TextShape.jsx`, `FontField.jsx`. Checks: `shapes`, `editing`, `lettering` and `cloth.selftest.mjs` beside them, `corners.selftest.mjs`.

Repeats and frames (step 12). In `lib/digitizer/`: `repeats.js` (copies mirrored, in a ring, in rows, along a line), `frames.js` (the forms of frames and the places of ornaments),
`around.js` (borders, frames, ornaments, backgrounds: every piece keeps what it was made from, so its settings come back and a frame follows the words in it). On the page:
`FrameSettings.jsx`. Checks: `repeats` and `around.selftest.mjs`.

Letters (step 12). `stitch/branch.js` (one way through all the columns of a letter without a cut), `stitch/bare.js` (satin for what the columns leave bare), `stitch/word.js` (a word is
sewn all alike: all satin, or all filled). They are used when the design says `settings.sewing: 2`, which every new design does; a design that was saved before is sewn as it always was.
Checks: `letters.selftest.mjs`.

Strokes of a logo (step 14). `stitch/strokes.js` looks for the shapes of a flat picture that are strokes (letters, rings, outlines, petals) and sews them as satin when the columns cover them well;
the letters of a word, and shapes that look alike and stand side by side, are judged together, the thinnest petal of a flower with the others. `geometry/gaps.js` measures how tight the gaps of a shape are and opens small holes.
`trace/fringes.js` removes false slivers that a small or compressed picture leaves on the border of two colours. Checks: `strokes.selftest.mjs`, part 8b of `trace/selftest.mjs`.

Way of the needle (step 13). `stitch/sections.js` (rows sewn part by part, with the way from one part to the next hidden under rows that come later), `stitch/reading.js` (the order letters
are read in), `stitch/density.js` (more or less thread for the whole design), `stitch/presets.js` (15 kinds of cloth, with advice on backing, topping and needle). On the page:
`threadGL.js` (the preview on the graphics card).

A design bigger than the hoop (step 13). `lib/digitizer/hoopings.js` (the parts, their overlap and the crosses that line them up), `stitch/window.js` (what of a shape falls in one part),
`lib/digitizer/sheet.js` (the production sheet, with a page for each hooping). On the page: `useHoopings.js`, `HoopParts.jsx`, `stageHoopings.js`. Checks: `hoopings.selftest.mjs`.

Slow computers (step 14). `lib/embroidery/steps.js`: long work is cut into steps, so the workers can say how far they are and give up a job that a newer one overtook. `progress.js` and
`WorkSign.jsx` show it. A new picture is looked at once, quickly, before the one real reading (`lookAt` in `trace/index.js`). Both workers start as soon as the page is open. Checks:
`worker.selftest.mjs`.

A first sewing test (step 14). `lib/digitizer/testSheet.js` makes two designs for a 150 x 150 mm hoop: one for the settings of the machine and the cloth (density, pull, thin lines, small letters)
and one with every stitch. They open from the help, under "Sew a test first". Checks: `testSheet.selftest.mjs`.

The phone (step 14). The app runs this engine in a hidden page: after a change here, build its copy with `node kazi-mobile/scripts/build-embroidery-engine.mjs C:/PROJECTS/kazi-app`
(any path to this repo). `kazi-mobile/scripts/embroidery/entry.js` does there what `useDigitizer.js` does on the page, and has to be changed with it: a quick look, one reading, `outlineText` for words.

Other checks. `stitch/checks.selftest.mjs` (what a person is told about a finished design), `lib/digitizer/areas.selftest.mjs` (areas picked in a picture).

Stops: a stitch that needs a person (`steps(settings)` in its type) is cut into steps; the engine sews everything that needs no hand first, then stops once for all pieces that wait, and
`generate` returns `stops`. In a file a stop is a stop where the format has one (JEF, PES, U01), and a change to the same thread in the others (DST, EXP, VP3, XXX), which halts those machines.

A fill type is `{ id, label, hint, dense, uses, params, make(shape, s, ctx) }`, where `make` returns
`[{ pts, join, connectMax, kind }]` in sewing order. A line type is `{ id, label, hint, params, make(line, closed, s, ctx) }`,
where `make` returns needle points. A parameter is `{ key, label, kind: "number" | "choice" | "toggle" | "art", ... }`. Settings
are kept in the object under `fill.params[id]` and `stroke.params[id]`, so switching stitch and back loses nothing.

## Steps

- [x] 1. Fingerprints of today's stitches; `Region`, `linkRows`, the registry, and the hook in `engine.js`
- [x] 2. Row fills
- [x] 3. Ring fills
- [x] 4. Direction fills
- [x] 5. Nets, cross stitch, stipple, motif, knots
- [x] 6. Lines
- [x] 7. The panel: a gallery with a real sample of each stitch, and settings drawn from the registry
- [x] 8. Only changed shapes are stitched again
- [x] 9. Picture tools: click a part of the picture to make it a fill, a fill without holes, satin, an outline or a centre line
- [x] 10. Photo styles: several colours, one continuous thread, satin rows, cross stitch
- [x] 11. Editing: move points, join and cut shapes, offsets, turning lines, curved lettering, applique, cutwork, buttonholes
- [x] 12. Repeats and frames: mirror, ring, grid, along a line; frames, ornaments, monograms; better satin letters for new designs
- [x] 13. More fabrics, fuller production sheet, thread preview on the graphics card
- [x] 14. Speed test with the processor held to a quarter, a test sheet to sew, help pages, the mobile app's copy of the engine

Each step ends with its own checks passing, the old checks still passing, and a look at the drawn result.
