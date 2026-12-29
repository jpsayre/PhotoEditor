// Mouse/trackpad tools: painting, selecting, moving, cropping.

let tool = 'marker', drag = null, crop = null, spaceDown = false, lastEnd = null;
const brush = { marker: { size: 60, hard: 100, opacity: 100 }, eraser: { size: 60, hard: 100, opacity: 100 }, selbrush: { size: 60 }, clone: { size: 80, hard: 50, opacity: 100 }, heal: { size: 50, hard: 80, opacity: 100 }, dodge: { size: 200, hard: 0, opacity: 40 }, redeye: { size: 50 }, color: '#ffffff', back: '#000000' };
const maskInk = { color: '#000000', back: '#ffffff' }; // the two colors while a mask is being painted: black hides, white shows
const ink = () => (onMask(active()) ? maskInk : brush);
const opts = { mode: 'new', tolerance: 20, contiguous: true, allLayers: true, burn: false, preview: true, radLinear: false, radRound: true, radOut: true, radFade: 80, radShow: false, shape: 'rect', layerBox: true, autoPick: false, snap: true, straight: false, sampleAll: false };
const RETOUCH = ['clone', 'heal', 'dodge'];
const isBrush = t => ['marker', 'eraser', 'selbrush', 'redeye', ...RETOUCH].includes(t);
const brushSize = () => brush[tool]?.size ?? 0;
const panning = () => spaceDown || tool === 'hand' || drag?.pan;

/* ---------- brush strokes ---------- */
function startStroke(p, e) {
  let target = tool === 'selbrush' ? 'select' : tool === 'heal' ? 'heal' : 'layer';
  const before = snapshot(); let l = null, structural = false;
  if (target !== 'select') {
    l = RETOUCH.includes(tool) ? needPixels() : needLayer(); if (!l) return;
    if (!RETOUCH.includes(tool) && onMask(l)) { target = 'mask'; if (!l.mask) { l.mask = fullMask(l); structural = true; } if (l.maskOff) { l.maskOff = false; structural = true; } }
    if (tool === 'clone' || tool === 'heal') sampleSource(l);
    if (tool === 'clone' && !cloneFrom.clone) return toast('Hold Option and click the spot you want to copy from first');
    if (target !== 'mask' && rasterize(l)) structural = true;
    if (target === 'layer' && tool === 'marker' && bake(l)) { structural = true; toast('Slider changes were made permanent on this layer so the marker color stays exact'); }
    if (ensureCovers(l)) structural = true;
    const k = target === 'mask' ? 'mask' : 'canvas'; if (structural && before.layers.find(q => q.id === l.id)[k] === l[k]) l[k] = copyOf(l[k]); // undo needs the old one untouched
  }
  const set = brush[tool], all = opts.sampleAll && (tool === 'clone' || tool === 'heal');
  stroke = {
    target, layer: l, before, structural, size: set.size, hard: target === 'select' ? 100 : set.hard, opacity: target === 'select' ? 1 : set.opacity / 100,
    shade: shadeOf(tool === 'eraser' ? maskInk.back : maskInk.color), all,
    erase: (tool === 'eraser' && target !== 'mask') || (tool === 'selbrush' && (e.altKey || opts.mode === 'subtract')), replace: tool === 'selbrush' && opts.mode === 'new' && !e.shiftKey && !e.altKey,
    color: target === 'layer' && tool === 'marker' ? exactColor(brush.color) : isOverlay({ target }) ? '#ff4d4d' : '#ffffff', last: null, rect: null,
  };
  if (tool === 'clone') { stroke.shift = cloneOffset('clone', p); if (all) { const now = stroke; stroke = null; now.src = now.final = seen(); stroke = now; } else { stroke.src = adjusted(l); stroke.final = l.canvas; } }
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
/** How strongly one click of a soft brush covers, from the middle (v = 1), where it covers fully, to the rim (v = 0). */
const clickAlpha = v => Math.min(1, (1 - (1 - .55 * v) ** 5) / .981);
/** The dab a soft brush is made of: a full one for the first touch, then lighter ones that build up along the way. */
function stampFor(s, first) {
  const key = first ? 'dab' : 'stamp'; if (s[key]) return s[key];
  const r = s.size / 2, c = mk(Math.ceil(s.size) + 2, Math.ceil(s.size) + 2), g = cx(c), m = c.width / 2, a = g.createRadialGradient(m, m, r * s.hard / 100, m, m, r);
  for (let i = 0; i <= 16; i++) { const t = i / 16, v = 1 - t * t * (3 - 2 * t); a.addColorStop(t, withAlpha(s.color, first ? clickAlpha(v) : v * .55)); }
  g.fillStyle = a; g.beginPath(); g.arc(m, m, r, 0, 7); g.fill(); return s[key] = c;
}
function extendStroke(p) {
  const s = stroke, from = s.last || p, g = cx(strokeRaw), pad = s.size / 2 + 2;
  if (s.hard >= 98) { g.strokeStyle = s.color; g.lineWidth = s.size; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(p.x, p.y + (from.x === p.x && from.y === p.y ? .01 : 0)); g.stroke(); }
  else {
    const c = stampFor(s), gap = Math.max(1, s.size * .07), len = Math.hypot(p.x - from.x, p.y - from.y);
    let d = s.last ? gap - (s.rest || 0) : gap; if (!s.last) g.drawImage(stampFor(s, true), p.x - c.width / 2, p.y - c.height / 2);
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
    if (src) { c.globalCompositeOperation = 'source-in'; c.drawImage(src, (s.all ? 0 : s.layer.x) - (s.shift?.x || 0), (s.all ? 0 : s.layer.y) - (s.shift?.y || 0)); }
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
    const fix = healPatch(s.all ? { canvas: seen(), x: 0, y: 0 } : l, r, strokeImage(), s.shift);
    if (typeof fix === 'string') { cancelStroke(); return toast(fix, 5000); }
    inRect(strokeClip, r, g => { g.drawImage(strokeRaw, 0, 0); if (doc.sel) { g.globalCompositeOperation = 'destination-in'; g.drawImage(doc.sel, 0, 0); } g.globalCompositeOperation = 'source-in'; g.drawImage(fix, r.x, r.y); });
    s.src = fix; s.op = s.all ? 'source-over' : 'source-atop';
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
/** Line a moving box up with the edges and middle of the picture when it gets close. Returns the box and the guide lines to show. */
function snapBox(b, off) {
  const lines = [], near = 6 / view.zoom; if (off || !opts.snap) return { b, lines };
  for (const [k, side, full] of [['x', 'w', doc.w], ['y', 'h', doc.h]]) {
    let best = null; for (const [at, part] of [[0, 0], [full / 2, b[side] / 2], [full, b[side]]]) { const gap = at - part - b[k]; if (Math.abs(gap) <= near && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { gap, at }; }
    if (best) { b = { ...b, [k]: Math.round(b[k] + best.gap) }; lines.push([k, best.at]); }
  }
  return { b, lines };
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
function applyCrop() { if (!crop) return; const r = cropPixels(), dpi = crop.inches && r.w / crop.inches, a = crop.angle; crop = null; if (a) straightenTo(r, dpi, a); else cropTo(r, dpi); leaveCrop(); }
/** Go back to the Move tool with nothing drawn over the photo. */
function leaveCrop() { setTool('move'); showBox(false); }

/* ---------- color picking ---------- */
/** The average color of a small spot, as three numbers up to 255 in the picture's own color space or the one given. */
function sample(src, x, y, cs = space) {
  x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= src.width || y >= src.height) return null;
  const c = redrawn(src, 3, 3, g => g.drawImage(src, 1 - x, 1 - y)), d = cx(c).getImageData(0, 0, 3, 3, { colorSpace: cs }).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < 36; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return n ? [r / n, g / n, b / n] : null;
}
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
// Hex codes can't describe the most vivid colors in a wide-color photo, so remember exactly what was picked and paint with that.
let picked = null; // { hex, css }
const exactColor = c => (picked?.hex === c ? picked.css : c);
const withAlpha = (c, a) => (c[0] === '#' ? c + Math.round(a * 255).toString(16).padStart(2, '0') : c.replace(')', ` / ${a})`));
function pickColor(p) {
  const c = sample(comp, p.x, p.y, 'srgb'); if (!c) return; const h = hex(c);
  if (onMask(active())) maskInk.color = grayOf(h);
  else { brush.color = h; picked = space === 'srgb' ? null : { hex: h, css: `color(display-p3 ${sample(comp, p.x, p.y).map(v => +(v / 255).toFixed(4)).join(' ')})` }; }
  syncInks(); syncOptions();
}
const grayOf = c => { const v = Math.round(shadeOf(c) * 255); return hex([v, v, v]); };
function pickNeutral(p) {
  const l = needLayer(); if (!l) return; let src, x = p.x - l.x, y = p.y - l.y; const q = curRadial();
  if (l.fx) { src = beneath(l, 2048); x = p.x * src.width / doc.w; y = p.y * src.height / doc.h; } else src = q ? adjusted(l, q.id) : inScope(l) ? l.canvas : adjusted(l);
  const c = sample(src, x, y); if (!c) return toast('Click a spot on this layer that should be gray or white');
  const [r, g, b] = c.map(v => Math.max(v, 1)), lim = v => Math.max(-1, Math.min(1, v));
  editAdj({ temperature: lim(Math.log2(b / r)), tint: lim(Math.log2(g / Math.sqrt(r * b)) / .6) }); commitAdj('Neutral point');
  setTool(prevTool);
}

/* ---------- moving layers ---------- */
const alphaAt = (c, x, y) => cx(redrawn(c, 1, 1, g => { g.imageSmoothingEnabled = false; g.drawImage(c, -Math.floor(x), -Math.floor(y)); })).getImageData(0, 0, 1, 1).data[3];
const inBox = (b, d) => d.x >= b.x && d.y >= b.y && d.x <= b.x + b.w && d.y <= b.y + b.h;
const layerBox = l => ({ x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height });
/** Every visible layer with something at this point, top first. */
const layersAt = d => [...doc.layers].reverse().filter(l => l.visible && !l.fx && inBox(layerBox(l), d) && alphaAt(l.canvas, d.x - l.x, d.y - l.y) > 12 && (!l.mask || l.maskOff || alphaAt(l.mask, d.x - l.x, d.y - l.y) > 12));
function pickLayer(id) { doc.activeId = id; editMask = false; showBox(true); changed(); }
/** Lift the selected pixels off a layer into a temporary one, so they can be dragged. With copy, the originals stay behind. */
function liftSelected(l, copy) {
  rasterize(l); const cut = selForLayer(l), piece = copyOf(l.canvas), p = cx(piece); p.globalCompositeOperation = 'destination-in'; p.drawImage(cut, 0, 0);
  const b = maskBounds(piece); if (!b) return null;
  if (!copy) { l.canvas = copyOf(l.canvas); const g = cx(l.canvas); g.globalCompositeOperation = 'destination-out'; g.drawImage(cut, 0, 0); }
  const f = newLayer(l.name, redrawn(piece, b.w, b.h, g => g.drawImage(piece, -b.x, -b.y)), l.x + b.x, l.y + b.y); Object.assign(f, { opacity: l.opacity, blend: l.blend, adj: { ...l.adj } });
  doc.layers.splice(doc.layers.indexOf(l) + 1, 0, f); return f;
}
/** Put lifted pixels back into their layer where they were dropped, and bring the selection along. */
function dropLifted(l, f, dx, dy) {
  doc.layers.splice(doc.layers.indexOf(f), 1); ensureCovers(l); if (!l.canvas._v) l.canvas = copyOf(l.canvas); cx(l.canvas).drawImage(f.canvas, f.x + dx - l.x, f.y + dy - l.y);
  const s = doc.sel, n = redrawn(s, doc.w, doc.h, g => g.drawImage(s, dx, dy)); doc.sel = maskBounds(n) ? n : null;
}
function moveDown(p, d, e) {
  let h = hitHandle(p), l = active(); if (h === 'in') h = null;
  if (!h && opts.autoPick !== e.metaKey) { const [top] = layersAt(d); if (top && top !== l) { pickLayer(top.id); l = active(); } } // ⌘ flips Auto-select for one click
  l = needPixels(); if (!l) return; const o = layerBox(l), inside = inBox(o, d);
  drag = { move: true, h, p, a: d, o, l, inside, copy: !h && e.altKey, lift: !h && !!doc.sel && alphaAt(doc.sel, d.x, d.y) > 12, before: null };
}
function moveDrag(p, d, e) {
  const { o, a, h } = drag; if (!drag.moved && Math.hypot(p.x - drag.p.x, p.y - drag.p.y) < 3) return;
  if (!drag.moved) {
    drag.moved = true;
    if (drag.lift || drag.copy) { // make the piece or the copy now, as part of the same undo step
      drag.before = snapshot(); if (drag.lift) { const f = liftSelected(drag.l, drag.copy); if (!f) { restore(drag.before); drag = null; return toast('Nothing on this layer inside the selection'); } drag.f = f; } else { const n = copyLayer(drag.l); insertLayer(n); drag.f = n; }
      drag.o = layerBox(drag.f);
    }
  }
  const from = drag.o, id = (drag.f || drag.l).id;
  if (h === 'turn') { const mx = o.x + o.w / 2, my = o.y + o.h / 2, snap = Math.PI / 12; let t = Math.atan2(d.y - my, d.x - mx) - Math.atan2(a.y - my, a.x - mx); if (e.shiftKey) t = Math.round(t / snap) * snap; xform = { id, ...o, a: t }; }
  else if (h) xform = { id, ...resizeBox(o, h, d, e.shiftKey ? null : o.w / o.h) };
  else {
    let x = d.x - a.x, y = d.y - a.y; if (e.shiftKey) { if (Math.abs(x) > Math.abs(y)) y = 0; else x = 0; } // Shift keeps it level
    const { b, lines } = snapBox({ ...from, x: Math.round(from.x + x), y: Math.round(from.y + y) }, e.metaKey); xform = { id, ...b }; drag.snaps = lines;
  }
  syncOptions(true); invalidate();
}
function moveUp(d) {
  const t = xform; xform = null; if (!d.moved || !t) { showBox(d.inside); return; }
  const l = d.l; showBox(true);
  if (d.lift) { dropLifted(l, d.f, Math.round(t.x - d.f.x), Math.round(t.y - d.f.y)); return pushState(d.copy ? 'Copy selection' : 'Move selection', d.before); }
  if (d.copy) { d.f.x = Math.round(t.x); d.f.y = Math.round(t.y); return pushState('Duplicate layer', d.before); }
  if (d.h === 'turn') { if (Math.abs(t.a) < .0002) return invalidate(); return turnLayer(l, degrees(t.a)); }
  const x = Math.round(t.x), y = Math.round(t.y), w = Math.max(1, Math.round(t.w)), h = Math.max(1, Math.round(t.h));
  if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) { toast('That is larger than the editor can handle'); return invalidate(); }
  if (x === l.x && y === l.y && w === l.canvas.width && h === l.canvas.height) return invalidate();
  if (!d.h) return act('Move layer', () => { l.x = x; l.y = y; });
  scaleTo(l, { x, y, w, h });
}
/** Scale a layer to fill a box. Text stays editable as long as it isn't stretched. */
function scaleTo(l, { x, y, w, h }) {
  act('Scale layer', () => {
    if (canRescaleText(l) && Math.abs(w / h / (l.canvas.width / l.canvas.height) - 1) < .03 && rescaleText(l, h / l.canvas.height)) { l.x = x; l.y = y; } else { rasterize(l); placeLayer(l, { x, y, w, h }); }
  });
}

/* ---------- lasso with straight sides ---------- */
/** Click from corner to corner. Clicking the first corner, double-clicking or pressing Enter closes the shape. */
function foldDown(p, d, e) {
  if (!drag) { drag = { shape: 'lasso', fold: true, a: d, b: d, pts: [d], mode: modeFor(e) }; return; }
  const { a, pts } = drag, last = pts.at(-1); if (pts.length > 2 && Math.hypot(d.x - a.x, d.y - a.y) * view.zoom < 8) return foldEnd();
  if (Math.hypot(d.x - last.x, d.y - last.y) * view.zoom > 2) pts.push(e.shiftKey ? drag.b : d); refreshOver();
}
function foldEnd() { const d = drag; drag = null; if (d.pts.length > 2) combineSelection(polygon(d.pts), d.mode); else refreshOver(); }
/** Drop an unfinished shape, so other tools and commands can go ahead. */
function foldCancel() { if (!drag?.fold) return false; drag = null; refreshOver(); return true; }
const polygon = pts => shapeCanvas(g => { g.beginPath(); pts.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q.x, q.y)); g.fill(); });

/* ---------- pointer events ---------- */
const local = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const modeFor = e => (e.shiftKey ? 'add' : e.altKey ? 'subtract' : opts.mode);
overC.addEventListener('pointerdown', e => {
  if (!doc || stroke || (drag && !drag.fold) || showOriginal || (e.button !== 0 && e.button !== 1) || (e.ctrlKey && !e.button)) return; // Control-click is a right-click on a Mac
  document.activeElement?.blur?.(); e.preventDefault(); overC.setPointerCapture(e.pointerId);
  const p = local(e), d = toDoc(p); pointer = p;
  if (drag?.fold) return foldDown(p, d, e);
  if (e.button === 1 || panning()) { drag = { pan: true, p, x: view.x, y: view.y }; return setCursor(); }
  commitText();
  if (tool === 'zoom') { drag = { zoom: true, p, from: view.zoom, out: e.altKey }; return; }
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
  if (tool === 'lasso') { if (opts.straight) return foldDown(p, d, e); drag = { shape: tool, a: d, b: d, pts: [d], mode: modeFor(e), p }; return; }
  if (tool === 'wand') { const x = Math.floor(d.x), y = Math.floor(d.y); if (x >= 0 && y >= 0 && x < doc.w && y < doc.h && (opts.allLayers || needPixels())) combineSelection(wand(x, y, opts.tolerance, opts.contiguous, opts.allLayers), modeFor(e)); return; }
  if (tool === 'fill') return e.altKey ? (drag = { pick: true }, pickColor(d)) : bucketFill(d.x, d.y, ink().color, opts.tolerance, opts.contiguous);
  if (tool === 'eyedropper') { drag = { pick: true }; return pickColor(d); }
  if (tool === 'neutral') return pickNeutral(d);
  if (tool === 'radial') return radialDown(p, d);
  if (tool === 'move') return moveDown(p, d, e);
  if (tool === 'crop') { const h = hitHandle(p); if (h) drag = { crop: true, h, a: d, o: { ...crop } }; }
});
overC.addEventListener('pointermove', e => {
  const p = local(e), d = doc && toDoc(p); pointer = p; if (!doc) return;
  setAlt(e.altKey);
  if (drag && !drag.fold && !e.buttons) finishDrag(); // the button was let go somewhere the page couldn't see
  if (drag?.source) return setCloneSource(d);
  if (!drag) { setCursor(); if (isBrush(tool)) refreshOver(); return; }
  if (drag.fold) { const q = drag.pts.at(-1); drag.b = e.shiftKey ? (t => ({ x: q.x + Math.cos(t.a) * t.rx, y: q.y + Math.sin(t.a) * t.rx }))(aimed(q, d, true)) : d; return refreshOver(); }
  if (drag.pan) { view.x = drag.x + p.x - drag.p.x; view.y = drag.y + p.y - drag.p.y; return refreshView(); }
  if (drag.zoom) { const by = p.x - drag.p.x; if (Math.abs(by) > 3) drag.moved = true; if (drag.moved) zoomTo(drag.from * Math.exp(by * .01), drag.p.x, drag.p.y); return; }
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
  if (drag.move) return moveDrag(p, d, e);
  if (drag.crop) {
    const { o, a, h } = drag; const n = h === 'in' ? { ...o, x: Math.max(0, Math.min(doc.w - o.w, o.x + d.x - a.x)), y: Math.max(0, Math.min(doc.h - o.h, o.y + d.y - a.y)) } : resizeBox(o, h, d, o.ratio, doc);
    Object.assign(crop, lastGood(mixBox(crop, crop, 0), n)); crop.base = mixBox(crop, crop, 0); syncOptions(true); refreshOver();
  }
});
function finishDrag() {
  const d = drag, box = d?.type && dragBox(); drag = null; if (!d) return;
  if (d.radial) { radialUp(d); return setCursor(); }
  if (d.source) syncOptions();
  if (d.zoom && !d.moved) zoomTo(view.zoom * (d.out ? 1 / 1.5 : 1.5), d.p.x, d.p.y);
  if (d.pick && !onMask(active())) rememberColor(brush.color);
  if (d.paint) endStroke();
  if (d.adjust) { if (d.moved) selectShape(d.type, box, d.mode, true, d.adjust.base); }
  else if (d.shape) {
    const { pts } = d, tiny = d.shape === 'lasso' ? pts.length < 4 : box.w * view.zoom < 3 || box.h * view.zoom < 3;
    if (tiny) { if (d.mode === 'new' && doc.sel) deselect(); }
    else if (box) selectShape(d.type, box, d.mode);
    else combineSelection(polygon(pts), d.mode);
  }
  if (d.move) moveUp(d);
  setCursor(); refreshOver();
}
function deselect() { if (doc.sel) { lastSel = doc.sel; act('Deselect', () => { doc.sel = null; }); } }
/** Deselect and Esc: clear everything drawn over the photo in one go: the selection, the chosen gradient and the layer box. */
function clearOverlays() { showBox(false); if (tool === 'radial') pickRadial(null); deselect(); refreshOver(); }
overC.addEventListener('pointerup', () => { if (!drag?.fold) finishDrag(); });
overC.addEventListener('dblclick', e => { if (drag?.fold) return foldEnd(); if (tool !== 'move' || !doc) return; const l = textAt(toDoc(local(e))); if (l) { setTool('text'); editText(l); } });
overC.addEventListener('pointercancel', cancelDrag);
/** Stop whatever the mouse is in the middle of and put things back. */
function cancelDrag() {
  if (stroke) return cancelStroke(); const d = drag; drag = null; xform = null;
  if (d?.radial) { restore(d.before); dropRadialScratch(); changed(); } else if (d?.move && d.before) { restore(d.before); changed(); }
  invalidate(); setCursor();
}
overC.addEventListener('pointerleave', () => { if (!drag) { pointer = null; if (doc) refreshOver(); } });
stage.addEventListener('wheel', e => {
  e.preventDefault(); if (!doc) return; const p = local(e);
  if (e.ctrlKey || e.metaKey || e.altKey) zoomTo(view.zoom * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * .01), p.x, p.y);
  else { view.x -= e.deltaX; view.y -= e.deltaY; refreshView(); }
}, { passive: false });

function setCursor() {
  let c = 'crosshair'; if (panning()) c = drag?.pan ? 'grabbing' : 'grab';
  else if (isBrush(tool)) c = 'none';
  else if (tool === 'text') c = 'text';
  else if (tool === 'zoom') c = altDown ? 'zoom-out' : 'zoom-in';
  else if (tool === 'radial') { const h = pointer && doc && hitRadial(pointer); c = !h ? 'crosshair' : h.part === 'x' ? 'ew-resize' : h.part === 'y' ? 'ns-resize' : h.part === 'fade' ? 'nwse-resize' : h.part === 'start' || h.part === 'end' ? 'grab' : 'move'; }
  else if (tool === 'move' || tool === 'crop' || tool === 'shape') { let h = pointer && doc && hitHandle(pointer); if (tool === 'shape' && h === 'in' && opts.mode !== 'new') h = null; c = !h ? ({ move: 'move', crop: 'default' }[tool] || 'crosshair') : h === 'in' ? 'move' : h === 'turn' ? 'grab' : ({ nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' })[h] + '-resize'; if (tool === 'move' && altDown && (!h || h === 'in')) c = 'copy'; }
  overC.style.cursor = c;
}
let prevTool = 'marker';
function setTool(t) {
  foldCancel(); if (stroke || drag) return; commitText(); if (t !== tool) prevTool = tool; tool = t; showBox(true); pinsAway = false;
  if (t === 'crop') { if (doc) cropSet.portrait = doc.h > doc.w; cropSet.angle = 0; resetCrop(); } else { if (crop) refreshView(); crop = null; }
  if (t === 'radial' && !curRadial()) radialId = active()?.radials.at(-1)?.id ?? null;
  setCursor(); syncTools(); syncOptions(); syncAdjust(); refreshOver();
}
