// Retouching: clone stamp, healing brush, dodge/burn and red-eye.

const cloneFrom = { clone: null, heal: null }; // {x,y} picked with Option-click, then {dx,dy} once painting starts
const HEAL_LIMIT = 12e6; // most pixels the healing brush will process at once, to keep memory use small

function setCloneSource(p) {
  cloneFrom[tool] = { x: p.x, y: p.y, dx: null };
  refreshOver();
}
// Holding Option swaps the brush for a crosshair; press (and drag, if needed) to place the source.
let altDown = false;
const pickingSource = () => !!drag?.source || (altDown && !drag && (tool === 'clone' || tool === 'heal'));
function setAlt(on) { if (on === altDown) return; altDown = on; setCursor(); if (doc) refreshOver(); }
/** Where the brush copies from, relative to where it paints. Stays fixed until a new source is picked. */
function cloneOffset(t, p) {
  const s = cloneFrom[t]; if (!s) return null;
  if (s.dx === null) { s.dx = Math.round(s.x - p.x); s.dy = Math.round(s.y - p.y); }
  return { x: s.dx, y: s.dy };
}
/** Show, inside the brush circle, what one click of the clone stamp would leave there. Works at screen size, so big photos stay quick. */
const previewC = [];
function drawClonePreview(g) {
  const s = cloneFrom.clone, l = active(), set = brush.clone; if (tool !== 'clone' || !opts.preview || !s || !l?.visible || stroke || drag || !pointer || pickingSource() || panning()) return;
  const k = view.dpr, ox = Math.round(view.x * k), oy = Math.round(view.y * k), sx = Math.round(doc.w * view.zoom * k) / doc.w, sy = Math.round(doc.h * view.zoom * k) / doc.h; // same placement as drawView
  const p = toDoc(pointer), r = set.size / 2, dx = s.dx === null ? Math.round(s.x - p.x) : s.dx, dy = s.dx === null ? Math.round(s.y - p.y) : s.dy;
  const x0 = Math.max(0, ox, Math.floor(ox + (p.x - r) * sx)), y0 = Math.max(0, oy, Math.floor(oy + (p.y - r) * sy)), w = Math.min(viewC.width, Math.round(ox + doc.w * sx), Math.ceil(ox + (p.x + r) * sx)) - x0, h = Math.min(viewC.height, Math.round(oy + doc.h * sy), Math.ceil(oy + (p.y + r) * sy)) - y0;
  if (w <= 0 || h <= 0) return;
  if (!previewC.length || previewC[0].width < w || previewC[0].height < h || previewC[0]._cs !== space) for (let i = 0; i < 2; i++) previewC[i] = mk(Math.max(w, previewC[i]?.width || 0), Math.max(h, previewC[i]?.height || 0));
  const [dab, all] = previewC, d = cx(dab); d.clearRect(0, 0, dab.width, dab.height); d.setTransform(sx, 0, 0, sy, ox - x0, oy - y0); d.imageSmoothingEnabled = view.zoom < 2; d.imageSmoothingQuality = 'medium';
  if (set.hard >= 98) d.fillStyle = '#fff';
  else { d.fillStyle = d.createRadialGradient(p.x, p.y, r * set.hard / 100, p.x, p.y, r); for (let i = 0; i <= 16; i++) { const t = i / 16, v = 1 - t * t * (3 - 2 * t); d.fillStyle.addColorStop(t, `rgba(255,255,255,${clickAlpha(v)})`); } }
  d.beginPath(); d.arc(p.x, p.y, r, 0, 7); d.fill();
  if (doc.sel) { d.globalCompositeOperation = 'destination-in'; d.drawImage(doc.sel, 0, 0); }
  d.globalCompositeOperation = 'source-in'; if (opts.sampleAll) d.drawImage(comp, -dx, -dy); else d.drawImage(adjusted(l), l.x - dx, l.y - dy);
  const a = cx(all); a.clearRect(0, 0, all.width, all.height);
  drawStack(a, doc.layers, w, h, sx, sy, ox - x0, oy - y0, q => q === l && (t => { t.globalAlpha = set.opacity / 100; t.drawImage(dab, 0, 0); t.globalAlpha = 1; }));
  a.globalCompositeOperation = 'destination-over'; a.setTransform(1, 0, 0, 1, ox - x0, oy - y0); a.fillStyle = a.createPattern(checker, 'repeat'); a.fillRect(x0 - ox, y0 - oy, w, h);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); g.ellipse(ox + p.x * sx, oy + p.y * sy, r * sx, r * sy, 0, 0, 7); g.clip(); g.drawImage(all, 0, 0, w, h, x0, y0, w, h); g.restore();
}
/** Editing pixels turns a text layer into an ordinary one. */
function rasterize(l) { if (!l.text) return false; l.text = null; toast('This text is now part of the picture, so its wording can\'t be edited (undo to go back)'); return true; }

function patchLayer(label, l, r, draw) {
  const c = l.canvas, x = r.x - l.x, y = r.y - l.y, grab = () => redrawn(c, r.w, r.h, g => g.drawImage(c, -x, -y)), was = grab();
  const g = cx(c); g.save(); draw(g, x, y); g.restore(); c._v++; pushPatch(label, c, x, y, was, grab());
}

/** A new, empty layer has nothing to copy, so retouching on one takes its source from every layer. That keeps the photo itself untouched. */
function sampleSource(l) { if (l.canvas._blank && !l.canvas._v && !opts.sampleAll) { opts.sampleAll = true; syncOptions(); toast('This layer is empty, so the brush now copies from all layers'); } }
/**
 * Replace the painted area r with texture from elsewhere on the layer, shifting its colors
 * smoothly so they meet the surroundings. The matching runs on a small copy (160 px), so
 * the cost doesn't grow with the photo. Returns a canvas the size of r, or an error message.
 * l only needs a canvas and its position, so it can also be a copy of the whole picture.
 */
function healPatch(l, r, mask, manual) {
  if (r.w * r.h > HEAL_LIMIT) return 'That area is too big to heal in one go. Paint a smaller spot.';
  const pad = Math.max(4, Math.ceil(Math.max(r.w, r.h) * .12)), R = { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad }, s = Math.min(1, 160 / Math.max(R.w, R.h));
  const read = (img, ix, iy, x, y, w, h) => { const c = redrawn(img, Math.ceil(w * s), Math.ceil(h * s), g => { g.scale(s, s); g.drawImage(img, ix - x, iy - y); }); return { d: cx(c).getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; };
  const m = read(mask, 0, 0, R.x, R.y, R.w, R.h), dst = read(l.canvas, l.x, l.y, R.x, R.y, R.w, R.h), W = m.w, H = m.h, inside = new Uint8Array(W * H);
  let count = 0; for (let i = 0; i < W * H; i++) if (m.d[i * 4 + 3] > 2) { inside[i] = 1; count++; }
  if (!count) return 'Nothing to heal there';
  // Candidate places to borrow texture from: rings of spots around the blemish.
  const spots = [];
  if (manual) spots.push(manual);
  else for (const d of [1.08, 1.5, 2.1]) for (let a = 0; a < 16; a++) { const c = Math.cos(a * Math.PI / 8), n = Math.sin(a * Math.PI / 8), t = d / Math.max(Math.abs(c), Math.abs(n)); spots.push({ x: Math.round(c * t * r.w), y: Math.round(n * t * r.h) }); }
  const ex = manual ? 0 : Math.ceil(r.w * 2.2) + 2, ey = manual ? 0 : Math.ceil(r.h * 2.2) + 2, ox = manual ? manual.x : 0, oy = manual ? manual.y : 0;
  const A = read(l.canvas, l.x, l.y, R.x + ox - ex, R.y + oy - ey, R.w + 2 * ex, R.h + 2 * ey);
  const at = o => ({ x: Math.round((o.x - ox + ex) * s), y: Math.round((o.y - oy + ey) * s) });
  let best = null;
  for (const o of spots) {
    const q = at(o); let n = 0, diff = 0, bad = 0; const mean = [0, 0, 0], v = [[0, 0, 0], [0, 0, 0]], v2 = [0, 0];
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const X = x + q.x, Y = y + q.y, j = (Y * A.w + X) * 4, good = X >= 0 && Y >= 0 && X < A.w && Y < A.h && A.d[j + 3] > 250;
      if (inside[i]) { if (!good) { bad++; continue; } }
      else { if (!good || dst.d[i * 4 + 3] <= 250) continue; n++; for (let k = 0; k < 3; k++) { const e = dst.d[i * 4 + k] - A.d[j + k]; mean[k] += e; diff += e * e; } }
      for (let k = 0; k < 3; k++) { const e = A.d[j + k]; v[inside[i]][k] += e; v2[inside[i]] += e * e; }
    }
    if (bad > count * .02 || n < 4) continue;
    const vary = (z, c) => v2[z] / c - v[z].reduce((t, e) => t + (e / c) ** 2, 0), m2 = mean.reduce((t, e) => t + (e / n) ** 2, 0);
    const score = diff / n - .7 * m2 + Math.max(0, vary(1, count) - vary(0, n));
    if (!best || score < best.score) best = { score, o, q, mean: mean.map(e => e / n) };
  }
  if (!best) return manual ? 'The source runs off the edge of the layer. Option-click a different spot.' : 'No clean area nearby to copy from. Option-click to choose one, or paint a smaller spot.';
  // Color difference at the border, spread smoothly across the inside.
  const u = [0, 1, 2].map(k => new Float32Array(W * H).fill(best.mean[k])), known = new Uint8Array(W * H), raw = [0, 1, 2].map(() => new Float32Array(W * H)), todo = [];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    if (inside[i]) { todo.push(i); known[i] = 1; continue; }
    const X = x + best.q.x, Y = y + best.q.y, j = (Y * A.w + X) * 4;
    if (X < 0 || Y < 0 || X >= A.w || Y >= A.h || A.d[j + 3] <= 250 || dst.d[i * 4 + 3] <= 250) continue;
    known[i] = 2; for (let k = 0; k < 3; k++) raw[k][i] = dst.d[i * 4 + k] - A.d[j + k];
  }
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (known[i] === 2) for (let k = 0; k < 3; k++) {
    let t = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b, j = Y * W + X; if (X >= 0 && Y >= 0 && X < W && Y < H && known[j] === 2) { t += raw[k][j]; n++; } } u[k][i] = t / n;
  }
  for (let it = 0; it < 220; it++) for (const i of todo) {
    const x = i % W, L = x > 0 && known[i - 1], Q = x < W - 1 && known[i + 1], T = i >= W && known[i - W], B = i < W * (H - 1) && known[i + W], n = !!L + !!Q + !!T + !!B; if (!n) continue;
    for (const c of u) c[i] += 1.85 * (((L ? c[i - 1] : 0) + (Q ? c[i + 1] : 0) + (T ? c[i - W] : 0) + (B ? c[i + W] : 0)) / n - c[i]);
  }
  const out = redrawn(l.canvas, r.w, r.h, g => g.drawImage(l.canvas, l.x - r.x - best.o.x, l.y - r.y - best.o.y)), g = cx(out), img = g.getImageData(0, 0, r.w, r.h), d = img.data;
  for (let y = 0, i = 0; y < r.h; y++) {
    const fy = Math.max(0, Math.min(H - 1.001, (y + pad + .5) * s - .5)), y0 = fy | 0, ty = fy - y0, y1 = Math.min(H - 1, y0 + 1);
    for (let x = 0; x < r.w; x++, i += 4) {
      const fx = Math.max(0, Math.min(W - 1.001, (x + pad + .5) * s - .5)), x0 = fx | 0, tx = fx - x0, x1 = Math.min(W - 1, x0 + 1);
      for (let k = 0; k < 3; k++) { const c = u[k]; d[i + k] += (c[y0 * W + x0] * (1 - tx) + c[y0 * W + x1] * tx) * (1 - ty) + (c[y1 * W + x0] * (1 - tx) + c[y1 * W + x1] * tx) * ty; }
    }
  }
  g.putImageData(img, 0, 0); return out;
}

/** Turn a red pupil dark gray inside the brush circle, leaving skin alone. */
function fixRedEye(p) {
  const l = needPixels(); if (!l) return; if (l.text) return toast('Choose the photo layer first');
  const rad = brush.redeye.size / 2, r = clipRect({ x: p.x - rad, y: p.y - rad, w: rad * 2, h: rad * 2 }); if (r.w < 1 || r.h < 1) return;
  const c = redrawn(l.canvas, r.w, r.h, g => g.drawImage(l.canvas, l.x - r.x, l.y - r.y)), img = cx(c).getImageData(0, 0, r.w, r.h), d = img.data; let hits = 0;
  const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0, i = 0; y < r.h; y++) for (let x = 0; x < r.w; x++, i += 4) {
    const base = (d[i + 1] + d[i + 2]) / 2, dist = Math.hypot(r.x + x + .5 - p.x, r.y + y + .5 - p.y) / rad;
    const w = smooth(1.6, 2.2, d[i] / Math.max(base, 12)) * smooth(35, 70, d[i]) * (1 - smooth(.85, 1, dist)); if (w <= 0) continue; if (w > .4) hits++;
    for (let k = 0; k < 3; k++) d[i + k] += (base * .85 - d[i + k]) * w;
  }
  if (hits < 2) return toast('No red found there. Center the circle on the pupil, or make it a bit larger.');
  cx(c).putImageData(img, 0, 0);
  patchLayer('Red-eye', l, r, (g, x, y) => { g.clearRect(x, y, r.w, r.h); g.drawImage(c, x, y); });
}
