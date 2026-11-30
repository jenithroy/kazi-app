/**
 * The ding, made in the browser (no sound file to load).
 *
 * Money in rises (two bright notes, low then high); money out falls. A browser stays silent until somebody has clicked or typed on
 * the page, so the audio is woken by the first click or key and playDing() says whether it could be heard.
 */

const NOTES = { in: [880, 1318.5], out: [880, 587.33] };   // A5 → E6, A5 → D5
const GAP = 0.14;      // seconds between the two notes
const RING = 0.9;      // how long each note fades

let ctx = null;

function context() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!ctx && Ctx) ctx = new Ctx();
  return ctx;
}

/** Wake the audio on the person's clicks and keys. Returns the function that stops listening. */
export function unlockDingOnGesture() {
  const wake = () => {
    const c = context();
    if (c && c.state !== "running") c.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", wake, true);
  window.addEventListener("keydown", wake, true);
  return () => {
    window.removeEventListener("pointerdown", wake, true);
    window.removeEventListener("keydown", wake, true);
  };
}

function bell(c, freq, at) {
  // The note, and a quiet overtone above it that dies sooner: that is what makes it a bell rather than a beep.
  [[freq, 0.22, RING], [freq * 2.76, 0.05, RING / 3]].forEach(([f, peak, length]) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(c.destination);
    osc.start(at);
    osc.stop(at + length);
  });
}

/** Play the ding for "in" or "out". Resolves false when the browser will not let it sound yet. */
export async function playDing(direction) {
  const c = context();
  if (!c) return false;
  if (c.state !== "running") {
    // Without a click on the page this promise can stay pending for good, so it is not waited on for long.
    await Promise.race([c.resume().catch(() => {}), new Promise((done) => setTimeout(done, 300))]);
    if (c.state !== "running") return false;
  }
  const start = c.currentTime + 0.02;
  (NOTES[direction] || NOTES.in).forEach((freq, i) => bell(c, freq, start + i * GAP));
  return true;
}
