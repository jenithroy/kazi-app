/**
 * What the help (Help.jsx, the Help button or the ? key) shows: every feature of the digitizer in a few plain words. The explanations that used to sit under every
 * button are here instead. The first-visit tour (Tour.jsx) is a separate, shorter walk through the screen.
 *
 * There can be a short video with each (helpClips.js: none are recorded yet). The video of an entry has the entry's `id` as its name, and its first frame is the .jpg of that
 * name. `video: false`: the words stand alone.
 */
export const HELP = [
  {
    group: "Getting started",
    items: [
      {
        id: "add-picture",
        title: "Add a picture",
        text: "Drop a logo or a photo on the page, paste it with Ctrl+V, or press Choose a picture under Picture. It is read on your own device and turned into one shape for each colour. Nothing is uploaded. No picture to hand? Try the Kazi logo.",
      },
      {
        id: "the-page",
        title: "Where everything is",
        text: "On the left is what you make: Picture, Draw, Patterns, Words, Shape, Colours and Hoop. Press one to open it, press it again for a bigger canvas. On the right is how it is sewn: the stitches, their settings and the sewing order. At the bottom you watch it being sewn. Download DST at the top saves the file for your machine, and the arrow beside it has the other files and the machine's settings.",
      },
      {
        id: "sewing-test",
        title: "Sew a test first",
        text: "Your machine, thread and cloth decide how a stitch comes out, so sew these two sheets before the first real order. Choose the fabric under Hoop first, then open a sheet, save the file and sew it on that cloth. The settings test has squares with less and more thread, satin from 1 to 8 mm wide, circles with more and more pull, and letters from 4 to 10 mm. Look for the piece that comes out best and use its number: Amount of thread is under Hoop, Pull comp. is with the settings of a stitch. The stitch test has a piece of every stitch; the numbers are their names in the sewing order.",
        sheets: true,
      },
    ],
  },
  {
    group: "Picture",
    items: [
      {
        id: "colours-detail",
        title: "Colours and detail",
        text: "Colours: up to 12 is what a machine head can hold. Auto uses only as many as the picture needs. Detail: Simple leaves out small specks; Finest keeps pieces down to 0.3 mm², the smallest a needle can sew, but means more stitches, trims and time. Faces, leaves and lettering keep more detail when the design is bigger.",
      },
      {
        id: "my-threads",
        title: "My threads",
        text: "Add the threads you have, and the picture is made in those colours only: each colour of it goes to the nearest of your threads. Press a thread to take it away, or switch Use only my threads off to go back to the picture's own colours. With none added the picture keeps its own colours. Your list is remembered on this computer.",
      },
      {
        id: "background-cloth",
        title: "Background and cloth",
        text: "Leave out the background, under More choices: the colour of the page round a logo is not stitched. Switch it off and the whole picture is stitched. The cloth colour, under Colours, is only for looking at the design (it is not saved in the stitch file). Every colour of the picture is stitched, white on a white cloth too: switch off the ones you do not want in the list of colours.",
      },
      {
        id: "crop-size",
        title: "Crop and size",
        text: "Under Picture, at Size. Crop cuts away what you do not want: drag the white handles on the canvas, then press Done. Move it by hand lets you drag the picture or its corners. Width sets how big it is in millimetres. Make it fill the hoop makes it as big as the hoop allows and reads it again at that size, which keeps more detail.",
      },
      {
        id: "pick-areas",
        title: "Pick parts by hand",
        text: "Under Draw, press Pick from picture (or C). Choose what a click makes: a fill, a fill without holes, turning satin, an outline, or one line along the middle of a thin part. Then click the parts of the picture you want. Shift+click adds a part to the last shape, Ctrl+click takes every part of that colour. Close colours takes along what touches it in nearly the same colour. Start empty clears the shapes made automatically, so you only sew what you click.",
        keys: ["C pick areas", "Shift+click add to the last", "Ctrl+click all of that colour", "V stop picking"],
      },
      {
        id: "photo-styles",
        title: "Sew it as a photo",
        text: "For portraits and landscapes that do not come apart into flat shapes. Under Picture, press Photo, then click the photo on the canvas: its four styles are on the right. Coloured threads mixes a few colours in close rows; One line draws the picture with one thread that is never cut; Satin rows swell where the picture is dark; Cross stitch gives every square one colour. The threads, the light and the closeness are there too, and the canvas shows the result at once. A photo sewn this way wants to be big: 100 mm or more.",
      },
    ],
  },
  {
    group: "Shapes, words, stitches",
    items: [
      {
        id: "move-resize",
        title: "Move, resize and turn",
        text: "Click a shape and drag it. Drag a corner to resize, the round handle to turn it. The buttons above it change its thread, copy it, flip it, sew it earlier or later, or delete it. For exact numbers open Shape: position, size and turn. Shift+click adds shapes to the choice; the arrow keys nudge it (hold Shift for 1 mm).",
        keys: ["V select", "Arrows nudge", "Ctrl+D copy", "Delete remove"],
      },
      {
        id: "text",
        title: "Add text",
        text: "Under Words, press Add words and type. Or press T and click where the words should go. Then pick a font, size and colour. Fonts on this computer adds your own fonts to the list, when the browser allows it. Split into letters moves them one by one. A warning tells you when lettering is too small to sew clearly.",
        keys: ["T text"],
      },
      {
        id: "text-shapes",
        title: "Words on a curve, monograms",
        text: "Shape of the words sets them on an arc, a circle, a wave or a line you draw, or fits them into a form such as an arch, a pennant or a flag. The letters stay letters: change the words and the shape stays. For initials in a round form press Monogram, also under Words. Sewn sets which letter is stitched first: From the middle is right for caps, where the cloth has to be pushed outwards.",
      },
      {
        id: "shapes-trace",
        title: "Shapes, point by point",
        text: "Under Draw. Rectangle and Ellipse: drag on the cloth, or press Enter for one in the middle. Point by point: click round the edge of a part of the picture, then click the first point or press Enter to close the shape. It takes the colour the picture has under it. Good for small details the automatic conversion leaves out. Line is the same, but it is stitched as a line and not filled.",
        keys: ["R rectangle", "O ellipse", "P point by point", "L line"],
      },
      {
        id: "stitch-types",
        title: "Choose a stitch",
        text: "The stitches are on the right, each with a small sewn sample. With nothing chosen, a stitch you press goes on every shape of the design. Click a shape first, and only that one changes. Inside is the fill of a shape, Line is its outline. Everyday holds the ones most work needs: Auto, tatami, satin. Under them are solid fills (raised, patterned, sunburst, contour, two-colour blend and more), open ones that let the cloth show (nets, cross stitch, stipple, motifs, knots), and for the outline back stitch, rope, chain, blanket, pen line and more. Satin on a shape too wide for one stitch across is sewn in rows, each split into shorter stitches: a stitch that long would catch. Each stitch has its own settings, which are kept when you try another.",
      },
      {
        id: "density",
        title: "Density, angle and weave",
        text: "Under the stitches on the right. Density is the distance between two stitches that go the same way, counted the way the trade counts it: 0.40 mm is usual, and a bigger number is lighter. Angle turns the rows. Weave sets how the needle holes of the rows lie beside each other. Underlay is the hidden layer that holds the cloth, and Pull comp. widens a shape for the cloth that the thread pulls in. Amount of thread, under Hoop, makes the whole design lighter or denser at once.",
      },
      {
        id: "edit-points",
        title: "Change an outline",
        text: "Choose a shape and press Points above it (or E). Drag a point, click the line to add one, press Delete to take one away. Corner and Curve set how the outline runs through it, Straight and Smoother clean it up. On turning satin, curved rows and sunburst you also see the direction: drag the lines or the centre to steer the stitches.",
        keys: ["E edit points", "Ctrl+A all points", "Delete remove"],
      },
      {
        id: "shape-tools",
        title: "Cut, join and clear",
        text: "Under Shape. Knife: drag a line across a shape and it becomes two. With two or more shapes chosen: Join makes them one, Cut out top one works like a cookie cutter, Keep overlap leaves only what all of them cover, Divide makes each overlap a shape of its own. Clear hidden parts, with nothing chosen, takes away what lies under other shapes, so the thread does not pile up.",
        keys: ["K knife", "Shift+drag straight"],
      },
      {
        id: "frames",
        title: "Borders, frames, ornaments",
        text: "Under Shape. Choose a shape, or nothing for the whole design, and press Add border, Frame or Ornament. A frame is as big as what is in it, and grows when the words in it get longer. Fill background stitches round a design and leaves the design itself raised. Add base puts a light net under everything, which holds towel and fleece down. Choose one of them later and its settings are back at the top.",
      },
      {
        id: "repeats",
        title: "Repeat a shape",
        text: "Choose a shape and open Shape. Mirror sets a mirror image beside or below, Ring sets copies in a circle like a wreath, Grid sets them in rows, Along a line follows a line you choose with the shape. While the copies are chosen you can change their number, the distances, the colour and the stitch of all of them at once. Click away and each is a shape of its own.",
      },
      {
        id: "cloth-stops",
        title: "Appliqué, cutwork, cords",
        text: "Among the stitches, at Cloth and holes. These need your hands, so the machine stops by itself. Appliqué sews a line that shows where the cloth goes, stops for you to lay it, sews it down, stops for you to trim it, then sews the edge. Cutwork stops for you to cut the hole out. Cord stops for you to lay a cord or ribbon. Buttonhole needs no stop. The arrow beside Download DST lists every stop in order, and can save the pieces of cloth as a drawing for a cutting machine.",
      },
      {
        id: "fabric",
        title: "Choose the fabric",
        text: "Under Hoop, choose the fabric. It sets density, underlay and pull for every shape that you have not set by hand, and tells you what to put behind the cloth, what on top, and which needle to use. A towel needs other stitches than a shirt, so choose it before you change numbers yourself.",
      },
      {
        id: "objects-list",
        title: "The sewing order",
        text: "At the bottom right, under Sewing order (press it if it is folded): everything in the design, in the order it is sewn. Click to choose a shape (Shift or Ctrl to add more), drag a row to change when it is sewn, use the eye to hide a shape and the padlock to keep it from being changed. Double-click a name (or press F2) to rename it. Right-click for more.",
      },
    ],
  },
  {
    group: "Your own drawings",
    items: [
      {
        id: "own-patterns",
        title: "Draw your own pattern",
        text: "Under Patterns, press Draw my own pattern. Draw one piece in the square: it is repeated on all sides, and you see the result beside it while you draw. A pattern can be pressed into a full fill, sewn as fine lines, used as an edge, or put down as a stamp. Like a stitch, it goes on every shape when nothing is chosen. Your patterns are kept on this computer and go along inside every design that uses them.",
        video: false,
      },
      {
        id: "draw-by-hand",
        title: "Draw by hand",
        text: "Under Draw. Freehand: hold the button down and draw. Smoothing takes out the shake of the hand. Satin by pairs: click one side, then the other, and the thread runs from side to side between them. Go on with it, under Shape, adds to the end of a line you drew before. Single stitches, there too, lets you put every needle hole yourself, for a repair or a very small detail.",
        video: false,
        keys: ["Enter finish","Esc stop"],
      },
      {
        id: "add-file",
        title: "Put another file into the design",
        text: "Under Draw, press Add a file to this design, or right-click the cloth. A drawing (SVG) comes in as real shapes that you can change, a design saved from this page comes in with everything it has, and a machine file comes in as stitches. What was on the cloth stays.",
        video: false,
      },
    ],
  },
  {
    group: "Work faster",
    items: [
      {
        id: "copy-group",
        title: "Copy, group and measure",
        text: "Copy and paste work inside a design and from one design to another. Copy stitching, under Shape, takes only the stitch and its settings, and Paste stitching gives them to other shapes. Group keeps shapes together: a click chooses all of them, Alt+click only one. Measure, under Draw, shows the distance and the angle between two places on the cloth.",
        video: false,
        keys: ["Ctrl+C copy","Ctrl+V paste","Ctrl+G group"],
      },
      {
        id: "name-list",
        title: "A file for each name",
        text: "Choose some words and press List of names. Type or paste the names, one on each line, and choose the kind of file. You get one zip with a file for each name, and a list of them. Say how wide a name may be: longer ones are made narrower to fit, and you are told which came out too small to sew well.",
        video: false,
      },
      {
        id: "single-letters",
        title: "Move single letters",
        text: "Choose some words and press Move letters. Drag a letter to move it, or type how far, how big and how turned. The words can still be changed afterwards. Thread letters are made for small sizes: they are sewn as thin columns, not cut out of a font. Shapes you drew yourself can be kept as letters, and then you can write any words with them.",
        video: false,
        keys: ["Tab next letter","Arrows nudge","Delete put it back"],
      },
    ],
  },
  {
    group: "Colours and finish",
    items: [
      {
        id: "picture-ways",
        title: "Each colour of a picture",
        text: "In the list of colours, every one can be a Fill, a Line down its middle, or left out. Join two colours makes them one, which saves a change of thread. Light and contrast are set before the picture is read, for a photo that is too dark or too flat.",
        video: false,
      },
      {
        id: "colour-versions",
        title: "Colour versions",
        text: "The same design in other threads and on another cloth. Make a second version, change its colours, and go from one to the other with a click. Save a picture of all puts them beside each other, to show a customer. Save files makes one file for each. Under All colours at once you can turn, strengthen or lighten every colour together, and undo it.",
        video: false,
      },
      {
        id: "thread-chart",
        title: "Your own thread chart",
        text: "Ask your thread shop for the list and save it as CSV or text: one thread on each line, with a number or name and a colour, like 1147, Red, #c8102e. Add it, and its names stand wherever a thread is chosen and on the printed sheet. Match the design to it changes every colour to the nearest thread you can buy.",
        video: false,
      },
      {
        id: "stops-lines",
        title: "Stops, holding and quilting lines",
        text: "Machine stops before it makes the machine wait before a shape, so you can lay foam or look at the work. What you type there is on the printed sheet. Holding line is a loose line round the design that is sewn first and pulled out at the end. Quilting lines run round the design at even distances, out to the edge of the hoop.",
        video: false,
      },
      {
        id: "own-hoops",
        title: "Your own hoops",
        text: "Type the size of your hoop and press Keep this hoop: with a name, it is in the list from then on. When a design is sewn in parts, press Move the hoops and drag one on the cloth, for example to keep a face away from a seam. The design always stays covered. Automatic puts them back.",
        video: false,
      },
    ],
  },
  {
    group: "Sewing and files",
    items: [
      {
        id: "stitches-play",
        title: "Watch it being sewn",
        text: "Press Play at the bottom to watch the design being sewn, drag the slider to any moment, and choose the speed. Jumps marks the long moves between pieces. When a design has places where many needle holes lie close together, Crowded spots rings them.",
      },
      {
        id: "small-hoop",
        title: "A big design on a small hoop",
        text: "Press the arrow beside Download DST, switch on Sew the design in parts and choose the hoop your machine has. The design is spread over as few hoopings as it needs, with one file for each. Shapes stay whole where they can. File 1 ends with crosses in a thread of their own, and file 2 begins on the same crosses: move the cloth until the needle comes down on them, then let it sew. The printed sheet shows where each hoop goes. Pull the crosses out at the end.",
      },
      {
        id: "machine-settings",
        title: "Machine settings",
        text: "They are behind the arrow beside Download DST. Cut thread on jumps over: a longer jump is cut, a shorter one is left to trim by hand. No stitch shorter than: takes out tiny stitches, which break thread. Tie stitches at every start and cut keep the thread from coming loose: leave them on unless your machine ties by itself. A design saved before the stitching got better is sewn as it was then; press Use the new stitching to change that.",
      },
      {
        id: "save-files",
        title: "Save the stitch file",
        text: "Download DST works on Tajima, Barudan, ZSK, SWF and most industrial machines. The arrow beside it has PES (Brother, Babylock), EXP (Melco, Bernina), JEF (Janome), VP3 (Husqvarna Viking, Pfaff) and XXX. Save keeps your work to change later, and Open opens a saved design or any machine file. Print the sheet, behind the arrow, gives the person at the machine the picture, the threads in order, the stops, the backing and the needle.",
        keys: ["Ctrl+S save design"],
      },
    ],
  },
  {
    group: "Tips",
    items: [
      {
        id: "view-keys",
        title: "Zoom, move and keys",
        text: "Scroll to zoom, and hold Space and drag (or press Move view) to move around. F shows the whole hoop. The thread, the grid, the rulers and the jumps are switched on and off at the bottom. Ctrl+Z undoes, Ctrl+Y does it again.",
        keys: ["Scroll zoom", "Space+drag move", "F fit", "H hand", "Ctrl+Z undo", "? help"],
      },
    ],
  },
];

export const HELP_ITEMS = HELP.flatMap((g) => g.items);
