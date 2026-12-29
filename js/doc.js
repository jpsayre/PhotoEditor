// The document: layers, selection, undo history and compositing.

const MAX_SIDE = 16384, MAX_PIXELS = 100e6;
let doc = null;       // {name,w,h,dpi,layers:[bottom..top],activeId,sel}
let stroke = null;    // brush stroke in progress
let xform = null;     // {id,x,y,w,h} live preview while moving/scaling a layer
let editMask = false; // painting goes to the active layer's mask
let lastSel = null;   // what was selected before the last Deselect, for Reselect
let dirty = false;
let nextId = 1;

/** A new canvas in the picture's color space. Canvases in different spaces can be mixed: the browser converts when drawing one onto another. */
function mk(w, h, cs = space) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); c.getContext('2d', { colorSpace: cs }); c._v = 0; c._cs = cs; return c; }
/** A canvas's drawing context, always starting from default settings. Without this, a mode left over from an
 *  earlier edit (say, erasing or mirroring) would carry into the next stroke or undo on the same layer. */
function cx(c) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; return g; }
function copyOf(c) { const n = mk(c.width, c.height); cx(n).drawImage(c, 0, 0); return n; }
/** A new canvas painted by fn(context, c). */
function redrawn(c, w, h, fn) { const n = mk(w, h), g = cx(n); g.imageSmoothingQuality = 'high'; fn(g, c); return n; }
const active = () => doc?.layers.find(l => l.id === doc.activeId);
const uniqueName = base => { const names = new Set(doc.layers.map(l => l.name)); let n = base, i = 2; while (names.has(n)) n = `${base} ${i++}`; return n; };

/** fx marks an adjustment layer: it has no pixels, and its sliders change everything below it. Its mask, if any, is always exactly the size of the picture. */
function newLayer(name, canvas, x = 0, y = 0) {
  return { id: nextId++, name, canvas, x, y, visible: true, opacity: 1, blend: 'source-over', mask: null, maskOff: false, adj: { ...ADJ_DEFAULT }, adjMask: null, radials: [], text: null, fx: false };
}
const extent = l => (l.fx ? { width: doc.w, height: doc.h } : l.canvas); // how big a layer is
const onMask = l => !!l && (l.fx || (editMask && !!l.mask)); // painting, filling and erasing go to this layer's mask

/* ---------- history ---------- */
const history = { past: [], future: [], budget: 1.2e9 };
const layerCanvases = l => [l.canvas, l.mask, l.adjMask].filter(Boolean);
function snapshot() {
  return { w: doc.w, h: doc.h, dpi: doc.dpi, up: doc.up, space: doc.space, activeId: doc.activeId, sel: doc.sel, saved: doc.saved, layers: doc.layers.map(l => ({ ...l, adj: { ...l.adj }, _cache: null })) };
}
function restore(s) {
  const caches = new Map(doc.layers.map(l => [l.id, l._cache]));
  Object.assign(doc, { ...s, layers: s.layers.map(l => ({ ...l, adj: { ...l.adj }, _cache: caches.get(l.id) })) }); space = doc.space;
}
function push(entry) {
  history.past.push(entry); history.future.length = 0; dirty = true;
  let total = history.past.reduce((n, e) => n + e.cost, 0);
  while (total > history.budget && history.past.length > 3) total -= history.past.shift().cost;
}
/** join: a name shared by quick repeats of the same small step (nudging, say), so they undo together. */
function pushState(label, before, join) {
  const after = snapshot(), last = history.past.at(-1);
  if (join && last?.join === join && !history.future.length && Date.now() - last.at < 1500) { last.redo = () => restore(after); last.at = Date.now(); dirty = true; return changed(); }
  const set = s => new Set([...s.layers.flatMap(layerCanvases), s.sel].filter(Boolean));
  const a = set(before), b = set(after);
  let cost = 0;
  for (const c of new Set([...a, ...b])) if (!(a.has(c) && b.has(c))) cost += c.width * c.height * 4;
  push({ label, cost, join, at: Date.now(), undo: () => restore(before), redo: () => restore(after) });
  changed();
}
function pushPatch(label, canvas, x, y, before, after) {
  const put = p => { const g = cx(canvas); g.clearRect(x, y, p.width, p.height); g.drawImage(p, x, y); canvas._v++; };
  push({ label, cost: before.width * before.height * 8, undo: () => put(before), redo: () => put(after) });
  changed();
}
/** Undo or redo until n steps are in effect. */
function travel(n) {
  commitText(); if (stroke || xform || drag) return false; const { past, future } = history, from = past.length; n = Math.max(0, Math.min(past.length + future.length, n)); if (n === from) return false;
  while (past.length > n) { const e = past.pop(); e.undo(); future.push(e); }
  while (past.length < n) { const e = future.pop(); e.redo(); past.push(e); }
  dirty = true; if (!active()?.mask) editMask = false; if (crop) resetCrop(); changed(); return true;
}
const undo = () => { commitText(); const e = history.past.at(-1); if (travel(history.past.length - 1)) toast(`Undid: ${e.label}`); };
const redo = () => { const e = history.future.at(-1); if (travel(history.past.length + 1)) toast(`Redid: ${e.label}`); };
/** Run fn as one undoable action. */
function act(label, fn, join) { commitText(); const before = snapshot(); try { if (fn() === false) return; } catch (e) { restore(before); changed(); throw e; } pushState(label, before, join); }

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
  if (l.mask && !l.maskOff) { const g = cx(c); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask, 0, 0); }
  return c;
}
/** Redraw every canvas a layer owns through the same geometry change. */
function remap(l, w, h, draw) {
  mapRadials(l, draw);
  if (!l.fx) l.canvas = redrawn(l.canvas, w, h, draw);
  if (l.mask) l.mask = redrawn(l.mask, w, h, draw);
  if (l.adjMask) l.adjMask = redrawn(l.adjMask, w, h, draw);
}
/** Grow a layer so painting works anywhere in the image. */
function ensureCovers(l) {
  if (l.text || l.fx) return false;
  const x0 = Math.min(0, l.x), y0 = Math.min(0, l.y), x1 = Math.max(doc.w, l.x + l.canvas.width), y1 = Math.max(doc.h, l.y + l.canvas.height);
  if (x0 === l.x && y0 === l.y && x1 - x0 === l.canvas.width && y1 - y0 === l.canvas.height) return false;
  const dx = l.x - x0, dy = l.y - y0, ow = l.canvas.width, oh = l.canvas.height;
  remap(l, x1 - x0, y1 - y0, (g, c) => g.drawImage(c, dx, dy));
  if (l.mask) showAround(l.mask, dx, dy, ow, oh);
  l.x = x0; l.y = y0; return true;
}
/** After a mask has grown, make the new area around the old part visible. */
function showAround(mask, x, y, w, h) { const g = cx(mask); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.beginPath(); g.rect(0, 0, mask.width, mask.height); g.rect(x, y, w, h); g.fill('evenodd'); }
/** The current selection redrawn in a layer's own coordinates. */
function selForLayer(l, sel = doc.sel) { const { width, height } = extent(l); return redrawn(sel, width, height, (g, c) => g.drawImage(c, -l.x, -l.y)); }

/* ---------- compositing ---------- */
let comp, tmp, tmp2, strokeRaw, strokeClip, work = null;
function sizeBuffers() {
  if (comp && comp.width === doc.w && comp.height === doc.h && comp._cs === space) return;
  [comp, tmp, tmp2, strokeRaw, strokeClip] = Array.from({ length: 5 }, () => mk(doc.w, doc.h)); work = null;
}
const isOverlay = s => s.target === 'select' || s.target === 'heal'; // shown as a tint while painting
const strokeImage = () => ((doc.sel || stroke.src) && stroke.target !== 'select' ? strokeClip : strokeRaw);
function inRect(c, r, fn) { const g = cx(c); g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); g.clearRect(r.x, r.y, r.w, r.h); fn(g); g.restore(); }
/** Draw a picture into box b, which may be turned by an angle b.a around its middle. */
function drawBox(g, c, b) {
  if (!b.a) return g.drawImage(c, b.x, b.y, b.w, b.h);
  g.save(); g.translate(b.x + b.w / 2, b.y + b.h / 2); g.rotate(b.a); g.drawImage(c, -b.w / 2, -b.h / 2, b.w, b.h); g.restore();
}
/** Paint on a mask. shape (white) says where. shade is 0 for black, which hides, up to 1 for white, which shows. Masks keep their values in the alpha channel. */
function shadeMask(g, shape, x, y, shade, strength = 1) {
  g.save(); g.globalAlpha = strength;
  if (shade < 1) { g.globalCompositeOperation = 'destination-out'; g.drawImage(shape, x, y); g.globalCompositeOperation = 'lighter'; g.globalAlpha = strength * shade; }
  if (shade > 0) g.drawImage(shape, x, y); g.restore();
}
function drawStroke(g, dx = 0, dy = 0) {
  if (stroke.target === 'mask') return shadeMask(g, strokeImage(), dx, dy, stroke.shade, stroke.opacity);
  g.save(); g.globalAlpha = stroke.opacity; g.globalCompositeOperation = stroke.erase ? 'destination-out' : stroke.op || 'source-over';
  g.drawImage(strokeImage(), dx, dy); g.restore();
}
/** Bring part of the picture up to date in comp. */
function compose(r) {
  const long = Math.max(doc.w, doc.h), far = doc.layers.reduce((n, l) => n + (l.fx && l.visible ? adjReach(l.adj, long) : 0), 0);
  if (!far) return paintLayers(comp, r);
  // Blur and sharpness in an adjustment layer read nearby pixels, so paint a wider piece off to the side and keep only the middle.
  const R = clipRect({ x: r.x - far, y: r.y - far, w: r.w + 2 * far, h: r.h + 2 * far });
  work ??= mk(doc.w, doc.h); paintLayers(work, R); inRect(comp, r, g => g.drawImage(work, 0, 0));
}
function paintLayers(out, r) {
  inRect(out, r, g => {
    for (const l of doc.layers) {
      if (!l.visible) continue;
      const live = stroke && stroke.layer === l && !isOverlay(stroke), drawn = live && stroke.target === 'mask'; let mask = l.maskOff ? null : l.mask;
      if (drawn) { inRect(tmp2, r, t => { t.drawImage(l.mask, l.x, l.y); drawStroke(t); }); if (mask) mask = tmp2; }
      if (l.fx) { applyTone(out, l, r, 0, 0, mask); continue; }
      const src = adjusted(l), b = xform?.id === l.id ? xform : { x: l.x, y: l.y, w: src.width, h: src.height };
      g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend;
      if (!mask && !live) { drawBox(g, src, b); continue; }
      inRect(tmp, r, t => {
        drawBox(t, src, b);
        if (live && stroke.target === 'layer') drawStroke(t);
        t.globalCompositeOperation = 'destination-in';
        if (mask === tmp2) t.drawImage(tmp2, 0, 0); else if (mask) drawBox(t, mask, b);
      });
      g.drawImage(tmp, 0, 0);
    }
  });
}
/** Run rectangle r of canvas c through an adjustment layer's sliders, as far as its mask and opacity allow. c sits at ox, oy in the picture. */
function applyTone(c, l, r = { x: 0, y: 0, w: c.width, h: c.height }, ox = 0, oy = 0, mask = l.maskOff ? null : l.mask) {
  if (isNeutral(l.adj) || !l.opacity || r.w <= 0 || r.h <= 0) return;
  const piece = redrawn(c, r.w, r.h, g => g.drawImage(c, -r.x, -r.y)), out = Adjuster.get('layer').render(piece, l.adj, { x: r.x + ox, y: r.y + oy, w: doc.w, h: doc.h });
  if (mask) { const o = cx(out); o.globalCompositeOperation = 'destination-in'; o.drawImage(mask, -r.x - ox, -r.y - oy); }
  const g = cx(c); g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); g.globalAlpha = l.opacity;
  if (l.blend !== 'source-over') g.globalCompositeOperation = l.blend;
  else { // an exact cross-fade: the old colors leave by the same amount as the new ones arrive
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; if (mask) g.drawImage(mask, -ox, -oy); else g.fillRect(r.x, r.y, r.w, r.h);
    g.globalCompositeOperation = 'lighter';
  }
  g.drawImage(out, r.x, r.y); g.restore();
}
let stackC = null;
/**
 * Draw a stack of layers through a view: x and y scale by sx and sy, then shift by ox and oy. Meant for previews smaller than the picture,
 * so big photos stay quick. extra(layer, context) can draw more on a layer before its mask is applied. w and h are the size to cover.
 */
function drawStack(g, layers, w, h, sx, sy, ox, oy, extra) {
  const at = q => { q.setTransform(sx, 0, 0, sy, ox, oy); q.imageSmoothingEnabled = sx < 2; q.imageSmoothingQuality = 'medium'; return q; }, flat = q => q.setTransform(1, 0, 0, 1, 0, 0);
  for (const l of layers) {
    if (!l.visible) continue; const mask = l.maskOff ? null : l.mask;
    if (l.fx) {
      if (isNeutral(l.adj)) continue; const now = redrawn(g.canvas, w, h, q => q.drawImage(g.canvas, 0, 0)), out = Adjuster.get('hist').render(now, l.adj, { x: -ox, y: -oy, w: doc.w * sx, h: doc.h * sy });
      if (mask) { const o = at(cx(out)); o.globalCompositeOperation = 'destination-in'; o.drawImage(mask, l.x, l.y); }
      flat(g); g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend; g.drawImage(out, 0, 0); continue;
    }
    g.globalAlpha = l.opacity; g.globalCompositeOperation = l.blend; const more = extra?.(l);
    if (!mask && !more) { at(g).drawImage(adjusted(l), l.x, l.y); continue; }
    if (!stackC || stackC.width < w || stackC.height < h || stackC._cs !== space) stackC = mk(Math.max(w, stackC?.width || 0), Math.max(h, stackC?.height || 0));
    const q = cx(stackC); q.clearRect(0, 0, w, h); at(q).drawImage(adjusted(l), l.x, l.y); if (more) { flat(q); more(q); at(q); }
    if (mask) { q.globalCompositeOperation = 'destination-in'; q.drawImage(mask, l.x, l.y); } flat(g); g.drawImage(stackC, 0, 0, w, h, 0, 0, w, h);
  }
  flat(g); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
}
/** What's underneath a layer, at reduced size: for an adjustment layer's histogram and automatic settings. */
function beneath(l, side = 512) {
  const k = Math.min(1, side / Math.max(doc.w, doc.h)), c = mk(doc.w * k, doc.h * k); drawStack(cx(c), doc.layers.slice(0, doc.layers.indexOf(l)), c.width, c.height, c.width / doc.w, c.height / doc.h, 0, 0); return c;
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
/**
 * Spread a selection outward by r pixels. Each round spreads the last round's result, so even a speck grows into a solid disc. It works on
 * a black and white copy, where the brighter of two values can win; see-through edges drawn over each other would add up and creep too far.
 */
function grown(c, r) {
  c = redrawn(c, c.width, c.height, (g, from) => { g.fillRect(0, 0, from.width, from.height); g.drawImage(from, 0, 0); });
  for (let done = 0, turn = 0; done < r; turn += Math.PI / 24) {
    const step = Math.min(done + 1, r - done); done += step;
    c = redrawn(c, c.width, c.height, (g, from) => { g.drawImage(from, 0, 0); g.globalCompositeOperation = 'lighten'; for (let i = 0; i < 24; i++) g.drawImage(from, Math.cos(i * Math.PI / 12 + turn) * step, Math.sin(i * Math.PI / 12 + turn) * step); });
  }
  const g = cx(c), img = g.getImageData(0, 0, c.width, c.height), d = new Uint32Array(img.data.buffer); for (let i = 0; i < d.length; i++) d[i] = d[i] << 24 | 0xffffff; g.putImageData(img, 0, 0); return c;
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
function wand(px, py, tol, contiguous, allLayers, src = comp) {
  const w = doc.w, h = doc.h;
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
/** The active layer, if it has pixels to work on. */
function needPixels() { const l = needLayer(); if (l?.fx) { toast('This adjustment layer has no pixels of its own. Choose a photo layer first.'); return null; } return l; }
/** How light a color is, from 0 to 1: the value it paints on a mask. */
const shadeOf = c => { const v = parseInt(c.slice(1), 16); return ((v >> 16) * .299 + (v >> 8 & 255) * .587 + (v & 255) * .114) / 255; };
const whiteOut = c => { const g = cx(c); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return c; };
const fullMask = l => { const { width, height } = extent(l); return redrawn(null, width, height, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); }); };
/** Give a layer a mask canvas of its own that's safe to draw on without disturbing undo. */
function ownMask(l) { ensureCovers(l); l.mask = l.mask ? copyOf(l.mask) : fullMask(l); }
/** Fill the selected part of the mask (or all of it) with a shade from 0, hidden, to 1, visible. */
function fillMask(label, shade) { const l = active(); act(label, () => { ownMask(l); shadeMask(cx(l.mask), doc.sel ? whiteOut(selForLayer(l)) : fullMask(l), 0, 0, shade); }); }
/** The Delete key and Erase button. On a mask, Delete hides the selected part, or removes the mask when nothing is selected. */
function deleteSelected() {
  const l = needLayer(); if (!l) return;
  if (onMask(l) && doc.sel) return fillMask('Hide on mask', 0);
  if (editMask && l.mask) return deleteMask();
  if (!doc.sel) { if (tool === 'move' && doc.layers.length > 1) { const { name } = l; deleteLayer(); return toast(`Deleted "${name}". ⌘Z brings it back.`); } return toast('Select an area first, then press Delete to erase it'); }
  act('Erase selection', () => { rasterize(l); const s = selForLayer(l); l.canvas = copyOf(l.canvas); const g = cx(l.canvas); g.globalCompositeOperation = 'destination-out'; g.drawImage(s, 0, 0); });
}
function fillSelected(color) {
  const l = needLayer(); if (!l) return; if (onMask(l)) return fillMask('Fill mask', shadeOf(color));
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
  if (onMask(l)) return act('Fill mask', () => { // spread through similar grays of the mask itself
    ownMask(l); const gray = shapeCanvas(g => { g.fillStyle = '#000'; g.fillRect(0, 0, doc.w, doc.h); g.drawImage(l.mask, l.x, l.y); }), area = wand(x, y, tol, contiguous, true, gray);
    if (doc.sel) { const g = cx(area); g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.sel, 0, 0); } shadeMask(cx(l.mask), area, -l.x, -l.y, shadeOf(color));
  });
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
  if (old?.backdrop) return act('Background color', () => { Object.assign(old, { canvas: solid(), x: 0, y: 0, visible: true, opacity: 1, mask: null, maskOff: false, adj: { ...ADJ_DEFAULT }, adjMask: null, radials: [], _cache: null }); if (doc.activeId === old.id) editMask = false; });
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
  const l = needLayer(); if (!l) return; if (!doc.sel) return duplicateLayer(); // like Photoshop's ⌘J
  if (!needPixels()) return; const p = pickedPixels(l); if (!p) return toast('Nothing on this layer inside the selection');
  act('Copy to new layer', () => { const n = newLayer(uniqueName(`${l.name} copy`), p.canvas, p.x, p.y); n.opacity = l.opacity; n.blend = l.blend; insertLayer(n); });
  if (l.opacity < 1 || l.blend !== 'source-over') toast('This layer is see-through, so the copied part now shows twice, once from each layer.', 8000, ['Hide the original', () => act('Hide layer', () => { const o = doc.layers.find(q => q.id === l.id); if (!o?.visible) return false; o.visible = false; })]);
}
/** Does a picture have broad half-transparent areas, such as a soft fade? Smooth edges around a cutout or letters don't count. */
function fades(c) {
  const k = Math.min(1, 200 / Math.max(c.width, c.height)), t = redrawn(c, c.width * k, c.height * k, (g, o) => { g.scale(k, k); g.drawImage(o, 0, 0); }), { width: w, height: h } = t, d = cx(t).getImageData(0, 0, w, h).data;
  const part = (x, y) => { const v = d[(y * w + x) * 4 + 3]; return v > 12 && v < 243; }; let n = 0;
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) if (part(x, y) && part(x - 2, y) && part(x + 2, y) && part(x, y - 2) && part(x, y + 2)) n++;
  return n > w * h * .01;
}
/** Would a second copy of this layer on top of the first change the picture? True for see-through layers and most blend modes. */
const seeThrough = l => l.opacity < 1 || l.blend !== 'source-over' || (l.fx ? !isNeutral(l.adj) : !l.text && fades(finalPixels(l)));
const copyLayer = l => ({ ...l, id: nextId++, name: uniqueName(`${l.name} copy`), adj: { ...l.adj }, canvas: copyOf(l.canvas), mask: l.mask && copyOf(l.mask), adjMask: l.adjMask && copyOf(l.adjMask), backdrop: false, orig: null, _cache: null });
/** Copy the layer to work on. If the two would add up and darken or thicken the look, the original is hidden, so the picture stays as it was. */
function duplicateLayer() {
  const l = active(); if (!l) return; const hide = l.visible && seeThrough(l);
  act('Duplicate layer', () => { insertLayer(copyLayer(l)); if (hide) l.visible = false; });
  if (hide) toast('The original is hidden, so the two copies don\'t add up. You\'re on the new one.', 8000, ['Show both', () => act('Show layer', () => { const o = doc.layers.find(q => q.id === l.id); if (!o || o.visible) return false; o.visible = true; })]);
}
function deleteLayer() {
  const i = doc.layers.findIndex(l => l.id === doc.activeId); if (i < 0) return;
  act('Delete layer', () => { doc.layers.splice(i, 1); doc.activeId = doc.layers[Math.max(0, i - 1)]?.id; editMask = false; });
}
/** The trash button: removes the mask if that's what is picked in the Layers list, otherwise the layer. */
const trash = () => (editMask && active()?.mask ? deleteMask() : deleteLayer());
/** Combine a layer with the one below. The picture looks the same afterwards. */
function mergeDown() {
  const i = doc.layers.findIndex(l => l.id === doc.activeId); if (i < 1) return toast('There is no layer below to merge into');
  const t = doc.layers[i], b = doc.layers[i - 1]; if (!t.visible || !b.visible) return toast('Show both layers before merging');
  if (b.fx) return toast('The layer below is an adjustment layer, which can\'t hold pixels. Use Merge visible instead.', 5000);
  act('Merge down', () => {
    let c = finalPixels(b), { x, y } = b;
    if (t.fx) applyTone(c, t, undefined, x, y);
    else {
      const tp = finalPixels(t), bp = c; x = Math.min(t.x, b.x); y = Math.min(t.y, b.y);
      c = mk(Math.max(t.x + tp.width, b.x + bp.width) - x, Math.max(t.y + tp.height, b.y + bp.height) - y); const g = cx(c);
      g.globalAlpha = b.opacity; g.drawImage(bp, b.x - x, b.y - y); g.globalAlpha = t.opacity; g.globalCompositeOperation = t.blend; g.drawImage(tp, t.x - x, t.y - y);
    }
    Object.assign(b, { canvas: c, x, y, opacity: t.fx ? b.opacity : 1, mask: null, maskOff: false, adjMask: null, radials: [], adj: { ...ADJ_DEFAULT }, text: null, backdrop: false, _cache: null });
    doc.layers.splice(i, 1); doc.activeId = b.id; editMask = false;
  });
  if (t.fx && doc.layers.slice(0, i - 1).some(l => l.visible)) toast(`The adjustment is now part of "${b.name}" only, so it no longer changes the layers further down. To keep that look, undo and use Merge visible.`, 8000);
}
/** Everything you can see, as one canvas the size of the picture. */
function seen() { sizeBuffers(); compose({ x: 0, y: 0, w: doc.w, h: doc.h }); return copyOf(comp); }
/** Merge what's visible. Hidden layers stay, unless drop is set. */
function mergeVisible(drop = false) {
  const shown = doc.layers.filter(l => l.visible), hidden = doc.layers.length - shown.length; if (!shown.length) return toast('Every layer is hidden');
  const [one] = shown, simple = shown.length < 2 && isPlain(one) && !one.mask && !one.text && !one.fx && one.opacity === 1 && one.blend === 'source-over';
  if (simple && !(drop && hidden)) return toast(hidden ? 'Only one layer is visible, so there is nothing to merge' : 'There is only one layer');
  act(drop ? 'Flatten image' : 'Merge visible', () => {
    const l = newLayer(shown.find(q => !q.fx)?.name || 'Merged', seen()), at = doc.layers.indexOf(shown[0]);
    doc.layers = drop ? [l] : doc.layers.flatMap((q, i) => (i === at ? [l] : q.visible ? [] : [q])); doc.activeId = l.id; editMask = false;
  });
  if (drop && hidden) toast(`${hidden} hidden layer${hidden > 1 ? 's were' : ' was'} dropped. ⌘Z brings everything back.`, 5000);
}
/** A new top layer holding everything you can see, leaving the layers below as they are. */
function stampVisible() { act('Copy visible to layer', () => { const l = newLayer(uniqueName('Merged copy'), seen()); doc.layers.push(l); doc.activeId = l.id; editMask = false; }); }
/** A layer with no pixels whose sliders change everything below it, only where something is selected if there's a selection. */
function addToneLayer() {
  act('New adjustment layer', () => { const l = newLayer(uniqueName('Adjustments'), mk(1, 1)); l.fx = true; if (doc.sel) { l.mask = whiteOut(copyOf(doc.sel)); lastSel = doc.sel; doc.sel = null; } insertLayer(l); });
  toast(active().mask ? 'The sliders now change everything below this layer, only in the area you had selected' : 'The sliders now change everything below this layer. Paint on it with black to hide its effect.', 6000);
}
/** Move the active layer one step up or down the stack. */
function shiftLayer(by) { const i = doc.layers.findIndex(l => l.id === doc.activeId), to = i + by; if (i < 0 || to < 0 || to >= doc.layers.length) return; act('Reorder layers', () => { doc.layers.splice(to, 0, doc.layers.splice(i, 1)[0]); }); }

/* ---------- masks ---------- */
function addMask() {
  const l = active(); if (!l || l.mask) return; const from = !!doc.sel;
  act('Add mask', () => { ensureCovers(l); l.mask = from ? whiteOut(selForLayer(l)) : fullMask(l); l.maskOff = false; if (from) lastSel = doc.sel; doc.sel = null; editMask = true; });
  toast(from ? 'Mask made from your selection. Use the marker: white shows, black hides.' : 'Mask added. Use the marker: black hides, white brings back.', 6000);
}
function deleteMask() { const l = active(); if (!l?.mask) return; act('Delete mask', () => { l.mask = null; l.maskOff = false; editMask = false; }); toast('Mask deleted'); }
/** Make what the mask hides permanently transparent, then drop the mask. */
function applyMask() { const l = active(); if (!l?.mask || l.fx) return; act('Apply mask', () => { rasterize(l); const on = !l.maskOff; if (on) { l.canvas = copyOf(l.canvas); const g = cx(l.canvas); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask, 0, 0); } l.mask = null; l.maskOff = false; editMask = false; }); }
function toggleMask() { const l = active(); if (l?.mask) act(l.maskOff ? 'Turn on mask' : 'Turn off mask', () => { l.maskOff = !l.maskOff; }); }
function invertMask() { const l = active(); if (l?.mask) act('Invert mask', () => { const m = fullMask(l), g = cx(m); g.globalCompositeOperation = 'destination-out'; g.drawImage(l.mask, 0, 0); l.mask = m; }); }
/** Select what a layer (or its mask) shows. */
function selectFrom(l, mask) {
  const src = mask ? l.mask : finalPixels(l), s = whiteOut(redrawn(src, doc.w, doc.h, g => g.drawImage(src, l.x, l.y))); if (!maskBounds(s)) return toast('Nothing there to select');
  act(mask ? 'Select from mask' : 'Select layer', () => { doc.sel = s; });
}
/** ⌘I: turn colors into their opposites, or swap what a mask hides and shows. */
function invertColors() {
  const l = needLayer(); if (!l) return; if (onMask(l)) return l.mask ? invertMask() : fillMask('Fill mask', 0);
  act('Invert colors', () => {
    rasterize(l); bake(l); l.canvas = copyOf(l.canvas); const { width, height } = l.canvas, g = cx(l.canvas), img = g.getImageData(0, 0, width, height), d = img.data, m = doc.sel && cx(selForLayer(l)).getImageData(0, 0, width, height).data;
    for (let i = 0; i < d.length; i += 4) { const k = m ? m[i + 3] / 255 : 1; if (k) for (let c = i; c < i + 3; c++) d[c] += (255 - 2 * d[c]) * k; } g.putImageData(img, 0, 0);
  });
}

/* ---------- moving, scaling and turning a layer ---------- */
const degrees = a => a * 180 / Math.PI;
/** Where box b puts a layer's current pixels, as a matrix from the layer's pixels to the picture. */
const boxMatrix = (b, w, h) => new DOMMatrix().translate(b.x + b.w / 2, b.y + b.h / 2).rotate(degrees(b.a || 0)).scale(b.w / w, b.h / h).translate(-w / 2, -h / 2);
/** The smallest whole-pixel box around a w × h picture after matrix m. */
function boundsOf(m, w, h) { const p = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]), xs = p.map(q => q[0]), ys = p.map(q => q[1]), e = 1e-4, x = Math.floor(Math.min(...xs) + e), y = Math.floor(Math.min(...ys) + e); return { x, y, w: Math.max(1, Math.ceil(Math.max(...xs) - e) - x), h: Math.max(1, Math.ceil(Math.max(...ys) - e) - y) }; }
/**
 * Fit a layer into box b. l.orig keeps the pixels from before the first scale or turn, and each later change starts from them again,
 * so shrinking a layer and enlarging it later doesn't leave it blurry. Any other edit to the pixels starts afresh.
 */
function placeLayer(l, b) {
  const { width: w, height: h } = l.canvas, keys = ['canvas', 'mask', 'adjMask']; let o = l.orig;
  if (!o || keys.some(k => o.now[k] !== l[k] || (l[k] && o.ver[k] !== l[k]._v))) o = { was: Object.fromEntries(keys.map(k => [k, l[k]])), m: new DOMMatrix() };
  const m = boxMatrix(b, w, h).multiply(o.m), r = boundsOf(m, o.was.canvas.width, o.was.canvas.height);
  if (r.w > MAX_SIDE || r.h > MAX_SIDE || r.w * r.h > MAX_PIXELS) throw new Error('That is larger than the editor can handle');
  const put = new DOMMatrix().translate(-r.x, -r.y), step = put.multiply(boxMatrix(b, w, h)), all = put.multiply(m);
  mapRadials(l, (g, c) => { g.transform(step.a, step.b, step.c, step.d, step.e, step.f); g.drawImage(c, 0, 0); });
  for (const k of keys) if (o.was[k]) l[k] = redrawn(o.was[k], r.w, r.h, (g, c) => { g.setTransform(all); g.drawImage(c, 0, 0); });
  l.x = r.x; l.y = r.y; l.orig = { was: o.was, m: all, now: Object.fromEntries(keys.map(k => [k, l[k]])), ver: Object.fromEntries(keys.map(k => [k, l[k]?._v])) };
}
/** How far a layer has been turned since its original pixels, in degrees. */
const layerAngle = l => (l.text ? degrees(l.text.a || 0) : l.orig && l.orig.now.canvas === l.canvas && l.orig.ver.canvas === l.canvas._v ? degrees(Math.atan2(l.orig.m.b, l.orig.m.a)) : 0);
function turnLayer(l, by) { if (Math.abs(by) < .01) return; act('Rotate layer', () => { if (!turnText(l, by * Math.PI / 180)) placeLayer(l, { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height, a: by * Math.PI / 180 }); }); }
function flipLayer(horizontal) {
  const l = needPixels(); if (!l) return;
  act(horizontal ? 'Flip layer horizontally' : 'Flip layer vertically', () => { rasterize(l); remap(l, l.canvas.width, l.canvas.height, (g, c) => { if (horizontal) { g.translate(c.width, 0); g.scale(-1, 1); } else { g.translate(0, c.height); g.scale(1, -1); } g.drawImage(c, 0, 0); }); });
}
function centerLayer(across, down) { const l = needPixels(); if (l) act('Center layer', () => { if (across) l.x = Math.round((doc.w - l.canvas.width) / 2); if (down) l.y = Math.round((doc.h - l.canvas.height) / 2); }); }
/** Arrow keys: move the selection outline while a selection tool is chosen, otherwise the layer. */
function nudge(dx, dy) {
  if (doc.sel && ['shape', 'lasso', 'selbrush', 'wand'].includes(tool)) return act('Move selection', () => { const s = doc.sel, n = redrawn(s, doc.w, doc.h, g => g.drawImage(s, dx, dy)); if (s._shape && !s._shape.base) n._shape = { ...s._shape, box: { ...s._shape.box, x: s._shape.box.x + dx, y: s._shape.box.y + dy } }; doc.sel = maskBounds(n) ? n : null; }, 'nudge selection');
  const l = needPixels(); if (l) act('Move layer', () => { l.x += dx; l.y += dy; }, `nudge ${l.id}`);
}

/* ---------- whole image ---------- */
function cropLayers(r, dpi) {
    moveSaved(new DOMMatrix().translate(-r.x, -r.y));
    for (const l of doc.layers) {
      if (l.text) { l.x -= r.x; l.y -= r.y; continue; } // keep text whole so it stays editable
      const { width, height } = extent(l), x0 = Math.max(r.x, l.x), y0 = Math.max(r.y, l.y), x1 = Math.min(r.x + r.w, l.x + width), y1 = Math.min(r.y + r.h, l.y + height), ox = l.x - x0, oy = l.y - y0;
      remap(l, Math.max(1, x1 - x0), Math.max(1, y1 - y0), (g, c) => g.drawImage(c, ox, oy)); l.x = Math.min(x0, r.x + r.w) - r.x; l.y = Math.min(y0, r.y + r.h) - r.y;
    }
    doc.sel = null; doc.w = r.w; doc.h = r.h; if (dpi) doc.dpi = dpi;
}
/** Change the size of the canvas around the picture without scaling it. ax and ay say what stays put: 0 is the left or top, .5 the middle, 1 the right or bottom. */
function canvasTo(w, h, ax, ay, color) {
  act('Canvas size', () => {
    const W = doc.w, H = doc.h, dx = Math.round((w - W) * ax), dy = Math.round((h - H) * ay), base = doc.layers[0]; moveSaved(new DOMMatrix().translate(dx, dy));
    for (const l of doc.layers) {
      if (!l.fx) { l.x += dx; l.y += dy; } else if (l.mask) { l.mask = redrawn(l.mask, w, h, (g, c) => g.drawImage(c, dx, dy)); showAround(l.mask, dx, dy, W, H); }
    }
    doc.sel = null; doc.w = w; doc.h = h;
    if (base?.backdrop && !base.mask && isPlain(base)) { const old = base.canvas; Object.assign(base, { canvas: redrawn(old, w, h, g => { g.imageSmoothingEnabled = false; g.drawImage(old, 0, 0, 1, 1, 0, 0, w, h); }), x: 0, y: 0 }); } // a plain background keeps filling the canvas
    else if (color && (w > W || h > H)) { const l = newLayer(uniqueName('Border'), redrawn(null, w, h, g => { g.fillStyle = color; g.fillRect(0, 0, w, h); })); l.backdrop = true; doc.layers.unshift(l); }
  }); fitView();
}
function cropTo(r, dpi) { act('Crop', () => cropLayers(r, dpi)); fitView(); }
/** Rotate everything by a small angle around the image center, keeping only rectangle r. */
function straightenTo(r, dpi, angle) {
  act('Straighten', () => {
    const a = angle * Math.PI / 180, mx = doc.w / 2, my = doc.h / 2;
    moveSaved(new DOMMatrix().translate(mx - r.x, my - r.y).rotate(angle).translate(-mx, -my));
    for (const l of doc.layers) { const { x, y } = l; const dx = x + l.canvas.width / 2 - mx, dy = y + l.canvas.height / 2 - my;
      if (turnText(l, a)) { l.x = Math.round(mx - r.x + dx * Math.cos(a) - dy * Math.sin(a) - l.canvas.width / 2); l.y = Math.round(my - r.y + dx * Math.sin(a) + dy * Math.cos(a) - l.canvas.height / 2); continue; }
      remap(l, r.w, r.h, (g, c) => { g.translate(mx - r.x, my - r.y); g.rotate(a); g.translate(x - mx, y - my); g.drawImage(c, 0, 0); }); l.x = l.y = 0; }
    doc.sel = null; doc.w = r.w; doc.h = r.h; if (dpi) doc.dpi = dpi;
  });
  fitView();
}
function resizeLayers(w, h, dpi, crisp) {
    if (w !== doc.w || h !== doc.h) {
      const sx = w / doc.w, sy = h / doc.h; moveSaved(new DOMMatrix().scale(sx, sy));
      for (const l of doc.layers) {
        const { width, height } = extent(l), x = Math.round(l.x * sx), y = Math.round(l.y * sy), nw = Math.max(1, Math.round((l.x + width) * sx) - x), nh = Math.max(1, Math.round((l.y + height) * sy) - y);
        if (l.fx) { remap(l, w, h, (g, c) => g.drawImage(c, 0, 0, w, h)); continue; }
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
    for (const l of doc.layers) { const { width: w, height: h } = extent(l), { x, y } = l; if (!turnText(l, cw ? Math.PI / 2 : -Math.PI / 2)) remap(l, h, w, turn); l.x = cw ? H - (y + h) : y; l.y = cw ? x : W - (x + w); }
    if (doc.sel) doc.sel = redrawn(doc.sel, H, W, turn);
    moveSaved(new DOMMatrix(cw ? [0, 1, -1, 0, H, 0] : [0, -1, 1, 0, 0, W]));
    doc.w = H; doc.h = W;
  });
  fitView();
}
function flip(horizontal) {
  const f = (g, c) => { if (horizontal) { g.translate(c.width, 0); g.scale(-1, 1); } else { g.translate(0, c.height); g.scale(1, -1); } g.drawImage(c, 0, 0); };
  act(horizontal ? 'Flip horizontal' : 'Flip vertical', () => {
    for (const l of doc.layers) { const { width: w, height: h } = extent(l); rasterize(l); remap(l, w, h, f); if (horizontal) l.x = doc.w - (l.x + w); else l.y = doc.h - (l.y + h); }
    if (doc.sel) doc.sel = redrawn(doc.sel, doc.w, doc.h, f);
    moveSaved(new DOMMatrix(horizontal ? [-1, 0, 0, 1, doc.w, 0] : [1, 0, 0, -1, 0, doc.h]));
  });
}
