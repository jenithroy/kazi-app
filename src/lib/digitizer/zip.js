/** A zip file with the files in it as they are. (Stitch files are small: making them smaller would save next to nothing.) */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** @param {{ name: string, bytes: Uint8Array }[]} files @returns {Uint8Array} */
export function zipFiles(files, when = new Date()) {
  const text = new TextEncoder(), parts = [], index = [], block = (size) => { const b = new Uint8Array(size); return [b, new DataView(b.buffer)]; };
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), date = ((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  let at = 0;
  // What both the entry itself and its line in the list at the end say about a file, from `o` on. (0x0800: the name is UTF-8, so names in any script come out right.)
  const facts = (v, o, name, bytes, sum) => {
    v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 4, 0, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, date, true);
    v.setUint32(o + 10, sum, true); v.setUint32(o + 14, bytes.length, true); v.setUint32(o + 18, bytes.length, true); v.setUint16(o + 22, name.length, true);
  };
  for (const f of files) {
    const name = text.encode(f.name), sum = crc32(f.bytes), [entry, e] = block(30 + name.length), [line, l] = block(46 + name.length);
    e.setUint32(0, 0x04034b50, true); facts(e, 4, name, f.bytes, sum); entry.set(name, 30);
    l.setUint32(0, 0x02014b50, true); l.setUint16(4, 20, true); facts(l, 6, name, f.bytes, sum); l.setUint32(42, at, true); line.set(name, 46);
    parts.push(entry, f.bytes);
    index.push(line);
    at += entry.length + f.bytes.length;
  }
  const size = index.reduce((s, l) => s + l.length, 0), [end, v] = block(22), out = new Uint8Array(at + size + 22);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  let p = 0;
  for (const b of [...parts, ...index, end]) { out.set(b, p); p += b.length; }
  return out;
}
