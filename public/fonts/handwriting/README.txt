Handwriting fonts for the outreach letters (src/lib/outreach/letters/handwriting/)
================================================================================

Every font here is licensed under the SIL Open Font License 1.1 (the full text of each
family's licence is in its folder, OFL.txt). None of them declares a Reserved Font Name.
The files are read by the letter renderer in the browser: it draws each letter from the font's
outlines, so only the .ttf files are used (nothing is loaded from a third-party server).

If you ever replace a font file, give it a new file name (or folder): /fonts/* is served
as "immutable" for a year (see public/_headers), so browsers that already have the old file
would otherwise keep it.

1. Caveat  (folder caveat/, file Caveat-Regular.ttf)
   Source:    https://github.com/google/fonts/tree/main/ofl/caveat  (Caveat[wght].ttf)
   Licence:   SIL OFL 1.1, Copyright 2014 The Caveat Project Authors (https://github.com/googlefonts/caveat)
   Changes:   made static (the wght axis fixed at 400, "Regular") and cut down to Latin-1, Latin Extended-A and
              typographic punctuation with fontTools (varLib.instancer + pyftsubset). Outlines, kerning, the
              stylistic alternates (a.ss01, a.ss02, ...) and the name records are unchanged. The renderer
              picks between those alternates so repeated letters are drawn differently.
   Style key: caveat ("Quick ballpoint"), the default.

2. Kalam  (folder kalam/, file Kalam-Regular.ttf)
   Source:    https://github.com/google/fonts/tree/main/ofl/kalam  (Kalam-Regular.ttf)
   Licence:   SIL OFL 1.1, Copyright (c) 2014, Indian Type Foundry (info@indiantypefoundry.com).
   Changes:   cut down to Latin-1, Latin Extended-A and typographic punctuation with pyftsubset (the upstream
              file also holds Devanagari and is 427 KB). Outlines and name records are unchanged.
   Style key: kalam ("Neat print")

3. Zeyada  (folder zeyada/, file Zeyada.ttf)
   Source:    https://github.com/google/fonts/tree/main/ofl/zeyada  (Zeyada.ttf)
   Licence:   SIL OFL 1.1, Copyright (c) 2010, Kimberly Geswein (kimberlygeswein.com)
   Changes:   none (the upstream file, byte for byte)
   Style key: zeyada ("Casual cursive")

4. Nothing You Could Do  (folder nothingyoucoulddo/, file NothingYouCouldDo.ttf)
   Source:    https://github.com/google/fonts/tree/main/ofl/nothingyoucoulddo  (NothingYouCouldDo.ttf)
   Licence:   SIL OFL 1.1, Copyright (c) 2010, Kimberly Geswein (kimberlygeswein.com)
   Changes:   none (the upstream file, byte for byte)
   Style key: nothing-you-could-do ("Relaxed slant")

Total size of the .ttf files: about 265 KB.

Characters outside what a font covers (Latin-1 and most of Latin Extended-A are covered by all four) are swapped for a
plain equivalent or "?" by the renderer (text.js); emoji are dropped. Nothing is ever drawn as an empty box.
