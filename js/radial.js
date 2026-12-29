// Gradient tool: pick out part of a layer with a soft fade, either around a circle or ellipse (radial) or across the
// picture (linear). Drawing one changes nothing by itself; sliders then act on it, or it can become a selection.
// Each sits on top of the layer's own adjustments and can be moved, reshaped or removed at any time.
// Radial: { id, x, y: center, rx, ry, a: angle, round, fade: ring width as a share of the radius, out: affects the outside, adj }
// Linear: { id, linear: true, x, y: where it's full strength, a: direction, rx = ry: length of the fade, out: reversed, adj }
// Positions are in the layer's own pixels, so gradients travel with the layer.

let radialId = null, radialTuning = false; // radialTuning: a slider is being dragged, so hide the tint
let pinsAway = false; // after Deselect nothing is drawn on the photo; picking a gradient from the options bar, or drawing one, brings the pins back
const radialOn = () => tool === 'radial' || (tool === 'neutral' && prevTool === 'radial');
const curRadial = () => (doc && radialOn() && active()?.radials.find(r => r.id === radialId)) || null;
const setRadial = (l, id, patch) => { l.radials = l.radials.map(r => (r.id === id ? { ...r, ...patch } : r)); };
/** Change the chosen circle; commitAdj() then makes it one undo step. */
function editRadial(patch) { const r = curRadial(); if (!r) return; adjBefore ??= snapshot(); setRadial(active(), r.id, patch); invalidate(); }
function pickRadial(id) { radialId = id; pinsAway = id === null; syncOptions(); syncAdjust(); refreshOver(); }
function removeRadial() { const r = curRadial(), l = active(); if (!r) return; act('Remove gradient', () => { l.radials = l.radials.filter(q => q !== r); radialId = null; }); }

/** Paint how strongly a gradient applies, as the alpha of an "r,g,b" color. g must be set up in the layer's pixels. */
function paintGradient(g, r, w, h, rgb = '0,0,0', strength = 1) {
  g.save(); let f;
  if (r.linear) f = g.createLinearGradient(r.x, r.y, r.x + Math.cos(r.a) * r.rx, r.y + Math.sin(r.a) * r.rx);
  else { g.translate(r.x, r.y); g.rotate(r.a); g.scale(r.rx, r.ry); f = g.createRadialGradient(0, 0, 1, 0, 0, 1 + Math.max(.004, r.fade)); }
  for (let i = 0; i <= 16; i++) { const t = i / 16, v = t * t * (3 - 2 * t); f.addColorStop(t, `rgba(${rgb},${(r.out ? v : 1 - v) * strength})`); }
  g.fillStyle = f; if (r.linear) g.fillRect(0, 0, w, h); else { const reach = 4 * (w + h + Math.abs(r.x) + Math.abs(r.y)) / Math.min(r.rx, r.ry); g.fillRect(-reach, -reach, 2 * reach, 2 * reach); }
  g.restore();
}
let radialScratch = null; // reused while dragging
function radialMask(r, w, h) {
  if (!radialScratch || radialScratch.width !== w || radialScratch.height !== h) radialScratch = mk(w, h);
  const g = cx(radialScratch); g.clearRect(0, 0, w, h); paintGradient(g, r, w, h); return radialScratch;
}
/** Make an ordinary selection from the chosen gradient, for fill, erase, masks and so on. */
function gradientToSelection() {
  const r = curRadial(), l = active(); if (!r) return;
  const c = mk(doc.w, doc.h); paintGradient(cx(c), { ...r, x: r.x + l.x, y: r.y + l.y }, doc.w, doc.h);
  if (!maskBounds(c)) return toast('That gradient doesn\'t cover any of the picture');
  act('Gradient to selection', () => { doc.sel = whiteOut(c); if (isNeutral(r.adj)) l.radials = l.radials.filter(q => q !== r); radialId = null; }); // an unused gradient has done its job
}
/** Turn the chosen gradient into the layer's mask, so the layer itself fades out along it. */
function gradientToMask() {
  const r = curRadial(), l = active(); if (!r) return;
  act('Gradient to mask', () => {
    ensureCovers(l); const now = l.radials.find(q => q.id === r.id), { width, height } = l.canvas, m = mk(width, height); paintGradient(cx(m), now, width, height); whiteOut(m);
    if (l.mask) { const g = cx(m); g.globalCompositeOperation = 'destination-in'; g.drawImage(l.mask, 0, 0); } // keep what the old mask already hid
    l.mask = m; l.maskOff = false; editMask = true; if (isNeutral(r.adj)) l.radials = l.radials.filter(q => q !== now); radialId = null; pinsAway = true;
  });
  toast('The layer now fades out along your gradient. Touch up the mask with the marker: black hides, white shows.', 6000);
}
/** Carry gradients through the same move, scale, turn or flip as the layer's pixels. */
function mapRadials(l, draw) {
  if (!l.radials.length) return; const { width, height } = l.canvas; let m = new DOMMatrix(), end = null;
  draw({ translate(x, y) { m.translateSelf(x, y); }, rotate(a) { m.rotateSelf(a * 180 / Math.PI); }, scale(x, y) { m.scaleSelf(x, y); }, transform(...v) { m.multiplySelf(new DOMMatrix(v)); }, setTransform(...v) { m = new DOMMatrix(v); },
    drawImage(c, x, y, w = width, h = height) { end = m.translate(x, y).scale(w / width, h / height); } }, l.canvas);
  if (end) l.radials = l.radials.map(r => {
    const at = { x: end.a * r.x + end.c * r.y + end.e, y: end.b * r.x + end.d * r.y + end.f };
    if (r.linear) { // keep the fade's bands parallel to where the pixels went, even when stretched
      const nx = Math.cos(r.a) / r.rx, ny = Math.sin(r.a) / r.rx, det = end.a * end.d - end.b * end.c, px = (end.d * nx - end.b * ny) / det, py = (end.a * ny - end.c * nx) / det, len = 1 / Math.hypot(px, py);
      return { ...r, ...at, rx: len, ry: len, a: Math.atan2(py, px) };
    }
    const c = Math.cos(r.a), s = Math.sin(r.a), ux = end.a * c + end.c * s, uy = end.b * c + end.d * s, vx = end.c * c - end.a * s, vy = end.d * c - end.b * s, rx = r.rx * Math.hypot(ux, uy), ry = r.ry * Math.hypot(vx, vy);
    return { ...r, ...at, rx, ry, a: Math.atan2(uy, ux), round: r.round && Math.abs(rx / ry - 1) < .01 };
  });
}

/* ---------- drawing and dragging ---------- */
const fromRadial = (l, r, x, y) => { const c = Math.cos(r.a), s = Math.sin(r.a); return { x: view.x + (l.x + r.x + x * c - y * s) * view.zoom, y: view.y + (l.y + r.y + x * s + y * c) * view.zoom }; };
const toRadial = (l, r, d) => { const c = Math.cos(r.a), s = Math.sin(r.a), x = d.x - l.x - r.x, y = d.y - l.y - r.y; return { x: x * c + y * s, y: y * c - x * s }; };
const radialCenter = (l, r) => fromRadial(l, r, r.linear ? r.rx / 2 : 0, 0);
function radialHandles(l, r) {
  if (r.linear) return [{ part: 'start', ...fromRadial(l, r, 0, 0) }, { part: 'end', ...fromRadial(l, r, r.rx, 0) }];
  const f = (1 + r.fade) * Math.SQRT1_2;
  return [['x', 1, 0], ['x', -1, 0], ['y', 0, 1], ['y', 0, -1], ['fade', f, f], ['fade', -f, f], ['fade', f, -f], ['fade', -f, -f]].map(([part, x, y]) => ({ part, ...fromRadial(l, r, x * r.rx, y * r.ry) }));
}
/** What's under the pointer: a handle or the body of the chosen gradient, or another one's center. */
function hitRadial(p) {
  const l = active(), r = curRadial(); if (!l || (pinsAway && !r)) return null;
  if (r) { const h = radialHandles(l, r).find(q => Math.hypot(q.x - p.x, q.y - p.y) <= 9); if (h) return { part: h.part, r }; }
  const other = l.radials.find(q => { const c = radialCenter(l, q); return q !== r && Math.hypot(c.x - p.x, c.y - p.y) <= 10; }); if (other) return { part: 'move', r: other };
  if (r) { const q = toRadial(l, r, toDoc(p)); if (r.linear ? q.x > 0 && q.x < r.rx && Math.abs(q.y) * view.zoom <= 9 : Math.hypot(q.x / r.rx, q.y / r.ry) <= 1) return { part: 'move', r }; }
  return null;
}
function drawRadials(g) {
  const l = active(), cur = curRadial(); if (tool !== 'radial' || !l || (pinsAway && !cur)) return;
  for (const r of l.radials) {
    const c = radialCenter(l, r), far = view.w + view.h, ring = f => { g.beginPath(); if (r.linear) for (const [x0, y0, x1, y1] of f === 1 ? [[0, -far, 0, far], [0, 0, r.rx, 0]] : [[r.rx, -far, r.rx, far]]) { const z = y => y / view.zoom, a = fromRadial(l, r, x0, z(y0)), b = fromRadial(l, r, x1, z(y1)); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); } else g.ellipse(c.x, c.y, r.rx * f * view.zoom, r.ry * f * view.zoom, r.a, 0, 7); };
    if (r === cur) for (const [f, dash] of [[1, []], [r.linear ? 2 : 1 + r.fade, [5, 5]]]) { ring(f); g.setLineDash([]); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 2.5; g.stroke(); g.setLineDash(dash); g.strokeStyle = '#fff'; g.lineWidth = 1.25; g.stroke(); g.setLineDash([]); }
    g.beginPath(); g.arc(c.x, c.y, 5, 0, 7); g.fillStyle = r === cur ? '#f2b84b' : '#fff'; g.strokeStyle = '#222'; g.lineWidth = 1.5; g.fill(); g.stroke();
    if (r === cur) for (const h of radialHandles(l, r)) { g.beginPath(); if (h.part === 'fade' || h.part === 'end') g.arc(h.x, h.y, h.part === 'end' ? 6 : 4, 0, 7); else g.rect(h.x - 5, h.y - 5, 10, 10); g.fillStyle = '#fff'; g.fill(); g.stroke(); }
  }
}
/** A red tint over the affected area, until a slider gives it a visible effect. */
function drawTint(g) {
  const l = active(), r = curRadial(); if (tool !== 'radial' || !r || radialTuning || !(isNeutral(r.adj) || opts.radShow)) return;
  const k = view.dpr, z = view.zoom * k, w = l.canvas.width, h = l.canvas.height; g.save(); g.setTransform(z, 0, 0, z, view.x * k, view.y * k); g.beginPath(); g.rect(0, 0, doc.w, doc.h); g.clip();
  g.translate(l.x, l.y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); paintGradient(g, r, w, h, '255,45,45', .5); g.restore();
}
function radialDown(p, d) {
  const l = needPixels(); if (!l) return; const hit = hitRadial(p); if (hit && hit.r.id !== radialId) pickRadial(hit.r.id);
  drag = { radial: hit?.part || 'new', id: hit?.r.id, start: hit?.r, from: d, p, before: snapshot() };
}
/** Length and direction from one point to another; Shift snaps to 45° steps. */
function aimed(a, b, snap) { const s = Math.PI / 4, t = Math.atan2(b.y - a.y, b.x - a.x), len = Math.max(3, Math.hypot(b.x - a.x, b.y - a.y)); return { rx: len, ry: len, a: snap ? Math.round(t / s) * s : t }; }
function radialMove(p, d, shift) {
  const l = active(), { start: r, from } = drag, size = v => Math.max(3, Math.abs(v)); let to;
  if (!drag.moved && Math.hypot(p.x - drag.p.x, p.y - drag.p.y) < 3) return; drag.moved = true;
  if (drag.radial === 'new') {
    const linear = opts.radLinear, even = opts.radRound || shift, far = size(Math.hypot(d.x - from.x, d.y - from.y)); to = { rx: even ? far : size(d.x - from.x), ry: even ? far : size(d.y - from.y) }; if (linear) to = aimed(from, d, shift);
    if (!drag.id) { drag.id = radialId = nextId++; pinsAway = false; doc.sel = null; l.radials = [...l.radials, { id: drag.id, x: from.x - l.x, y: from.y - l.y, a: 0, ...(linear ? { linear, round: false, fade: 0, out: false } : { round: opts.radRound, fade: opts.radFade / 100, out: opts.radOut }), adj: { ...ADJ_DEFAULT } }]; }
  } else if (drag.radial === 'move') to = { x: r.x + d.x - from.x, y: r.y + d.y - from.y };
  else if (r.linear) {
    const a = { x: l.x + r.x, y: l.y + r.y }, b = { x: a.x + Math.cos(r.a) * r.rx, y: a.y + Math.sin(r.a) * r.rx };
    if (drag.radial === 'end') to = aimed(a, d, shift);
    else { const t = aimed(b, d, shift); to = { ...t, a: t.a + Math.PI, x: b.x + Math.cos(t.a) * t.rx - l.x, y: b.y + Math.sin(t.a) * t.rx - l.y }; }
  } else {
    const q = toRadial(l, r, d);
    if (drag.radial === 'fade') to = { fade: Math.max(0, Math.min(5, Math.hypot(q.x / r.rx, q.y / r.ry) - 1)) };
    else { const k = drag.radial === 'x' ? size(q.x) / r.rx : size(q.y) / r.ry, both = r.round || shift; to = { rx: Math.max(3, both || drag.radial === 'x' ? r.rx * k : r.rx), ry: Math.max(3, both || drag.radial === 'y' ? r.ry * k : r.ry) }; }
  }
  setRadial(l, drag.id, to); invalidate();
}
/** The unblended picture is kept only during a drag, so large photos don't hold extra copies. */
function dropRadialScratch() { radialScratch = null; for (const l of doc.layers) for (const k in l._cache) delete l._cache[k].raw; }
function radialUp(d) {
  dropRadialScratch();
  if (d.moved) pushState({ new: 'Add gradient', move: 'Move gradient', fade: 'Gradient fade' }[d.radial] || 'Reshape gradient', d.before);
  else if (d.radial === 'new') pickRadial(null);
}
