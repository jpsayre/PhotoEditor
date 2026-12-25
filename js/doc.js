// The document: layers, selection, undo history and compositing.

const MAX_SIDE = 16384, MAX_PIXELS = 100e6;
let doc = null;       // {name,w,h,dpi,layers:[bottom..top],activeId,sel}
let stroke = null;    // brush stroke in progress
let xform = null;     // {id,x,y,w,h} live preview while moving/scaling a layer
let editMask = false; // painting goes to the active layer's mask
let dirty = false;
let nextId = 1;

function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); c._v = 0; return c; }
/** A canvas's drawing context, always starting from default settings. Without this, a mode left over from an
 *  earlier edit (say, erasing or mirroring) would carry into the next stroke or undo on the same layer. */
function cx(c) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; return g; }
function copyOf(c) { const n = mk(c.width, c.height); cx(n).drawImage(c, 0, 0); return n; }
function redrawn(c, w, h, fn) { const n = mk(w, h), g = cx(n); g.imageSmoothingQuality = 'high'; fn(g, c); return n; }
const active = () => doc?.layers.find(l => l.id === doc.activeId);
const uniqueName = base => { const names = new Set(doc.layers.map(l => l.name)); let n = base, i = 2; while (names.has(n)) n = `${base} ${i++}`; return n; };

function newLayer(name, canvas, x = 0, y = 0) {
  return { id: nextId++, name, canvas, x, y, visible: true, opacity: 1, blend: 'source-over', mask: null, adj: { ...ADJ_DEFAULT }, adjMask: null, radials: [], text: null };
}

/* ---------- history ---------- */
const history = { past: [], future: [], budget: 1.2e9 };
const layerCanvases = l => [l.canvas, l.mask, l.adjMask].filter(Boolean);
function snapshot() {
  return { w: doc.w, h: doc.h, dpi: doc.dpi, up: doc.up, activeId: doc.activeId, sel: doc.sel, saved: doc.saved, layers: doc.layers.map(l => ({ ...l, adj: { ...l.adj }, _cache: null })) };
}
function restore(s) {
  const caches = new Map(doc.layers.map(l => [l.id, l._cache]));
  Object.assign(doc, { ...s, layers: s.layers.map(l => ({ ...l, adj: { ...l.adj }, _cache: caches.get(l.id) })) });
}
function push(entry) {
  history.past.push(entry); history.future.length = 0; dirty = true;
  let total = history.past.reduce((n, e) => n + e.cost, 0);
  while (total > history.budget && history.past.length > 3) total -= history.past.shift().cost;
}
function pushState(label, before) {
  const after = snapshot();
  const set = s => new Set([...s.layers.flatMap(layerCanvases), s.sel].filter(Boolean));
  const a = set(before), b = set(after);
  let cost = 0;
  for (const c of new Set([...a, ...b])) if (!(a.has(c) && b.has(c))) cost += c.width * c.height * 4;
  push({ label, cost, undo: () => restore(before), redo: () => restore(after) });
  changed();
}
function pushPatch(label, canvas, x, y, before, after) {
  const put = p => { const g = cx(canvas); g.clearRect(x, y, p.width, p.height); g.drawImage(p, x, y); canvas._v++; };
  push({ label, cost: before.width * before.height * 8, undo: () => put(before), redo: () => put(after) });
  changed();
}
function step(from, to, dir) {
  commitText();
  if (stroke || xform || !from.length) return;
  const e = from.pop(); e[dir](); to.push(e); dirty = true;
  if (!active()?.mask) editMask = false;
  if (crop) resetCrop();
  changed(); toast(`${dir === 'undo' ? 'Undid' : 'Redid'}: ${e.label}`);
}
const undo = () => step(history.past, history.future, 'undo');
const redo = () => step(history.future, history.past, 'redo');
/** Run fn as one undoable action. */
function act(label, fn) { commitText(); const before = snapshot(); try { if (fn() === false) return; } catch (e) { restore(before); changed(); throw e; } pushState(label, before); }

/* ---------- layer pixels ---------- */
const isPlain = l => isNeutral(l.adj) && l.radials.every(r => isNeutral(r.adj));
/** Layer image with its slider adjustments applied, then each gradient's (cached). Pass a gradient's id to stop before it. */
function adjusted(l, until) {
  if (isPlain(l)) return l.canvas;
  const c = l._cache ??= {}; for (const k in c) if (k !== 'base' && !l.radials.some(r => r.id === +k)) delete c[k];
  let out = adjustStage(c, 'base', l.canvas, l.adj, l.adjMask);
  for (const r of l.radials) { if (r.id === until) break; out = adjustStage(c, r.id, out, r.adj, r); }
  return out;
}
/** Adjust a picture everywhere, or only where a mask canvas or gradient says. */
function adjustStage(c, name, src, adj, area) {
  if (isNeutral(adj)) { delete c[name]; return src; }
  const look = JSON.stringify(adj), round = area && !area.getContext, where = round ? [area.x, area.y, area.rx, area.ry, area.a, area.fade, area.out, area.linear].join() : area;
  const k = c[name], same = k && k.src === src && k.ver === src._v && k.look === look; if (same && k.where === where) return k.out;
  const raw = (same && k.raw) || Adjuster.get('main').render(src, adj), keep = round && !!drag?.radial; let out = raw;
  if (area) {
    const mask = round ? radialMask(area, src.width, src.height) : area; if (keep) out = copyOf(raw);
    const a = cx(out); a.globalCompositeOperation = 'destination-in'; a.drawImage(mask, 0, 0);
    const base = copyOf(src), b = cx(base);
    b.globalCompositeOperation = 'destination-out'; b.drawImage(mask, 0, 0);
    b.globalCompositeOperation = 'lighter'; b.drawImage(out, 0, 0); out = base; if (round && !keep) radialScratch = null;
  }
  c[name] = { look, src, ver: src._v, where, out, raw: keep ? raw : null };
  return out;
}
/** Make slider changes permanent in the layer's pixels. Gradients are included unless keepGradients. */
function bake(l, keepGradients) {
  if (keepGradients ? isNeutral(l.adj) : isPlain(l)) return false;
  l.text = null; l.canvas = copyOf(adjusted(l, keepGradients ? l.radials[0]?.id : undefined)); l.adj = { ...ADJ_DEFAULT }; l.adjMask = null; l._cache = null; if (!keepGradients) l.radials = []; return true;
}
function finalPixels(l) {
  const c = copyOf(adjusted(l));
  if (l.mask) { const g = cx(c); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask, 0, 0); }
  return c;
}
/** Redraw every canvas a layer owns through the same geometry change. */
function remap(l, w, h, draw) {
  mapRadials(l, draw);
  l.canvas = redrawn(l.canvas, w, h, draw);
  if (l.mask) l.mask = redrawn(l.mask, w, h, draw);
  if (l.adjMask) l.adjMask = redrawn(l.adjMask, w, h, draw);
}
/** Grow a layer so painting works anywhere in the image. */
function ensureCovers(l) {
  if (l.text) return false;
  const x0 = Math.min(0, l.x), y0 = Math.min(0, l.y), x1 = Math.max(doc.w, l.x + l.canvas.width), y1 = Math.max(doc.h, l.y + l.canvas.height);
  if (x0 === l.x && y0 === l.y && x1 - x0 === l.canvas.width && y1 - y0 === l.canvas.height) return false;
  const dx = l.x - x0, dy = l.y - y0, ow = l.canvas.width, oh = l.canvas.height;
  remap(l, x1 - x0, y1 - y0, (g, c) => g.drawImage(c, dx, dy));
  if (l.mask) { // new area starts visible
    const g = cx(l.mask); g.globalCompositeOperation = 'destination-over'; g.beginPath();
    g.rect(0, 0, l.mask.width, l.mask.height); g.rect(dx, dy, ow, oh); g.fill('evenodd');
  }
  l.x = x0; l.y = y0; return true;
}
/** The current selection redrawn in a layer's own coordinates. */
function selForLayer(l, sel = doc.sel) { return redrawn(sel, l.canvas.width, l.canvas.height, (g, c) => g.drawImage(c, -l.x, -l.y)); }

/* ---------- compositing ---------- */
let comp, tmp, tmp2, strokeRaw, strokeClip;
function sizeBuffers() {
  if (comp && comp.width === doc.w && comp.height === doc.h) return;
  [comp, tmp, tmp2, strokeRaw, strokeClip] = Array.from({ length: 5 }, () => mk(doc.w, doc.h));
}
const isOverlay = s => s.target === 'select' || s.target === 'heal'; // shown as a tint while painting
const strokeImage = () => ((doc.sel || stroke.src) && stroke.target !== 'select' ? strokeClip : strokeRaw);
function inRect(c, r, fn) { const g = cx(c); g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); g.clearRect(r.x, r.y, r.w, r.h); fn(g); g.restore(); }
function drawStroke(g, dx = 0, dy = 0) {
  g.save(); g.globalAlpha = stroke.opacity; g.globalCompositeOperation = stroke.erase ? 'destination-out' : stroke.op || 'source-over';
  g.drawImage(strokeImage(), dx, dy); g.restore();
}
function compose(r) {
  inRect(comp, r, g => {
    for (const l of doc.layers) {
      if (!l.visible) continue;
      const src = adjusted(l), b = xform?.id === l.id ? xform : { x: l.x, y: l.y, w: src.width, h: src.height };
      const live = stroke && stroke.layer === l && !isOverlay(stroke);
      g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend;
      if (!l.mask && !live) { g.drawImage(src, b.x, b.y, b.w, b.h); continue; }
      let mask = l.mask;
      if (live && stroke.target === 'mask') { inRect(tmp2, r, t => { t.drawImage(l.mask, l.x, l.y); drawStroke(t); }); mask = null; }
      inRect(tmp, r, t => {
        t.drawImage(src, b.x, b.y, b.w, b.h);
        if (live && stroke.target === 'layer') drawStroke(t);
        t.globalCompositeOperation = 'destination-in';
        if (mask) t.drawImage(mask, b.x, b.y, b.w, b.h);
        else if (live && stroke.target === 'mask') t.drawImage(tmp2, 0, 0);
      });
      g.drawImage(tmp, 0, 0);
    }
  });
}

/* ---------- selections (alpha channel = how selected) ---------- */
function maskBounds(c) {
  if (c._b !== undefined && c._bv === c._v) return c._b;
  const { width: w, height: h } = c, d = new Uint32Array(cx(c).getImageData(0, 0, w, h).data.buffer);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (d[i] >>> 24 > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  c._bv = c._v; return c._b = x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** info describes a rectangle/ellipse so it can be resized later; base is what it's added to or cut from. */
function combineSelection(shape, mode, info, base = doc.sel) {
  act(info?.adjusted ? 'Adjust selection' : 'Selection', () => {
    let s;
    if (mode === 'new' || !base) { if (mode === 'subtract') return false; s = shape; }
    else { s = copyOf(base); const g = cx(s); g.globalCompositeOperation = mode === 'add' ? 'source-over' : 'destination-out'; g.drawImage(shape, 0, 0); }
    if (info) {
      s._shape = { type: info.type, box: info.box, mode, base: mode === 'new' ? null : base };
      if (base?._shape?.base) base._shape.base._shape = null; // don't keep an endless chain of old selections in memory
    }
    s = maskBounds(s) ? s : null; if (!s && !doc.sel) return false; doc.sel = s;
  });
}
const shapeCanvas = draw => { const c = mk(doc.w, doc.h), g = cx(c); g.fillStyle = '#fff'; draw(g); return c; };
const inverted = c => shapeCanvas(g => { g.fillRect(0, 0, doc.w, doc.h); g.globalCompositeOperation = 'destination-out'; g.drawImage(c, 0, 0); });
function grown(c, r) {
  return shapeCanvas(g => { g.drawImage(c, 0, 0); for (let q = r; q > 0; q -= Math.max(1, r / 3)) for (let i = 0; i < 24; i++) g.drawImage(c, Math.cos(i * Math.PI / 12) * q, Math.sin(i * Math.PI / 12) * q); });
}
function feathered(c, r) {
  const p = Math.ceil(r * 3), w = c.width, h = c.height;
  const pad = redrawn(c, w + 2 * p, h + 2 * p, g => { // extend the edges so the image border doesn't fade
    g.drawImage(c, 0, 0, w, 1, p, 0, w, p); g.drawImage(c, 0, h - 1, w, 1, p, h + p, w, p);
    g.drawImage(c, 0, 0, 1, h, 0, p, p, h); g.drawImage(c, w - 1, 0, 1, h, w + p, p, p, h); g.drawImage(c, p, p);
    for (const [sx, sy, dx, dy] of [[0, 0, 0, 0], [w - 1, 0, w + p, 0], [0, h - 1, 0, h + p], [w - 1, h - 1, w + p, h + p]]) g.drawImage(c, sx, sy, 1, 1, dx, dy, p, p);
  });
  return shapeCanvas(g => { g.filter = `blur(${r}px)`; g.drawImage(pad, -p, -p); });
}
function modifySelection(label, fn) {
  if (!doc?.sel) return toast('Select something first');
  act(label, () => { const s = fn(doc.sel); doc.sel = maskBounds(s) ? s : null; });
}
function wand(px, py, tol, contiguous, allLayers) {
  const w = doc.w, h = doc.h;
  let src = comp;
  if (!allLayers) { const l = active(); src = mk(w, h); cx(src).drawImage(finalPixels(l), l.x, l.y); }
  const d = cx(src).getImageData(0, 0, w, h).data, out = new ImageData(w, h), o = new Uint32Array(out.data.buffer);
  const s = (py * w + px) * 4, R = d[s], G = d[s + 1], B = d[s + 2], A = d[s + 3], t = tol * 2.55;
  const ok = i => { i *= 4; const a = d[i + 3]; if (A < 8) return a < 8 + t; return Math.abs(a - A) <= t + 1 && Math.abs(d[i] - R) <= t && Math.abs(d[i + 1] - G) <= t && Math.abs(d[i + 2] - B) <= t; };
  const ON = 0xffffffff;
  if (!contiguous) { for (let i = 0; i < w * h; i++) if (ok(i)) o[i] = ON; }
  else {
    const st = new Int32Array(w * h); let n = 0; const add = i => { if (!o[i] && ok(i)) { o[i] = ON; st[n++] = i; } };
    add(py * w + px);
    while (n) { const i = st[--n], x = i % w; if (x) add(i - 1); if (x < w - 1) add(i + 1); if (i >= w) add(i - w); if (i < w * (h - 1)) add(i + w); }
  }
  const c = mk(w, h); cx(c).putImageData(out, 0, 0); return c;
}

/* ---------- edits on the active layer ---------- */
function needLayer() { const l = active(); if (!l) { toast('Add a layer first'); return null; } if (!l.visible) { toast('That layer is hidden. Show it to edit it.'); return null; } return l; }
function deleteSelected() {
  const l = needLayer(); if (!l) return; if (!doc.sel) return toast('Select an area first, then press Delete to erase it');
  act('Erase selection', () => { rasterize(l); const s = selForLayer(l); l.canvas = copyOf(l.canvas); const g = cx(l.canvas); g.globalCompositeOperation = 'destination-out'; g.drawImage(s, 0, 0); });
}
function fillSelected(color) {
  const l = needLayer(); if (!l) return;
  act('Fill', () => {
    rasterize(l); bake(l); ensureCovers(l);
    const f = doc.sel ? selForLayer(l) : mk(l.canvas.width, l.canvas.height), g = cx(f);
    if (doc.sel) g.globalCompositeOperation = 'source-in';
    g.fillStyle = color; g.fillRect(0, 0, f.width, f.height);
    l.canvas = copyOf(l.canvas); cx(l.canvas).drawImage(f, 0, 0);
  });
}
/** Paint bucket: fill the similar-colored area around a point on the active layer. */
function bucketFill(px, py, color, tol, contiguous) {
  const l = needLayer(); if (!l) return; const x = Math.floor(px), y = Math.floor(py); if (x < 0 || y < 0 || x >= doc.w || y >= doc.h) return;
  const at = (c, ox = 0, oy = 0) => cx(redrawn(c, 1, 1, g => g.drawImage(c, ox - x, oy - y))).getImageData(0, 0, 1, 1).data[3];
  if (doc.sel && at(doc.sel) < 8) return toast('Click inside the selection, or deselect first');
  const clear = at(finalPixels(l), l.x, l.y) < 8;
  if (clear && l.mask) return toast('This part is hidden by the layer\'s mask. Use Add background to put color behind it.');
  // On a clear spot, reach through half-transparent edges too and paint behind them, so cutouts get no halo.
  const area = wand(x, y, clear ? 96 : tol, contiguous, false), edge = grown(area, 1);
  const shape = clear ? edge : shapeCanvas(g => { g.globalAlpha = .5; g.drawImage(edge, 0, 0); g.globalAlpha = 1; g.drawImage(area, 0, 0); });
  const s = cx(shape); if (doc.sel) { s.globalCompositeOperation = 'destination-in'; s.drawImage(doc.sel, 0, 0); }
  s.globalCompositeOperation = 'source-in'; s.fillStyle = color; s.fillRect(0, 0, doc.w, doc.h);
  act('Fill', () => { rasterize(l); bake(l); ensureCovers(l); l.canvas = copyOf(l.canvas); const g = cx(l.canvas); if (clear) g.globalCompositeOperation = 'destination-over'; g.drawImage(shape, -l.x, -l.y); });
}
/** Put a solid color behind everything. Using it again just changes that color. */
function addBackground(color) {
  const solid = () => { const c = mk(doc.w, doc.h), g = cx(c); g.fillStyle = color; g.fillRect(0, 0, doc.w, doc.h); return c; }, old = doc.layers[0];
  if (old?.backdrop) return act('Background color', () => { Object.assign(old, { canvas: solid(), x: 0, y: 0, visible: true, opacity: 1, mask: null, adj: { ...ADJ_DEFAULT }, adjMask: null, radials: [], _cache: null }); if (doc.activeId === old.id) editMask = false; });
  sizeBuffers(); compose({ x: 0, y: 0, w: doc.w, h: doc.h });
  const d = cx(comp).getImageData(0, 0, doc.w, doc.h).data; let clear = false; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { clear = true; break; }
  act('Add background', () => { const l = newLayer(uniqueName('Background'), solid()); l.backdrop = true; doc.layers.unshift(l); doc.activeId ??= l.id; });
  if (!clear) toast('Background added, but the photo covers it. Erase the parts you want to replace, or use the Fill tool on them.', 6000);
}
/** Pixels inside the selection (or the whole layer), as {canvas,x,y}. */
function pickedPixels(l) {
  const c = finalPixels(l); if (!doc.sel) return { canvas: c, x: l.x, y: l.y };
  const g = cx(c); g.globalCompositeOperation = 'destination-in'; g.drawImage(selForLayer(l), 0, 0);
  const b = maskBounds(c); if (!b) return null;
  return { canvas: redrawn(c, b.w, b.h, q => q.drawImage(c, -b.x, -b.y)), x: l.x + b.x, y: l.y + b.y };
}
function insertLayer(l) { const i = doc.layers.findIndex(q => q.id === doc.activeId); doc.layers.splice(i + 1, 0, l); doc.activeId = l.id; editMask = false; }
function layerFromSelection() {
  const l = needLayer(); if (!l) return; const p = pickedPixels(l); if (!p) return toast('Nothing on this layer inside the selection');
  act('Copy to new layer', () => insertLayer(newLayer(uniqueName(`${l.name} copy`), p.canvas, p.x, p.y)));
}
function duplicateLayer() {
  const l = active(); if (!l) return;
  act('Duplicate layer', () => { const n = { ...l, id: nextId++, name: uniqueName(`${l.name} copy`), adj: { ...l.adj }, canvas: copyOf(l.canvas), mask: l.mask && copyOf(l.mask), adjMask: l.adjMask && copyOf(l.adjMask), _cache: null }; insertLayer(n); });
}
function deleteLayer() {
  const i = doc.layers.findIndex(l => l.id === doc.activeId); if (i < 0) return;
  act('Delete layer', () => { doc.layers.splice(i, 1); doc.activeId = doc.layers[Math.max(0, i - 1)]?.id; editMask = false; });
}
function mergeDown() {
  const i = doc.layers.findIndex(l => l.id === doc.activeId); if (i < 1) return toast('There is no layer below to merge into');
  const t = doc.layers[i], b = doc.layers[i - 1]; if (!t.visible || !b.visible) return toast('Show both layers before merging');
  act('Merge down', () => {
    const tp = finalPixels(t), bp = finalPixels(b), x = Math.min(t.x, b.x), y = Math.min(t.y, b.y);
    const c = mk(Math.max(t.x + tp.width, b.x + bp.width) - x, Math.max(t.y + tp.height, b.y + bp.height) - y), g = cx(c);
    g.drawImage(bp, b.x - x, b.y - y); g.globalAlpha = t.opacity; g.globalCompositeOperation = t.blend; g.drawImage(tp, t.x - x, t.y - y);
    Object.assign(b, { canvas: c, x, y, mask: null, adjMask: null, radials: [], adj: { ...ADJ_DEFAULT }, text: null, _cache: null });
    doc.layers.splice(i, 1); doc.activeId = b.id; editMask = false;
  });
}
function addMask() {
  const l = active(); if (!l) return;
  if (l.mask) return act('Remove mask', () => { l.mask = null; editMask = false; });
  act('Add mask', () => { ensureCovers(l); l.mask = doc.sel ? selForLayer(l) : redrawn(l.canvas, l.canvas.width, l.canvas.height, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, l.canvas.width, l.canvas.height); }); doc.sel = null; editMask = true; });
}

/* ---------- whole image ---------- */
function cropLayers(r, dpi) {
    moveSaved(new DOMMatrix().translate(-r.x, -r.y));
    for (const l of doc.layers) {
      if (l.text) { l.x -= r.x; l.y -= r.y; continue; } // keep text whole so it stays editable
      const x0 = Math.max(r.x, l.x), y0 = Math.max(r.y, l.y), x1 = Math.min(r.x + r.w, l.x + l.canvas.width), y1 = Math.min(r.y + r.h, l.y + l.canvas.height), ox = l.x - x0, oy = l.y - y0;
      remap(l, Math.max(1, x1 - x0), Math.max(1, y1 - y0), (g, c) => g.drawImage(c, ox, oy)); l.x = Math.min(x0, r.x + r.w) - r.x; l.y = Math.min(y0, r.y + r.h) - r.y;
    }
    doc.sel = null; doc.w = r.w; doc.h = r.h; if (dpi) doc.dpi = dpi;
}
function cropTo(r, dpi) { act('Crop', () => cropLayers(r, dpi)); fitView(); }
/** Rotate everything by a small angle around the image center, keeping only rectangle r. */
function straightenTo(r, dpi, angle) {
  act('Straighten', () => {
    const a = angle * Math.PI / 180, mx = doc.w / 2, my = doc.h / 2;
    moveSaved(new DOMMatrix().translate(mx - r.x, my - r.y).rotate(angle).translate(-mx, -my));
    for (const l of doc.layers) { const { x, y } = l; l.text = null; remap(l, r.w, r.h, (g, c) => { g.translate(mx - r.x, my - r.y); g.rotate(a); g.translate(x - mx, y - my); g.drawImage(c, 0, 0); }); l.x = l.y = 0; }
    doc.sel = null; doc.w = r.w; doc.h = r.h; if (dpi) doc.dpi = dpi;
  });
  fitView();
}
function resizeLayers(w, h, dpi, crisp) {
    if (w !== doc.w || h !== doc.h) {
      const sx = w / doc.w, sy = h / doc.h; moveSaved(new DOMMatrix().scale(sx, sy));
      for (const l of doc.layers) {
        const x = Math.round(l.x * sx), y = Math.round(l.y * sy), nw = Math.max(1, Math.round((l.x + l.canvas.width) * sx) - x), nh = Math.max(1, Math.round((l.y + l.canvas.height) * sy) - y);
        if (!(canRescaleText(l) && Math.abs(sx / sy - 1) < .01 && rescaleText(l, sy))) { const big = isLarger(l.canvas, nw, nh) && enlarge(l.canvas, nw, nh, crisp); l.text = null; remap(l, nw, nh, (g, c) => g.drawImage(c, 0, 0, nw, nh)); if (big) l.canvas = big; } l.x = x; l.y = y;
      }
      if (doc.sel) doc.sel = redrawn(doc.sel, w, h, (g, c) => g.drawImage(c, 0, 0, w, h));
      doc.up = Math.max(1, (doc.up || 1) * sx); // how much of the size is upscaling rather than real detail
      doc.w = w; doc.h = h;
    }
    doc.dpi = dpi;
}
const growing = (w, h) => isLarger({ width: doc.w, height: doc.h }, w, h);
function resizeTo(w, h, dpi, crisp = .5) { act(growing(w, h) ? 'Upscale' : 'Resize', () => resizeLayers(w, h, dpi, crisp)); fitView(); }
/** Trim to r, then resize to w × h, as one undo step. */
function sizeTo(r, w, h, dpi, crisp) {
  const trim = r.w !== doc.w || r.h !== doc.h, same = w === r.w && h === r.h;
  act(!same && w * h > r.w * r.h ? 'Upscale' : trim ? 'Trim to size' : same ? 'Set print size' : 'Resize', () => { if (trim) cropLayers(r); resizeLayers(w, h, dpi, crisp); }); fitView();
}
function rotate90(cw) {
  act(cw ? 'Rotate right' : 'Rotate left', () => {
    const W = doc.w, H = doc.h, turn = (g, c) => { if (cw) { g.translate(c.height, 0); g.rotate(Math.PI / 2); } else { g.translate(0, c.width); g.rotate(-Math.PI / 2); } g.drawImage(c, 0, 0); };
    for (const l of doc.layers) { const w = l.canvas.width, h = l.canvas.height, x = l.x, y = l.y; l.text = null; remap(l, h, w, turn); l.x = cw ? H - (y + h) : y; l.y = cw ? x : W - (x + w); }
    if (doc.sel) doc.sel = redrawn(doc.sel, H, W, turn);
    moveSaved(new DOMMatrix(cw ? [0, 1, -1, 0, H, 0] : [0, -1, 1, 0, 0, W]));
    doc.w = H; doc.h = W;
  });
  fitView();
}
function flip(horizontal) {
  const f = (g, c) => { if (horizontal) { g.translate(c.width, 0); g.scale(-1, 1); } else { g.translate(0, c.height); g.scale(1, -1); } g.drawImage(c, 0, 0); };
  act(horizontal ? 'Flip horizontal' : 'Flip vertical', () => {
    for (const l of doc.layers) { const w = l.canvas.width, h = l.canvas.height; l.text = null; remap(l, w, h, f); if (horizontal) l.x = doc.w - (l.x + w); else l.y = doc.h - (l.y + h); }
    if (doc.sel) doc.sel = redrawn(doc.sel, doc.w, doc.h, f);
    moveSaved(new DOMMatrix(horizontal ? [-1, 0, 0, 1, doc.w, 0] : [1, 0, 0, -1, 0, doc.h]));
  });
}
