// Getting pictures in and out. Everything stays on this computer.

let fileName = 'untitled';
const pause = () => new Promise(r => setTimeout(r, 30));

async function decode(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error(/\.hei[cf]$/i.test(file.name || '') || /hei[cf]/.test(file.type) ? `${file.name || 'That photo'} is a HEIC file, which Brave can't read. In Preview, choose File > Export and pick JPEG or PNG, then open that.` : `Couldn't read ${file.name || 'that file'} as an image. Try a JPG or PNG.`); }
  let k = Math.min(1, MAX_SIDE / bmp.width, MAX_SIDE / bmp.height, Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height)));
  const c = mk(bmp.width * k, bmp.height * k), g = cx(c); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  if (k < 1) toast(`Very large image, so it was reduced to ${c.width} × ${c.height}`);
  return c;
}
const baseName = f => (f.name || 'pasted image').replace(/\.[^.]+$/, '');
function startDoc(name, w, h, layers) {
  if (textEdit) { textEdit = null; textBox.hidden = true; } cloneFrom.clone = cloneFrom.heal = null; showOriginal = false;
  fileName = name; doc = { name, w, h, dpi: null, up: 1, layers, activeId: layers.at(-1)?.id, sel: null };
  history.past.length = history.future.length = 0; dirty = false; editMask = false; lastEnd = null; stroke = xform = drag = null;
  document.body.classList.add('has-doc'); document.title = `${name} – Photo Editor`;
  layoutView(); if (tool === 'crop') setTool('move'); fitView(); changed(); keepOriginal();
}
/** Remember how the picture looked when opened (reduced for very large photos, to save memory). */
function keepOriginal() { const k = Math.min(1, 4096 / Math.max(doc.w, doc.h)); original = { w: doc.w, h: doc.h, c: flat(doc.w * k, doc.h * k) }; }
const okToReplace = async () => !doc || !dirty || await ask('Replace the current image?', 'Your edits to it haven\'t been exported since the last change and will be lost.', 'Replace');
async function guarded(fn) { try { document.body.classList.add('busy'); await pause(); return await fn(); } catch (e) { console.error(e); toast(e.message, 7000); } finally { document.body.classList.remove('busy'); } }

async function openFiles(files, asLayers = false) {
  files = [...files].filter(Boolean); if (!files.length || stroke || drag) return; commitText();
  const project = files.find(f => /\.photoproject$/i.test(f.name));
  if (!asLayers && !(await okToReplace())) return;
  if (project) { if (asLayers && !(await okToReplace())) return; return guarded(() => loadProject(project)); }
  await guarded(async () => {
    for (const f of files) {
      const c = await decode(f);
      if (!asLayers || !doc) { startDoc(baseName(f), c.width, c.height, [newLayer(baseName(f), c)]); asLayers = true; }
      else addImageLayer(baseName(f), c);
    }
  });
}
function addImageLayer(name, c) {
  const k = Math.min(1, doc.w / c.width, doc.h / c.height), n = k < 1 ? redrawn(c, c.width * k, c.height * k, g => g.drawImage(c, 0, 0, c.width * k, c.height * k)) : c;
  act('Add image layer', () => insertLayer(newLayer(uniqueName(name), n, Math.round((doc.w - n.width) / 2), Math.round((doc.h - n.height) / 2)))); setTool('move');
}
function chooseFiles(asLayers) { const i = $('#file'); i.onchange = () => { const f = [...i.files]; i.value = ''; openFiles(f, asLayers); }; i.accept = asLayers ? 'image/*' : 'image/*,.photoproject'; i.click(); }

/* ---------- export ---------- */
function flat(w, h, bg) {
  sizeBuffers(); compose({ x: 0, y: 0, w: doc.w, h: doc.h });
  const c = mk(w, h), g = cx(c); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } g.imageSmoothingQuality = 'high'; g.drawImage(isLarger(comp, w, h) ? enlarge(comp, w, h) : comp, 0, 0, w, h); return c;
}
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The browser couldn\'t create that file. Try a smaller size.'))), type, q));
function crc32(b) { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
/** Record the print resolution in the file so it prints at the intended size. */
async function withDpi(blob, dpi) {
  if (!dpi || blob.type === 'image/webp') return blob;
  const b = new Uint8Array(await blob.arrayBuffer());
  if (blob.type === 'image/jpeg') { if (b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a) { const d = Math.max(1, Math.min(65535, Math.round(dpi))); b[13] = 1; b[14] = b[16] = d >> 8; b[15] = b[17] = d & 255; } return new Blob([b], { type: blob.type }); }
  const k = new Uint8Array(21), v = new DataView(k.buffer), ppm = Math.round(dpi / .0254); v.setUint32(0, 9); k.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); k[16] = 1; v.setUint32(17, crc32(k.subarray(4, 17)));
  return new Blob([b.subarray(0, 33), k, b.subarray(33)], { type: blob.type });
}
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

const readUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });
async function saveProject() {
  if (!doc) return;
  await guarded(async () => {
    const enc = async c => (c ? readUrl(await toBlob(c, 'image/png')) : null), layers = [];
    for (const l of doc.layers) layers.push({ name: l.name, x: l.x, y: l.y, visible: l.visible, opacity: l.opacity, blend: l.blend, adj: l.adj, text: l.text, backdrop: !!l.backdrop, canvas: await enc(l.canvas), mask: await enc(l.mask), adjMask: await enc(l.adjMask) });
    download(new Blob([JSON.stringify({ app: 'PhotoEditor', version: 1, name: fileName, w: doc.w, h: doc.h, dpi: doc.dpi, up: doc.up, active: doc.layers.findIndex(l => l.id === doc.activeId), layers })], { type: 'application/json' }), `${fileName}.photoproject`);
    dirty = false; toast('Project saved to your downloads. Open it later to keep editing the layers.');
  });
}
async function loadProject(file) {
  let p; try { p = JSON.parse(await file.text()); if (p.app !== 'PhotoEditor') throw 0; } catch { throw new Error('That project file is damaged or was not made by this editor.'); }
  const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const dec = async u => { if (!u) return null; if (!String(u).startsWith('data:image/png;base64,')) throw new Error('That project file is damaged.'); return decode(await dataBlob(u)); };
  const layers = [];
  for (const q of p.layers) {
    const l = newLayer(String(q.name), await dec(q.canvas), num(q.x, -1e5, 1e5, 0), num(q.y, -1e5, 1e5, 0));
    l.backdrop = !!q.backdrop; l.visible = !!q.visible; l.opacity = num(q.opacity, 0, 1, 1); l.blend = BLENDS.some(b => b[0] === q.blend) ? q.blend : 'source-over'; l.mask = await dec(q.mask); l.adjMask = await dec(q.adjMask);
    for (const k in ADJ_DEFAULT) l.adj[k] = num(q.adj?.[k], -1, 1, ADJ_DEFAULT[k]);
    const t = q.text; if (t && typeof t.str === 'string') l.text = { str: t.str.slice(0, 5000), font: FONTS.includes(t.font) ? t.font : FONTS[0], size: num(t.size, 2, 4000, 48), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#000000', bold: !!t.bold, italic: !!t.italic, align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'left', auto: !!t.auto };
    layers.push(l);
  }
  startDoc(String(p.name), num(p.w, 1, MAX_SIDE, 1), num(p.h, 1, MAX_SIDE, 1), layers); doc.dpi = p.dpi || null; doc.up = num(p.up, 1, 100, 1); doc.activeId = layers[p.active]?.id ?? doc.activeId; changed(); keepOriginal();
}
const dataBlob = async u => { const s = atob(u.slice(u.indexOf(',') + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Blob([b], { type: 'image/png' }); };

/* ---------- clipboard and drag-in ---------- */
async function copyPixels(cut) {
  const l = needLayer(); if (!l) return; const p = pickedPixels(l); if (!p) return toast('Nothing on this layer inside the selection');
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(p.canvas, 'image/png') })]); toast('Copied. Paste here or in another app.'); if (cut && doc.sel) deleteSelected(); }
  catch { toast('Brave blocked access to the clipboard. Allow it in the address bar and try again.'); }
}
addEventListener('paste', e => { if (e.target.matches?.('input,textarea')) return; const f = [...e.clipboardData.files].filter(q => q.type.startsWith('image/')); if (f.length) { e.preventDefault(); openFiles(f, true); } });
addEventListener('dragover', e => { e.preventDefault(); if ([...e.dataTransfer.types].includes('Files')) document.body.classList.add('dropping'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dropping'); if (e.dataTransfer.files.length) openFiles(e.dataTransfer.files, true); });
addEventListener('beforeunload', e => { if (doc && dirty) e.preventDefault(); });
