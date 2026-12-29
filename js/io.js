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
  fileName = name; projectFile = null; doc = { name, w, h, dpi: null, up: 1, layers, activeId: layers.at(-1)?.id, sel: null, saved: [] };
  history.past.length = history.future.length = 0; dirty = false; editMask = false; lastEnd = null; stroke = xform = drag = null;
  document.body.classList.add('has-doc'); document.title = `${name} – Photo Editor`;
  layoutView(); if (tool === 'crop') setTool('move'); fitView(); changed(); keepOriginal();
}
/** Close the picture and go back to the opening screen, where the next photo sets the canvas size. */
async function newProject() {
  if (!doc || saving || (dirty && !await ask('Start a new project?', 'Changes since you last saved this project will be lost.', 'Start new'))) return;
  if (tool === 'crop') setTool('move');
  textEdit = null; textBox.hidden = true; cloneFrom.clone = cloneFrom.heal = null; showOriginal = false; stroke = xform = drag = crop = null;
  doc = original = projectFile = edge = lastEnd = null; history.past.length = history.future.length = 0; dirty = editMask = false; fileName = 'untitled';
  document.body.classList.remove('has-doc', 'comparing'); document.title = 'Photo Editor'; $('#info').textContent = ''; $('#list').replaceChildren(); syncSaved(); $('#selbar').hidden = true;
  for (const c of [viewC, overC, $('#hist')]) cx(c).clearRect(0, 0, c.width, c.height);
  syncOptions(); syncAdjust();
}
/** Remember how the picture looked when opened (reduced for very large photos, to save memory). */
function keepOriginal() { const k = Math.min(1, 4096 / Math.max(doc.w, doc.h)); original = { w: doc.w, h: doc.h, c: flat(doc.w * k, doc.h * k) }; }
const okToReplace = async () => !doc || !dirty || await ask('Replace the current image?', 'Your edits to it haven\'t been exported since the last change and will be lost.', 'Replace');
async function guarded(fn) { try { document.body.classList.add('busy'); await pause(); return await fn(); } catch (e) { console.error(e); toast(e.message, 7000); } finally { document.body.classList.remove('busy'); } }

/** Several pictures arrived at once. iPhone photos can come with their original or other versions, so ask instead of stacking them all. */
async function pickPictures(files) {
  const seen = []; let bad = null, skipped = 0;
  for (const f of files) { // one at a time, keeping only a small preview, so a pile of big photos doesn't fill the memory
    try { const c = await decode(f), k = Math.min(1, 320 / Math.max(c.width, c.height)); seen.push({ f, w: c.width, h: c.height, t: redrawn(c, Math.max(1, c.width * k), Math.max(1, c.height * k), (g, o) => { g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, o.width, o.height); }) }); }
    catch (e) { bad ??= e; skipped++; }
  }
  if (!seen.length) throw bad; if (skipped) toast(`Skipped ${skipped} file${skipped > 1 ? 's' : ''} that Brave can't read as a picture (such as HEIC or video)`, 7000);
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
async function chooseFiles(asLayers) {
  if (!asLayers && typeof showOpenFilePicker === 'function') {
    let picked; try { picked = await showOpenFilePicker({ multiple: true, types: [{ description: 'Photos and projects', accept: { 'image/*': ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.heic', '.heif'], 'application/x-photoproject': ['.photoproject'] } }] }); } catch (e) { if (e.name === 'AbortError') return; throw e; }
    return openFiles(await Promise.all(picked.map(async h => { const f = await h.getFile(); handles.set(f, h); return f; })));
  }
  const i = $('#file'); i.onchange = () => { const f = [...i.files]; i.value = ''; openFiles(f, asLayers); }; i.accept = asLayers ? 'image/*' : 'image/*,.photoproject'; i.click();
}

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
async function projectBlob() {
  const enc = async c => (c ? readUrl(await toBlob(c, 'image/png')) : null), layers = [];
  for (const l of doc.layers) layers.push({ name: l.name, x: l.x, y: l.y, visible: l.visible, opacity: l.opacity, blend: l.blend, adj: l.adj, radials: l.radials, text: l.text, backdrop: !!l.backdrop, canvas: await enc(l.canvas), mask: await enc(l.mask), adjMask: await enc(l.adjMask) });
  const saved = []; for (const s of doc.saved) saved.push({ name: s.name, m: [s.m.a, s.m.b, s.m.c, s.m.d, s.m.e, s.m.f], data: await readUrl(s.blob) });
  return new Blob([JSON.stringify({ app: 'PhotoEditor', version: 1, name: fileName, w: doc.w, h: doc.h, dpi: doc.dpi, up: doc.up, active: doc.layers.findIndex(l => l.id === doc.activeId), layers, saved })], { type: 'application/json' });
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
  const at = history.past.at(-1); download(await projectBlob(), `${fileName}.photoproject`); if (history.past.at(-1) === at) dirty = false;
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
  projectFile = { handle, time: (await handle.getFile()).lastModified }; if (history.past.at(-1) === at) dirty = false;
  document.title = `${fileName} – Photo Editor`; changed(); toast(`Saved ${handle.name}`);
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
    for (const r of (Array.isArray(q.radials) ? q.radials : []).slice(0, 50)) l.radials.push({ id: nextId++, x: num(r?.x, -1e5, 1e5, 0), y: num(r?.y, -1e5, 1e5, 0), rx: num(r?.rx, 3, 1e5, 100), ry: num(r?.ry, 3, 1e5, 100), a: num(r?.a, -7, 7, 0), fade: num(r?.fade, 0, 5, .8), round: !!r?.round, out: !!r?.out, ...(r?.linear ? { linear: true } : {}), adj: Object.fromEntries(Object.keys(ADJ_DEFAULT).map(k => [k, num(r?.adj?.[k], -1, 1, ADJ_DEFAULT[k])])) });
    const t = q.text; if (t && typeof t.str === 'string') l.text = { str: t.str.slice(0, 5000), font: FONTS.includes(t.font) ? t.font : FONTS[0], size: num(t.size, 2, 4000, 48), color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#000000', bold: !!t.bold, italic: !!t.italic, align: ['left', 'center', 'right'].includes(t.align) ? t.align : 'left', auto: !!t.auto };
    layers.push(l);
  }
  startDoc(String(p.name), num(p.w, 1, MAX_SIDE, 1), num(p.h, 1, MAX_SIDE, 1), layers); doc.dpi = p.dpi || null; doc.up = num(p.up, 1, 100, 1); doc.activeId = layers[p.active]?.id ?? doc.activeId;
  for (const s of (Array.isArray(p.saved) ? p.saved : []).slice(0, 200)) if (String(s?.data).startsWith('data:image/png;base64,') && Array.isArray(s.m) && s.m.length === 6 && s.m.every(Number.isFinite)) doc.saved.push({ id: nextId++, name: String(s.name).slice(0, 40), blob: await dataBlob(s.data), m: new DOMMatrix(s.m) });
  const handle = handles.get(file); if (handle) projectFile = { handle, time: file.lastModified };
  changed(); keepOriginal();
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
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dropping'); 
  const files = [...e.dataTransfer.files]; if (!files.length) return; const at = files.findIndex(f => /\.photoproject$/i.test(f.name)), item = [...e.dataTransfer.items].filter(q => q.kind === 'file')[at];
  if (!item?.getAsFileSystemHandle) return openFiles(files, true);
  item.getAsFileSystemHandle().then(h => { if (h?.kind === 'file') handles.set(files[at], h); }).catch(() => {}).then(() => openFiles(files, true)); });
addEventListener('beforeunload', e => { if (doc && dirty) e.preventDefault(); });
