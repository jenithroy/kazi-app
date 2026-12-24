/** Checks of what is done with words: single letters, thread letters, letters of a person's own, lists of names and the zip they come in. Run: node src/lib/digitizer/words.selftest.mjs */
import { bboxOf } from "../embroidery/geometry/poly.js";
import { graphemes, keepLetters, layLetters, layText, openLetters, plainText, seenLetters } from "./lettering.js";
import { THREAD_LINE, threadLines, threadStitch } from "./threadLetters.js";
import { alphabetOf, bringLetters, cleanAlphabets, glyphsFrom, letterPieces, myLines, saveAlphabet, wholeAlphabet } from "./myLetters.js";
import { designFor, fileNames, listFile, MOST_NAMES, reworded, rowsFrom } from "./names.js";
import { dressed, foldText, tidy } from "./words.js";
import { makeObject, parseDesign, serializeDesign, worldRings, newDesign as emptyDesign } from "./model.js";
import { crc32, zipFiles } from "./zip.js";

let ok = 0;
const bad = [], check = (name, yes, more = "") => { if (yes) ok++; else bad.push(`${name} ${more}`); }, near = (a, b, by = 0.02) => Math.abs(a - b) <= by;
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], T = { value: "Kazi", font: "thread:plain", size: 10, bold: false, italic: false, spacing: 0, lineHeight: 1.15, align: "center" };

// single letters
check("a change that is none is dropped", tidy({ dx: 0, dy: 0.001, turn: 0, size: 100 }) === null && JSON.stringify(tidy({ dx: 1.234, size: 100 })) === '{"dx":1.23}');
{
  const { lines } = threadLines(T, graphemes), was = layLetters(lines, T), now = layLetters(lines, { ...T, letters: { 1: { dx: 2, dy: 3 } } });
  check("one letter for every letter", was.length === 4 && seenLetters(T).join("") === "Kazi");
  check("only the changed letter moves", was.every((l, i) => { const a = bboxOf(l.rings), b = bboxOf(now[i].rings), d = i === 1 ? [2, 3] : [0, 0]; return near(b[0] - a[0], d[0]) && near(b[1] - a[1], d[1]); }));
  const big = layLetters(lines, { ...T, letters: { 0: { size: 200 } } })[0], a = bboxOf(was[0].rings), b = bboxOf(big.rings);
  check("twice as big, on its own foot", near(b[3] - b[1], 2 * (a[3] - a[1]), 0.05) && near(b[3], a[3], 0.05), JSON.stringify([a, b]));
  check("changes make a text one that is laid letter by letter", !plainText({ ...T, font: "sans", letters: { 0: { dx: 1 } } }) && plainText({ ...T, font: "sans" }));
}
const kept = (a, b, letters) => JSON.stringify(keepLetters({ ...T, value: a, letters }, { ...T, value: b }) || {});
check("a letter more at the end", kept("Kazi", "Kazis", { 1: { dx: 1 } }) === '{"1":{"dx":1}}'); check("words put in front", kept("Kazi", "The Kazi", { 0: { dx: 1 } }) === '{"3":{"dx":1}}', kept("Kazi", "The Kazi", { 0: { dx: 1 } })); check("a letter taken away takes its change along", kept("Kazi", "Kzi", { 1: { dx: 1 } }) === "{}");

// thread letters
{
  const every = threadLines({ ...T, value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 &.,-!?" }, graphemes);
  check("every usual letter and sign", !every.missing.length, every.missing.join("")); check("what it does not have is named once", threadLines({ ...T, value: "नन" }, graphemes).missing.length === 1);
  check("accents", !threadLines({ ...T, value: "éüñçåö" }, graphemes).missing.length); check("lines, not outlines", openLetters(T) && !openLetters({ ...T, font: "sans" }));
  check("a satin above the smallest size, a line under it", threadStitch(THREAD_LINE + 0.1, 15).type === "column" && threadStitch(THREAD_LINE - 0.1, 15).type === "linked");
}
const words = (more, text = {}) => dressed(makeObject({ name: "Kazi", kind: "text", rings: layText(threadLines({ ...T, ...text }, graphemes).lines, { ...T, ...text }).rings, text: { ...T, ...text }, fill: { color: "#1d3b8a", type: "auto" }, ...more }));
{
  const o = words(); check("dressed for lines", o.open && o.stroke.type === "column" && o.fill.type === "none" && o.stroke.color === "#1d3b8a");
  const back = dressed({ ...o, text: { ...o.text, font: "sans" } }); check("and back to filled letters", !back.open && back.fill.type === "auto" && back.fill.color === "#1d3b8a" && back.stroke.type === "none");
  const mine = dressed({ ...o, stroke: { ...o.stroke, type: "bean" } }); check("a stitch a person chose stays", mine.stroke.type === "bean");
  const big = foldText({ ...o, transform: { ...o.transform, sx: 2, sy: 2 } }), a = bboxOf(worldRings(o)), b = bboxOf(worldRings(big));
  check("pulled to twice the size: higher letters", big.text.size === 20 && big.transform.sx === 1 && near(b[3] - b[1], 2 * (a[3] - a[1]), 0.1) && Math.abs((b[2] - b[0]) / (a[2] - a[0]) - 2) < 0.12 && near(big.stroke.width, 2 * o.stroke.width, 0.05), JSON.stringify([a, b]));
  check("a mirrored text stays mirrored", foldText({ ...o, transform: { ...o.transform, sx: -2, sy: 2 } }).transform.sx === -1);
}

// letters of a person's own
{
  const shapes = [{ rings: [box(0, 0, 8, 10)] }, { rings: [box(12, 3, 6, 7)] }, { rings: [box(12.5, -1, 3, 2)] }, { rings: [box(22, 3, 6, 10)] }, { rings: [box(1, 20, 8, 10), box(3, 22, 4, 6)] }], pieces = letterPieces(shapes);
  check("read in lines, a dot with its letter", pieces.length === 4 && pieces.map((p) => p.line).join("") === "0001" && pieces[1].rings.length === 2, JSON.stringify(pieces.map((p) => [p.line, p.rings.length])));
  const { glyphs, cap } = glyphsFrom(pieces, ["K", "i", "p", "O"]);
  check("a capital is 100 high and stands on the line", near(bboxOf(glyphs.K.rings)[1], -100, 0.5) && near(bboxOf(glyphs.K.rings)[3], 0, 0.5) && near(cap, 10, 0.05), JSON.stringify([bboxOf(glyphs.K.rings), cap]));
  check("a p hangs under the line", near(bboxOf(glyphs.p.rings)[3], 30, 1), JSON.stringify(bboxOf(glyphs.p.rings))); check("a letter keeps its hole", glyphs.O.rings.length === 2);
  const some = glyphsFrom(pieces, ["K", "", "K", "O"]).glyphs; check("no letter typed: left out; typed twice: the first", Object.keys(some).join("") === "KO" && near(bboxOf(some.K.rings)[2], 80, 1));
  const { alphabet } = saveAlphabet({ label: "Shop sign", glyphs }), t = { ...T, font: alphabet.id, value: "Kip x" }, { lines, missing } = myLines(t, graphemes);
  check("words in them", missing.join("") === "x" && lines[0].parts.length === 4 && near(bboxOf(lines[0].parts[0].rings)[3] - bboxOf(lines[0].parts[0].rings)[1], 10, 0.1), JSON.stringify([missing, lines[0].parts.length]));
  check("a small letter stands in for a capital that is not there", !myLines({ ...t, value: "KIP" }, graphemes).missing.length); check("no outlines a stitch could not follow", wholeAlphabet({ id: "mine:x", glyphs: { A: { w: 5, rings: [[[0, 0], ["a", 1], [2, 2]]] } } }) === null);
  const d = { ...emptyDesign(), objects: [makeObject({ name: "Kip", kind: "text", rings: layText(lines, t).rings, text: { ...t, value: "Kip" } })] }, own = bringLetters(d);
  check("a design carries the letters it uses, and only those", Object.keys(own.alphabets[alphabet.id].glyphs).sort().join("") === "Kip", Object.keys(own.alphabets?.[alphabet.id]?.glyphs || {}).join(""));
  const again = parseDesign(serializeDesign(d)); check("they are in the saved file", !!again.alphabets && Object.keys(again.alphabets[alphabet.id].glyphs).length === 3 && alphabetOf(alphabet.id, again.alphabets).label === "Shop sign");
  check("a file with something else there opens", cleanAlphabets("x") === undefined && cleanAlphabets({ a: { id: "sans", glyphs: {} } }) === undefined); check("a design without them has none", !("alphabets" in bringLetters({ ...emptyDesign(), alphabets: own.alphabets })));
}

// a list of names
check("one on each line", JSON.stringify(rowsFrom(" Ram Thapa \n\n Sharma, Sita\r\n").rows) === '[["Ram Thapa"],["Sharma, Sita"]]'); check("two texts: cut at the comma, the tab or the semicolon", JSON.stringify(rowsFrom("Ram, 10\nSita Rai\t7\nA;B", 2).rows) === '[["Ram","10"],["Sita Rai","7"],["A","B"]]');
check("a line of only separators is none", rowsFrom(" , \n", 2).rows.length === 0); { const many = rowsFrom(Array.from({ length: MOST_NAMES + 5 }, (_, i) => `n${i}`).join("\n")); check("not more than it can do", many.rows.length === MOST_NAMES && many.left === 5); }
{ const names = fileNames([["Ram"], ["ram"], ["Ram (2)"], ["a/b:c"], ["CON"], ["राम"], ["..."], ["Ram", "10"]]); check("every file its own name", new Set(names.map((n) => n.toLowerCase())).size === names.length && names[0] === "Ram" && names[3] === "a b c" && names[4] === "CON_" && names[5] === "राम" && names[7] === "Ram 10" && !names.some((n) => /[\\/:*?"<>|]|[. ]$/.test(n)), names.join("|")); }
const lay = async (text) => { const { lines, missing } = threadLines(text, graphemes); return { ...layText(lines, text), missing }; }, wide = (o) => { const b = bboxOf(worldRings(o)); return b[2] - b[0]; };
{
  const o = words({ transform: { x: 20, y: 5, sx: 1, sy: 1, rot: 0 } }), at = bboxOf(worldRings(o)), long = "Krishna Bahadur Shrestha";
  const free = await reworded(o, long, { lay }), tight = await reworded(o, long, { lay, most: 60 }), short = await reworded(o, "Om", { lay, most: 60 });
  check("a long name is made smaller until it fits", wide(free.object) > 60 && wide(tight.object) <= 60.001 && wide(tight.object) > 59 && tight.small < 1 && tight.object.text.size < 10, JSON.stringify([wide(free.object), wide(tight.object), tight.small])); check("a short one stays as high", short.small === 1 && short.object.text.size === 10); check("the strokes follow", tight.object.stroke.type === "linked" || tight.object.stroke.width < o.stroke.width);
  for (const [stay, i] of [["left", 0], ["right", 2]]) { const b = bboxOf(worldRings((await reworded(o, "Om", { lay, stay })).object)); check(`the ${stay} edge stays`, near(b[i], at[i], 0.05), `${b[i]} ${at[i]}`); }
  const up = { ...o, transform: { ...o.transform, rot: 90 } }, a = bboxOf(worldRings(up)), b = bboxOf(worldRings((await reworded(up, "Om", { lay, stay: "left" })).object)); check("also when it is turned", near(b[1], a[1], 0.05), `${b[1]} ${a[1]}`);
  const mid = bboxOf(worldRings((await reworded(o, "Om", { lay })).object)); check("or the middle", near((mid[0] + mid[2]) / 2, (at[0] + at[2]) / 2, 0.05));
  const number = words({ transform: { x: 0, y: 30, sx: 1, sy: 1, rot: 0 } }, { value: "10" }), badge = makeObject({ name: "Badge", rings: [box(-10, -40, 20, 20)] }), design = { ...emptyDesign(), objects: [badge, o, number] }, before = JSON.stringify(design), ids = [o.id, number.id];
  const one = await designFor(design, ids, ["Sita", "7"], { lay }), none = await designFor(design, ids, ["Sita", ""], { lay }), only = await designFor(design, ids, ["Sita", "7"], { lay, only: true });
  check("both texts change, the rest stays", one.design.objects.length === 3 && one.design.objects[1].text.value === "Sita" && one.design.objects[2].text.value === "7" && one.design.objects[0] === badge); check("no number: no number is sewn", none.design.objects.length === 2); check("only the words", only.design.objects.length === 2 && !only.design.objects.includes(badge)); check("the design on the page is not touched", JSON.stringify(design) === before);
  check("letters the font does not have are told", (await designFor(design, [o.id], ["Aन"], { lay })).missing.join("") === "न");
}

// the zip
check("the checksum every zip reader uses", crc32(new TextEncoder().encode("123456789")) === 0xcbf43926);
{
  const z = zipFiles([{ name: "राम.dst", bytes: new Uint8Array([1, 2, 3]) }, { name: "b.dst", bytes: new Uint8Array(0) }], new Date(2026, 11, 24, 15, 30, 10)), v = new DataView(z.buffer), end = z.length - 22, list = v.getUint32(end + 16, true);
  check("its end tells where the list is", v.getUint32(end, true) === 0x06054b50 && v.getUint16(end + 10, true) === 2 && v.getUint32(list, true) === 0x02014b50 && list + v.getUint32(end + 12, true) === end);
  check("the first file is where the list says", v.getUint32(v.getUint32(list + 42, true), true) === 0x04034b50 && v.getUint32(list + 24, true) === 3 && v.getUint16(list + 8, true) === 0x0800);
}
{ const t = new TextDecoder("utf-8", { ignoreBOM: true }).decode(listFile([{ file: "a.dst", words: 'Ram "R", 10', width: 1, height: 2, stitches: 3, colours: 1 }])); check("the list opens in a spreadsheet", t.startsWith("\ufeffFile,Words") && t.includes('"Ram ""R"", 10"'), t); }

if (bad.length) { console.log(bad.map((b) => `FAIL ${b}`).join("\n")); console.log(`${ok} passed, ${bad.length} FAILED`); process.exit(1); }
console.log(`all ${ok} words checks passed`);
