// Curves: bend a line to lighten or darken chosen tones, for all colors at once or for red, green or blue alone.
// Left to right is how bright a tone was; up is how bright it becomes.

let curveMode = false, curveKey = 'curve', curvePoint = -1; // Curves shown instead of Levels; which channel; which point is picked
const CURVE_CHANNELS = [['curve', 'RGB', '#eee'], ['curveR', 'Red', '#ff6b60'], ['curveG', 'Green', '#5fd068'], ['curveB', 'Blue', '#6c8cff']];
const curveC = $('#curve'), CW = curveC.width, CH = curveC.height;

let toneShown = ''; // what the Levels/Curves buttons last showed
function syncCurve() {
  $('#adjust').classList.toggle('curves', curveMode); const a = shownAdj(active()), now = [curveMode, curveKey, ...CURVE_CHANNELS.map(([k]) => !!a[k])].join(); if (now !== toneShown) { toneShown = now; showToneMode(a); }
  $('[data-do=resetcurve]').disabled = CURVE_CHANNELS.every(([k]) => !a[k]); if (curveMode) drawCurve();
}
function showToneMode(a) {
  const list = CURVE_CHANNELS.map(([k, name]) => [k, name.slice(0, k === 'curve' ? 3 : 1), name]);
  $('#tonemode').replaceChildren(segment([[false, 'Levels'], [true, 'Curves']], curveMode, v => { curveMode = v; curvePoint = -1; syncAdjust(); }), ...(curveMode ? [segment(list, curveKey, v => { curveKey = v; curvePoint = -1; syncAdjust(); })] : []));
  $('#tonemode').querySelectorAll('.seg + .seg button').forEach((b, i) => { b.classList.toggle('used', !!a[CURVE_CHANNELS[i][0]]); b.setAttribute('aria-label', CURVE_CHANNELS[i][1]); });
}
function drawCurve() {
  const g = cx(curveC), a = shownAdj(active()), at = ([x, y]) => [x * CW, (1 - y) * CH]; g.clearRect(0, 0, CW, CH); g.globalAlpha = .45; g.drawImage($('#hist'), 0, 0, CW, CH); g.globalAlpha = 1;
  g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2; g.beginPath(); for (const t of [.25, .5, .75]) { g.moveTo(t * CW, 0); g.lineTo(t * CW, CH); g.moveTo(0, t * CH); g.lineTo(CW, t * CH); } g.moveTo(0, CH); g.lineTo(CW, 0); g.stroke();
  const line = (k, color, width) => { const f = curveFn(a[k]); g.strokeStyle = color; g.lineWidth = width; g.beginPath(); for (let i = 0; i <= 256; i++) g.lineTo(...at([i / 256, f(i / 256)])); g.stroke(); };
  for (const [k, , color] of CURVE_CHANNELS) if (k !== curveKey && a[k]) { g.globalAlpha = .55; line(k, color, 2); g.globalAlpha = 1; } line(curveKey, CURVE_CHANNELS.find(c => c[0] === curveKey)[2], 4);
  curvePoints(a[curveKey]).forEach((p, i) => { g.beginPath(); g.arc(...at(p), 9, 0, 7); g.fillStyle = i === curvePoint ? '#f2b84b' : '#fff'; g.strokeStyle = '#111'; g.lineWidth = 3; g.fill(); g.stroke(); });
}
const setCurve = pts => editAdj({ [curveKey]: curveText(pts) });
/** Move the picked point, keeping points in order. */
function moveCurvePoint(x, y) {
  const pts = curvePoints(shownAdj(active())[curveKey]), i = curvePoint; if (!pts[i]) return; const lo = i ? pts[i - 1][0] + .01 : 0, hi = i < pts.length - 1 ? pts[i + 1][0] - .01 : 1;
  pts[i] = [Math.max(lo, Math.min(hi, x)), Math.max(0, Math.min(1, y))]; setCurve(pts);
}
function removeCurvePoint() { const pts = curvePoints(shownAdj(active())[curveKey]); if (curvePoint < 1 || curvePoint >= pts.length - 1) return false; pts.splice(curvePoint, 1); curvePoint = -1; setCurve(pts); return true; }
{
  const spot = e => { const r = curveC.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height, out: e.clientX < r.left - 24 || e.clientX > r.right + 24 || e.clientY < r.top - 24 || e.clientY > r.bottom + 24, w: r.width, h: r.height }; };
  let gone = null; // a point dragged off the graph, in case it comes back before letting go
  curveC.onpointerdown = e => {
    if (!active() || e.button) return; const p = spot(e), pts = curvePoints(shownAdj(active())[curveKey]); curveC.setPointerCapture(e.pointerId); gone = null;
    const near = pts.map((q, i) => [Math.hypot((q[0] - p.x) * p.w, (q[1] - p.y) * p.h), i]).sort((a, b) => a[0] - b[0])[0]; curvePoint = near[0] < 12 ? near[1] : -1;
    if (curvePoint < 0) { if (pts.length >= CURVE_MAX) return toast('That\'s as many points as one curve can hold'); const x = Math.max(0, Math.min(1, p.x)), i = pts.findIndex(q => q[0] > x), at = i < 0 ? pts.length : i; if (pts.some(q => Math.abs(q[0] - x) < .01)) return; pts.splice(at, 0, [x, Math.max(0, Math.min(1, p.y))]); curvePoint = at; setCurve(pts); } else drawCurve();
  };
  curveC.onpointermove = e => {
    if (!curveC.hasPointerCapture(e.pointerId) || (curvePoint < 0 && !gone)) return; const p = spot(e);
    if (p.out) { if (gone) return; const i = curvePoint; if (removeCurvePoint()) gone = i; return; }
    if (gone) { const pts = curvePoints(shownAdj(active())[curveKey]); pts.splice(gone, 0, [Math.max(pts[gone - 1][0] + .01, Math.min(pts[gone][0] - .01, p.x)), p.y]); curvePoint = gone; gone = null; }
    moveCurvePoint(p.x, p.y);
  };
  curveC.onpointerup = curveC.onpointercancel = () => { gone = null; commitAdj('Curves'); };
  curveC.ondblclick = () => { if (removeCurvePoint()) commitAdj('Curves'); };
  curveC.onkeydown = e => {
    const step = (e.shiftKey ? 10 : 1) / 255, by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key], pts = curvePoints(shownAdj(active())[curveKey]);
    if (by && pts[curvePoint]) moveCurvePoint(pts[curvePoint][0] + by[0], pts[curvePoint][1] + by[1]); else if (!/^(Delete|Backspace)$/.test(e.key) || !removeCurvePoint()) return;
    e.preventDefault(); e.stopPropagation(); commitAdj('Curves');
  };
}
