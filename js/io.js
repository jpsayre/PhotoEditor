// Getting pictures in and out. Everything stays on this computer.

let fileName = 'untitled';
const pause = () => new Promise(r => setTimeout(r, 30));

const reduced = (w, h) => Math.min(1, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_PIXELS / (w * h))); // how much a picture must shrink to be workable
/** Any picture the browser can read, as a canvas. */
async function decode(file, cs = space) {
  const bmp = await createImageBitmap(file), c = mk(bmp.width, bmp.height, cs); cx(c).drawImage(bmp, 0, 0); bmp.close(); return c;
}
/** Does a picture use colors sRGB can't show? For files that don't say what color range they're in. */
function usesWide(pic) {
  const k = Math.min(1, 300 / Math.max(pic.width, pic.height)), c = mk(pic.width * k, pic.height * k, 'display-p3'), g = cx(c); g.drawImage(pic, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data, light = v => ((v / 255 + .055) / 1.055) ** 2.4; let n = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; const r = light(d[i]), e = light(d[i + 1]), b = light(d[i + 2]), v = [1.2249 * r - .2247 * e, 1.0419 * e - .042 * r, 1.0979 * b - .0197 * r - .0786 * e]; if (Math.max(...v) > 1.03 || Math.min(...v) < -.015) n++; }
  return n > d.length / 4 * .001;
}
const CANT_OPEN = { raw: 'is a camera RAW file, which this editor can\'t open yet. In Photos or Preview, export it as a JPEG and open that.', tiff: 'is a TIFF, which Brave can\'t read. In Preview, choose File > Export and pick PNG, then open that.', psd: 'is a Photoshop file. Export it as a PNG or JPG first, then open that.', pdf: 'is a PDF. In Preview, choose File > Export and pick PNG, then open that.', video: 'is a video, not a photo.' };
/** Open a photo: { c: its pixels, dpi, exif, gain: its HDR gain map }. The canvas gets the wide color space if the photo has wide colors. */
async function readPhoto(file) {
  const name = file.name || 'That picture'; let b; try { b = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error(`Couldn't read ${name}. It may have been moved or deleted.`); }
  const m = await readMeta(b, name); let pic, heic = null; if (CANT_OPEN[m.kind]) throw new Error(`${name} ${CANT_OPEN[m.kind]}`);
  if (m.kind === 'heic') {
    heic = openHeic(b); const note = [...heic.items.values()].find(q => q.type === 'Exif' && q.refs.cdsc?.includes(heic.main.id)); if (note) { const e = heic.data(note); m.exif = e.slice(4 + u32(e, 0)); finishMeta(m); }
    m.wide = heicColors(heic, heic.main).wide; pic = await heicPicture(heic, heic.main, m.wide === false ? 'srgb' : 'display-p3');
  } else try { pic = await createImageBitmap(file); } catch { throw new Error(`Couldn't read ${name} as an image. Try a JPG or PNG.`); }
  const cs = m.wide ?? usesWide(pic) ? 'display-p3' : 'srgb', k = reduced(pic.width, pic.height); let c = pic;
  if (k < 1 || pic._cs !== cs) { c = mk(pic.width * k, pic.height * k, cs); const g = cx(c); g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, c.width, c.height); pic.close?.(); }
  if (k < 1) toast(`Very large image, so it was reduced to ${c.width} × ${c.height}`);
  return { c, dpi: m.dpi && m.dpi * k, exif: m.exif, gain: findGain(b, m, heic) };
}
const baseName = f => (f.name || 'pasted image').replace(/\.[^.]+$/, '');
/** Show a new picture. about: its color space, print resolution and camera notes. */
function startDoc(name, w, h, layers, { cs = 'srgb', dpi = null, exif = null } = {}) {
  if (textEdit) { textEdit = null; textBox.hidden = true; } cloneFrom.clone = cloneFrom.heal = null; showOriginal = maskView = false; hdrPhoto = null; space = cs; endOffer();
  fileName = name; projectFile = null; doc = { name, w, h, dpi, exif, space, up: 1, layers, activeId: layers.at(-1)?.id, sel: null, saved: [] };
  history.past.length = history.future.length = 0; dirty = false; editMask = false; lastEnd = lastSel = null; stroke = xform = drag = null;
  document.body.classList.add('has-doc'); document.title = `${name} – Photo Editor`;
  layoutView(); if (tool === 'crop') setTool('move'); showBox(false); fitView(); changed(); keepOriginal();
}
/** Close the picture and go back to the opening screen, where the next photo sets the canvas size. */
async function newProject() {
  if (!doc || saving || !(await okToReplace('Start a new project?', 'Start new'))) return;
  if (tool === 'crop') setTool('move');
  textEdit = null; textBox.hidden = true; cloneFrom.clone = cloneFrom.heal = null; showOriginal = maskView = false; stroke = xform = drag = crop = null;
  doc = original = projectFile = edge = lastEnd = lastSel = hdrPhoto = null; history.past.length = history.future.length = 0; dirty = editMask = false; fileName = 'untitled';
  endOffer(); document.body.classList.remove('has-doc', 'comparing'); document.title = 'Photo Editor'; $('#info').textContent = ''; $('#list').replaceChildren(); syncSaved(); $('#selbar').hidden = true;
  for (const c of [viewC, overC, $('#hist')]) cx(c).clearRect(0, 0, c.width, c.height);
  syncOptions(); syncAdjust(); syncInks(); showRecovery();
}
/** Remember how the picture looked when opened (reduced for very large photos, to save memory). */
function keepOriginal() { const k = Math.min(1, 4096 / Math.max(doc.w, doc.h)); original = { w: doc.w, h: doc.h, c: flat(doc.w * k, doc.h * k) }; }
/** Before putting something else in the current picture's place: make sure nothing gets lost by accident. */
async function okToReplace(title = 'Replace the current picture?', yes = 'Replace') {
  if (doc && dirty && !(await ask(title, exportedAt === history.past.at(-1) && exportedAt ? 'You exported this picture, but its layers aren\'t saved as a project, so you couldn\'t change them later.' : 'Changes since you last saved or exported it will be lost.', yes))) return false;
  if (doc) forgetRecovery(); return true;
}
let exportedAt = null; // the last undo step that made it into an exported file
async function guarded(fn) { try { document.body.classList.add('busy'); await pause(); return await fn(); } catch (e) { console.error(e); toast(e.message, 7000); } finally { document.body.classList.remove('busy'); } }

/** Several pictures arrived at once. iPhone photos can come with their original or other versions, so ask instead of stacking them all. */
async function pickPictures(files) {
  const seen = []; let bad = null, skipped = 0;
  for (const f of files) { // one at a time, keeping only a small preview, so a pile of big photos doesn't fill the memory
    try { const { c } = await readPhoto(f), k = Math.min(1, 320 / Math.max(c.width, c.height)); seen.push({ f, w: c.width, h: c.height, t: redrawn(c, Math.max(1, c.width * k), Math.max(1, c.height * k), (g, o) => { g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); }) }); }
    catch (e) { bad ??= e; skipped++; }
  }
  if (!seen.length) throw bad; if (skipped) toast(`Skipped ${skipped} file${skipped > 1 ? 's' : ''} the editor can't open as a picture (such as a video)`, 7000);
  if (seen.length === 1) return [seen[0].f];
  document.body.classList.remove('busy'); let one = null; const d = $('#dlg'); d.classList.add('pics');
  const all = await dialog(`${seen.length} pictures came in`, [el('p', { textContent: 'Click the one you want. iPhone photos sometimes arrive with their original or other crops.' }),
    el('div', { className: 'piclist' }, ...seen.map(s => el('button', { title: `Use only ${s.f.name}`, onclick: () => { one = s.f; d.close(); } }, s.t, el('span', { textContent: s.f.name }), el('span', { className: 'dim', textContent: `${s.w} × ${s.h}` }))))], `Use all ${seen.length} as layers`);
  d.classList.remove('pics'); return one ? [one] : all ? seen.map(s => s.f) : [];
}
async function openFiles(files, asLayers = false) {
  files = [...files].filter(Boolean); if (!files.length || stroke || drag || $('#dlg').open) return; commitText();
  const project = files.find(f => /\.photoproject$/i.test(f.name));
  if (!asLayers && !(await okToReplace())) return;
  if (project) { if (asLayers && !(await okToReplace())) return; return guarded(() => loadProject(project)); }
  if (files.length > 1) { files = await guarded(() => pickPictures(files)); if (!files?.length) return; }
  await guarded(async () => {
    for (const f of files) {
      const { c, dpi, exif, gain } = await readPhoto(f), name = baseName(f), bright = gain && wantsMatch() ? await lifted(c, gain) : null; // HDR photos open the way the person chose last time
      if (asLayers && doc) { addImageLayer(name, bright || c); continue; }
      const l = newLayer(name, bright || c); startDoc(name, c.width, c.height, [l], { cs: c._cs, dpi, exif }); asLayers = true;
      if (gain) { hdrPhoto = { id: l.id, plain: c, bright, gain, ver: c._v }; offerMatch(); }
    }
  });
}
/** Make room for the vivid colors of a picture being added to an ordinary one. */
function widen() { doc.space = space = 'display-p3'; for (const l of doc.layers) if (!l.fx) l.canvas = copyOf(l.canvas); }
function addImageLayer(name, c) {
  const k = Math.min(1, doc.w / c.width, doc.h / c.height);
  act('Add image layer', () => {
    if (c._cs === 'display-p3' && space !== c._cs) widen(); const n = k < 1 || c._cs !== space ? redrawn(c, c.width * k, c.height * k, (g, o) => g.drawImage(o, 0, 0, c.width * k, c.height * k)) : c;
    const l = newLayer(uniqueName(name), n, Math.round((doc.w - n.width) / 2), Math.round((doc.h - n.height) / 2)); if (k < 1) shrunk(l, c, k); insertLayer(l);
  });
  setTool('move');
}
/** Remember a shrunk layer's full-size pixels, so enlarging it again later brings the detail back. */
function shrunk(l, c, k) { const now = { canvas: l.canvas, mask: null, adjMask: null }; l.orig = { was: { canvas: c, mask: null, adjMask: null }, m: new DOMMatrix().scale(l.canvas.width / c.width, l.canvas.height / c.height), now, ver: { canvas: l.canvas._v } }; }
async function chooseFiles(asLayers) {
  if (!asLayers && typeof showOpenFilePicker === 'function') {
    let picked; try { picked = await showOpenFilePicker({ multiple: true, types: [{ description: 'Photos and projects', accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.heic', '.heif'], 'application/x-photoproject': ['.photoproject'] } }] }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
    return openFiles(await Promise.all(picked.map(async h => { const f = await h.getFile(); handles.set(f, h); return f; })));
  }
  const i = $('#file'); i.onchange = () => { const f = [...i.files]; i.value = ''; openFiles(f, asLayers); }; i.accept = asLayers ? 'image/*' : 'image/*,.photoproject'; i.click();
}

/* ---------- export ---------- */
/** The finished picture as one canvas, at any size and in either color space. */
function flat(w, h, bg, cs = space) {
  sizeBuffers(); compose({ x: 0, y: 0, w: doc.w, h: doc.h });
  const c = mk(w, h, cs), g = cx(c); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } g.imageSmoothingQuality = 'high'; g.drawImage(isLarger(comp, w, h) ? enlarge(comp, w, h) : comp, 0, 0, w, h); return c;
}
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The browser couldn\'t create that file. Try a smaller size.'))), type, q));
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

const encoded = new WeakMap(); // canvases already turned into PNG, so saving again only has to do what changed
async function png(c) { if (!c) return null; const k = encoded.get(c); if (k?.v === c._v) return k.blob; const v = c._v, blob = await toBlob(c, 'image/png'); encoded.set(c, { v, blob }); return blob; }
/** Everything in the project: head describes it, blobs holds the pictures head refers to by number. */
async function packProject() {
  const now = { ...snapshot(), name: fileName, exif: doc.exif }, blobs = [], keep = async c => { const b = await png(c); return b ? blobs.push(b) - 1 : null; }, layers = []; // a snapshot, in case of more edits while this runs
  for (const l of now.layers) layers.push({ name: l.name, x: l.x, y: l.y, visible: l.visible, opacity: l.opacity, blend: l.blend, adj: l.adj, radials: l.radials, text: l.text, backdrop: !!l.backdrop, fx: l.fx, maskOff: l.maskOff, canvas: l.fx ? null : await keep(l.canvas), mask: await keep(l.mask), adjMask: await keep(l.adjMask) });
  const saved = now.saved.map(s => ({ name: s.name, m: [s.m.a, s.m.b, s.m.c, s.m.d, s.m.e, s.m.f], data: blobs.push(s.blob) - 1 }));
  return { head: { name: now.name, w: now.w, h: now.h, dpi: now.dpi, up: now.up, space: now.space, exif: now.exif ? blobs.push(new Blob([now.exif])) - 1 : null, active: now.layers.findIndex(l => l.id === now.activeId), layers, saved }, blobs };
}
/** A project file: one line saying what it is, the description, then the pictures one after another. */
async function projectBlob() {
  const { head, blobs } = await packProject(), text = new Blob([JSON.stringify({ ...head, sizes: blobs.map(b => b.size) })]);
  return new Blob([JSON.stringify({ app: 'PhotoEditor', version: 2, head: text.size }), '\n', text, ...blobs], { type: 'application/octet-stream' });
}
// A browser that allows it gives us a handle to the project's own file, so Save can write to it again.
// Brave turns this off unless the person changes a setting; there, saving downloads a new file each time.
let projectFile = null, saving = false; // { handle, time }: the open project's file, and when we last read or wrote it
const handles = new WeakMap(), canOverwrite = () => typeof showSaveFilePicker === 'function';
const PROJECT_TYPE = { description: 'Photo Editor project', accept: { 'application/x-photoproject': ['.photoproject'] } };
/** Ask where to save. Returns null if the person cancels. */
async function pickSave(name) { try { return await showSaveFilePicker({ suggestedName: `${name}.photoproject`, types: [PROJECT_TYPE] }); } catch (e) { if (e.name === 'AbortError') return null; throw e; } }
async function saveProject(copy = false) {
  if (!doc || saving) return; saving = true;
  try { await guarded(() => (canOverwrite() ? saveToFile(copy) : saveAsDownload())); } finally { saving = false; }
}
async function saveAsDownload() {
  const at = history.past.at(-1), here = doc; download(await projectBlob(), `${fileName}.photoproject`); if (doc === here && history.past.at(-1) === at) { dirty = false; forgetRecovery(); }
  toast('Project saved as a new file.' + (navigator.brave ? ' To save over the same file, turn on "File System Access API" at brave://flags, then relaunch Brave.' : ''), 7000);
}
async function saveToFile(copy) {
  // Anything that asks the person comes first: browsers only allow it right after a click.
  let handle = copy ? null : projectFile?.handle;
  if (handle) {
    if (await handle.queryPermission({ mode: 'readwrite' }) !== 'granted' && await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') return toast('Not saved: the browser needs your permission to change that file. Save again to allow it, or use Save a copy.', 7000);
    let now = null; try { now = (await handle.getFile()).lastModified; } catch (e) { if (e.name !== 'NotFoundError') throw e; }
    if (now === null) { toast('The project file was moved or deleted. Choose where to save it.', 6000); handle = null; }
    else if (now !== projectFile.time && !await ask('Save over newer changes?', `${handle.name} was changed somewhere else since you opened or saved it here. Saving will replace those changes.`, 'Save anyway')) return;
  }
  handle ||= await pickSave(copy ? `${fileName} copy` : fileName); if (!handle) return;
  const same = copy && projectFile && await handle.isSameEntry(projectFile.handle); if (same) copy = false;
  const old = fileName, at = history.past.at(-1); fileName = baseName(handle);
  let blob; try { blob = await projectBlob(); } catch (e) { fileName = old; throw e; }
  let out; try { out = await handle.createWritable(); await out.write(blob); await out.close(); } // the file is only replaced once close() succeeds
  catch (e) { fileName = old; await out?.abort().catch(() => {}); console.error(e); throw new Error(`Couldn't save ${handle.name}. Your edits are still open here. Try again, or use Save a copy.`); }
  if (copy) { fileName = old; return toast(`Copy saved as ${handle.name}. You're still working on ${projectFile?.handle.name || old}.`, 5000); }
  projectFile = { handle, time: (await handle.getFile()).lastModified }; if (history.past.at(-1) === at) { dirty = false; forgetRecovery(); }
  document.title = `${fileName} – Photo Editor`; changed(); toast(`Saved ${handle.name}`);
}
const BAD_PROJECT = 'That project file is damaged or was not made by this editor.';
async function loadProject(file) {
  let p, part; try {
    const line = (await file.slice(0, 200).text()).split('\n')[0], first = /^\{"app":"PhotoEditor","version":2,/.test(line) ? JSON.parse(line) : null;
    if (first) {
      let at = line.length + 1 + first.head; p = JSON.parse(await file.slice(line.length + 1, at).text()); const spots = p.sizes.map(n => { const s = [at, at + n]; at += n; return s; });
      if (at !== file.size) throw new Error('That project file is incomplete. It may not have finished downloading or copying.'); part = i => file.slice(...spots[i], 'image/png');
    } else { p = JSON.parse(await file.text()); if (p.app !== 'PhotoEditor') throw 0; part = dataBlob; } // the older kind, with pictures written as text
  } catch (e) { throw e.message?.startsWith('That') ? e : new Error(BAD_PROJECT); }
  await openProject(p, part); const handle = handles.get(file); if (handle) projectFile = { handle, time: file.lastModified };
}
/** Show a project. part(ref) gives the picture that a layer refers to. */
async function openProject(p, part) {
  const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d), W = Math.round(num(p.w, 1, MAX_SIDE, 1)), H = Math.round(num(p.h, 1, MAX_SIDE, 1)), cs = p.space === 'display-p3' ? p.space : 'srgb';
  const dec = async ref => { if (ref === null || ref === undefined) return null; try { return await decode(await part(ref), cs); } catch { throw new Error('That project file is damaged.'); } }, layers = []; if (!Array.isArray(p.layers)) throw new Error(BAD_PROJECT);
  for (const q of p.layers) {
    const fx = !!q.fx, l = newLayer(String(q.name), fx ? mk(1, 1, cs) : await dec(q.canvas), num(q.x, -1e5, 1e5, 0), num(q.y, -1e5, 1e5, 0)); if (!l.canvas) throw new Error('That project file is damaged.');
    Object.assign(l, { fx, backdrop: !!q.backdrop, visible: !!q.visible, opacity: num(q.opacity, 0, 1, 1), blend: BLENDS.some(b => b[0] === q.blend) ? q.blend : 'source-over', mask: await dec(q.mask), maskOff: !!q.maskOff, adjMask: fx ? null : await dec(q.adjMask), adj: cleanAdj(q.adj) });
    if (fx) { l.x = l.y = 0; if (l.mask && (l.mask.width !== W || l.mask.height !== H)) l.mask = null; layers.push(l); continue; }
    for (const r of (Array.isArray(q.radials) ? q.radials : []).slice(0, 50)) l.radials.push({ id: nextId++, x: num(r?.x, -1e5, 1e5, 0), y: num(r?.y, -1e5, 1e5, 0), rx: num(r?.rx, 3, 1e5, 100), ry: num(r?.ry, 3, 1e5, 100), a: num(r?.a, -7, 7, 0), fade: num(r?.fade, 0, 5, .8), round: !!r?.round, out: !!r?.out, ...(r?.linear ? { linear: true } : {}), adj: cleanAdj(r?.adj) });
    const t = q.text; if (t && typeof t.str === 'string') l.text = { str: t.str.slice(0, 5000), font: FONTS.includes(t.font) ? t.font : FONTS[0], size: num(t.size, 2, 4000, 48), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#000000', bold: !!t.bold, italic: !!t.italic, align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'left', auto: !!t.auto, a: num(t.a, -7, 7, 0) };
    layers.push(l);
  }
  const notes = p.exif === null || p.exif === undefined ? null : new Uint8Array(await (await part(p.exif)).arrayBuffer());
  startDoc(String(p.name), W, H, layers, { cs, dpi: num(p.dpi, 1, 2400, null), exif: notes && openExif(notes) ? notes : null }); doc.up = num(p.up, 1, 100, 1); doc.activeId = layers[p.active]?.id ?? doc.activeId;
  for (const s of (Array.isArray(p.saved) ? p.saved : []).slice(0, 200)) if (Array.isArray(s?.m) && s.m.length === 6 && s.m.every(Number.isFinite)) try { doc.saved.push({ id: nextId++, name: String(s.name).slice(0, 40), blob: await part(s.data), m: new DOMMatrix(s.m) }); } catch { /* leave out one that can't be read */ }
  changed(); keepOriginal();
}
const dataBlob = async u => { if (!String(u).startsWith('data:image/png;base64,')) throw new Error(BAD_PROJECT); const s = atob(u.slice(u.indexOf(',') + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Blob([b], { type: 'image/png' }); };

/* ---------- clipboard and drag-in ---------- */
let copied = null; // the last picture copied here, if it has vivid colors: other apps expect ordinary ones, so that's what the clipboard gets
/** What was copied here last, if that's what this pasted file is. They're compared at a small size, since the browser rewrites the file. */
async function ownCopy(file) {
  const b = copied && await createImageBitmap(file).catch(() => null); if (!b || b.width !== copied.width || b.height !== copied.height) return null;
  const [x, y] = [b, copied].map(p => { const g = cx(mk(16, 16, 'srgb')); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, 16, 16); g.drawImage(p, 0, 0, 16, 16); return g.getImageData(0, 0, 16, 16).data; }); return x.every((v, i) => Math.abs(v - y[i]) <= 4) ? copied : null;
}
/** Copy the selected part of a layer, or of everything you can see if merged. */
async function copyPixels(cut, merged) {
  if (merged && !active()) return; const l = merged ? { ...active(), ...{ canvas: seen(), x: 0, y: 0, mask: null, adj: { ...ADJ_DEFAULT }, radials: [], adjMask: null, fx: false, _cache: null } } : needPixels(); if (!l) return;
  const p = pickedPixels(l); if (!p) return toast('Nothing on this layer inside the selection');
  const wide = p.canvas._cs === 'display-p3', plain = wide ? mk(p.canvas.width, p.canvas.height, 'srgb') : p.canvas; if (wide) cx(plain).drawImage(p.canvas, 0, 0);
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(plain, 'image/png') })]); copied = wide ? p.canvas : null; toast(merged ? 'Copied everything you can see. Paste here or in another app.' : 'Copied. Paste here or in another app.'); if (cut && doc.sel) deleteSelected(); }
  catch { toast('The browser blocked access to the clipboard. Allow it in the address bar and try again.'); }
}
addEventListener('paste', async e => {
  if (e.target.matches?.('input,textarea')) return; const f = [...e.clipboardData.files].filter(q => q.type.startsWith('image/')); if (!f.length) return; e.preventDefault();
  const own = f.length === 1 && await ownCopy(f[0]); if (!own || !doc || stroke || drag || $('#dlg').open) return openFiles(f, true); commitText(); guarded(() => addImageLayer(baseName(f[0]), redrawn(own, own.width, own.height, (g, c) => g.drawImage(c, 0, 0))));
});
addEventListener('dragover', e => { e.preventDefault(); if ([...e.dataTransfer.types].includes('Files')) document.body.classList.add('dropping'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dropping'); 
  const files = [...e.dataTransfer.files]; if (!files.length) return; const at = files.findIndex(f => /\.photoproject$/i.test(f.name)), item = [...e.dataTransfer.items].filter(q => q.kind === 'file')[at];
  if (!item?.getAsFileSystemHandle) return openFiles(files, true);
  item.getAsFileSystemHandle().then(h => { if (h?.kind === 'file') handles.set(files[at], h); }).catch(() => {}).then(() => openFiles(files, true)); });
addEventListener('beforeunload', e => { if (doc && dirty) e.preventDefault(); });
