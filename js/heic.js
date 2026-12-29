// HEIC, the iPhone's own photo format. Brave can't open it as a picture, but it can decode the compression inside, which is
// the same as in HEVC video. So: take the file apart, decode the tiles the picture is made of, and put them together.

/** Step through the boxes a file is made of. */
function* heicBoxes(b, at, end) {
  while (at + 8 <= end) {
    let size = u32(b, at), head = 8; if (size === 1) { size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12); head = 16; } else if (!size) size = end - at;
    if (size < head || at + size > end) throw new Error('That HEIC file is damaged or incomplete.');
    yield { type: chars(b, at + 4), at: at + head, end: at + size }; at += size;
  }
}
/** The file's contents: pictures and notes by number, each with its properties and what it refers to. */
function openHeic(b) {
  const items = new Map(), item = id => items.get(id) || items.set(id, { id, type: '', mime: '', parts: [], inside: 0, props: [], refs: {} }).get(id);
  let meta, main, idat = 0, props = [], p = 0; const num = n => { let t = 0; while (n--) t = t * 256 + b[p++]; return t; };
  for (const q of heicBoxes(b, 0, b.length)) if (q.type === 'meta') { meta = q; break; } if (!meta) throw new Error('That HEIC file has no picture in it.');
  for (const q of heicBoxes(b, meta.at + 4, meta.end)) {
    const v = b[q.at]; p = q.at + 4;
    if (q.type === 'pitm') main = num(v ? 4 : 2);
    else if (q.type === 'idat') idat = q.at;
    else if (q.type === 'iinf') { num(v ? 4 : 2); for (const e of heicBoxes(b, p, q.end)) { const ver = b[e.at]; if (ver < 2) continue; p = e.at + 4; const it = item(num(ver > 2 ? 4 : 2)); it.type = chars(b, p + 2); if (it.type === 'mime') { const from = b.indexOf(0, p + 6) + 1; it.mime = chars(b, from, b.indexOf(0, from) - from); } } }
    else if (q.type === 'iref') for (const e of heicBoxes(b, p, q.end)) { p = e.at; const n = v ? 4 : 2, it = item(num(n)); for (let k = num(2); k; k--) (it.refs[e.type] ??= []).push(num(n)); }
    else if (q.type === 'iloc') {
      const a = num(1), c = num(1), wide = v < 2 ? 2 : 4;
      for (let k = num(wide); k; k--) { const it = item(num(wide)); if (v) it.inside = num(2) & 15; num(2); const base = num(c >> 4); for (let j = num(2); j; j--) { if (v) num(c & 15); const from = base + num(a >> 4); it.parts.push([from, num(a & 15)]); } }
    } else if (q.type === 'iprp') for (const e of heicBoxes(b, q.at, q.end)) {
      if (e.type === 'ipco') props = [...heicBoxes(b, e.at, e.end)];
      else if (e.type === 'ipma') { const ver = b[e.at], long = b[e.at + 3] & 1; p = e.at + 4; for (let k = num(4); k; k--) { const it = item(num(ver ? 4 : 2)); for (let j = num(1); j; j--) { const at = long ? num(2) & 0x7fff : num(1) & 0x7f; if (props[at - 1]) it.props.push(props[at - 1]); } } }
    }
  }
  const data = it => joined(...it.parts.map(([at, n]) => { const from = at + (it.inside === 1 ? idat : 0); return b.subarray(from, from + n); }));
  return { b, items, main: item(main), data, prop: (it, type) => it.props.find(q => q.type === type) };
}
/** The name video decoders use for this flavor of HEVC, such as hvc1.1.6.L90.B0. */
function hevcName(c) {
  let flags = 0; for (let i = 0; i < 32; i++) if (c[2 + (i >> 3)] >> (7 - i % 8) & 1) flags += 2 ** i; const limits = [...c.subarray(6, 12)]; while (limits.length && !limits.at(-1)) limits.pop();
  return ['hvc1', ['', 'A', 'B', 'C'][c[1] >> 6] + (c[1] & 31), flags.toString(16).toUpperCase(), (c[1] >> 5 & 1 ? 'H' : 'L') + c[12], ...limits.map(v => v.toString(16).toUpperCase())].join('.');
}
/** How the file's colors are stored, in the decoder's terms. iPhone files give a profile and leave out the rest, which is always the same. */
function heicColors(f, it) {
  const all = [it, ...(it.refs.dimg || []).slice(0, 1).map(id => f.items.get(id))].flatMap(q => q.props).filter(q => q.type === 'colr'), kind = q => chars(f.b, q.at), nclx = all.find(q => kind(q) === 'nclx'), icc = all.find(q => /prof|rICC/.test(kind(q)));
  const n = nclx ? [4, 6, 8].map(o => u16(f.b, nclx.at + o)) : [2, 2, 2], wide = icc ? wideProfile(f.b.subarray(icc.at + 4, icc.end)) : nclx ? n[0] === 9 || n[0] === 12 : null;
  return { wide, decode: { primaries: { 1: 'bt709', 9: 'bt2020', 12: 'smpte432' }[n[0]] || (wide ? 'smpte432' : 'bt709'), transfer: { 1: 'bt709', 16: 'pq', 18: 'hlg' }[n[1]] || 'iec61966-2-1', matrix: { 1: 'bt709', 9: 'bt2020-ncl' }[n[2]] || 'smpte170m', fullRange: nclx ? f.b[nclx.at + 10] >> 7 === 1 : true } };
}
/** Decode one of the file's pictures into a canvas, the right way up. */
async function heicPicture(f, it, cs) {
  const { b } = f; let tiles = [it], cols = 1, W, H;
  if (it.type === 'grid') { const g = f.data(it), n = g[1] & 1 ? 4 : 2, read = n === 4 ? u32 : u16; cols = g[3] + 1; W = read(g, 4); H = read(g, 4 + n); tiles = (it.refs.dimg || []).map(id => f.items.get(id)); }
  else { const s = f.prop(it, 'ispe'); if (s) { W = u32(b, s.at + 4); H = u32(b, s.at + 8); } }
  if (!W || !H || !tiles.length || tiles.some(t => t?.type !== 'hvc1')) throw new Error('This HEIC file stores its picture in a way the editor can\'t read. In Preview, choose File > Export and pick JPEG.');
  let c = mk(W, H, cs); const g = cx(c), size = f.prop(tiles[0], 'ispe'), tw = size ? u32(b, size.at + 4) : W, th = size ? u32(b, size.at + 8) : H;
  await decodeHevc(tiles.map(t => f.data(t)), b.slice(f.prop(tiles[0], 'hvcC').at, f.prop(tiles[0], 'hvcC').end), tw, th, heicColors(f, it).decode, (frame, i) => g.drawImage(frame, i % cols * tw, Math.floor(i / cols) * th));
  for (const q of it.props) { // turns and flips happen in the order they're listed
    const v = b[q.at]; if (q.type === 'irot') c = upright(c, [1, 8, 3, 6][v & 3], cs); else if (q.type === 'imir') c = upright(c, v & 1 ? 2 : 4, cs);
    else if (q.type === 'clap') { const [w, h, x, y] = [0, 8, 16, 24].map(o => (u32(b, q.at + o) | 0) / u32(b, q.at + o + 4)), n = mk(w, h, cs); cx(n).drawImage(c, -Math.round((c.width - w) / 2 + x), -Math.round((c.height - h) / 2 + y)); c = n; }
  }
  return c;
}
/** Turn a picture the right way up. o is an EXIF orientation number, 1 to 8. */
function upright(src, o, cs) {
  if (!(o > 1 && o < 9)) return src; const { width: w, height: h } = src, c = o > 4 ? mk(h, w, cs) : mk(w, h, cs), g = cx(c);
  g.setTransform(...[[-1, 0, 0, 1, w, 0], [-1, 0, 0, -1, w, h], [1, 0, 0, -1, 0, h], [0, 1, 1, 0, 0, 0], [0, 1, -1, 0, h, 0], [0, -1, -1, 0, h, w], [0, -1, 1, 0, 0, w]][o - 2]); g.drawImage(src, 0, 0); return c;
}
/** Run compressed tiles through the browser's video decoder. draw(frame, i) gets each finished one. */
async function decodeHevc(tiles, setup, w, h, colorSpace, draw) {
  const config = { codec: hevcName(setup), codedWidth: w, codedHeight: h, description: setup, colorSpace }, can = globalThis.VideoDecoder && (await VideoDecoder.isConfigSupported(config).catch(() => null))?.supported;
  if (!can) throw new Error('This browser can\'t decode HEIC photos on this computer. In Preview, choose File > Export and pick JPEG, then open that.');
  let bad = null, done = 0; const d = new VideoDecoder({ output(f) { try { draw(f, f.timestamp); done++; } finally { f.close(); } }, error(e) { bad = e; } });
  try { d.configure(config); tiles.forEach((data, i) => d.decode(new EncodedVideoChunk({ type: 'key', timestamp: i, data }))); await d.flush(); } catch (e) { bad ??= e; } finally { if (d.state !== 'closed') d.close(); }
  if (bad || done < tiles.length) { console.error(bad); throw new Error('Part of that HEIC photo couldn\'t be decoded. In Preview, choose File > Export and pick JPEG, then open that.'); }
}
