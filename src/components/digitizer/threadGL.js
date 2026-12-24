/**
 * Stitches drawn by the graphics card, one lit thread for each: brighter along its middle, darker at its sides and where the needle goes in, lighter or darker with
 * its direction. That is what makes satin shine and shows a pattern pressed into a fill, and a hundred thousand of them take a few milliseconds.
 *
 * Where there is no graphics card (`make` gives null then) or it goes away (`lost`), the Stage strokes plain threads instead. The colours are those of
 * lib/embroidery/stitch/threadPicture.js, which draws the same look without a screen.
 */
import { CMD } from "../../lib/embroidery/pattern.js";

const VERTEX = `#version 300 es
in vec2 corner;
in vec4 ends;
in vec4 color;
uniform vec3 view;
uniform vec2 size;
uniform float halfMm;
out vec2 at;
flat out float len;
flat out vec3 ink;
flat out float shine;
void main() {
  vec2 d = ends.zw - ends.xy;
  float l = length(d), pad = halfMm + 1.0 / view.x;
  vec2 u = l > 0.0 ? d / l : vec2(1.0, 0.0), n = vec2(-u.y, u.x);
  at = vec2(mix(-pad, l + pad, corner.x), corner.y * pad);
  vec2 p = (ends.xy + u * at.x + n * at.y) * view.x + view.yz;
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
  len = l;
  ink = color.rgb;
  shine = 0.86 + 0.3 * abs(dot(u, vec2(0.825, 0.565)));
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
flat in float len;
flat in vec3 ink;
flat in float shine;
uniform float halfMm;
uniform float px;
out vec4 result;
void main() {
  float s = clamp(at.x, 0.0, len), d = length(vec2(at.x - s, at.y));
  float cover = clamp((halfMm - d) * px + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  float side = min(1.0, d / halfMm), dip = min(1.0, min(s, len - s) / 0.5);
  float lit = shine * (0.7 + 0.3 * dip) * (1.08 - 0.4 * side * side);
  float ply = smoothstep(14.0, 40.0, px) * 0.09 * sin((at.x * 5.5 + at.y * 9.0) * 3.14159);
  result = vec4(min(vec3(1.0), ink * (lit + ply) * 1.1) * cover, cover);
}`;

/** The stitches as numbers for the card: both ends of each (mm), its colour, and how many there are up to every record of the pattern. */
export function threadBuffers(flat, threads) {
  const n = flat.length / 3, ends = new Float32Array(n * 4), colors = new Uint8Array(n * 4), upto = new Uint32Array(n + 1);
  const palette = threads.length ? threads : [{ r: 20, g: 20, b: 20 }];
  let count = 0, k = 0, px = 0, py = 0, down = false;
  for (let i = 0; i < n; i++) {
    const x = flat[i * 3] / 10, y = flat[i * 3 + 1] / 10, c = flat[i * 3 + 2];
    if (c === CMD.STITCH) {
      if (down) {
        const t = palette[k];
        ends[count * 4] = px; ends[count * 4 + 1] = py; ends[count * 4 + 2] = x; ends[count * 4 + 3] = y;
        colors[count * 4] = t.r; colors[count * 4 + 1] = t.g; colors[count * 4 + 2] = t.b; colors[count * 4 + 3] = 255;
        count++;
      }
      px = x; py = y; down = true;
    } else if (c === CMD.JUMP) down = false;
    else if (c === CMD.COLOR_CHANGE) { k = Math.min(k + 1, palette.length - 1); down = false; }
    upto[i + 1] = count;
  }
  return { ends: ends.subarray(0, count * 4), colors: colors.subarray(0, count * 4), upto, count };
}

export class ThreadGL {
  /** Null when this computer has no graphics card to speak of: strokes on the plain canvas are quicker there. */
  static make() {
    try { return new ThreadGL(); } catch { return null; }
  }

  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = this.canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: true });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.lost = false;
    this.slow = false; // a frame took too long: the view then follows with the old picture and a sharp one is drawn when it stops
    this.canvas.addEventListener("webglcontextlost", () => { this.lost = true; });
    const shader = (type, text) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    this.at = Object.fromEntries(["view", "size", "halfMm", "px"].map((n) => [n, gl.getUniformLocation(prog, n)]));
    gl.bindVertexArray(gl.createVertexArray());
    this.where = {};
    this.first = 0;
    const attribute = (name, size, type, normal, data) => {
      const buffer = gl.createBuffer(), loc = (this.where[name] = gl.getAttribLocation(prog, name));
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, normal, 0, 0);
      if (!data) gl.vertexAttribDivisor(loc, 1);
      return buffer;
    };
    attribute("corner", 2, gl.FLOAT, false, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]));
    this.ends = attribute("ends", 4, gl.FLOAT, false, null);
    this.colors = attribute("color", 4, gl.UNSIGNED_BYTE, true, null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.flat = null;
    this.drawn = null;
  }

  /** Take in a pattern ({ flat, threads }); nothing is done when it is the one already here. */
  load({ flat, threads }) {
    if (this.flat === flat) return;
    const { gl } = this, b = threadBuffers(flat, threads);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ends);
    gl.bufferData(gl.ARRAY_BUFFER, b.ends, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colors);
    gl.bufferData(gl.ARRAY_BUFFER, b.colors, gl.STATIC_DRAW);
    this.flat = flat;
    this.upto = b.upto;
    this.drawn = null;
    this.slow = false;
  }

  /** Draw the records `from` to `upto` at a view ({ k, ox, oy } in page pixels) onto `this.canvas`, w by h page pixels. */
  draw({ w, h, dpr, k, ox, oy, from = 0, upto, threadMm }) {
    const d = this.drawn;
    if (d && d.w === w && d.h === h && d.dpr === dpr && d.k === k && d.ox === ox && d.oy === oy && d.from === from && d.upto === upto) return;
    const { gl, canvas, at } = this;
    const W = Math.max(1, Math.floor(w * dpr)), H = Math.max(1, Math.floor(h * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const t0 = performance.now();
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform3f(at.view, k * dpr, ox * dpr, oy * dpr);
    gl.uniform2f(at.size, W, H);
    gl.uniform1f(at.halfMm, Math.max(threadMm / 2, 0.4 / (k * dpr))); // never thinner than a pixel
    gl.uniform1f(at.px, k * dpr);
    const last = this.upto.length - 1, first = this.upto[Math.min(from, last)];
    if (first !== this.first) this.start(first);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.upto[Math.min(upto, last)] - first);
    if (!d) { // the first picture of a pattern is waited for and timed
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      this.slow = performance.now() - t0 > 45;
    }
    this.drawn = { w, h, dpr, k, ox, oy, from, upto };
  }

  /** Which stitch the next picture begins with. */
  start(first) {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ends);
    gl.vertexAttribPointer(this.where.ends, 4, gl.FLOAT, false, 0, first * 16);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colors);
    gl.vertexAttribPointer(this.where.color, 4, gl.UNSIGNED_BYTE, true, 0, first * 4);
    this.first = first;
  }
}
