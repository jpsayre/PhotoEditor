// Mouse/trackpad tools: painting, selecting, moving, cropping.

let tool = 'marker', drag = null, crop = null, spaceDown = false, lastEnd = null;
const brush = { marker: { size: 60, hard: 100, opacity: 100 }, eraser: { size: 60, hard: 100, opacity: 100 }, selbrush: { size: 60 }, clone: { size: 80, hard: 50, opacity: 100 }, heal: { size: 50, hard: 80, opacity: 100 }, dodge: { size: 200, hard: 0, opacity: 40 }, redeye: { size: 50 }, color: '#ffffff' };
const opts = { mode: 'new', tolerance: 20, contiguous: true, allLayers: true, burn: false, preview: true, radLinear: false, radRound: true, radOut: true, radFade: 80, radShow: false, shape: 'rect' };
const RETOUCH = ['clone', 'heal', 'dodge'];
const isBrush = t => ['marker', 'eraser', 'selbrush', 'redeye', ...RETOUCH].includes(t);
const brushSize = () => brush[tool]?.size ?? 0;
const panning = () => spaceDown || tool === 'hand' || drag?.pan;

/* ---------- brush strokes ---------- */
function startStroke(p, e) {
  let target = tool === 'selbrush' ? 'select' : tool === 'heal' ? 'heal' : editMask && !RETOUCH.includes(tool) ? 'mask' : 'layer';
  const before = snapshot(); let l = null, structural = false;
  if (target !== 'select') {
    l = needLayer(); if (!l) return;
    if (target === 'mask' && !l.mask) target = 'layer';
    if (tool === 'clone' && !cloneFrom.clone) return toast('Hold Option and click the spot you want to copy from first');
    if (target !== 'mask' && rasterize(l)) structural = true;
    if (target === 'layer' && tool === 'marker' && bake(l)) { structural = true; toast('Slider changes were made permanent on this layer so the marker color stays exact'); }
    if (ensureCovers(l)) structural = true;
  }
  const set = brush[tool];
  stroke = {
    target, layer: l, before, structural, size: set.size, hard: target === 'select' ? 100 : set.hard, opacity: target === 'select' ? 1 : set.opacity / 100,
    erase: tool === 'eraser' || (tool === 'selbrush' && (e.altKey || opts.mode === 'subtract')), replace: tool === 'selbrush' && opts.mode === 'new' && !e.shiftKey && !e.altKey,
    color: target === 'layer' && tool === 'marker' ? brush.color : isOverlay({ target }) ? '#ff4d4d' : '#ffffff', last: null, rect: null,
  };
  if (tool === 'clone') { stroke.shift = cloneOffset('clone', p); stroke.src = adjusted(l); stroke.final = l.canvas; }
  if (tool === 'heal') stroke.shift = cloneOffset('heal', p);
  if (tool === 'dodge') { // paint through to a brighter or darker copy of the layer
    const look = { ...ADJ_DEFAULT, exposure: opts.burn !== e.altKey ? -.5 : .5 }, gl = Adjuster.get('main');
    stroke.final = gl.render(l.canvas, look); stroke.src = isPlain(l) ? stroke.final : gl.render(adjusted(l), look); stroke.op = 'source-atop'; stroke.burn = look.exposure < 0;
  }
  sizeBuffers(); for (const c of [strokeRaw, strokeClip]) cx(c).clearRect(0, 0, doc.w, doc.h);
  if (structural) invalidate();
  if (e.shiftKey && target !== 'select') { stroke.joinFrom = lastEnd; stroke.from = p; } // Shift-click joins to the last stroke; Shift-drag doesn't
  extendStroke(p);
}
/** While Shift is held, keep the stroke horizontal or vertical. Returns null until the direction is clear. */
function lockAxis(p, shift) {
  const s = stroke; if (s.target === 'select') return p;
  if (!shift) { s.lock = s.from = s.joinFrom = null; return p; }
  s.from ||= s.last;
  if (!s.lock) { const dx = Math.abs(p.x - s.from.x), dy = Math.abs(p.y - s.from.y); if (Math.max(dx, dy) * view.zoom < 5) return null; s.lock = dx >= dy ? 'x' : 'y'; s.joinFrom = null; }
  return s.lock === 'x' ? { x: p.x, y: s.from.y } : { x: s.from.x, y: p.y };
}
function stampFor(s) {
  if (s.stamp) return s.stamp;
  const r = s.size / 2, c = mk(Math.ceil(s.size) + 2, Math.ceil(s.size) + 2), g = cx(c), m = c.width / 2, a = g.createRadialGradient(m, m, r * s.hard / 100, m, m, r);
  for (let i = 0; i <= 8; i++) { const t = i / 8, v = 1 - t * t * (3 - 2 * t); a.addColorStop(t, s.color + Math.round(v * 255 * .55).toString(16).padStart(2, '0')); }
  g.fillStyle = a; g.beginPath(); g.arc(m, m, r, 0, 7); g.fill(); return s.stamp = c;
}
function extendStroke(p) {
  const s = stroke, from = s.last || p, g = cx(strokeRaw), pad = s.size / 2 + 2;
  if (s.hard >= 98) { g.strokeStyle = s.color; g.lineWidth = s.size; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(p.x, p.y + (from.x === p.x && from.y === p.y ? .01 : 0)); g.stroke(); }
  else {
    const c = stampFor(s), gap = Math.max(1, s.size * .07), len = Math.hypot(p.x - from.x, p.y - from.y);
    let d = s.last ? gap - (s.rest || 0) : 0;
    if (!s.last) for (let i = 0; i < 4; i++) g.drawImage(c, p.x - c.width / 2, p.y - c.height / 2); // a single click covers fully too
    for (; d <= len; d += gap) { const t = len ? d / len : 0; g.drawImage(c, from.x + (p.x - from.x) * t - c.width / 2, from.y + (p.y - from.y) * t - c.height / 2); }
    s.rest = len - (d - gap);
  }
  const r = { x: Math.min(from.x, p.x) - pad, y: Math.min(from.y, p.y) - pad, w: Math.abs(p.x - from.x) + 2 * pad, h: Math.abs(p.y - from.y) + 2 * pad };
  if (s.target !== 'select' && (doc.sel || s.src)) clipStroke(r, s.src);
  s.last = p; s.rect = s.rect ? unionRect(s.rect, r) : r;
  if (isOverlay(s)) refreshOver(); else invalidate(r);
}
/** Limit the stroke to the selection and, for clone and dodge/burn, fill it with the source picture. */
function clipStroke(r, src) {
  const q = clipRect(r), s = stroke; if (q.w <= 0 || q.h <= 0) return;
  inRect(strokeClip, q, c => {
    c.drawImage(strokeRaw, 0, 0);
    if (doc.sel) { c.globalCompositeOperation = 'destination-in'; c.drawImage(doc.sel, 0, 0); }
    if (src) { c.globalCompositeOperation = 'source-in'; c.drawImage(src, s.layer.x - (s.shift?.x || 0), s.layer.y - (s.shift?.y || 0)); }
  });
}
function endStroke() {
  const s = stroke; if (!s) return;
  if (s.joinFrom) { const p = s.last; s.last = s.joinFrom; s.rest = 0; extendStroke(p); }
  lastEnd = s.last; const r = clipRect(s.rect);
  if (s.target === 'select') {
    const shape = redrawn(strokeRaw, doc.w, doc.h, g => { g.drawImage(strokeRaw, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, doc.w, doc.h); });
    stroke = null; combineSelection(shape, s.erase ? 'subtract' : s.replace ? 'new' : 'add'); refreshOver(); return;
  }
  const l = s.layer, c = s.target === 'mask' ? l.mask : l.canvas, label = s.target === 'mask' ? 'Paint on mask' : s.target === 'heal' ? 'Heal' : s.op ? (s.burn ? 'Darken' : 'Lighten') : s.src ? 'Clone' : s.erase ? 'Eraser' : 'Marker';
  if (r.w <= 0 || r.h <= 0) { stroke = null; if (s.structural) pushState(label, s.before); return; }
  const x = r.x - l.x, y = r.y - l.y, grab = () => redrawn(c, r.w, r.h, g => g.drawImage(c, -x, -y));
  if (s.target === 'heal') {
    const fix = healPatch(l, r, strokeImage(), s.shift);
    if (typeof fix === 'string') { cancelStroke(); return toast(fix, 5000); }
    inRect(strokeClip, r, g => { g.drawImage(strokeRaw, 0, 0); if (doc.sel) { g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.sel, 0, 0); } g.globalCompositeOperation = 'source-in'; g.drawImage(fix, r.x, r.y); });
    s.src = fix; s.op = 'source-atop';
  } else if (s.src && s.final !== s.src) clipStroke(r, s.final);
  const was = s.structural ? null : grab();
  drawStroke(cx(c), -l.x, -l.y); c._v++; stroke = null;
  if (s.structural) pushState(label, s.before); else pushPatch(label, c, x, y, was, grab());
}
function cancelStroke() { const s = stroke; stroke = null; if (s?.structural) restore(s.before); drag = null; changed(); }

/* ---------- resize boxes (crop and layer scaling) ---------- */
function hitHandle(p) {
  const hb = handleBox(); if (!hb) return null;
  for (const n of hb.handles) { const q = handlePos(hb.box, n); if (Math.abs(view.x + q.x * view.zoom - p.x) < 10 && Math.abs(view.y + q.y * view.zoom - p.y) < 10) return n; }
  const d = toDoc(p), b = hb.box; return d.x >= b.x && d.y >= b.y && d.x <= b.x + b.w && d.y <= b.y + b.h ? 'in' : null;
}
function resizeBox(o, h, p, ratio, bounds) {
  const hx = h.includes('e') ? 1 : h.includes('w') ? -1 : 0, hy = h.includes('s') ? 1 : h.includes('n') ? -1 : 0;
  const ax = hx > 0 ? o.x : o.x + o.w, ay = hy > 0 ? o.y : o.y + o.h;
  const mw = bounds && hx ? (hx > 0 ? bounds.w - ax : ax) : Infinity, mh = bounds && hy ? (hy > 0 ? bounds.h - ay : ay) : Infinity;
  let w = hx ? Math.max(1, (p.x - ax) * hx) : o.w, hh = hy ? Math.max(1, (p.y - ay) * hy) : o.h;
  if (ratio) { w = Math.max(w, hh * ratio); hh = w / ratio; const k = Math.min(1, mw / w, mh / hh); w *= k; hh *= k; }
  else { w = Math.min(w, mw); hh = Math.min(hh, mh); }
  return { x: hx < 0 ? ax - w : hx > 0 ? ax : o.x, y: hy < 0 ? ay - hh : hy > 0 ? ay : o.y, w, h: hh };
}

/* ---------- shape selections ---------- */
const SHAPES = [['rect', 'Rectangle'], ['square', 'Square'], ['ellipse', 'Ellipse'], ['circle', 'Circle']];
const isEven = t => t === 'square' || t === 'circle';
const isRound = t => t === 'ellipse' || t === 'circle';
const liveShape = () => doc?.sel?._shape; // the last shape drawn, while it can still be adjusted
const dragBox = () => { const { a, b } = drag; return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; };
function selectShape(type, box, mode, adjusted, base) {
  const x = Math.round(box.x), y = Math.round(box.y), w = Math.max(1, Math.round(box.w)), h = Math.max(1, Math.round(box.h));
  const c = shapeCanvas(g => { if (!isRound(type)) return g.fillRect(x, y, w, h); g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); g.fill(); });
  combineSelection(c, mode, { type, box: { x, y, w, h }, adjusted }, base);
}
function chooseShape(type) {
  opts.shape = type; const s = liveShape(); if (!s || opts.mode !== 'new' || s.type === type) return;
  const { x, y, w, h } = s.box, d = Math.min(w, h); // turn the current shape into the new one, around its center
  selectShape(type, isEven(type) ? { x: x + (w - d) / 2, y: y + (h - d) / 2, w: d, h: d } : s.box, s.mode, true, s.base);
}

/* ---------- crop ---------- */
const CROPS = [ // [label, long side, short side, inches?]
  ['Freeform'], ['Original shape', 'orig'], ['Square 1:1', 1, 1], ['4 × 6 in', 6, 4, true], ['5 × 7 in', 7, 5, true], ['8 × 10 in', 10, 8, true], ['8.5 × 11 in', 11, 8.5, true], ['11 × 14 in', 14, 11, true], ['16 × 20 in', 20, 16, true],
  ['Wallet 2.5 × 3.5 in', 3.5, 2.5, true], ['Passport 2 × 2 in', 2, 2, true], ['Social portrait 4:5', 5, 4], ['Story 9:16', 16, 9], ['Widescreen 16:9', 16, 9, false, 'land'], ['Classic 4:3', 4, 3],
  ['Custom size (inches)', 'custom'],
];
const cropSet = { preset: 0, portrait: false, angle: 0, custom: { w: 7, h: 4 } };
function resetCrop() {
  if (!doc || tool !== 'crop') { crop = null; return; }
  const [, a, b, preset] = CROPS[cropSet.preset], own = a === 'custom' && cropSet.custom, inches = preset || own;
  let ratio = own ? own.w / own.h : a === 'orig' ? doc.w / doc.h : a ? (cropSet.portrait ? b / a : a / b) : null, w = doc.w, h = doc.h;
  if (ratio) { w = Math.min(doc.w, doc.h * ratio); h = w / ratio; }
  crop = { x: (doc.w - w) / 2, y: (doc.h - h) / 2, w, h, ratio, inches: own ? own.w : inches ? (cropSet.portrait ? b : a) : null, angle: cropSet.angle };
  crop.base = { x: crop.x, y: crop.y, w, h }; Object.assign(crop, fitTilted(crop.base)); refreshView();
}
/** Is this box entirely on the picture once it's tilted? */
function boxOnPicture(b) {
  const a = -crop.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), mx = doc.w / 2, my = doc.h / 2; if (!a) return true;
  return [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].every(([x, y]) => { x -= mx; y -= my; return Math.abs(x * c - y * s) <= mx - 1 && Math.abs(x * s + y * c) <= my - 1; });
}
const mixBox = (a, b, t) => Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, a[k] + (b[k] - a[k]) * t]));
/** The last box on the way from a good one to a wanted one that is still fully on the picture. */
function lastGood(good, want) { if (boxOnPicture(want)) return want; let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const t = (lo + hi) / 2; if (boxOnPicture(mixBox(good, want, t))) lo = t; else hi = t; } return mixBox(good, want, lo); }
const fitTilted = b => lastGood({ x: doc.w / 2, y: doc.h / 2, w: 0, h: 0 }, b);
function setAngle(a) { cropSet.angle = Math.max(-45, Math.min(45, a || 0)); if (!crop) return; crop.angle = cropSet.angle; Object.assign(crop, fitTilted(crop.base)); syncOptions(true); refreshView(); }
function cropPixels() { const w = Math.max(1, Math.min(doc.w, Math.round(crop.w))), h = Math.max(1, Math.min(doc.h, Math.round(crop.h))); return { x: Math.min(doc.w - w, Math.max(0, Math.round(crop.x))), y: Math.min(doc.h - h, Math.max(0, Math.round(crop.y))), w, h }; }
function applyCrop() { if (!crop) return; const r = cropPixels(), dpi = crop.inches && r.w / crop.inches, a = crop.angle; crop = null; if (a) straightenTo(r, dpi, a); else cropTo(r, dpi); setTool('move'); }

/* ---------- color picking ---------- */
function sample(src, x, y) {
  x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= src.width || y >= src.height) return null;
  const c = redrawn(src, 3, 3, g => g.drawImage(src, 1 - x, 1 - y)), d = cx(c).getImageData(0, 0, 3, 3).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < 36; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return n ? [r / n, g / n, b / n] : null;
}
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function pickColor(p) { const c = sample(comp, p.x, p.y); if (c) { brush.color = hex(c); syncOptions(); } }
function pickNeutral(p) {
  const l = needLayer(); if (!l) return; const q = curRadial(), c = sample(q ? adjusted(l, q.id) : inScope(l) ? l.canvas : adjusted(l), p.x - l.x, p.y - l.y); if (!c) return toast('Click a spot on this layer that should be gray or white');
  const [r, g, b] = c.map(v => Math.max(v, 1)), lim = v => Math.max(-1, Math.min(1, v));
  editAdj({ temperature: lim(Math.log2(b / r)), tint: lim(Math.log2(g / Math.sqrt(r * b)) / .6) }); commitAdj('Neutral point');
  setTool(prevTool);
}

/* ---------- pointer events ---------- */
const local = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const modeFor = e => (e.shiftKey ? 'add' : e.altKey ? 'subtract' : opts.mode);
overC.addEventListener('pointerdown', e => {
  if (!doc || stroke || drag || showOriginal || (e.button !== 0 && e.button !== 1)) return;
  document.activeElement?.blur?.(); e.preventDefault(); overC.setPointerCapture(e.pointerId);
  const p = local(e), d = toDoc(p); pointer = p;
  if (e.button === 1 || panning()) { drag = { pan: true, p, x: view.x, y: view.y }; return setCursor(); }
  if (!(e.button === 1 || panning())) commitText();
  if (tool === 'text') return editText(textAt(d), d);
  if (tool === 'redeye') return fixRedEye(d);
  if ((tool === 'clone' || tool === 'heal') && e.altKey) { drag = { source: true }; setCloneSource(d); return setCursor(); }
  if (tool === 'marker' && e.altKey) { drag = { pick: true }; return pickColor(d); }
  if (isBrush(tool)) { startStroke(d, e); if (stroke) drag = { paint: true }; return; }
  if (tool === 'shape') {
    const s = liveShape(), h = s && !e.shiftKey && !e.altKey && hitHandle(p);
    if (h && (h !== 'in' || opts.mode === 'new')) { const o = s.box; drag = { shape: isRound(s.type) ? 'ellipse' : 'rect', type: s.type, a: { x: o.x, y: o.y }, b: { x: o.x + o.w, y: o.y + o.h }, mode: s.mode, adjust: { h, o, from: d, base: s.base } }; return refreshOver(); }
    drag = { shape: isRound(opts.shape) ? 'ellipse' : 'rect', type: opts.shape, a: d, b: d, mode: modeFor(e) }; return;
  }
  if (tool === 'lasso') { drag = { shape: tool, a: d, b: d, pts: [d], mode: modeFor(e), p }; return; }
  if (tool === 'wand') { const x = Math.floor(d.x), y = Math.floor(d.y); if (x >= 0 && y >= 0 && x < doc.w && y < doc.h && (opts.allLayers || needLayer())) combineSelection(wand(x, y, opts.tolerance, opts.contiguous, opts.allLayers), modeFor(e)); return; }
  if (tool === 'fill') return e.altKey ? (drag = { pick: true }, pickColor(d)) : bucketFill(d.x, d.y, brush.color, opts.tolerance, opts.contiguous);
  if (tool === 'eyedropper') { drag = { pick: true }; return pickColor(d); }
  if (tool === 'neutral') return pickNeutral(d);
  if (tool === 'radial') return radialDown(p, d);
  if (tool === 'move') { const l = needLayer(); if (!l) return; const h = hitHandle(p); const o = { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }; drag = { move: true, h: h && h !== 'in' ? h : null, a: d, o, l }; return; }
  if (tool === 'crop') { const h = hitHandle(p); if (h) drag = { crop: true, h, a: d, o: { ...crop } }; }
});
overC.addEventListener('pointermove', e => {
  const p = local(e), d = doc && toDoc(p); pointer = p; if (!doc) return;
  setAlt(e.altKey);
  if (drag?.source) return setCloneSource(d);
  if (!drag) { setCursor(); if (isBrush(tool)) refreshOver(); return; }
  if (drag.pan) { view.x = drag.x + p.x - drag.p.x; view.y = drag.y + p.y - drag.p.y; return refreshView(); }
  if (drag.paint && stroke) { const list = e.getCoalescedEvents?.() || []; for (const q of list.length ? list : [e]) { const at = lockAxis(toDoc(local(q)), e.shiftKey); if (at) { extendStroke(at); pointer = { x: view.x + at.x * view.zoom, y: view.y + at.y * view.zoom }; } } return refreshOver(); }
  if (drag.pick) return pickColor(d);
  if (drag.radial) return radialMove(p, d, e.shiftKey);
  if (drag.adjust) {
    const { h, o, from } = drag.adjust, n = h === 'in' ? { ...o, x: o.x + d.x - from.x, y: o.y + d.y - from.y } : resizeBox(o, h, d, isEven(drag.type) ? 1 : e.shiftKey && h.length === 2 ? o.w / o.h : null);
    drag.a = { x: n.x, y: n.y }; drag.b = { x: n.x + n.w, y: n.y + n.h }; drag.moved = true; syncOptions(true); return refreshOver();
  }
  if (drag.shape) {
    drag.b = d; if (drag.shape === 'lasso') drag.pts.push(d);
    else if (isEven(drag.type) || (e.shiftKey && drag.mode !== 'add')) { const s = Math.max(Math.abs(d.x - drag.a.x), Math.abs(d.y - drag.a.y)); drag.b = { x: drag.a.x + s * Math.sign(d.x - drag.a.x || 1), y: drag.a.y + s * Math.sign(d.y - drag.a.y || 1) }; }
    syncOptions(true); return refreshOver();
  }
  if (drag.move) {
    const { o, a, l, h } = drag; xform = { id: l.id, ...(h ? resizeBox(o, h, d, e.shiftKey ? null : o.w / o.h) : { ...o, x: Math.round(o.x + d.x - a.x), y: Math.round(o.y + d.y - a.y) }) }; return invalidate();
  }
  if (drag.crop) {
    const { o, a, h } = drag; const n = h === 'in' ? { ...o, x: Math.max(0, Math.min(doc.w - o.w, o.x + d.x - a.x)), y: Math.max(0, Math.min(doc.h - o.h, o.y + d.y - a.y)) } : resizeBox(o, h, d, o.ratio, doc);
    Object.assign(crop, lastGood(mixBox(crop, crop, 0), n)); crop.base = mixBox(crop, crop, 0); syncOptions(true); refreshOver();
  }
});
function finishDrag() {
  const d = drag, box = d?.type && dragBox(); drag = null; if (!d) return;
  if (d.radial) { radialUp(d); return setCursor(); }
  if (d.source) syncOptions();
  if (d.pick) rememberColor(brush.color);
  if (d.paint) endStroke();
  if (d.adjust) { if (d.moved) selectShape(d.type, box, d.mode, true, d.adjust.base); }
  else if (d.shape) {
    const { pts } = d, tiny = d.shape === 'lasso' ? pts.length < 4 : box.w * view.zoom < 3 || box.h * view.zoom < 3;
    if (tiny) { if (d.mode === 'new' && doc.sel) act('Deselect', () => { doc.sel = null; }); }
    else if (box) selectShape(d.type, box, d.mode);
    else combineSelection(shapeCanvas(g => {
      g.beginPath(); pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q.x, q.y)); g.fill();
    }), d.mode);
  }
  if (d.move && xform) {
    const t = xform, l = d.l; xform = null; const x = Math.round(t.x), y = Math.round(t.y), w = Math.max(1, Math.round(t.w)), h = Math.max(1, Math.round(t.h));
    if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) { toast('That is larger than the editor can handle'); invalidate(); }
    else if (x !== l.x || y !== l.y || w !== l.canvas.width || h !== l.canvas.height) act(d.h ? 'Scale layer' : 'Move layer', () => { if (d.h && !(canRescaleText(l) && Math.abs(w / h / (l.canvas.width / l.canvas.height) - 1) < .03 && rescaleText(l, h / l.canvas.height))) { rasterize(l); remap(l, w, h, (g, c) => g.drawImage(c, 0, 0, w, h)); } l.x = x; l.y = y; });
    else invalidate();
  }
  setCursor(); refreshOver();
}
overC.addEventListener('pointerup', finishDrag);
overC.addEventListener('dblclick', e => { if (tool !== 'move' || !doc) return; const l = textAt(toDoc(local(e))); if (l) { setTool('text'); editText(l); } });
overC.addEventListener('pointercancel', () => { if (stroke) cancelStroke(); if (drag?.radial) { restore(drag.before); dropRadialScratch(); changed(); } drag = null; xform = null; invalidate(); });
overC.addEventListener('pointerleave', () => { if (!drag) { pointer = null; if (doc) refreshOver(); } });
stage.addEventListener('wheel', e => {
  e.preventDefault(); if (!doc) return; const p = local(e);
  if (e.ctrlKey || e.metaKey) zoomTo(view.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .01), p.x, p.y);
  else { view.x -= e.deltaX; view.y -= e.deltaY; refreshView(); }
}, { passive: false });

function setCursor() {
  let c = 'crosshair'; if (panning()) c = drag?.pan ? 'grabbing' : 'grab';
  else if (isBrush(tool)) c = 'none';
  else if (tool === 'text') c = 'text';
  else if (tool === 'radial') { const h = pointer && doc && hitRadial(pointer); c = !h ? 'crosshair' : h.part === 'x' ? 'ew-resize' : h.part === 'y' ? 'ns-resize' : h.part === 'fade' ? 'nwse-resize' : h.part === 'start' || h.part === 'end' ? 'grab' : 'move'; }
  else if (tool === 'move' || tool === 'crop' || tool === 'shape') { let h = pointer && doc && hitHandle(pointer); if (tool === 'shape' && h === 'in' && opts.mode !== 'new') h = null; c = !h ? ({ move: 'move', crop: 'default' }[tool] || 'crosshair') : h === 'in' ? 'move' : ({ nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' })[h] + '-resize'; }
  overC.style.cursor = c;
}
let prevTool = 'marker';
function setTool(t) {
  if (stroke || drag) return; commitText(); if (t !== tool) prevTool = tool; tool = t;
  if (t === 'crop') { if (doc) cropSet.portrait = doc.h > doc.w; cropSet.angle = 0; resetCrop(); } else { if (crop) refreshView(); crop = null; }
  if (t === 'radial' && !curRadial()) radialId = active()?.radials.at(-1)?.id ?? null;
  setCursor(); syncTools(); syncOptions(); syncAdjust(); refreshOver();
}
