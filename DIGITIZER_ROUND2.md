# Digitizer, round 2

Continues `DIGITIZER_STITCHES.md` (round 1: the stitches). Built in December 2026, on the branch `feat/digitizer`, not yet sewn on a machine. What is done and left: `DIGITIZER_STATUS.md`.

The digitizer is our own tool. Its features were chosen by looking at what a professional digitizing program offers; its code, look, patterns, small drawings, letters and texts are ours. Nothing is taken from Hatch, Ink/Stitch or PEmbroider, and no thread maker's chart is included.

## What was added

| Part | What it does | Where |
|---|---|---|
| Saving | An ad blocker stopped a file named `xxx.js`, so no stitch file could be saved. The module is now `singer.js`; the file type is still called XXX. | `src/lib/embroidery/formats/` |
| Layout | Named tabs on the left, stitches always open on the right, player below. The owner chose it on 2026-12-24: it is the only one now, it fills the whole page under the site's bar, and the old layout with its three steps is gone. | `src/components/digitizer/bench/` |
| Patterns | 111 fill patterns, 181 small drawings, stamps, and a maker for a person's own patterns. | `stitch/types/art/`, `PatternMaker.jsx`, `myArt.js` |
| Settings | More settings for each stitch, holes and lines carved into a fill, own underlay, begin and end points. | `StitchSettings.jsx`, `carve.js`, `underlay.js`, `sewing.js` |
| Handling | Copy and paste, copy only the stitching, group, align, measure. | `handle.js`, `useHandle.js` |
| Drawing | Freehand, go on with a line, satin by pairs of points, single stitches, a line sewn there and back. | `draw.js`, `useDraw.js`, `types/pairs.js`, `types/linked.js` |
| Picture | Fill, line or nothing for each colour, join two colours, light and contrast, SVG files as real shapes, files added into a design. | `convert.js`, `svgShapes.js`, `useFiles.js` |
| Words | Move single letters, letters made for thread, own letters, a file for each name of a list. | `threadLetters.js`, `myLetters.js`, `names.js`, `zip.js` |
| Finish | Colour versions, all colours at once, own thread chart, own hoops, hoops put by hand, a stop before a shape, holding line, quilting lines. | `ways.js`, `threadCharts.js`, `myHoops.js`, `hoopings.js`, `around.js` |

## Rules that still hold

- A design made before gives exactly the same stitches (`settings.sewing` 1 or absent). New behaviour is only for new designs or new settings.
- What a person keeps (patterns, letters, hoops, charts) is in the browser's storage on that computer. Patterns, letters and colour versions also travel inside a saved design; hoops and thread charts do not.
- A new kind of thing in the design needs a cleaner in `parseDesign` (`model.js`), so that a damaged file still opens.
- The sheet with every stitch (`testSheet.js`) is laid out for a 150 mm hoop. It has room for 24 fills and 20 lines. After that it needs another row or a bigger hoop; its self-test says so.

## The right side always does something

The owner found that pressing Satin seemed to change nothing. There were two reasons, and rules that keep both away:

- **Nothing chosen means every shape.** After a picture is read nothing is chosen, and a stitch used to count only for the next shape that is drawn. Now a stitch or a pattern goes on all shapes, in one step to undo; with a shape chosen, only on that one. While a new shape is being drawn it is about that shape. One function decides it: `bench/meant.js`.
- **Satin on a shape too wide for one stitch across is sewn in satin rows** (the Wide satin stitch, each row split at 7 mm). It used to be sewn as plain rows without a word. Only by the new sewing rules; designs by the older rules keep their stitches. The page says so under the stitches (`satin-rows`, a warning with `quiet`: it is not listed among the problems of a design).
- **A setting that would do nothing is not shown.** `when` in `stitch/types/index.js` says when a setting counts (the bars of a cutwork only when it has bars, the ends of a line only when it has ends). The self-test parts `shown` and `shownlines` change every setting of every stitch: a shown one must change the stitches, a hidden one must not.
- **The settings are in sight.** The owner's window is about 1536 x 700 (a 1920 x 1080 screen at 125 percent): check the page at that size, not only at 1440 x 900. In a low window the sewing order starts folded (`LOW` in `bench/Bench.jsx`), and it is never higher than its rows need.
- **A design by the older rules says so.** Satin on a wide shape stays plain rows there (old designs keep their stitches), and the right side offers "Use the new stitching".
- **Motifs that run into one another can stand apart** (the setting Gap): the line goes on between them, round corners too.

A card with a small picture in it must be a component of its own, not one made inside another component's render: React then throws the canvas away at every change, and the pictures flicker (the "Logo or photo?" cards did while the picture was moved).

## Checks

- `node src/lib/digitizer/<name>.selftest.mjs`, `node src/lib/embroidery/stitch/types/selftest.mjs <part>`, `node src/lib/embroidery/stitch/wide.selftest.mjs`, `node src/lib/embroidery/formats/selftest.mjs`.
- The bundler does not notice a name that is used but never imported. That broke "Sew a test first" for some hours in this round, so look for undefined names after moving code.
- After a change to the stitch engine: `node kazi-mobile/scripts/build-embroidery-engine.mjs C:/PROJECTS/kazi-app`. The phone app gets it with its next build.

## Not done

- Sewing on a real machine. Sew both test sheets (Help, "Sew a test first") before a real order.
- The comparison with Hatch. It needs a few plain shapes exported from Hatch as `.DST`.
- A photo of a real person, a real phone, a real slow computer.
- Patterns shared with everyone on the site: it needs a new table in the live database.
- Help videos for the new tools.
- A picture cut to a shape other than a box, and an order made by clicking the shapes one after the other.
- Left out on purpose: scanner, sending to a machine by Wi-Fi, `.EMB` files, buttonhole rows, a hoop turned by an angle.
