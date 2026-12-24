# Digitizer: what is done and what is left

State on 2026-12-24, branch `feat/digitizer`. How it works inside is in `DIGITIZER_STITCHES.md` (the stitches) and `DIGITIZER_ROUND2.md` (layout, patterns, tools).

To open it: `npm run dev -- --mode production`, log in, go to `/digitizer`. The plain `npm run dev` has no database settings, so the login fails.

## Decisions

- It runs in the browser only. A server is a later option, in case other computers are too slow.
- It is an original tool. Nothing is taken from another program: no code, patterns, motifs, letters or files. Other software is compared only through the stitch files it exports.
- Designs saved before keep their exact stitches (`settings.sewing`). "Use the new stitching" switches one over.
- The new layout is the only one.

## Done

- **Picture to stitches:** logos and drawings, photos in four styles, fill, line or nothing for each colour, light and contrast, SVG files as real shapes.
- **Stitches:** 34 more kinds than before, each with its own settings, underlay, ties, cuts, and begin and end points. Satin works on shapes of any width.
- **Patterns:** 111 fill patterns, 181 small drawings, stamps, and a maker for a person's own patterns.
- **Drawing and editing:** freehand, satin by pairs of points, single stitches, cut, join, copy, group, align, measure, borders and frames.
- **Words:** fonts, letters made for thread, own letters, moving single letters, one file for each name of a list.
- **Finish:** colour versions, own thread chart, own hoops, stops, holding and quilting lines, sewing order, test sheets.
- **Files:** saving works again, also with an ad blocker. DST, PES, EXP, JEF, VP3 and XXX were saved in Firefox.
- **Layout:** the whole page, tools on the left, stitches always open on the right. Every stitch and setting on the right changes something that can be seen.
- **Phone app:** its copy of the engine is rebuilt. It goes live with the next app build.

## Left

1. **Match the stitching with Hatch Embroidery.** Needs about 20 small `.DST` exports of known shapes, changing one setting at a time, and the same logo and photo converted there. Then measure density, stitch length, underlay, pull compensation, corners, ties and cuts, and tune our own rules. Plain fills, satin and underlay should come very close. Picture conversion and fancy fills will be similar, not identical.
2. **Sew on a real machine.** Nothing has been sewn yet. First both test sheets (Help, "Sew a test first"), then both versions side by side on the same cloth. Do this before any real order.
3. **Go live.** Merge this branch, and make a new build of the phone app.

## Not tested

- A photo of a real person, a real phone, a real slow computer.
- The fonts of the computer in Chrome: they load very slowly on the laptop used, and that test timed out.
- The page behind the real login. The tests ran on a copy of the page without it.

## Not built

- A picture cut to a shape other than a box.
- The sewing order set by clicking shapes one after another. Dragging them in the list works.
- Help videos for the new tools.
- Patterns shared with everyone on the site. This needs a new table in the live database, so only after a yes from the owner.
- Left out on purpose: scanner, sending to a machine by Wi-Fi, `.EMB` files, buttonhole rows, a hoop turned by an angle.

## Open questions

- Is it only for the factory, or for paying customers too?
- Which machines, hoops and thread brands does the factory use?
