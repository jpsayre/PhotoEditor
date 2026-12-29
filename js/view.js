// Drawing the canvas area on screen: zoom, pan, checkerboard, selection outline, handles.

const $ = s => document.querySelector(s);
const view = { zoom: 1, x: 0, y: 0, w: 0, h: 0, dpr: 1 };
const stage = $('#stage'), viewC = $('#view'), overC = $('#over');
for (const c of [viewC, overC]) c.getContext('2d', { colorSpace: 'display-p3' }); // show every color a wide-color screen can
let need = { comp: null, view: false, over: false }, frameQueued = false, pointer = null, antPhase = 0, edge = null;

function queue() { if (!frameQueued) { frameQueued = true; requestAnimationFrame(frame); } }
function invalidate(r) { // r: document rectangle that changed, or nothing for everything
  if (!doc) return;
  if (!r) need.comp = 'all';
  else if (need.comp !== 'all') need.comp = need.comp ? unionRect(need.comp, r) : r;
  need.view = need.over = true; queue();
}
const refreshView = () => { need.view = need.over = true; queue(); };
const refreshOver = () => { need.over = true; queue(); };
const unionRect = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
function clipRect(r) { const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)); return { x, y, w: Math.min(doc.w, Math.ceil(r.x + r.w)) - x, h: Math.min(doc.h, Math.ceil(r.y + r.h)) - y }; }

const checker = (() => { const c = mk(16, 16), g = cx(c); g.fillStyle = '#fff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8); return c; })();
const antTile = (() => { const c = mk(8, 8), d = new ImageData(8, 8); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = (x + y) % 8 < 4 ? 0 : 255, i = (y * 8 + x) * 4; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } cx(c).putImageData(d, 0, 0); return c; })();

function frame() {
  frameQueued = false; if (!doc) return;
  sizeBuffers();
  if (need.comp) { const r = need.comp === 'all' ? { x: 0, y: 0, w: doc.w, h: doc.h } : clipRect(need.comp); if (r.w > 0 && r.h > 0) compose(r); }
  if (need.view) { drawView(); placeText(); }
  if (need.over) drawOver();
  need = { comp: null, view: false, over: false };
}
function drawView() {
  const g = cx(viewC), k = view.dpr; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, viewC.width, viewC.height);
  const x = Math.round(view.x * k), y = Math.round(view.y * k), w = Math.round(doc.w * view.zoom * k), h = Math.round(doc.h * view.zoom * k);
  if (showOriginal && original) {
    const same = Math.abs(original.w - doc.w) < 1 && Math.abs(original.h - doc.h) < 1, z = same ? view.zoom : Math.min((view.w - 64) / original.w, (view.h - 64) / original.h, 1), ow = original.w * z * k, oh = original.h * z * k;
    const ax = same ? x : (viewC.width - ow) / 2, ay = same ? y : (viewC.height - oh) / 2; g.save(); g.beginPath(); g.rect(ax, ay, ow, oh); g.clip(); g.fillStyle = g.createPattern(checker, 'repeat'); g.fillRect(ax, ay, ow, oh); g.imageSmoothingEnabled = z < 2; g.imageSmoothingQuality = 'medium'; g.drawImage(original.c, ax, ay, ow, oh); g.restore(); return;
  }
  g.save(); if (tool === 'crop' && crop?.angle) { g.translate(x + w / 2, y + h / 2); g.rotate(crop.angle * Math.PI / 180); g.translate(-x - w / 2, -y - h / 2); }
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.translate(x, y); g.fillStyle = g.createPattern(checker, 'repeat'); g.fillRect(0, 0, w, h); g.translate(-x, -y);
  g.imageSmoothingEnabled = view.zoom < 2; g.imageSmoothingQuality = 'medium';
  if (viewingMask()) { g.fillStyle = '#000'; g.fillRect(x, y, w, h); g.drawImage(maskPicture(x, y, w / doc.w, h / doc.h), 0, 0); } else g.drawImage(comp, x, y, w, h);
  g.restore();
}
let maskView = false, maskC = null; // show the active layer's mask in black and white instead of the picture (Option-click its thumbnail)
const viewingMask = () => maskView && !!active()?.mask && tool !== 'crop';
function viewMask(on) { maskView = on; if (on) editMask = true; changed(); }
/** The mask as it looks on screen, including a stroke still being painted. */
function maskPicture(x, y, kx, ky) {
  if (maskC?.width !== viewC.width || maskC.height !== viewC.height) maskC = mk(viewC.width, viewC.height); const q = cx(maskC), l = active(); q.clearRect(0, 0, maskC.width, maskC.height); q.setTransform(kx, 0, 0, ky, x, y);
  q.imageSmoothingEnabled = view.zoom < 2; q.drawImage(l.mask, l.x, l.y); if (stroke?.target === 'mask') drawStroke(q); return maskC;
}
/** Is much of this selection partly selected, like a gradient? (checked once, on a small copy) */
function isSoft(sel) {
  if (sel._soft !== undefined) return sel._soft; const k = Math.min(1, 200 / Math.max(sel.width, sel.height)), c = redrawn(sel, sel.width * k, sel.height * k, g => { g.scale(k, k); g.drawImage(sel, 0, 0); }), d = cx(c).getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 25 && d[i] < 230) n++; return sel._soft = n > d.length / 4 * .03;
}
/** Outline a soft selection where it's half selected; otherwise the whole fade would fill with stripes. */
function softEdge() {
  const w = Math.max(1, Math.round(view.w)), h = Math.max(1, Math.round(view.h)), s = mk(w, h), g = cx(s); g.drawImage(doc.sel, view.x, view.y, doc.w * view.zoom, doc.h * view.zoom);
  const img = g.getImageData(0, 0, w, h), a = img.data, on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 127, out = new ImageData(w, h), o = new Uint32Array(out.data.buffer);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (a[i * 4 + 3] > 127 && !(on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1))) o[i] = 0xff000000;
  g.putImageData(out, 0, 0); return redrawn(s, viewC.width, viewC.height, q => { q.imageSmoothingEnabled = false; q.drawImage(s, 0, 0, viewC.width, viewC.height); });
}
function selectionEdge() {
  const key = [view.zoom, view.x, view.y, viewC.width, viewC.height].join();
  if (edge && edge.key === key && edge.sel === doc.sel) return edge.c;
  const k = view.dpr, W = viewC.width, H = viewC.height;
  if (isSoft(doc.sel)) { const c = softEdge(); edge = { key, sel: doc.sel, c }; return c; }
  const s = mk(W, H), g = cx(s); g.imageSmoothingEnabled = view.zoom < 2; g.drawImage(doc.sel, view.x * k, view.y * k, doc.w * view.zoom * k, doc.h * view.zoom * k);
  const inner = copyOf(s), i = cx(inner); i.globalCompositeOperation = 'destination-in';
  for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) i.drawImage(s, dx, dy);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(inner, 0, 0);
  edge = { key, sel: doc.sel, c: s }; return s;
}
function handleBox() {
  if (tool === 'crop' && crop) return { box: crop, handles: crop.ratio ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] };
  if (tool === 'shape') { const b = drag?.adjust ? dragBox() : !drag && liveShape()?.box; return b ? { box: b, handles: isEven(drag?.adjust ? drag.type : liveShape().type) ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] } : null; }
  const l = active();
  if (tool === 'move' && l?.visible && !l.fx && opts.layerBox && !boxAway) return { box: xform || { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }, handles: drag?.lift || drag?.move && !drag.h ? [] : ['nw', 'ne', 'sw', 'se', 'turn'] };
  return null;
}
let boxAway = false; // the layer box was dismissed (Esc, Deselect, or a click away from the layer) and stays hidden until a layer is picked again
const showBox = on => { if (boxAway === on) { boxAway = !on; if (doc) refreshOver(); } };
/** Where a handle is, in the picture. A box that's being turned carries its handles with it. */
function handlePos(b, h) {
  let x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : b.x + b.w / 2, y = h.includes('n') ? b.y : h.includes('s') ? b.y + b.h : b.y + b.h / 2;
  if (h === 'turn') { // above the box if there's room on screen, or else below or inside it
    const gap = 26 / view.zoom, top = view.y + b.y * view.zoom, end = top + b.h * view.zoom; x = b.x + b.w / 2; y = b.a || top > 40 ? b.y - gap : end < view.h - 40 ? b.y + b.h + gap : b.y + gap;
  }
  if (!b.a) return { x, y };
  const mx = b.x + b.w / 2, my = b.y + b.h / 2, c = Math.cos(b.a), s = Math.sin(b.a); return { x: mx + (x - mx) * c - (y - my) * s, y: my + (x - mx) * s + (y - my) * c };
}
function drawOver() {
  const g = cx(overC), k = view.dpr; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, overC.width, overC.height); if (showOriginal) return;
  if (doc.sel && !drag?.adjust && !(tool === 'crop' && crop?.angle)) {
    g.drawImage(selectionEdge(), 0, 0); g.globalCompositeOperation = 'source-in';
    const p = g.createPattern(antTile, 'repeat'); p.setTransform(new DOMMatrix([k, 0, 0, k, antPhase * k, 0])); g.fillStyle = p; g.fillRect(0, 0, overC.width, overC.height); g.globalCompositeOperation = 'source-over';
  }
  // The outline above recolors whatever is already on this canvas, so these go in afterwards, underneath it.
  g.globalCompositeOperation = 'destination-over'; drawClonePreview(g); drawTint(g);
  if (stroke && isOverlay(stroke)) { g.globalAlpha = .4; g.drawImage(strokeRaw, view.x * k, view.y * k, doc.w * view.zoom * k, doc.h * view.zoom * k); g.globalAlpha = 1; }
  g.globalCompositeOperation = 'source-over';
  g.setTransform(k, 0, 0, k, 0, 0);
  const sx = x => view.x + x * view.zoom, sy = y => view.y + y * view.zoom;
  if (drag?.shape) {
    const path = new Path2D(), { a, b, pts } = drag;
    if (drag.fold) { drag.pts.concat(drag.b).forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](sx(p.x), sy(p.y))); path.rect(sx(a.x) - 3.5, sy(a.y) - 3.5, 7, 7); }
    else if (drag.shape === 'rect') path.rect(sx(Math.min(a.x, b.x)), sy(Math.min(a.y, b.y)), Math.abs(b.x - a.x) * view.zoom, Math.abs(b.y - a.y) * view.zoom);
    else if (drag.shape === 'ellipse') path.ellipse(sx((a.x + b.x) / 2), sy((a.y + b.y) / 2), Math.abs(b.x - a.x) / 2 * view.zoom, Math.abs(b.y - a.y) / 2 * view.zoom, 0, 0, 7);
    else pts.forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](sx(p.x), sy(p.y)));
    g.lineWidth = 1; g.strokeStyle = '#000'; g.stroke(path); g.setLineDash([4, 4]); g.strokeStyle = '#fff'; g.stroke(path); g.setLineDash([]);
  }
  const hb = handleBox();
  if (hb) {
    const b = hb.box, x = sx(b.x), y = sy(b.y), w = b.w * view.zoom, h = b.h * view.zoom;
    if (tool === 'crop') {
      g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.rect(0, 0, view.w, view.h); g.rect(x, y, w, h); g.fill('evenodd');
      g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1; g.beginPath();
      for (const t of [1 / 3, 2 / 3]) { g.moveTo(x + w * t, y); g.lineTo(x + w * t, y + h); g.moveTo(x, y + h * t); g.lineTo(x + w, y + h * t); } g.stroke();
    }
    if (tool !== 'shape') {
      const path = new Path2D(); ['nw', 'ne', 'se', 'sw'].forEach((n, i) => { const p = handlePos(b, n); path[i ? 'lineTo' : 'moveTo'](sx(p.x), sy(p.y)); }); path.closePath();
      if (hb.handles.includes('turn')) { const t = handlePos(b, 'turn'), n = ['n', 's'].map(q => handlePos(b, q)).sort((p, q) => Math.hypot(p.x - t.x, p.y - t.y) - Math.hypot(q.x - t.x, q.y - t.y))[0]; path.moveTo(sx(n.x), sy(n.y)); path.lineTo(sx(t.x), sy(t.y)); }
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3; g.stroke(path); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke(path);
    }
    for (const n of hb.handles) { const p = handlePos(b, n); g.fillStyle = '#fff'; g.strokeStyle = '#222'; g.beginPath(); if (n === 'turn') g.arc(sx(p.x), sy(p.y), 6, 0, 7); else g.rect(sx(p.x) - 5, sy(p.y) - 5, 10, 10); g.fill(); g.stroke(); }
  }
  if (drag?.snaps?.length) { g.strokeStyle = '#ff3ea5'; g.lineWidth = 1; g.beginPath(); for (const [axis, at] of drag.snaps) { if (axis === 'x') { g.moveTo(sx(at), sy(0)); g.lineTo(sx(at), sy(doc.h)); } else { g.moveTo(sx(0), sy(at)); g.lineTo(sx(doc.w), sy(at)); } } g.stroke(); }
  drawRadials(g);
  if (pointer && pickingSource() && !panning()) { // just a crosshair while choosing the source
    const { x, y } = pointer;
    for (const [c, w] of [['rgba(0,0,0,.8)', 3.5], ['#fff', 1.5]]) {
      g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(x, y, 9, 0, 7);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + a * 4, y + b * 4); g.lineTo(x + a * 16, y + b * 16); } g.stroke();
    }
  } else if (pointer && isBrush(tool) && !panning()) {
    const r = Math.max(1, brushSize() / 2 * view.zoom); g.beginPath(); g.arc(pointer.x, pointer.y, r, 0, 7);
    g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 2.5; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
    const s = cloneFrom[tool];
    if (s) { // where it's copying from
      const d = toDoc(pointer), x = sx(s.dx === null ? s.x : d.x + s.dx), y = sy(s.dx === null ? s.y : d.y + s.dy);
      for (const [c, w] of [['rgba(0,0,0,.8)', 3], ['#fff', 1]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x - 8, y); g.lineTo(x + 8, y); g.moveTo(x, y - 8); g.lineTo(x, y + 8); g.stroke(); }
    }
  }
}
// Hold to compare with the picture as it was opened.
let showOriginal = false, original = null;
function compare(on) { if (!doc || on === showOriginal || (on && (stroke || drag))) return; showOriginal = on; document.body.classList.toggle('comparing', on); refreshView(); }
setInterval(() => { if (doc?.sel && !document.hidden) { antPhase = (antPhase + 1) % 8; refreshOver(); } }, 120);

function layoutView() {
  const r = stage.getBoundingClientRect(), old = { w: view.w, h: view.h };
  view.w = r.width; view.h = r.height; view.dpr = devicePixelRatio || 1;
  for (const c of [viewC, overC]) { c.width = Math.round(r.width * view.dpr); c.height = Math.round(r.height * view.dpr); }
  if (doc) { view.x += (view.w - old.w) / 2; view.y += (view.h - old.h) / 2; refreshView(); }
}
/** Stay sharp when the window moves to a screen with a different pixel density. */
(function watchDensity() { matchMedia(`(resolution:${devicePixelRatio}dppx)`).addEventListener('change', () => { layoutView(); watchDensity(); }, { once: true }); })();
function zoomTo(z, ax = view.w / 2, ay = view.h / 2) {
  if (!doc) return; z = Math.min(32, Math.max(0.02, z));
  view.x = ax - (ax - view.x) * z / view.zoom; view.y = ay - (ay - view.y) * z / view.zoom; view.zoom = z;
  $('#zoom').textContent = Math.round(z * 100) + '%'; refreshView();
}
function fitView() {
  if (!doc) return; const m = 32; view.zoom = Math.min(1, (view.w - 2 * m) / doc.w, (view.h - 2 * m) / doc.h);
  view.x = (view.w - doc.w * view.zoom) / 2; view.y = (view.h - doc.h * view.zoom) / 2;
  $('#zoom').textContent = Math.round(view.zoom * 100) + '%'; refreshView();
}
const toDoc = p => ({ x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom });
