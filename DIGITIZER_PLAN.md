# Digitizer plan: faces and fine details, size, your own threads, stitch types, and selling it

Date: 2026-11-10. Status: **plan only. Nothing in the app was changed.**
Everything measured below was measured on the real converter code, run outside the page, on 15 pictures (your screenshot and 14 free portraits). The test scripts lived in the session's scratch folder, not in the repo, and are gone; three sheets of pictures were saved to `~/Pictures` (section 9.4).
Words used: the **colour layer** is the patchy base the converter makes (flat patches of a few colours). The **fine lines** are the thin lines and dots sewn on top of it. A **needle** is one thread colour on the machine (your "columns").

---

## 0. The short version

1. **Faces.** Your screenshot is a hard case (the face is only 80 pixels wide) but the weakness is general. Of the 15 faces I tried, about half come out as a recognisable "poster" of the person. Four fail badly (your screenshot, an elderly woman with deep wrinkles, a small face in a full-length photo, a pale face with glasses) and three or four are middling (dark skin, children, an extreme close-up). This is my judgement by eye; the one-sheet picture of all the tests is in `~/Pictures` (section 9.4) so you can judge too.
2. **It is not the edge detector.** On your screenshot the line finder found 31 lines at normal settings and 92 at its most sensitive. The converter then threw most of them away and sewed **the same 15 either way**. Three rules after the finder decide this (section 2.3). So "make the edge detection really good" will not help until those rules change. Two other edge finders (Coherent Line Drawing and XDoG) were tried earlier and found the same lines as the current one.
3. **Three cheap changes give a visible gain:** stop throwing the lines away (27 sewn instead of 15 on the screenshot), prepare the picture first with local contrast and sharpening (shapes 57 to 80-171 and lines found 31 to 39-55, with the second eye, nostrils, teeth and beard coming back), and make the face bigger in the design (one sharp photo at 200 mm instead of 100 mm: eye 6 mm to 12 mm wide, lines sewn 36 to 135).
4. **The real fix is to teach the converter what a face is.** Google's free face finder places 478 points on a face (eyes, irises, brows, nose, lips, jaw). It found and placed them to within about 1-2 pixels (by eye) even on your 80-pixel face. A rough test that sewed eyes, brows, nostrils and mouth from those points, on top of today's result, gave a clearly better face on 3 of the 4 pictures I tried (your screenshot and two selfies) and about the same on the fourth, where today's result was already good. It cost 2.5-4 % more stitches.
5. **Size.** The page starts at a 100 mm hoop and fits every picture inside it. All 15 test designs came out about **9 cm on the long side** (85-93 mm), and changing the hoop later does not enlarge the picture. That is the most likely reason your DST files come out small. The fix is "choose the size first" plus a real-size garment preview, built on what your Atelier page already has (section 3).
6. **Your own threads.** Doable. The converter would pick the best set of N threads from the spools the user says they own (N = the machine's needles), paint the design with only those, and print a needle sheet (section 4).
7. **Stitch types.** The converter can sew fill, satin, bean and running lines, but it almost never chooses satin, and it has no thick "border" stitch. The plan makes the choice automatic by default and lets the user override it by shape, by colour or by rule (section 5).
8. **Selling it as a subscription** needs more than settings: accounts, plans, a private copy of the converter code (the repo is public), and checks on the licences of everything we ship (section 6).
9. **Order I recommend:** Phase 1 (size, garment preview, honest controls, stop discarding details, prepare the picture), Phase 2 (your threads), Phase 3 (faces), Phase 4 (stitch types), Phase 5 (selling). Section 7.
10. **What I need from you** is in section 8 (eleven questions; the first is what your operators meant by "manual stitches" and "border"). Section 3.1 also has two things you can do today, with no code, to get a bigger design.
11. **Garments and 3D (asked later the same day).** The Atelier page now has seven garments with 3D models (T-shirt, long-sleeve tee, hoodie, vest, sweatpants, tote, apron) and a way to add more. I found free, commercially usable 3D models (CC BY, credit required) of denim jackets, jeans, polos, caps, a bucket hat, a beanie, a bomber jacket and shirts, plus CC0 denim fabric textures, and put a stitched portrait on a polo, a cap and jeans at true size to show the method works (section 3.4; pictures in `~/Pictures`). The plan adds a flat true-size view and a 3D view (section 3.5). One honest limit: a portrait on a chest or a cap is small, and the preview will show that.

---

## 1. What you asked for, and where it is in this plan

| Your words | What I understood | Where |
|---|---|---|
| "facial details are missing", "all of the facial details, literally all of it" | every part of a face (eyes, brows, nose, mouth, jaw, hair edge) should come through, on any picture of a person, not only this one | 2 |
| "all of the fine details are still very bad", "layer all the fine details perfectly" | the fine lines and small shapes of any picture should be found and actually sewn | 2 |
| "the designs come off really small", "make the whole print bigger" | the DST should be the size the customer needs; size should be a first choice, not a hidden number | 3 |
| "compare it with actual size T-shirts, jeans" like the Atelier page | a preview that shows the stitched design at true size on a garment | 3 |
| "preview the embroidery in actual clothing", "all types of clothing", "3D models and all", "denim", "pull proper 3D models from the internet" | a true-size preview on every garment you make, flat and in 3D, denim looking like denim, with licensed models found for what is missing | 3.3 to 3.5 |
| "enter the colours of threads they have" and the limited "columns" | the user lists their threads; the converter uses only those, within the needle limit | 4 |
| "running stitch", "border stitch 1 cm", "automatic but let users choose" | stitch types picked automatically, with user control of where each goes | 5 |
| "more customizability", "sell a subscription" | more options for the machine and the garment, and what it takes to sell it | 6 |

Note on how I read "columns": I took it as the machine's needles (a machine has 6, 9, 12 or 15). If you meant something else, tell me.

---

## 2. Part A: faces and fine details

### 2.1 What I tested

- **Pictures:** your screenshot (271 x 362 pixels, face about 80 pixels wide) and 14 free portraits from Wikimedia Commons (public domain or Creative Commons): real photographs of people of different ages and skin tones, with glasses and beards, children, selfies and studio shots, 800-960 pixels wide. They are kept outside the repo.
- **How:** the page's own conversion steps in the page's order (find the person, cut out the background, fit to a 100 mm hoop, make the shapes, find the fine lines, make the stitches), default settings, one stage at a time so I could look at each stage. Also the face finder described in 2.5.
- **How I scored:** by eye (picture, colour layer and stitches side by side, all 15), and with numbers (millimetres of each facial part, lines found and sewn in each part, colour error).
- **A lesson about scoring:** my first score (how much tone range each part keeps) said eyes and brows "survive" at 0.8-1.1 even where an eye was visibly missing. So the final test must check shapes, not only tone (section 2.4).

### 2.2 What the converter does with a face today

The same 15 pictures at the default 100 mm hoop:

| | smallest | middle | biggest |
|---|---|---|---|
| Design, long side | 85 mm | 92 mm | 93 mm |
| Face width in the design | 12 mm | 35 mm | 76 mm |
| One eye, width x height | 2.2 x 0.6 mm | 6.4 x 1.8 mm | 14.8 x 4.6 mm |
| Colours used (needles, of 12) | 8 | 10 | 11 |
| Shapes in the whole picture | 57 | 178 | 510 |
| Stitches | 4,500 | 15,700 | 22,600 |

A thread is 0.4 mm wide. So in a typical design an eye is about 16 threads wide and 4-5 threads tall; in the smallest face it is 5 threads wide and 1-2 tall.

**Your screenshot in numbers** (100 mm hoop):

```
 picture 271 x 362 px  ->  design 92 x 92 mm   face 27 x 34 mm
 eye 5.3 x 1.8 mm, iris 2.3 mm across, mouth 9.5 x 5.4 mm

 colours:  8 of the 12 needles used (4 left idle), the whole person in 57 shapes
 fine lines, at normal settings:
   found 31 lines + 2 dots  ->  17 judged "would not show"  ->  15 lines + 1 dot sewn
   (4 of the 15 are whisker/hair lines, so 11 detail lines for the whole picture)
 inside the face:   eyes   3 found, 2 sewn      brows  1 found, 1 sewn
                    nose   1 found, 1 sewn      mouth  3 found, 1 sewn
```

### 2.3 Why the details go missing (seven causes, each measured)

**1. The converter does not know what a face is.** The person finder (Google's MediaPipe, already in the app) labels the whole face, with eyes, brows, lips and stubble inside it, as one "face skin" lump. Every rule that decides what to keep (smallest piece, faintest line, how many colours) treats an eye like a patch of wall.

**2. Lines are found, then thrown away.** After the finder, three rules in `fineObjects` decide what is sewn:
 - a **cap on pieces**: the detail pieces may not exceed 20 % of the number of shapes in the colour layer, and at least 12. Your screenshot has only 57 shapes, so the cap is 12 pieces (plus the 4 whisker lines). *The coarser the base, the fewer details it is allowed.*
 - a **"would not show" rule**: a line is sewn only if a thread of the design lies within 18 colour-units of the line's own colour AND that thread differs from what is under it by 14 or more. On the screenshot 17 of the 31 lines fail this. I did not break down why for each line; the likely cases are a dark lash over dark shadow and a skin-coloured crease over skin.
 - a **limit on threads**: at most 3 threads for details, at most 2 new colours, and a new colour needs 25 mm of line to justify it. The lids and nostrils of one face rarely add up to that.

Proof: at the finder's most sensitive setting (4 times the budget, lower contrast, looser rules) it found 92 lines and 6 dots, and **still 15 lines were sewn.** With the cap lifted as well, 27 were sewn and 42 of 69 were still dropped as "would not show".

**3. The two controls that should help do nothing for photographs.**
 - *Detail slider.* For a photograph in which a person was found (this case) the converter already reads the slider half a step higher (`PHOTO_DETAIL_BOOST` 0.5 in `trace/detail.js`), so anything above 0.5 means the maximum. Moving it from 0.75 to Finest changed the screenshot from 9,806 to 9,827 stitches and left the number of shapes at 57.
 - *Number of colours.* Asking for 12 gave 8 on the screenshot, because colours closer together than a set distance are merged (6 colour-units for photographs). It is a ceiling, not a target.

**4. A face gets about three skin tones, cut into hard patches that do not follow the face.** Lips and eye whites differ from skin only a little, so they merge into it. In your screenshot the right half of the face became one dark slab, the right eye and the nose have no shape of their own, and the mouth is a smear. The same "map of countries" look shows on the wrinkled face.

**5. The picture is read exactly as it is.** A soft, low-contrast or small picture loses its features before anything is traced. Preparing the picture first (screenshot at 100 mm):

| Preparation | Shapes | Lines found | Lines sewn | Stitches |
|---|---|---|---|---|
| none (today) | 57 | 31 | 15 | 9,806 |
| sharpened | 80 | 53 | 31 | 10,162 |
| local contrast (CLAHE) | 118 | 55 | 16 | 12,603 |
| enlarged 3 times and sharpened | 116 | 39 | 5 | 11,700 |
| cropped to head and shoulders | 96 | 19 | 1 | 10,626 |
| cropped, enlarged 3 times, sharpened, local contrast | 171 | 52 | 6 | 12,825 |

By eye the sharpened, local-contrast and cropped-and-enlarged versions show the second eye, the nostrils, teeth and beard structure that today's version lacks; the last one is clearest. Two cautions. (1) "Lines sewn" does not follow "lines found" because the "would not show" rule (cause 2) drops 13-35 lines in every row, which is why Step 1 comes before Step 2. (2) Local contrast also brightens the skin, so the thread colours must still be taken from the original picture, with only the finding of shapes and lines done on the prepared copy. I have not tested that split yet.

**6. The face is small in the design.** The converter fits the whole person (hands and shirt too) into the hoop. Median face 35 mm, smallest 12 mm. The size effect is large when the picture is sharp and smaller when it is not:
 - *sharp photo, 100 mm to 200 mm:* face 31 mm to 63 mm, eye 5.9 mm to 11.8 mm, shapes 167 to 445, lines sewn 36 to 135, stitches 14,900 to 47,600. Clearly better: iris, brow hairs, stubble, lip line.
 - *your screenshot, 100 mm to 200 mm:* shapes 57 to 128, and both eyes, the nostrils and the lips now show as patches, which today's 100 mm result lacks. But the finder found only 5 thin lines (was 31), none were sewn, and the stitches tripled (9,806 to 31,626). So a bigger design helps even a 271-pixel picture, but not in thin lines, and it costs three times the stitches.

**7. Tone changes are hard steps.** A face needs soft shading. Sparse feathering was tried before and made tangles (2026-11-04), so this needs a different technique (Step 5).

### 2.4 What "fixed" means (the test)

A **face scorecard** run on every test picture, using the face finder's points to know where to look. It checks that, in the stitched result:

1. both eyes have a dark lid line and a dark iris in the right place (within 0.5 mm);
2. the eye white is kept where it shows;
3. both brows are there, with about the right thickness and slant;
4. two nostril marks are there;
5. the nose has its shadow side;
6. the mouth is there (line, or lips with teeth), corners in the right place;
7. the jaw and chin line are there;
8. the hairline is in the right place;
9. a beard or stubble area has its own tone;
10. the skin tone is close to the photo's (average colour distance).

Plus the side-by-side sheet of all pictures, judged by you. **I will not promise a pass line before the first scoring run**; we agree it after seeing the numbers. The test set is the 15 pictures plus 10 new ones nobody tuned on. Nothing from this converter's faces has been sewn on a machine yet, so three faces at two sizes get sewn before we call it done.

### 2.5 The plan, in six steps

```
 picture
   |
   +--> prepare (local contrast, sharpen) ---> find shapes and lines on this copy
   |                                           (thread colours still come from the original)
   +--> person finder (have) ----------------> hair / skin / clothes / background
   +--> face finder (NEW, 478 points) -------> where the eyes, brows, nose, mouth, jaw are
   |
   v
 layers, sewn in this order
   1 background tones (cut out)            6 eyes: white, iris, lid line
   2 skin tones (smoother edges)           7 brows (thickness read from the picture)
   3 hair, beard areas                     8 nostrils, nose shadow, mouth line or lips and teeth
   4 clothes                               9 the fine lines the finder found
   5 shading shapes                       10 highlights (small white dots)
```

**Step 1. Stop throwing details away, and make the controls honest.** (small, days)
 - Replace the 20 %-of-shapes cap by a budget that depends on where the line is (a face line is never cut for the sake of a tie) and on how many stitches the user will accept.
 - Replace "nearest thread that also shows" by **reserved threads for the details**: one dark ink and one light thread, taken from the needles that are idle (4 on the screenshot), so a dark lash is sewn dark.
 - Make Detail mean something at the top for photographs, and make "Number of colours" a target when the user sets a number (with an honest note when two colours are too alike to separate).
 - *Evidence:* lifting the cap alone sewed 27 lines instead of 15 for +2.4 % stitches.
 - *Builder:* `fineObjects` and the `DETAIL_*` numbers in `src/lib/digitizer/convert.js`; `PHOTO_DETAIL_BOOST` in `trace/detail.js`; merge distance in `trace/quantize.js` and `regionPalette.js`.

**Step 2. Prepare the picture.** (small to medium, days)
 Local contrast and sharpening (and an enlargement of a small picture) on a working copy used to find shapes and lines. Thread colours stay from the original. Off for logos.
 - *Evidence:* the table in cause 5.
 - *Risk:* too strong a boost invents lines in skin texture; needs a strength limit and a test on the 15 pictures.

**Step 3. A face finder, and a parts layer.** (large, 1-2 weeks)
 Add the face finder next to the person finder: Google's MediaPipe Face Landmarker (478 points including the irises), 3.8 MB, runs in the browser in about 0.1-0.3 s. On 129 candidate pictures it found exactly one face in 71 and two in 4. It found none in 54: drawings, old photographs, paintings, busts, profiles, backs, silhouettes, tiny faces in groups, and one clear frontal close-up (a woman in an orange head wrap) that it missed. So profiles and tiny faces are not covered, and an occasional real face is missed. On your 80-pixel face it placed the eyes, irises and mouth to within about 1-2 pixels (judged by eye on an overlay).
 From its points the converter sews each part from a fitted template, with the position and thickness read from the picture (the brow's real thickness, the lid line along the real dark line), in the reserved threads from Step 1:
 - eyes: dark lid line, dark iris disc, light eye white where it shows, catchlight dot;
 - brows: a band as thick as the brow in the photo;
 - nostrils: two dark marks; the nose-side shadow as a thin line;
 - mouth: lip line, or lips plus a dark opening with teeth in white thread;
 - the jaw and hairline as thin lines.
 - *Evidence (rough prototype, scratch only):* eyes, brows, nostrils and mouth from the points, on top of today's result: stitches +3.5 % (screenshot), +2.5 %, +2.7 %, +4.1 % on three more faces; two to four more colour blocks. Clearly better on your screenshot (brows, both eyes, mouth), on the bearded selfie (eyes, nostrils, mouth line) and on the smiling selfie (the smile with teeth). About the same on the elderly man, where today's result was already good and his eyes are nearly closed (the prototype drew an iris that does not show there: a part must only be drawn where the picture shows it). Other flaws: iris colour is dark ink, not green; the teeth look like a comb; the screenshot's lips are too bold. A real version needs part-by-part rules and a test on many more faces.
 - *Cost:* +3.8 MB model (loaded once, then kept by the browser), about +0.1-0.3 s per picture; falls back to today's result when no face is found or the model cannot load (as the person finder does).
 - *Licence:* Google publishes it as open source (Apache-2.0 per its model card; the card is to be re-checked before we ship, as was done for the person model).
 - *Builder:* new `src/lib/digitizer/faceFinder*.js` next to `segment.js` and its worker; a pure `trace/faceParts.js`; objects made like `fineObjects`; the parts layer is `layer: "detail"`.

**Step 4. Face-aware size and layout.** (medium)
 - A **Portrait mode**: crop to the head and shoulders, aim for a face at least 40-60 mm wide, warn when an eye would be under 4 mm, and offer "make the face bigger".
 - The size choice from Part B feeds this (a 200 mm design of a head-and-shoulders photo gave a 63 mm face in the test).

**Step 5. Better skin tones.** (medium to large)
 - Fewer, smoother tone patches that follow the form (clean the boundaries; four skin tones plus a highlight), reserving needles for the face and giving clothes fewer.
 - Later: a blend stitch (rows of two threads, thinning across a transition) for real soft shading. The earlier attempt with sparse bands failed, so this is a new stitch generator, parked until Steps 1-4 are done.

**Step 6. Paint what is still wrong ("residual layers").** (large, general)
 After the base is made, measure where the stitched picture still differs from the photo, in colour (not only lightness, so lips and eye whites count), and add a layer there, and repeat while the budget allows. This catches what no line finder or face finder anticipates, on any picture. It is the idea behind "layer all the fine details perfectly". Evidence so far is only a first look: on the sharp selfie the eyes are the worst part of the face (average colour error 21 against 8 for the whole face), then the teeth (22) and mouth (14); on your screenshot the error is spread more evenly (eyes 9, mouth 10, whole face 7.5) and the map shows it at the eyes, the right cheek and the shadow edge. The idea itself is not tested.

### 2.6 What did not help (so we do not redo it)

 - Detail slider to Finest: no change. Colours to 12: no change.
 - The line finder at 4 times its budget: found more, sewed the same 15.
 - A bigger hoop on a 271-pixel picture helped only in part: 3 times the stitches for more shapes (57 to 128) and visible eyes, nostrils and lips, but no thin lines (5 found, none sewn).
 - Other edge finders (Coherent Line Drawing, XDoG): the same lines as the current finder at 2-9 times the time (earlier test, 2026-11-04).
 - Soft shading by feather bands: tangles (2026-11-04).

### 2.7 Limits nobody can remove

A thread is 0.4 mm wide. At 100 mm a typical face is 35 mm wide and an eye is 6 x 2 mm. What a machine can sew there is a lid line, a dot for the iris and a short brow. Iris colour, single lashes and stubble texture need a face of about 60 mm or more (a design of about 200 mm) and a sharp picture. No software makes a 271-pixel screenshot detailed. So the promise is: **the right parts in the right place, as large as the picture and the size allow.**

---

## 3. Part B: size, and comparing with real garments

### 3.1 Why the designs come out small

 - A new design starts with a **100 mm x 100 mm hoop** ("Left chest"). The picture is first placed at 80 % of the hoop's width (never above 160 mm), then enlarged so the stitched part fills 92 % of the hoop. So at the default hoop no design can exceed about 9 cm. All 15 test designs did exactly that (long side 85-93 mm).
 - **Changing the hoop afterwards does not enlarge the picture** (`setHoop` in `useDigitizer.js` only changes the hoop). The only way to enlarge is the "Width" box in the Picture panel, which most people will not find.
 - The DST writer itself is tested by reading its files back with an independent library (README), so this is not a units fault. If you can tell me the size you wanted and the size the machine sewed, I can check it against the millimetres in a file.
 - **Two things you can do today, with no code** (I read the code; I have not clicked through them): (1) choose the bigger hoop (for example "Medium, 200 x 200 mm") **before** you drop the picture in, because a new picture is fitted to the hoop that is selected at that moment; (2) with a picture already in, type the size you want in the Picture panel's "Width" box and then press "Convert again". The Width box only stretches the shapes already made; "Convert again" reads the picture afresh at the new size, which is what brings back the extra detail.

### 3.2 The plan: size first

 - At upload ask **"Where will it go?"** with garment and placement presets (left chest, centre chest, full front, back, sleeve, cap front, jeans back pocket) or type a width x height in mm, cm or inches. The design is made that size and the hoop follows.
 - Keep **Fit to hoop** and add **Make it bigger / smaller** with the real size shown.
 - Show **stitches and an estimated sewing time** (a sharp portrait at 200 mm is about 47,000 stitches, roughly an hour at 800 stitches a minute plus colour changes; at 100 mm about 15,000).
 - Warn when lettering is too small or a face's eye would be under 4 mm.
 - Pick a **machine profile** (needles, largest field, formats) rather than only a hoop.
 - *Builder:* `loadPictureFile`, `setHoop`, `runConvert` (the fit step) in `useDigitizer.js`; `HOOPS` in `lib/digitizer/model.js`; the Picture panel. Conversion at 200 mm took about 40 s on this laptop and the page gives up after two minutes, so 300 mm designs need a speed check (or a server job).

### 3.3 What the Atelier page has now (read from github.com/jenithroy/kazi-platform, commit cfa0cb2 of 2026-11-10)

The Atelier was extended on the same day by another session, so my first reading (T-shirt and hoodie only) is out of date. It now has:

 - **Seven garments**, each with a 3D model, front and back flat mockups and its own fabrics: T-shirt, long-sleeve tee, hoodie, utility vest, sweatpants, canvas tote and work apron. The T-shirt and hoodie are hand-made in Blender with photographed flat-lays. The long-sleeve tee, vest, sweatpants and tote are Creative Commons (CC BY 4.0) models by other artists, imported and credited; the apron is generated by code. The flat mockups of the imported ones are rendered from their 3D models.
 - **A way to add garments:** `app/scripts/garments/` holds the importer, the mockup renderer, `sources.json` (author, licence and link for each model) and a README with the licence rules and the traps already met (doubled panels, very dense meshes).
 - **A 3D viewer that puts artwork on the model** (`GarmentViewer.jsx`): the artwork is projected onto the front and back of the mesh with three.js `DecalGeometry`, with a filter so it does not leak onto the other side.
 - A 2D editor where the customer drags and resizes pictures and text, clipped to the garment, and recolours with a multiply blend so the folds show through.
 - **No real-world size.** The models are scaled to a common size ("sized like the others") and artwork is placed as a fraction of the garment's box, so nothing can say "this logo is 9 cm". The fabrics are cotton jersey, fleece, French terry, canvas and twill: no denim.

### 3.4 Finding models for all types of clothing, denim and 3D (tested 2026-11-10)

You asked for every type of clothing, 3D models, denim, and said to pull models from the internet if needed. What I did and found:

 - **How:** searched Sketchfab's public search for models licensed CC BY or CC0 and downloadable; kept the ones that are also in the Objaverse mirror the Atelier's importer already uses (so the files download without a login); re-checked each chosen model's licence on Sketchfab the same day (17 of 17 still CC BY 4.0 and downloadable); downloaded 23 of them; opened each in three.js and rendered it. Picture: `~/Pictures/digitizer-garment-candidates-2026-11-10.png`.
 - **Result: yes for denim, polos, caps, jackets and shirts; weak for a few plain basics.** First picks:

| Type | Model (author) | Faces, as listed | File | Notes |
|---|---|---|---|---|
| Denim jacket | Jeans Jacket #AgisoftClothesChallenge (Sircher) | 99,885 | 6.6 MB | photographic denim, laid out open; the best denim look; real-world size unknown |
| Jeans | "Hoodie and Jeans" (lizhiqiang), the jeans part | 10,542 for the whole outfit | 3.8 MB | mid-wash straight leg with a real wash; its units look like cm: 100 cm long, 45 cm across both legs |
| Jeans | Skinny jeans (Shushilda) | 4,407 | 0.4 MB | plain navy |
| Denim jacket, shirt | Modern Denim Jacket (OsvaldoOrtega), Denim Jacket (k_Helferty99), Denim shirt (Hellbrush) | 8,692 to 13,933 | 4.8 to 7.0 MB | arms out, lighter than Sircher's |
| Polo | T-shirt Polo Lengan Pendek (Ikal.Ichwan), also a long-sleeve version | 54,058 (63,860) | 1.6 MB | white with blue collar and cuffs, 17 separate parts so each can be recoloured, chest pocket; its units look like mm: 705 x 689 x 296 |
| Polo | Polo_Shirt (WatsonAndrew) | 11,500 | 2.0 MB | grey, small logo to remove |
| Cap | Baseball Cap (Scott VanArsdale) | 93,184 | 7.3 MB | plain grey; its units look like mm: 191 x 161 x 278 |
| Cap | Baseball Cap NY (butterstotch), snapback-cap (ArtExx) | about 15,000 each | 2.3 and 0.6 MB | a logo is baked into the texture and would have to be removed |
| Hat, beanie | Bucket Hat (oluwaphemi), Beanie (oluwaphemi) | 130,775 and 38,844 | 11.1 and 3.8 MB | the bucket hat looks like denim |
| Others | Hoodie (Pieter Ferreira), Bomber Jacket (AshleeVaughan), Button Shirt Sleeveless (neutralize) | 25,946, 8,890, 31,158 | 1.0 to 3.1 MB | usable, arms out |

   All are CC BY 4.0 (the author must be credited). Full links are the Sketchfab model pages: `https://sketchfab.com/models/<id>` with the ids in the next bullet.
 - **Ids, so they can be fetched again** (Sketchfab ids; the files are at `https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/...`, found through `object-paths.json.gz` in that dataset, as the Atelier's `import-glb.mjs` does): Sircher jacket `4348be24475c45dd9a5bdf6e62ba7ebc`; Hoodie and Jeans `4fc7bc06a5b94568b1923268f4a6e825`; Skinny jeans `583bc3fd25e645f887bf8040355ea5af`; Modern Denim Jacket `588fedde7a0a4c5e8a9c6986fb110947`; Denim Jacket `1f11ec52bd8c4421abc18f45197c198e`; Denim shirt `93189d4d74344474952256c666537d7e`; Polo short sleeve `74c33d16b31346f1a46a55c3ec8e8a78`; Polo long sleeve `a627549afa71416590085ee4f9285563`; Polo_Shirt `c78b9c725db44324b3246cc59af1947e`; Baseball Cap `1c1d34d73fd94e6b9e8f82b1eb7194a0`; Baseball Cap NY `b7ecae3e46554ef4ab0b43ee97106e04`; snapback-cap `faa1828c1e044687b056aad6b7567e25`; Bucket Hat `5206aa93bce448a8b936ce763cfc245d`; Beanie `ff6dc83c818c4e2aa722cb89e6ada577`; Hoodie `6dca9cd855a8441881f0b324236cf325`; Bomber Jacket `f766c55046c34beda51ff6f6030fbe28`; Button Shirt `766017b77e13478596ff6710c8a9e985`.
 - **Weak or missing:** a plain white T-shirt (the free ones were striped or scans; the Atelier has its own), a work apron (the free one is a red gingham maid apron), towels (a tiny folded stack), and in this first pass scrubs, overalls and socks were not looked at closely. The models are used as found: arms out, and some have a baked-in logo or a mannequin neck, so each needs cleaning by the importer.
 - **CC0 clothing barely exists.** In my searches the CC0 garments were museum scans of old clothing, not modern products. So the realistic routes are CC BY models (credit required) or buying or commissioning a few key models (polo, cap, jeans, jacket).
 - **Denim as a material.** Poly Haven (CC0, no credit needed) publishes six denim textures (Denim Fabric and 02 to 06, light blue to dark grey, some worn), each with colour, normal, roughness, height and occlusion maps up to 8k and its real-world size recorded (about 27 cm square for Denim Fabric 03), so the weave can be shown at true scale and CC0 cotton jersey, jersey melange, jogging melange, knitted and polar fleece, ribbed corduroy, rough linen, stretch poplin, waffle piqué and terry cloth. The Atelier strips textures and recolours; denim needs its weave and wash kept, so these would be the fabric of the jeans and denim jackets. Poly Haven's API has separate terms, so the product would bundle the files rather than call the API.
 - **Test: embroidery on three of these at true size.** Picture: `~/Pictures/digitizer-on-garments-test-2026-11-10.png`. The stitched portrait of p119 (81.6 x 92 mm) projected onto a polo, a cap (scaled to 49 x 55 mm) and jeans, using `DecalGeometry`. It worked on all three third-party models with no preparation, and the models' own units gave believable real sizes (polo 705 mm across, cap 191 x 161 x 278 mm, jeans 100 cm long). What the test did not do: thread relief (it is a flat picture), the denim weave showing between stitches, a check against a real garment, or folds in the design. It also makes the limit in 2.7 visible: at 82 x 92 mm a portrait is small on a chest, and on the cap the face is only about 19 mm wide.
 - **Real size, honestly.** An artist's 3D model is not your factory's pattern. Once one measurement is fixed from your size chart (say the chest width at the armpit) it is good to about 10 % for the garment's overall size, not for cut-line accuracy. For "7 cm below the collar seam" the flat view with a known scale (3.5) is the reliable one, so the plan has both views.
 - **Licences.** CC BY 4.0 lets us use and adapt these models commercially, in a paid product, if the author is credited and our changes are stated; the Atelier already keeps a record per model and a credits list. NonCommercial, NoDerivatives and ShareAlike models are not used. Each model must still be published under that licence on the day it is added, because an author can delete or change it. If credits inside the product are not wanted, the alternative is to buy or commission the key models.

### 3.5 The plan: "On a garment" preview, flat and 3D

```
 +----------------------------------------------------------------+
 | Garment [T-shirt v]   Size [M v]   Colour [white v]  [Flat|3D]  |
 |                                                                |
 |       the garment photo, scaled so the design and the garment  |
 |       keep their real proportions (1 cm design = 1 cm cloth)   |
 |                                                                |
 |                          ,--------.                            |
 |                         (   9 cm   )   <- your stitched design |
 |                           `--------'    (drag it, resize it)   |
 |                                                                |
 |   |-----------|  10 cm ruler                                   |
 |   Design 9.0 x 9.2 cm, 7 cm below the collar seam              |
 |   [ Print 1:1 template ]     [ Save mockup picture ]           |
 +----------------------------------------------------------------+
```

 - **Two views.** *Flat*: a front or back picture at true scale with a ruler and the dimensions (the box above). *3D*: turn the garment, with the design on it and thread relief. Both draw the design with the same stitch renderer as the stitch preview.
 - A **garment catalogue with real measurements** per size (flat chest width, length, sleeve), so the pixels per millimetre are known. Each garment carries one known measurement (for example the chest width in mm). For the 3D models that measurement fixes the scale of the model.
 - **Placement zones** with typical embroidery sizes (to be confirmed by your factory): left chest about 90-100 mm, full front about 250-300 mm, back about 280-350 mm, sleeve, cap front about 100-120 x 50-60 mm, jeans back pocket.
 - **Thread relief in 3D** (new work): a height and normal map made from the stitches (each stitch has a position and a direction), so the thread catches the light and the denim weave shows between stitches. Without it the design looks printed. Denim comes from the Poly Haven textures above.
 - **Garment types, in order:** first the seven the Atelier already has; then the four most embroidered that it lacks (polo, cap, jeans, denim jacket) from section 3.4; then shirt, bomber jacket, beanie and bucket hat; then whatever your customers ask for. The Atelier's importer already does the clean-up (merging parts, dropping baked-in colours, standing the garment up, checking the surface faces outwards).
 - **Where the code lives.** The Atelier is a different repository (public, Next.js); the Digitizer here is Vite and React 18 and has no three.js yet. Recommended: add `three` to the Digitizer as a lazily loaded chunk (only fetched when "3D" is opened), reuse the `DecalGeometry` placement idea from `GarmentViewer.jsx`, and keep **one shared folder of models plus the credits file** rather than two copies that drift apart. Models are 0.4-11 MB each and loaded only for the chosen garment. *Builder:* `useDigitizer.js` for the design, a new viewer component in `src/components/digitizer/`, the importer scripts from the Atelier repository.
 - **A garment the catalogue lacks:** later, "upload a photo of your garment lying flat, click two points a known distance apart (the chest width), and it becomes a flat preview".
 - **Print the design at 100 %** on paper (tiled over A4 pages for big designs) as a template for the operator, and **save a mockup picture** for the customer.
 - *Needs from you:* your factory's size charts and standard placements; which garments matter first (my guess: polo, cap, jeans, denim jacket); who owns the Atelier's T-shirt and hoodie photos and Blender models; whether credit lines for CC BY models are acceptable in the product or you would rather buy models.

---

## 4. Part C: your own threads, and the needle limit

**Today:** a chart of 48 generic named colours (no brand numbers). The "Use the nearest thread colours" switch snaps each colour of the picture to the nearest of those 48. Nothing knows what the user owns or how many needles the machine has beyond a "colours" limit of up to 12.

**What you want:** the user lists the threads they have, the converter uses only those, and the DST is ready to sew.

**The plan:**
 1. **A thread library per user:** brand, code, name, colour. Added by hand (colour picker or hex), by pasting a list, or by importing a file. We start with the generic chart. Brand charts (Madeira, Isacord, Gunold, Robison-Anton, Coats, Sulky) need their colour data checked for licence first; until then the user types the colours of their own spools.
 2. **A machine setup:** the number of needles (6, 9, 12, 15) and, optionally, **what is loaded right now** (needle 1 to N). Two modes: *use exactly what is loaded* or *choose the best N from my shelf*.
 3. **How it picks:** choose the set of N threads that makes the whole picture closest to the photo, giving faces more weight when threads are scarce, then **paint the design with those threads from the start** (not "convert, then snap each colour to the nearest", which can merge two different tones into one and loses detail). The engine already works with a limited palette; this adds a fixed-palette mode to `trace/quantize.js` and `regionPalette.js`.
 4. **Tell the user the cost:** "with your 9 threads the colour error is X; adding this one thread (a skin tone) lowers it to Y."
 5. **A needle sheet:** needle, thread, where it is used, in sewing order. This matters because **a DST file holds only "change colour here", not which colour** (the page already says so when it opens a DST). Some formats (PES, VP3) can carry thread colours; DST cannot, so the sheet is how the operator knows which thread goes in which needle. The existing "Print the sheet" is the place to extend.
 6. **Order of colours:** keep the sewing order that costs the fewest colour changes, and show how many changes a design needs.

 *Risks:* colours on a screen are not colours on a spool (the user should be able to nudge a thread's colour by looking at a sewn swatch); metallic and variegated threads cannot be modelled; two needles holding near-identical threads waste a needle (the setup should warn).

---

## 5. Part D: stitch types

### 5.1 What the converter does today

| Stitch | Use | Today |
|---|---|---|
| Tatami fill (rows of stitches) | areas | yes: rows 0.4 mm apart, rows follow a long shape, per-shape angle |
| Satin (smooth zigzag across a stroke) | letters, narrow columns | automatic only for strokes up to 5 mm wide, by hand up to 7 mm; **almost never chosen** (a needle-hole gap rule of 0.8 mm refuses most letters; measured 2026-11-09) |
| Bean line (three passes) | thin lines, fine details | yes, up to about 0.6-0.7 mm wide |
| Running stitch | outlines, underlay, travel | edge line round big flat shapes in logos; by hand as an outline; no choice of single, double or triple |
| **Border / very wide satin (about 1 cm)** | thick borders and bands | **not in the code** (no splitting of wide satin) |
| Underlay | under fills and satin | yes |
| Contour or radial fill, long-and-short blends, appliqué, puff | later | not in the code |

Per shape, the editor already lets the person choose: fill Auto / Tatami / Satin / None, outline None / Running / Bean / Satin, density, angle, stitch length, pull compensation and underlay. What is missing is a good automatic choice and ways to choose for many shapes at once.

### 5.2 What your operators said, and two possible meanings

 - **"Mostly manual stitches instead of running stitch."** Two meanings: (a) a DST holds only needle points, so in editing software (Wilcom, Tajima) **a DST normally opens as "manual stitches"** (stitches without shapes), whoever made it, because only the software's own file types keep fill and satin as shapes. If that is what they saw, nothing is wrong. (b) The sewn result is mostly fill with few lines and satins. That is true, it is fixable, and it is the plan below. **Please ask them which: the machine or software they were looking at, and a photo of a sew-out.**
 - **"A border stitch about 1 cm thick, the thickest."** I read it as a **wide satin column** (machines top out at about 10-12 mm, and designers split anything over about 7 mm to avoid loose loops). I am not certain it is what they mean; a name or a photo would settle it.

### 5.3 The plan

 1. **Automatic by default, with better rules:** satin first for lettering and bold strokes (add needle holes on the outside of a bend instead of refusing the letter; allow 5-7 mm; split wider columns), narrow satin for strokes of 0.7-1.5 mm (not ragged fill), running stitch for the thinnest lines (single, double or triple, by length), a **border** (satin of a chosen width, 2-12 mm, laid round a shape or along a line, wide ones split), tatami for areas.
 2. **Three levels of control:** *style presets* ("clean logo", "bold lettering", "portrait", "outline everything"); *rules* ("all shapes of this colour as satin", "every line under 1 mm as running", "outline all fills with a 3 mm border"); *by shape*, which exists today.
 3. **A stitch map:** a view that colours the design by stitch type (fill, satin, running, border) so the user sees what the converter chose and can click to change it.
 4. **Later:** contour and radial fills, the blend stitch for shading, appliqué.
 *Measure with:* lettering at 3-5 mm and the whole picture set (earlier method: tally stitch runs by kind in a copy of `engine.js`).
 *Builder:* `stitch/engine.js` (`autoSatinGap` 0.8, `satinGap` 1.3), `satin.js`, `outline.js`; options in `InspectorPanel.jsx`.

---

## 6. Part E: more options, and selling it

### 6.1 Options to add (a settings model, not a pile of switches)

| Group | What the user can set | Today |
|---|---|---|
| Garment and fabric | presets for cap, T-shirt (knit), polo, hoodie (fleece), denim, towel, leather, nylon | a fabric list sets density, stitch length and underlay |
| Machine | needles, largest field, formats, speed, jump and trim rules, the 12.1 mm limit of a DST stitch | trim distance, tie stitches, centring |
| Size | width x height, garment placement, fit to hoop | hoop list, hidden picture width |
| Threads | own thread library, needle setup, "use only these" | 48 generic colours, a snap switch |
| Stitch types | rules by shape, colour, size; borders; running stitch length | per shape only |
| Quality | Portrait mode, prepare the picture, fine lines, background, cloth colour | Detail slider, fine lines, person finder, cloth colour |
| Output | DST, PES, EXP, JEF, VP3, XXX; needle sheet; 1:1 paper template; mockup picture; stitch and time estimate | six formats, a print sheet, a picture |
| Saving | **my presets**, saved projects, undo | the last design stays on the computer |

### 6.2 What selling a subscription needs beyond settings

 - **Accounts, plans and billing.** Limits by plan (size, formats, conversions a month), saved projects in the cloud, a share link for a customer to approve a mockup. Which countries you sell to and how you get paid needs a decision first (some card processors do not onboard Nepal-registered companies; I have not checked the current rules).
 - **The code is public.** This repo is public, so anyone can read the converter. Before selling, move the Digitizer into a private repo or package.
 - **Licences.** What we use: code ported from pyembroidery (MIT, credited in each file), clipper-lib (a Boost-style licence, to be re-checked), and Google's MediaPipe with its models (Apache-2.0 per their cards, to be re-checked before we ship). Never copy from Ink/Stitch or PEmbroider (GPL). Thread-brand colour data may have terms.
 - **Pictures of people.** The person and face finders run in the user's browser and nothing is uploaded; that is a selling point, and it stays true only if a server job (for very big designs) is opt-in.
 - **Speed.** Conversion runs on the user's computer (no server bill), took 8-53 s here and is given up after two minutes. Big sizes and slow computers need a speed pass or a server option.
 - **Market.** I have not researched competitors or pricing. A short scan before fixing prices is worth a day.

---

## 7. Order of work

Sizes are my rough guesses, including testing: S = days, M = 1 week, L = 2-3 weeks, XL = more.

| Phase | What | Size | You will see |
|---|---|---|---|
| 1 | Size first and fit; "On a garment" preview (flat, true scale, on the Atelier's seven garments, with a 1:1 template); honest Detail and Colours controls; stop discarding details (Step 1); prepare the picture (Step 2); the face test lab put into the repo (scripts only, no photos) | M to L | designs the right size next to a real garment; visibly more detail on every photograph |
| 1b | 3D view and more garments: a three.js viewer with the design and thread relief, denim fabric, and the new garments from section 3.4 (polo, cap, jeans, denim jacket first) | M to L | turn the garment in 3D with your design on it |
| 2 | Your threads and needle sheet (Part C) | M to L | pick your spools, get a DST and the sheet that matches |
| 3 | Faces: face finder, parts layer, Portrait mode, smoother skin tones (Steps 3-5) | L to XL | eyes, brows, nose and mouth on every face the finder sees |
| 4 | Stitch types, borders, rules, stitch map, presets (Part D, Part E) | L | right stitch in the right place, user override |
| 5 | Selling: accounts, plans, private code, licences, payments | XL, in parallel | a paid site |
| later | Residual layers (Step 6), blend stitch, contour fills | XL | the "layer everything perfectly" engine |

Why this order: Phase 1 is the cheapest, shows the most, and answers "too small" and "details are missing" first. Phase 3 is the longest, and Phase 1's test lab is what lets us prove it works.

---

## 8. Decisions and questions

1. **Operators:** what exactly did they see as "manual stitches" (software or machine, and a photo of the sew-out)? And what is the "border stitch about 1 cm": a wide satin, or a built-in function of the machine? (section 5.2)
2. **Size:** which sizes do your customers actually want (left chest 9 cm, full front 25 cm, back 30 cm)? And what size did you want when the DST came out small?
3. **Garments:** can you give me your size charts (flat chest width, length, sleeve) and standard placements for T-shirt, polo, hoodie, jacket, jeans, cap? Who owns the Atelier's T-shirt and hoodie photos and Blender models, and can we photograph jeans, polo, cap and jacket flat-lays?
4. **Face model:** ok to add the 3.8 MB Google face finder (open licence, runs in the browser, nothing uploaded)?
5. **Threads:** which brands do your customers use? Is "needles" what you meant by "columns"?
6. **Where to start:** Phase 1 as above, or a different first piece?
7. **Selling:** which countries, how will you get paid, and do you want the converter moved into a private repo first?
8. **Sew-out:** can your operators sew three of the test faces at two sizes so we have a real result to compare?
9. **Perfect:** are you ok with the promise in 2.7 ("right parts in the right place, as large as the picture and the size allow") rather than photographic detail?
10. **3D models:** are credit lines for CC BY models acceptable inside the product (a "3D model credits" list like the Atelier's), or would you rather buy or commission a few key models? And which garments first (my guess: polo, cap, jeans, denim jacket)?
11. **Where the garment files live:** one shared folder of models and credits used by both the Atelier and the Digitizer (my recommendation), or a copy in each?

---

## 9. Appendix: numbers, files and recipe

### 9.1 The 15 pictures at the default 100 mm hoop (today's converter)

| Picture | What it is | Face (mm) | Eye (mm) | Colours | Shapes | Stitches | By eye |
|---|---|---|---|---|---|---|---|
| shot | your screenshot, 271 x 362 px | 27 | 5.3 x 1.8 | 8 | 57 | 9,806 | fails |
| p000 | young woman, headscarf, studio | 32 | 6.4 x 2.4 | 11 | 207 | 14,136 | good |
| p003 | elderly man, extreme close-up | 76 | 14.8 x 4.6 | 11 | 510 | 22,561 | middling |
| p004 | elderly man smiling | 35 | 6.2 x 1.5 | 10 | 167 | 15,707 | good |
| p006 | older man with a topi | 52 | 9.1 x 4.0 | 11 | 327 | 20,264 | good |
| p027 | older woman with glasses, pale | 27 | 5.2 x 1.3 | 10 | 199 | 16,242 | fails |
| p041 | young bearded man, white tee, small face | 12 | 2.2 x 0.6 | 9 | 67 | 4,527 | fails |
| p044 | elderly woman, red hat, deep wrinkles | 15 | 2.8 x 0.9 | 10 | 501 | 16,419 | fails |
| p046 | smiling woman | 41 | 6.7 x 1.7 | 10 | 318 | 18,229 | good |
| p058 | elderly man, dark skin | 42 | 7.9 x 1.8 | 9 | 290 | 15,212 | middling |
| p059 | elderly man with a topi, small face | 27 | 4.5 x 1.1 | 11 | 178 | 10,997 | good |
| p093 | boy smiling, dark skin | 42 | 8.2 x 3.2 | 10 | 160 | 14,846 | middling |
| p103 | child smiling | 41 | 9.6 x 3.0 | 9 | 163 | 15,890 | middling |
| p119 | bearded man, sharp selfie | 31 | 5.9 x 2.0 | 10 | 167 | 14,878 | good |
| p122 | smiling woman selfie | 41 | 8.5 x 2.6 | 9 | 137 | 15,754 | good |

"By eye" is my own judgement. About 4 fail, 4 are middling, 7 are recognisable but flat.

### 9.2 What each setting did on your screenshot (100 mm unless noted)

| Change | Shapes | Lines found | Lines sewn | Stitches |
|---|---|---|---|---|
| nothing (today) | 57 | 31 | 15 | 9,806 |
| Detail to Finest | 57 | 40 | 15 | 9,827 |
| Colours to 12 | 57 (8 colours) | 31 | 15 | 9,806 |
| finder at 4 times its budget, looser rules | 57 | 92 | 15 | 9,807 |
| the same plus the cap lifted | 57 | 69 | 27 | 10,038 |
| hoop 200 mm | 128 | 5 | 0 (and 1 dot) | 31,626 |

### 9.3 The face-parts prototype (scratch only, not in the app)

| Picture | Stitches today | With parts | Change | Colour blocks |
|---|---|---|---|---|
| shot | 9,806 | 10,145 | +3.5 % | 12 to 14 |
| p119 | 14,878 | 15,248 | +2.5 % | 14 to 17 |
| p004 | 15,707 | 16,129 | +2.7 % | 15 to 19 |
| p122 | 15,754 | 16,398 | +4.1 % | 12 to 16 |

New threads in the prototype: one dark ink, one lip colour, one near-white for teeth (the brows reuse a colour the design already has). By eye: clearly better on shot, p119 and p122; about the same on p004.

### 9.4 Where the pictures and scripts are (the scratch folder has already been wiped once)

The lab lived under `/tmp/claude-1000/-home-crrishav-Documents-Web-Projects-kazi-app/05db0bd6-58c6-4c43-8a4a-d62e412a9815/scratchpad/h/` and **that folder was wiped between sessions**: the scripts and the individual pictures are gone. What survives was copied on purpose to `~/Pictures/` (outside the repo, because it holds your screenshot and Wikimedia Commons pictures whose licences were not recorded):

 - `digitizer-all-tests-2026-11-10.png`: every face test on one sheet (2400 x 11,416 px).
 - `digitizer-garment-candidates-2026-11-10.png`: the 23 garment models rendered (section 3.4).
 - `digitizer-on-garments-test-2026-11-10.png`: the stitched portrait on a polo, a cap and jeans (section 3.4).

What the lab contained, as a recipe for rebuilding it (Phase 1 does that):


 - `out/grid_base.png`: the 14 free faces, picture above and stitches below.
 - `out/set/shot_100_base.png`, `out/set/shot_100_proto2.png`: your screenshot today and with the parts prototype.
 - `out/variants.png`: the preparation variants side by side.
 - `out/set/p119_100_base.png` and `out/set/p119_200_base.png`: the same face at 100 and 200 mm.
 - `pipe.mjs` repeats the page's conversion; `parts.mjs` and `metrics.mjs` read the face finder's points and score each part; `proto.mjs` is the prototype; `resid.mjs` draws where the stitches differ from the picture; `fetch_faces.py` fetches free pictures from Wikimedia Commons (it was cut off before it wrote the licence list, so before any of these pictures is shown to anyone, fetch them again with licences recorded).
 - The face finder runs in headless Chromium through a throwaway Vite page (`seg/`), the same way the page runs the person finder.

Phase 1 puts this lab into the repo as scripts (no photos) so progress can be measured by anyone.
