/**
 * Checks of the checks (checks.js): what a person is told about a finished design, and what not.
 * Run: node src/lib/embroidery/stitch/checks.selftest.mjs
 */
import { CMD } from "../pattern.js";
import { CROWDED, checkMessages, checkStitches } from "./checks.js";

let total = 0, failed = 0;
const check = (name, ok, more = "") => { total++; if (!ok) failed++; console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${!ok && more !== "" ? `  [${more}]` : ""}`); };
const { STITCH: S, JUMP: J, TRIM: T, COLOR_CHANGE: C, STOP } = CMD, look = (list, o) => checkStitches(Float64Array.from(list.flat()), o);

console.log("\nmoves with the thread not cut");
const move = (...between) => look([[0, 0, S], [20, 0, S], ...between, [400, 0, S], [420, 0, S]]).jumpsLong;
check("a long move with the thread still on is told", move([400, 0, J]) === 1);
check("so are several short jumps that make a long one (as machine files have them)", move([120, 0, J], [240, 0, J], [360, 0, J]) === 1);
check("not when the machine cuts the thread first", move([20, 0, T], [400, 0, J]) === 0);
check("nor at a change of thread, nor where the machine stands and a person cuts it", move([20, 0, C], [400, 0, J]) === 0 && move([20, 0, STOP], [400, 0, J]) === 0);
check("a short move is nothing to tell", look([[0, 0, S], [200, 0, J], [200, 0, S]]).jumpsLong === 0);
check("after a cut the next long move counts again", look([[0, 0, S], [0, 0, T], [300, 0, J], [300, 0, S], [700, 0, J], [700, 0, S]]).jumpsLong === 1);

console.log("\nneedle holes close together");
// `n` holes in the middle of a millimetre and a half square, with long stitches out of it and back between them
const pile = (n) => look(Array.from({ length: n }, (_, i) => [[1 + (i % 3), 1 + (i % 2), S], [60 + 23 * i, 900, S]]).flat());
check("fourteen holes are nothing", pile(14).piledCount === 0);
check("from fifteen on they are counted, for the engine's own tests", pile(15).piledCount === 1 && pile(15).crowdedCount === 0);
check(`a person is told from ${CROWDED} on`, pile(CROWDED - 1).crowdedCount === 0 && pile(CROWDED).crowdedCount === 1 && pile(CROWDED).crowded[0].holes === CROWDED);
check("and only then", !checkMessages(pile(CROWDED - 1)).some((m) => m.kind === "pile") && checkMessages(pile(CROWDED)).some((m) => m.kind === "pile" && /^1 place has/.test(m.message)));

console.log("\nstitches too long or too short");
check("over 7 mm is told", checkMessages(look([[0, 0, S], [80, 0, S], [100, 0, S]])).some((m) => m.kind === "long" && /^1 stitch is/.test(m.message)));
check("one of 7 mm, a hair more on the machine's grid, is not", look([[0, 0, S], [70, 1, S], [100, 0, S]]).tooLong === 0 && look([[0, 0, S], [71, 0, S], [100, 0, S]]).tooLong === 1);
check("a jump is no long stitch", look([[0, 0, S], [0, 0, T], [200, 0, J], [200, 0, S]]).tooLong === 0);
const tiny = look(Array.from({ length: 60 }, (_, i) => [i * 2, i % 2 ? 0 : 1, S]));
check("many tiny ones are told", tiny.tooShort === 59 && checkMessages(tiny).some((m) => m.kind === "short"));
check("a good row has nothing to tell", checkMessages(look(Array.from({ length: 60 }, (_, i) => [i * 40, 0, S]))).length === 0);

console.log(`\n${failed ? `${failed} of ${total} FAILED` : `all ${total} checks passed`}`);
process.exit(failed ? 1 : 0);
