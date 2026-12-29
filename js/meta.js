// What a photo file says about itself: its colors, its print resolution and the camera's notes (EXIF).

const chars = (b, at, n = 4) => String.fromCharCode(...b.subarray(at, at + n));
const u16 = (b, i) => b[i] << 8 | b[i + 1], u32 = (b, i) => b[i] * 2 ** 24 + (b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]);
const joined = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };

/** What a file really is, from its first bytes. Its name can be wrong: photos from a phone sometimes say .jpg but are HEIC. */
function fileKind(b, name = '') {
  const t = chars(b, 0, 12);
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpeg';
  if (t.startsWith('\x89PNG')) return 'png';
  if (t.startsWith('RIFF') && t.endsWith('WEBP')) return 'webp';
  if (t.slice(4, 8) === 'ftyp') { const kinds = chars(b, 8, Math.min(200, u32(b, 0) - 8)); return /crx /.test(kinds) ? 'raw' : /avi[fs]/.test(kinds) ? 'avif' : /he[iv][cxms]|m[is]f1/.test(kinds) ? 'heic' : 'video'; }
  if (t.startsWith('8BPS')) return 'psd'; if (t.startsWith('%PDF')) return 'pdf';
  if (/^(FUJIFILMCCD|IIR[OS]|IIU\0)/.test(t) || (/^(II\*\0|MM\0\*)/.test(t) && !/\.tiff?$/i.test(name))) return 'raw'; // camera RAW files are mostly TIFFs underneath
  return /^(II\*\0|MM\0\*)/.test(t) ? 'tiff' : 'other';
}
/** The labelled sections that come before a JPEG's picture data. */
function jpegParts(b) {
  const out = []; let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) { const id = b[i + 1]; if (id === 0xff) { i++; continue; } if (id === 0xda || id === 0xd9) break; const end = i + 2 + u16(b, i + 2); out.push({ id, at: i + 4, end: Math.min(end, b.length) }); i = end; }
  return out;
}
/** Can this color profile describe colors well outside sRGB? Compares the triangles between their red, green and blue. null means it doesn't say. */
function wideProfile(b) {
  if (!b || b.length < 132) return null; const at = {}; for (let i = 0, p = 132; i < u32(b, 128) && p + 12 <= b.length; i++, p += 12) at[chars(b, p)] = u32(b, p + 4);
  const xy = ['rXYZ', 'gXYZ', 'bXYZ'].map(t => { if (!at[t]) return null; const [x, y, z] = [8, 12, 16].map(o => (u32(b, at[t] + o) | 0) / 65536); return [x / (x + y + z), y / (x + y + z)]; }); if (xy.includes(null)) return null;
  const [r, g, q] = xy, area = Math.abs((r[0] - q[0]) * (g[1] - q[1]) - (g[0] - q[0]) * (r[1] - q[1])) / 2; return area > .1091 * 1.1; // sRGB's own is .1091
}
const inflate = async b => { try { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); } catch { return null; } };
/** { kind, wide: true, false, or null if unknown, dpi, exif, extras: where a JPEG lists its other pictures } */
async function readMeta(b, name) {
  const m = { kind: fileKind(b, name), wide: null, dpi: null, exif: null, extras: 0 };
  if (m.kind === 'jpeg') {
    const icc = []; for (const { id, at, end } of jpegParts(b)) {
      const tag = chars(b, at, 12);
      if (id === 0xe0 && tag.startsWith('JFIF\0')) m.dpi = b[at + 7] === 1 ? u16(b, at + 8) : b[at + 7] === 2 ? u16(b, at + 8) * 2.54 : null;
      else if (id === 0xe1 && tag.startsWith('Exif\0\0')) m.exif ??= b.slice(at + 6, end);
      else if (id === 0xe2 && tag === 'ICC_PROFILE\0') icc[b[at + 12]] = b.subarray(at + 14, end);
      else if (id === 0xe2 && tag.startsWith('MPF\0')) m.extras = at + 4;
    }
    m.wide = icc.length ? wideProfile(joined(...icc.filter(Boolean))) : false;
  } else if (m.kind === 'png') {
    m.wide = false; for (let i = 8; i + 12 <= b.length;) {
      const n = u32(b, i), t = chars(b, i + 4), at = i + 8; i = at + n + 4;
      if (t === 'pHYs' && b[at + 8] === 1) m.dpi = u32(b, at) * .0254; else if (t === 'eXIf') m.exif = b.slice(at, at + n);
      else if (t === 'iCCP') m.wide = wideProfile(await inflate(b.subarray(b.indexOf(0, at) + 2, at + n))); else if (t === 'cICP') m.wide = [9, 11, 12].includes(b[at]);
    }
  } else if (m.kind === 'webp') {
    m.wide = false; for (let i = 12; i + 8 <= b.length;) { const n = b[i + 4] + b[i + 5] * 256 + b[i + 6] * 65536 + b[i + 7] * 2 ** 24, t = chars(b, i), at = i + 8; i = at + n + (n & 1); if (t === 'ICCP') m.wide = wideProfile(b.subarray(at, at + n)); else if (t === 'EXIF') m.exif = b.slice(at, at + n); }
  }
  finishMeta(m); return m;
}
/** Cameras write 72 DPI on everything, which says nothing about printing, so only believe a real print resolution. */
function finishMeta(m) {
  const x = m.exif && openExif(m.exif); if (!x) m.exif = null; else if (!(m.dpi > 1)) m.dpi = exifNumber(x.main.get(0x011a), x.le) * (exifNumber(x.main.get(0x0128), x.le) === 3 ? 2.54 : 1);
  m.dpi = m.dpi >= 150 && m.dpi <= 2400 ? Math.round(m.dpi) : null;
}

/* ---------- EXIF ---------- */
const EXIF_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]; // bytes per value, by type
/** One list of EXIF entries, as tag → { type, count, bytes }. Values stay exactly as the camera stored them. */
function exifList(b, v, le, at) {
  const out = new Map(), n = v.getUint16(at, le);
  for (let i = 0, p = at + 2; i < n && p + 12 <= b.length; i++, p += 12) {
    const type = v.getUint16(p + 2, le), count = v.getUint32(p + 4, le), size = (EXIF_SIZE[type] || 0) * count, from = size > 4 ? v.getUint32(p + 8, le) : p + 8;
    if (size && from + size <= b.length) out.set(v.getUint16(p, le), { type, count, bytes: b.slice(from, from + size) });
  }
  return out;
}
/** Take EXIF apart: general notes, the shot itself, and where it was taken. Returns null if it's unreadable. */
function openExif(b) {
  try {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49; if (v.getUint16(2, le) !== 42) return null;
    const main = exifList(b, v, le, v.getUint32(4, le)), sub = tag => (main.has(tag) ? exifList(b, v, le, exifNumber(main.get(tag), le)) : new Map()); return { le, main, shot: sub(0x8769), place: sub(0x8825) };
  } catch { return null; }
}
function exifNumber(e, le, i = 0) {
  if (!e) return NaN; const v = new DataView(e.bytes.buffer), p = EXIF_SIZE[e.type] * i;
  return { 3: () => v.getUint16(p, le), 4: () => v.getUint32(p, le), 5: () => v.getUint32(p, le) / v.getUint32(p + 4, le), 9: () => v.getInt32(p, le), 10: () => v.getInt32(p, le) / v.getInt32(p + 4, le) }[e.type]?.() ?? e.bytes[p];
}
const hasPlace = b => !!b && !!openExif(b)?.place.size;
/** EXIF for an exported picture: date, camera and lens as they were, with everything that no longer fits (size, rotation, preview, maker's notes) put right or left out. */
function makeExif(src, { w, h, dpi, wide, place }) {
  const x = src && openExif(src); if (!x) return null; const { le } = x;
  const one = (type, v) => { const bytes = new Uint8Array(EXIF_SIZE[type]), d = new DataView(bytes.buffer); if (type === 3) d.setUint16(0, v, le); else d.setUint32(0, type === 5 ? Math.round(v * 100) : v, le); if (type === 5) d.setUint32(4, 100, le); return { type, count: 1, bytes }; };
  const main = new Map([0x010e, 0x010f, 0x0110, 0x0131, 0x0132, 0x013b, 0x013c, 0x8298].filter(t => x.main.has(t)).map(t => [t, x.main.get(t)])), shot = new Map(x.shot);
  for (const t of [0x927c, 0xa005, 0x9214, 0xa214, 0x9102]) shot.delete(t); // the maker's own data, and spots in the old frame
  main.set(0x0112, one(3, 1)).set(0x011a, one(5, dpi || 72)).set(0x011b, one(5, dpi || 72)).set(0x0128, one(3, 2)); shot.set(0xa001, one(3, wide ? 65535 : 1)).set(0xa002, one(4, w)).set(0xa003, one(4, h));
  const pack = (list, at) => { // entries in order, then the values too long to fit inside them
    const all = [...list].sort((p, q) => p[0] - q[0]), head = new Uint8Array(6 + all.length * 12), d = new DataView(head.buffer), tail = []; let next = at + head.length; d.setUint16(0, all.length, le);
    all.forEach(([tag, e], i) => { const p = 2 + i * 12; d.setUint16(p, tag, le); d.setUint16(p + 2, e.type, le); d.setUint32(p + 4, e.count, le); if (e.bytes.length <= 4) return head.set(e.bytes, p + 8); d.setUint32(p + 8, next, le); const pad = e.bytes.length & 1; tail.push(e.bytes, new Uint8Array(pad)); next += e.bytes.length + pad; });
    return joined(head, ...tail);
  };
  const keepPlace = place && x.place.size; main.set(0x8769, one(4, 0)); if (keepPlace) main.set(0x8825, one(4, 0));
  const shotAt = 8 + pack(main, 8).length, shotData = pack(shot, shotAt), placeAt = shotAt + shotData.length; main.set(0x8769, one(4, shotAt)); if (keepPlace) main.set(0x8825, one(4, placeAt));
  return joined(new Uint8Array(le ? [73, 73, 42, 0, 8, 0, 0, 0] : [77, 77, 0, 42, 0, 0, 0, 8]), pack(main, 8), shotData, keepPlace ? pack(x.place, placeAt) : new Uint8Array(0));
}

/* ---------- writing it back ---------- */
function crc32(b) { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
/** Add the print resolution, so it prints at the intended size, and the camera's notes to an exported JPG or PNG. */
async function labelled(blob, dpi, exif) {
  if ((!dpi && !exif) || blob.type === 'image/webp') return blob; const b = new Uint8Array(await blob.arrayBuffer());
  if (blob.type === 'image/jpeg') {
    const jfif = b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a, at = jfif ? 4 + u16(b, 4) : 2; if (jfif && dpi) { const d = Math.max(1, Math.min(65535, Math.round(dpi))); b[13] = 1; b[14] = b[16] = d >> 8; b[15] = b[17] = d & 255; }
    const n = exif ? exif.length + 8 : 0; return new Blob([b.subarray(0, at), ...(n && n < 65536 ? [new Uint8Array([255, 0xe1, n >> 8, n & 255, 69, 120, 105, 102, 0, 0]), exif] : []), b.subarray(at)], { type: blob.type });
  }
  const chunk = (name, data) => { const c = new Uint8Array(data.length + 12), v = new DataView(c.buffer); v.setUint32(0, data.length); c.set([...name].map(q => q.charCodeAt(0)), 4); c.set(data, 8); v.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length))); return c; };
  const res = new Uint8Array(9), v = new DataView(res.buffer), perMeter = Math.round((dpi || 0) / .0254); v.setUint32(0, perMeter); v.setUint32(4, perMeter); res[8] = 1;
  return new Blob([b.subarray(0, 33), ...(dpi ? [chunk('pHYs', res)] : []), ...(exif ? [chunk('eXIf', exif)] : []), b.subarray(33)], { type: blob.type });
}
