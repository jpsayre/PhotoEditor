// Panels, menus, dialogs and keyboard shortcuts.

const el = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) k in n && k !== 'list' ? (n[k] = v) : n.setAttribute(k, v); n.append(...kids); return n; };
const ICON = {
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  rotl: 'M4 4v6h6M4.5 10a8 8 0 11-.4 4', rotr: 'M20 4v6h-6M19.5 10a8 8 0 10.4 4', fliph: 'M12 3v18M9 7l-6 10h6zM15 7l6 10h-6z', flipv: 'M3 12h18M7 9l10-6v6zM7 15l10 6v-6z',
  plus: 'M12 5v14M5 12h14', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', mask: 'M4 5h16v14H4zM12 8a4 4 0 100 8 4 4 0 000-8z', merge: 'M12 3v11M7 10l5 5 5-5M4 20h16', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z', eyeoff: 'M4 4l16 16M9 5.5A10 10 0 0112 5c6 0 10 7 10 7a18 18 0 01-3 3.700M6 7.500A17 17 0 002 12s4 7 10 7a10 10 0 004-.800',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', hand: 'M8 12V6a1.500 1.500 0 013 0v5-7a1.500 1.500 0 013 0v7-5a1.500 1.500 0 013 0v8c0 4-2 7-6 7-3 0-4-1-6-4l-2-4a1.500 1.500 0 012.500-1.500z',
  fill: 'M11 3l9 9-8 8-8-8 7-7M4.500 12h15M21 15c1.500 2 1.500 4 0 4s-1.500-2 0-4z',
  radial: 'M12 8.500a3.500 3.500 0 100 7 3.500 3.500 0 000-7zM7.500 4.200A9 9 0 0116.500 4.200M19.800 7.500A9 9 0 0119.800 16.500M16.500 19.800A9 9 0 017.500 19.800M4.200 16.500A9 9 0 014.200 7.500',
  text: 'M5 7V4h14v3M12 4v16M9 20h6', clone: 'M9 4h6l-1 7h-4zM6 11h12v5H6zM5 20h14', heal: 'M4.500 14.500l10-10a3.500 3.500 0 015 5l-10 10a3.500 3.500 0 01-5-5zM9 10l5 5M12 10.500h.01M13.500 12h.01M10.500 12h.01M12 13.500h.01', dodge: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500L19 19M19 5l-1.500 1.500M6.500 17.500L5 19', redeye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6zM4 20L20 4',
  marker: 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4', eraser: 'M8 20l-5-5L14 4l7 7-9 9zM9 9l7 7M8 20h13', eyedropper: 'M4 20l1-4 8-8 3 3-8 8zM12 7l5 5M15 8l3-4 2 2-4 3',
  shape: 'M4 5h3M10 5h4M17 5h3v3M20 11v3M20 17v2h-3M14 19h-4M7 19H4v-2M4 14v-3M4 8V5', lasso: 'M7 16C1 13 3 5 12 5s11 7 5 10-9 0-9 2 3 2 2 4', wand: 'M4 20L15 9M17 3v4M15 5h4M20 11v3M18.500 12.500h3M9 4v2M8 5h2', selbrush: 'M5 19c0-4 2-5 5-5l9-10 1 1-9 10c0 3-2 4-6 4zM4 9V5h4', crop: 'M7 2v15h15M2 7h15v15',
};
const icon = n => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`; return t.content.firstChild; };
document.querySelectorAll('[data-icon]').forEach(b => b.append(icon(b.dataset.icon)));

let toastTimer;
function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms); }

/* ---------- tools ---------- */
const TOOLS = [['move', 'Move and scale layer', 'v'], ['hand', 'Pan (or hold Space)', 'h'], null, ['marker', 'Marker', 'b'], ['eraser', 'Eraser', 'e'], ['fill', 'Fill an area with color (paint bucket)', 'g'], ['eyedropper', 'Pick a color', 'i'], ['text', 'Text', 't'], null, ['heal', 'Healing brush: paint over blemishes', 'j'], ['clone', 'Clone stamp: copy from another spot', 'k'], ['dodge', 'Lighten or darken by painting (dodge and burn)', 'd'], ['radial', 'Gradient: pick out an area with a soft fade, radial or linear', 'o'], ['redeye', 'Remove red-eye', 'r'], null, ['shape', 'Select a shape: rectangle, square, ellipse or circle', 'm'], ['lasso', 'Lasso: select freehand', 'l'], ['selbrush', 'Paint a selection', 's'], ['wand', 'Magic wand: select similar colors', 'w'], null, ['crop', 'Crop and straighten', 'c']];
for (const t of TOOLS) $('#tools').append(t ? el('button', { className: 'icon', title: `${t[1]} (${t[2].toUpperCase()})`, 'aria-label': t[1], onclick: () => setTool(t[0]), 'data-tool': t[0] }, icon(t[0])) : el('hr'));
function syncTools() { document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool)); }

const paintRange = r => { const span = r.max - r.min, z = Math.max(0, -r.min) / span * 100, v = (r.value - r.min) / span * 100; r.style.setProperty('--a', Math.min(z, v) + '%'); r.style.setProperty('--b', Math.max(z, v) + '%'); };
function rangeOpt(label, min, max, value, unit, set, curve = 1) {
  const pos = v => ((v - min) / (max - min)) ** (1 / curve) * 1000, out = el('output', { textContent: value + unit });
  const r = el('input', { type: 'range', min: 0, max: 1000, value: pos(value), oninput() { const v = Math.round(min + (max - min) * (r.value / 1000) ** curve); out.textContent = v + unit; paintRange(r); set(v); refreshOver(); }, onchange: () => r.blur() });
  r.value = pos(value); paintRange(r); return el('label', {}, label, r, out);
}
const segment = (items, value, set) => el('span', { className: 'seg' }, ...items.map(([v, t, title = '']) => el('button', { textContent: t, title, 'aria-pressed': v === value, onclick: () => { set(v); syncOptions(); } })));
const check = (label, key) => el('label', {}, el('input', { type: 'checkbox', checked: opts[key], onchange: e => { opts[key] = e.target.checked; } }), label);
const hint = t => el('span', { className: 'hint', textContent: t });
function cropInfo() { const r = cropPixels(), dpi = crop.inches && Math.round(r.w / crop.inches); return `${r.w} × ${r.h} px` + (dpi ? ` · prints at ${dpi} DPI${dpi < 150 ? ' (will look soft)' : ''}` : ''); }
function shapeInfo() { const b = drag?.type ? dragBox() : liveShape()?.box; return b ? `${Math.round(b.w)} × ${Math.round(b.h)} px` : ''; }
function syncOptions(light) {
  const o = $('#options');
  if (light && tool === 'shape') { const i = $('#shapeinfo'); if (i) i.textContent = shapeInfo(); return; }
  if (light) { const i = $('#cropinfo'); if (i && crop) { i.textContent = cropInfo(); const [r, n] = $('#angle').children; r.value = crop.angle; paintRange(r); if (document.activeElement !== n) n.value = +crop.angle.toFixed(1); } return; }
  o.replaceChildren(); const add = (...n) => o.append(...n);
  const modes = () => segment([['new', 'New'], ['add', 'Add', 'or hold Shift'], ['subtract', 'Subtract', 'or hold Option']], opts.mode, v => { opts.mode = v; });
  if (isBrush(tool)) {
    const b = brush[tool]; add(rangeOpt('Size', 1, 1000, b.size, ' px', v => { b.size = v; }, 2.5));
    if (tool === 'selbrush') add(modes(), savedButton());
    else if (tool === 'redeye') add(hint('Make the circle a little bigger than the pupil, then click it'));
    else if (RETOUCH.includes(tool)) {
      if (tool === 'dodge') add(segment([[false, 'Lighten'], [true, 'Darken']], opts.burn, v => { opts.burn = v; }));
      add(rangeOpt('Hardness', 0, 100, b.hard, '%', v => { b.hard = v; })); if (tool !== 'heal') add(rangeOpt(tool === 'dodge' ? 'Strength' : 'Opacity', 1, 100, b.opacity, '%', v => { b.opacity = v; }));
      if (tool === 'heal' && cloneFrom.heal) add(el('button', { textContent: 'Choose source automatically', onclick: () => { cloneFrom.heal = null; syncOptions(); refreshOver(); } }));
      if (tool === 'clone') add(check('Preview', 'preview'));
      add(hint({ clone: 'Hold Option and click where to copy from, then let go and paint', heal: 'Paint over a blemish. Hold Option and click to choose the source yourself.', dodge: 'Hold Option to do the opposite' }[tool]));
    }
    else {
      add(rangeOpt('Hardness', 0, 100, b.hard, '%', v => { b.hard = v; }), rangeOpt('Opacity', 1, 100, b.opacity, '%', v => { b.opacity = v; }));
      if (editMask) add(hint('Painting on the mask: marker shows, eraser hides'));
      else if (tool === 'eraser') add(hint('Hold Shift to erase straight across or down'));
      else if (tool === 'marker') add(...colorOpts(), hint('Shift: straight lines. Option-click: pick a color.'));
    }
  } else if (['shape', 'lasso', 'wand'].includes(tool)) {
    if (tool === 'shape') { const s = el('select', { 'aria-label': 'Shape', onchange: () => { const v = s.value; s.blur(); chooseShape(v); } }, ...SHAPES.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = opts.shape; add(s); }
    add(modes()); if (tool === 'wand') add(rangeOpt('Tolerance', 0, 100, opts.tolerance, '', v => { opts.tolerance = v; }, 1.5), check('Connected areas only', 'contiguous'), check('Look at all layers', 'allLayers'));
    add(el('button', { textContent: 'Select all', onclick: () => DO.selectall() }), savedButton());
    if (tool === 'shape') add(el('span', { id: 'shapeinfo', textContent: shapeInfo() }), hint('Drag to select, then use the handles to resize or drag inside to move'));
  } else if (tool === 'fill') {
    add(...colorOpts(), rangeOpt('Tolerance', 0, 100, opts.tolerance, '', v => { opts.tolerance = v; }, 1.5), check('Connected areas only', 'contiguous'), el('button', { textContent: 'Add as background', title: 'Put this color behind the whole picture', onclick: () => addBackground(brush.color) }), hint('Click an area to fill it'));
  } else if (tool === 'eyedropper') add(...colorOpts(), hint('Click the photo to pick the marker color'));
  else if (tool === 'text') {
    const t = active()?.text || textStyle, size = t.size || Math.max(12, Math.round(Math.min(doc?.w || 600, doc?.h || 600) / 12));
    const f = el('select', { 'aria-label': 'Font', onchange: () => { setText({ font: f.value }); if (!textBox.hidden) textBox.focus(); else f.blur(); } }, ...FONTS.map(n => el('option', { value: n, textContent: n, style: `font-family:"${n}"` }))); f.value = t.font;
    const flag = (k, label, css) => el('button', { textContent: label[0], title: label, 'aria-label': label, 'aria-pressed': t[k], style: css, onclick: () => { setText({ [k]: !(active()?.text || textStyle)[k] }); syncOptions(); } });
    add(f, rangeOpt('Size', 6, 1000, Math.round(size), ' px', v => setText({ size: v }), 2.5), el('label', {}, 'Color', colorButton(t.color, 'Text color', (v, done) => { setText({ color: v }); if (done && textEdit && textBox.hidden) commitText(); })), el('span', { className: 'seg' }, flag('bold', 'Bold', 'font-weight:700'), flag('italic', 'Italic', 'font-style:italic')),
      segment([['left', 'Left'], ['center', 'Center'], ['right', 'Right']], t.align, v => setText({ align: v })), hint('Click the photo to type, or click text to edit it. Esc when done.'));
  }
  else if (tool === 'radial') {
    const r = curRadial(), done = (n, name) => { n.addEventListener('change', () => commitAdj(name)); return n; }, linear = r ? !!r.linear : opts.radLinear;
    add(segment([[false, 'Radial'], [true, 'Linear']], linear, v => { opts.radLinear = v; if (r && v !== linear) pickRadial(null); }));
    if (!linear) {
      add(segment([[true, 'Circle'], [false, 'Ellipse']], r ? r.round : opts.radRound, v => { opts.radRound = v; if (r) { const m = Math.sqrt(r.rx * r.ry); editRadial(v ? { round: true, rx: m, ry: m } : { round: false }); commitAdj('Gradient shape'); } }),
        segment([[true, 'Outside'], [false, 'Inside']], r ? r.out : opts.radOut, v => { opts.radOut = v; if (r) { editRadial({ out: v }); commitAdj(v ? 'Affect outside' : 'Affect inside'); } }),
        done(rangeOpt('Fade', 0, 300, Math.round((r ? r.fade * 100 : opts.radFade)), '%', v => { opts.radFade = v; if (r) editRadial({ fade: v / 100 }); }, 1.5), 'Gradient fade'));
    } else if (r) add(el('button', { textContent: 'Reverse', title: 'Affect the other end instead', onclick: () => { editRadial({ out: !r.out }); commitAdj('Reverse gradient'); } }));
    if (!r) return add(hint(linear ? 'Drag across the photo: full effect where you start, none where you let go' : 'Drag out from the middle of a subject'));
    const show = check('Show area', 'radShow'); show.addEventListener('change', refreshOver);
    add(el('button', { textContent: 'Turn into selection', title: 'For fill, erase, masks and copying', onclick: gradientToSelection }), el('button', { textContent: 'Remove', title: 'Delete', onclick: removeRadial }), isNeutral(r.adj) ? hint('Red shows the area. Now move any slider.') : show);
  }
  else if (tool === 'neutral') add(hint('Click something that should be white or gray'));
  else if (tool === 'move') add(hint('Drag to move the layer. Drag a corner to scale it; hold Shift to stretch.'));
  else if (tool === 'hand') add(hint('Drag to pan. Pinch or ⌘-scroll to zoom.'));
  else if (tool === 'crop' && crop) {
    const s = el('select', { 'aria-label': 'Crop size', onchange: () => { cropSet.preset = +s.value; if (CROPS[s.value][4]) cropSet.portrait = false; else if (/Story|portrait/.test(CROPS[s.value][0])) cropSet.portrait = true; resetCrop(); syncOptions(); s.blur(); } }, ...CROPS.map((c, i) => el('option', { value: i, textContent: c[0] }))); s.value = cropSet.preset;
    const [, a, b] = CROPS[cropSet.preset]; add(s);
    if (a === 'custom') { const c = cropSet.custom, box = (k, label) => el('input', { type: 'number', min: .1, max: 200, step: 'any', value: c[k], 'aria-label': label, onchange: e => { const v = +e.target.value; if (v > 0) c[k] = v; e.target.value = c[k]; resetCrop(); syncOptions(true); } }); add(el('label', {}, box('w', 'Crop width in inches'), '×', box('h', 'Crop height in inches'), 'in')); }
    if (b && a !== b) add(segment([[false, 'Landscape'], [true, 'Portrait']], cropSet.portrait, v => { cropSet.portrait = v; resetCrop(); }));
    const ar = el('input', { type: 'range', min: -15, max: 15, step: .1, value: crop.angle, 'aria-label': 'Straighten', title: 'Double-click to reset', oninput: () => setAngle(+ar.value), onchange: () => ar.blur(), ondblclick: () => setAngle(0) }), an = el('input', { type: 'number', min: -45, max: 45, step: .1, value: +crop.angle.toFixed(1), 'aria-label': 'Straighten degrees', onchange: () => setAngle(+an.value) });
    ar.min = -15; ar.max = 15; ar.step = .1; ar.value = crop.angle; paintRange(ar); add(el('label', {}, 'Straighten', el('span', { id: 'angle' }, ar, an), '°'));
    add(el('span', { id: 'cropinfo', textContent: cropInfo() }), el('button', { className: 'primary', textContent: 'Apply crop', onclick: applyCrop }), el('button', { textContent: 'Cancel', onclick: () => setTool('move') }));
  }
}
function colorOpts() {
  const set = v => { brush.color = v; rememberColor(v); syncOptions(); };
  return [el('label', {}, 'Color', colorButton(brush.color, 'Choose a color', v => { brush.color = v; })),
    ...[['#ffffff', 'White'], ['#000000', 'Black']].map(([v, n]) => el('button', { className: 'swatch', title: n, 'aria-label': n, style: `background:${v}`, onclick: () => set(v) }))];
}

/* ---------- adjustments ---------- */
const SLIDERS = [['brightness', 'Brightness'], ['exposure', 'Exposure'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], null, ['saturation', 'Saturation'], ['vibrance', 'Vibrance'], ['hue', 'Hue', -180, 180], ['temperature', 'Temperature'], ['tint', 'Tint'], 'neutral', null, 'ranges', ['mixH', 'Hue'], ['mixS', 'Saturation'], ['mixL', 'Brightness'], null, ['sharpness', 'Sharpness'], ['blur', 'Blur', 0], null, 'filters', ['sepia', 'Sepia', 0], ['grain', 'Grain', 0], ['vignette', 'Vignette'], ['fade', 'Fade', 0]];
const FILTERS = { 'B&W': { saturation: -1, contrast: .12 }, Sepia: { sepia: .85 }, Vintage: { sepia: .3, fade: .45, grain: .3, vignette: .35, temperature: .12 }, Film: { contrast: .12, grain: .35, fade: .18, saturation: -.12 }, Warm: { temperature: .25, saturation: .08 }, Cool: { temperature: -.25 }, Punchy: { contrast: .22, saturation: .28, sharpness: .2 } };
const sliderUI = {}; let adjBefore = null, range = 0;
const adjKey = k => (/^mix[HSL]$/.test(k) ? k + range : k); // the per-color sliders act on the chosen swatch
const sliderName = (k, label) => (adjKey(k) === k ? label : `${COLOR_RANGES[range][0]} ${label.toLowerCase()}`);
// Which part of the layer the sliders act on: the selection if there is one, otherwise the whole layer. The person can
// switch, including back to the last area after deselecting. A layer holds one live set of slider changes; moving on to a different area makes the earlier ones
// permanent and starts from zero, so they stay as they were.
const scopeOn = { sel: null, id: null, area: false };
const selId = () => (doc.sel ? doc.sel._id ??= nextId++ : null);
function wantsArea(l) {
  if (scopeOn.sel !== doc.sel || scopeOn.id !== l.id) Object.assign(scopeOn, { sel: doc.sel, id: l.id, area: !!doc.sel });
  return scopeOn.area && !!(doc.sel || l.adjMask);
}
const inScope = l => isNeutral(l.adj) || (wantsArea(l) ? !!l.adjMask && (!doc.sel || l.adjSel === selId()) : !l.adjMask);
/** The slider values that apply to the current area (zero if it hasn't been adjusted yet). */
const shownAdj = l => curRadial()?.adj || (l && inScope(l) ? l.adj : ADJ_DEFAULT);
function enterScope(l) {
  const area = wantsArea(l);
  if (!inScope(l)) { if (l.text) toast('This text is now part of the picture, so its wording can\'t be edited (undo to go back)'); bake(l, true); }
  if (!isNeutral(l.adj)) return;
  if (!area) l.adjMask = l.adjSel = null; else if (doc.sel && !(l.adjMask && l.adjSel === selId())) { l.adjMask = selForLayer(l); l.adjSel = selId(); }
}
function editAdj(patch) {
  const l = active(); if (!l) return;
  commitText(); const r = curRadial(); if (r) { radialTuning = true; editRadial({ adj: { ...r.adj, ...patch } }); return syncAdjust(); }
  if (!inScope(l) && isNeutral({ ...ADJ_DEFAULT, ...patch })) return syncAdjust(); // already zero here
  if (!adjBefore) adjBefore = snapshot();
  enterScope(l);
  Object.assign(l.adj, patch); invalidate(); syncAdjust();
}
function commitAdj(label) {
  radialTuning = false; if (!adjBefore) return; const b = adjBefore, l = active(); adjBefore = null;
  if (l && isNeutral(l.adj)) l.adjMask = null;
  pushState(label, b);
}
{
  let g = el('div'); $('#sliders').append(g);
  for (const s of SLIDERS) {
    if (!s) { g = el('div', { className: 'grp' }); $('#sliders').append(g); continue; }
    if (s === 'neutral') { g.append(el('button', { textContent: 'Pick a neutral spot', title: 'Fixes a color cast: click something that should be white or gray', onclick: () => setTool('neutral') })); continue; }
    if (s === 'filters') { for (const [n, f] of Object.entries(FILTERS)) g.append(el('button', { textContent: n, onclick: () => { const l = active(); if (!l) return; const { black, mid, white } = shownAdj(l); editAdj({ ...ADJ_DEFAULT, black, mid, white, ...f }); commitAdj(`${n} filter`); } })); g.append(el('div', { id: 'presets' })); continue; }
    if (s === 'ranges') {
      g.append(el('div', { className: 'ranges' }, el('span', { id: 'rangename' }), ...COLOR_RANGES.map(([n, , c], i) => el('button', { title: n, 'aria-label': n, 'data-range': i, style: `background:${c}`, onclick: () => { range = i; syncAdjust(); } })))); continue;
    }
    const [k, label, min = -100, max = 100] = s;
    const r = el('input', { type: 'range', min, max, 'aria-label': label, title: 'Double-click to reset', oninput: () => editAdj({ [adjKey(k)]: r.value / max }), onchange: () => { commitAdj(sliderName(k, label)); r.blur(); }, ondblclick: () => { editAdj({ [adjKey(k)]: 0 }); commitAdj(sliderName(k, label)); } });
    const n = el('input', { type: 'number', min, max, 'aria-label': `${label} value`, onchange: () => { editAdj({ [adjKey(k)]: Math.max(min, Math.min(max, +n.value || 0)) / max }); commitAdj(sliderName(k, label)); } });
    const b = el('button', { className: 'icon reset', title: 'Reset', onclick: () => { editAdj({ [adjKey(k)]: 0 }); commitAdj(`Reset ${sliderName(k, label).toLowerCase()}`); } }, icon('rotl'));
    sliderUI[k] = [r, n, b]; g.append(el('div', { className: 'sl' }, el('span', { textContent: label }), r, n, b));
  }
}
// Presets live in this browser's storage for this page.
const PRESET_KEY = 'photo-editor-presets';
function readPresets() {
  try { const all = JSON.parse(localStorage.getItem(PRESET_KEY)) || []; return all.filter(p => p && typeof p.name === 'string' && p.adj).map(p => ({ name: p.name, adj: Object.fromEntries(Object.keys(ADJ_DEFAULT).filter(k => Number.isFinite(p.adj[k])).map(k => [k, Math.max(-1, Math.min(1, p.adj[k]))])) })); } catch { return []; }
}
function writePresets(list) { try { localStorage.setItem(PRESET_KEY, JSON.stringify(list)); showPresets(); return true; } catch { toast('Brave wouldn\'t let the editor save that preset. Check that site data isn\'t blocked.'); return false; } }
async function savePreset() {
  const l = active(); if (!l || isNeutral(shownAdj(l))) return toast('Move some sliders first, then save them as a preset');
  const adj = Object.fromEntries(Object.entries(shownAdj(l)).filter(([k, v]) => v !== ADJ_DEFAULT[k])), name = el('input', { type: 'text', maxLength: 30, placeholder: 'My look' });
  await dialog('Save preset', [field('Name', name), el('p', { textContent: 'Saves every slider on this layer. Using a name you already have replaces that preset.' })], 'Save', () => { const n = name.value.trim(); if (!n) { toast('Give the preset a name'); return false; } const list = readPresets(), i = list.findIndex(p => p.name === n); if (i < 0) list.push({ name: n, adj }); else list[i] = { name: n, adj }; return writePresets(list); });
}
function showPresets() {
  $('#presets').replaceChildren(...readPresets().map(p => el('span', { className: 'preset' },
    el('button', { textContent: p.name, title: `Apply ${p.name}`, onclick: () => { if (!active()) return; editAdj({ ...ADJ_DEFAULT, ...p.adj }); commitAdj(`${p.name} preset`); } }),
    el('button', { textContent: '×', title: `Delete ${p.name}`, 'aria-label': `Delete preset ${p.name}`, onclick: async () => { if (await ask('Delete this preset?', `"${p.name}" will be removed. Photos you've used it on won't change.`, 'Delete')) writePresets(readPresets().filter(q => q.name !== p.name)); } }))),
    el('button', { textContent: 'Save as preset…', onclick: savePreset }));
}
const levelBtns = [['black', 'Black point'], ['mid', 'Midtones'], ['white', 'White point']].map(([k, label]) => {
  const b = el('button', { title: `${label}. Double-click to reset.`, 'aria-label': label }), a = () => shownAdj(active());
  const set = x => { const { black, white } = a(); editAdj({ [k]: k === 'black' ? Math.max(0, Math.min(white - .02, x)) : k === 'white' ? Math.min(1, Math.max(black + .02, x)) : Math.max(.05, Math.min(.95, (x - black) / (white - black))) }); };
  b.onpointerdown = e => { if (active()) b.setPointerCapture(e.pointerId); };
  b.onpointermove = e => { if (b.hasPointerCapture(e.pointerId)) { const r = $('#levels').getBoundingClientRect(); set((e.clientX - r.left) / r.width); } };
  b.onpointerup = () => commitAdj('Levels');
  b.ondblclick = () => { editAdj({ [k]: ADJ_DEFAULT[k] }); commitAdj('Levels'); };
  b.onkeydown = e => { const d = { ArrowLeft: -.01, ArrowRight: .01 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const { black, mid, white } = a(); set((k === 'mid' ? black + mid * (white - black) : a()[k]) + d); commitAdj('Levels'); };
  $('#levels').append(b); return [k, b];
});
function syncAdjust() {
  const l = active(), a = shownAdj(l); $('#adjname').textContent = l?.name || ''; $('#adjust').inert = !l;
  for (const [k, [r, n, b]] of Object.entries(sliderUI)) { b.disabled = !a[adjKey(k)]; b.setAttribute('aria-label', `Reset ${sliderName(k, r.parentNode.firstChild.textContent).toLowerCase()}`); r.value = Math.round(a[adjKey(k)] * r.max); paintRange(r); r.setAttribute('aria-label', sliderName(k, r.parentNode.firstChild.textContent)); if (document.activeElement !== n || !n.matches(':focus')) n.value = r.value; else if (!adjBefore) n.value = r.value; }
  for (const [k, b] of levelBtns) b.style.left = (k === 'mid' ? a.black + a.mid * (a.white - a.black) : a[k]) * 100 + '%';
  $('#rangename').textContent = COLOR_RANGES[range][0];
  document.querySelectorAll('[data-range]').forEach((b, i) => { b.setAttribute('aria-pressed', i === range); b.classList.toggle('used', !!(a[`mixH${i}`] || a[`mixS${i}`] || a[`mixL${i}`])); });
  $('[data-do=resetlevels]').disabled = a.black === 0 && a.mid === .5 && a.white === 1;
  const sc = $('#scope'); sc.replaceChildren();
  const r = curRadial(); if (r) sc.append(segment([[true, 'Gradient'], [false, 'Whole layer']], true, v => { if (!v) pickRadial(null); }));
  else if (l && (doc.sel || l.adjMask)) sc.append(segment([[true, doc.sel ? 'Selected area' : 'Last selected area'], [false, 'Whole layer']], wantsArea(l), v => { scopeOn.area = v; syncAdjust(); }));
  queueHist();
}
let histTimer, histData = null; const queueHist = () => { histTimer ??= setTimeout(() => { histTimer = null; if (doc) drawHist(); }, 40); };
let small = {};
function drawHist() {
  const c = $('#hist'), g = cx(c), l = active(); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, c.width, c.height); histData = null; if (!l) return;
  const adj = shownAdj(l), r = curRadial(), src = r ? adjusted(l, r.id) : inScope(l) ? l.canvas : adjusted(l);
  if (small.src !== src || small.ver !== src._v) { const k = Math.min(1, 512 / Math.max(src.width, src.height)); small = { src, ver: src._v, c: redrawn(src, src.width * k, src.height * k, (q, s) => q.drawImage(s, 0, 0, Math.max(1, Math.round(s.width * k)), Math.max(1, Math.round(s.height * k)))) }; }
  const a = { ...adj, black: 0, mid: .5, white: 1, sepia: 0, grain: 0, vignette: 0, fade: 0, blur: 0, sharpness: 0 };
  const s = isNeutral(a) ? small.c : Adjuster.get('hist').render(small.c, a), d = cx(s).getImageData(0, 0, s.width, s.height).data, h = [0, 1, 2].map(() => new Float64Array(256)); let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 127) { h[0][d[i]]++; h[1][d[i + 1]]++; h[2][d[i + 2]]++; n++; }
  histData = { h, n }; if (!n) return;
  const inner = h.flatMap(q => [...q.slice(1, 255)]).sort((x, y) => y - x), top = Math.max(inner[6], n / 400), W = c.width / 256;
  g.globalCompositeOperation = 'lighter';
  ['#d8443c', '#4fae45', '#4a62e0'].forEach((col, i) => { g.fillStyle = col; h[i].forEach((v, x) => { const y = Math.min(1, v / top) * (c.height - 6); if (v) g.fillRect(x * W, c.height - Math.max(1, y), W, c.height); }); });
  g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(0, 0, adj.black * c.width, c.height); g.fillRect(adj.white * c.width, 0, c.width, c.height);
}
function autoLevels() {
  if (!active()) return; drawHist(); if (!histData?.n) return; const { h, n } = histData, lim = n * .002; let lo = 0, hi = 255;
  const edge = (from, dir) => { const sum = [0, 0, 0]; for (let x = from; x >= 0 && x < 256; x += dir) for (let c = 0; c < 3; c++) if ((sum[c] += h[c][x]) > lim) return x; return from; };
  lo = edge(0, 1); hi = edge(255, -1); if (hi - lo < 12) return toast('Not enough tonal range to stretch');
  editAdj({ black: lo / 255, white: hi / 255, mid: .5 }); commitAdj('Auto levels');
}

/* ---------- layers ---------- */
const BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['color-dodge', 'Dodge'], ['color-burn', 'Burn'], ['difference', 'Difference'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']];
$('#blend').append(...BLENDS.map(([v, t]) => el('option', { value: v, textContent: t })));
$('#blend').onchange = e => { const v = e.target.value; e.target.blur(); act('Blend mode', () => { active().blend = v; }); };
let opBefore = null;
$('#opacity').oninput = e => { commitText(); opBefore ??= snapshot(); active().opacity = e.target.value / 100; $('#opval').textContent = e.target.value + '%'; paintRange(e.target); invalidate(); };
$('#opacity').onchange = e => { if (opBefore) { const b = opBefore; opBefore = null; pushState('Layer opacity', b); } e.target.blur(); };
function thumb(src, cls) { const c = mk(76, 64), k = Math.min(76 / src.width, 64 / src.height), w = Math.max(1, src.width * k), h = Math.max(1, src.height * k); const g = cx(c); g.imageSmoothingQuality = 'medium'; g.drawImage(src, (76 - w) / 2, (64 - h) / 2, w, h); c.className = 'thumb ' + cls; return c; }
let dragId = null;
function syncLayers() {
  const list = $('#list'), l = active(), top = list.scrollTop; list.replaceChildren();
  for (const q of [...doc.layers].reverse()) {
    const choose = m => { if (stroke || drag) return; commitText(); doc.activeId = q.id; editMask = m; changed(); };
    const t = thumb(q.canvas, q === l && q.mask && !editMask ? 'edit' : ''); t.title = 'Edit this layer'; t.onclick = e => { e.stopPropagation(); choose(false); };
    const name = el('span', { className: 'name', textContent: q.name, title: 'Double-click to rename' });
    const li = el('li', { className: (q === l ? 'on ' : '') + (q.visible ? '' : 'off'), draggable: true, onclick: () => { if (doc.activeId !== q.id) choose(false); } },
      el('button', { className: 'icon', 'aria-label': `${q.visible ? 'Hide' : 'Show'} ${q.name}`, title: q.visible ? 'Hide' : 'Show', onclick: e => { e.stopPropagation(); act(q.visible ? 'Hide layer' : 'Show layer', () => { const n = doc.layers.find(x => x.id === q.id); if (!n) return false; n.visible = !q.visible; }); } }, icon(q.visible ? 'eye' : 'eyeoff')), t);
    if (q.mask) { const m = thumb(q.mask, 'm' + (q === l && editMask ? ' edit' : '')); m.title = 'Edit the mask'; m.onclick = e => { e.stopPropagation(); choose(true); }; li.append(m); }
    li.append(name);
    name.ondblclick = () => { const i = el('input', { type: 'text', value: q.name }); li.draggable = false; name.replaceChildren(i); i.select(); let done = false; const end = ok => { if (done) return; done = true; const v = i.value.trim(); if (ok && v && v !== q.name) act('Rename layer', () => { const n = doc.layers.find(x => x.id === q.id); if (!n) return false; n.name = v; if (n.text) n.text = { ...n.text, auto: false }; }); else syncLayers(); }; i.onblur = () => end(true); i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }; };
    li.ondragstart = e => { dragId = q.id; e.dataTransfer.setData('text/plain', q.name); e.dataTransfer.effectAllowed = 'move'; };
    li.ondragover = e => { if (dragId) { e.preventDefault(); li.classList.add('over'); } }; li.ondragleave = () => li.classList.remove('over'); li.ondragend = () => { dragId = null; };
    li.ondrop = e => { if (!dragId) return; e.preventDefault(); e.stopPropagation(); const id = dragId; dragId = null; li.classList.remove('over'); if (id === q.id) return;
      act('Reorder layers', () => { const from = doc.layers.findIndex(x => x.id === id), to = doc.layers.findIndex(x => x.id === q.id), [m] = doc.layers.splice(from, 1); doc.layers.splice(to, 0, m); }); };
    list.append(li);
  }
  list.scrollTop = top;
  $('#blend').value = l?.blend || 'source-over'; $('#blend').disabled = $('#opacity').disabled = !l; const r = $('#opacity'); r.value = Math.round((l?.opacity ?? 1) * 100); paintRange(r); $('#opval').textContent = r.value + '%';
}
function changed() {
  if (!doc) return; const h = history;
  $('[data-do=undo]').disabled = !h.past.length; $('[data-do=redo]').disabled = !h.future.length;
  $('[data-do=undo]').title = h.past.length ? `Undo ${h.past.at(-1).label} (⌘Z)` : 'Undo'; $('[data-do=redo]').title = h.future.length ? `Redo ${h.future.at(-1).label} (⇧⌘Z)` : 'Redo';
  $('#info').textContent = `${fileName}   ${doc.w} × ${doc.h} px` + (doc.dpi ? `   ${+(doc.w / doc.dpi).toFixed(2)} × ${+(doc.h / doc.dpi).toFixed(2)} in` : '');
  $('#selbar').hidden = !doc.sel; syncLayers(); syncSaved(); syncAdjust(); syncOptions(); invalidate();
}

/* ---------- dialogs ---------- */
function dialog(title, body, okText, onOk, extra = []) {
  const d = $('#dlg'); return new Promise(res => {
    let result = false; const shut = () => { document.activeElement?.blur(); d.close(); }, ok = async () => { if ((await onOk?.()) === false) return; result = true; shut(); };
    d.replaceChildren(el('h2', { textContent: title }), ...body, el('div', { className: 'btns' }, ...extra, el('button', { textContent: 'Cancel', onclick: shut }), el('button', { className: 'primary', textContent: okText, onclick: ok })));
    d.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); e.target.blur(); ok(); } }; d.onclose = () => res(result); d.showModal();
  });
}
const ask = (t, msg, ok) => dialog(t, [el('p', { textContent: msg })], ok);
const field = (label, ...n) => el('div', { className: 'f' }, el('span', { textContent: label }), el('div', {}, ...n));
const num = (value, label, props = {}) => el('input', { type: 'number', min: 1, max: MAX_SIDE, value, 'aria-label': label, ...props });
const validSize = (w, h) => { if (w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_PIXELS) return true; toast(`Choose a size up to ${MAX_SIDE} px per side and 100 megapixels`); return false; };
const blankSet = { unit: 'px', w: 2000, h: 1500, dpi: 300, bg: 'white' }; // what was used last time
try { const b = JSON.parse(localStorage.getItem('blankCanvas')); if (b && ['px', 'in'].includes(b.unit) && [b.w, b.h, b.dpi].every(v => v > 0) && ['white', 'clear'].includes(b.bg)) Object.assign(blankSet, b); } catch { /* start with the defaults */ }
async function newDialog() {
  const w = num(blankSet.w, 'Width', { step: 'any', min: .01 }), h = num(blankSet.h, 'Height', { step: 'any', min: .01 }), res = num(blankSet.dpi, 'DPI', { max: 1200 }), note = el('p');
  const unit = el('select', { 'aria-label': 'Units' }, el('option', { value: 'in', textContent: 'inches' }), el('option', { value: 'px', textContent: 'pixels' })), bg = el('select', { 'aria-label': 'Background' }, el('option', { value: 'white', textContent: 'White' }), el('option', { value: 'clear', textContent: 'Transparent' }));
  unit.className = 'unit'; unit.value = blankSet.unit; bg.value = blankSet.bg; const dpiRow = field('DPI', res, '300 is best for prints');
  const inches = () => unit.value === 'in', dpi = () => Math.max(1, Math.min(1200, +res.value || 300)), size = () => [w, h].map(i => Math.round(i.value * (inches() ? dpi() : 1)));
  const update = () => { const [a, b] = size(); dpiRow.hidden = note.hidden = !inches(); note.textContent = a >= 1 && b >= 1 ? `Makes a canvas of ${a} × ${b} pixels.` : 'Enter a width and height'; };
  unit.onchange = () => { for (const i of [w, h]) if (+i.value > 0) i.value = inches() ? +(i.value / dpi()).toFixed(3) : Math.max(1, Math.round(i.value * dpi())); update(); };
  w.oninput = h.oninput = res.oninput = update; update();
  if (!(await dialog('Blank canvas', [field('Size', w, '×', h, unit), dpiRow, field('Background', bg), note], 'Create', () => validSize(...size())))) return;
  if (!(await okToReplace())) return; const [W, H] = size(), c = mk(W, H); if (bg.value === 'white') { const g = cx(c); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
  Object.assign(blankSet, { unit: unit.value, w: +w.value, h: +h.value, dpi: dpi(), bg: bg.value }); try { localStorage.setItem('blankCanvas', JSON.stringify(blankSet)); } catch { /* not remembered */ }
  startDoc('untitled', W, H, [newLayer('Background', c)]); if (inches()) { doc.dpi = dpi(); changed(); }
}
/** The busiest spot inside r, so the comparison opens on something worth comparing. */
function detailSpot(r, side) {
  const k = Math.min(1, 160 / Math.max(r.w, r.h)), c = redrawn(comp, r.w * k, r.h * k, g => { g.scale(k, k); g.drawImage(comp, -r.x, -r.y); }), w = c.width, h = c.height, d = cx(c).getImageData(0, 0, w, h).data;
  const sum = new Float64Array((w + 1) * (h + 1)), n = Math.max(2, Math.min(w - 1, h - 1, Math.round(side * k))); let best = -1, at = [w / 2, h / 2];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; let e = 0; for (let j = 0; j < 3; j++) { if (x) e += Math.abs(d[i + j] - d[i + j - 4]); if (y) e += Math.abs(d[i + j] - d[i + j - w * 4]); }
    sum[(y + 1) * (w + 1) + x + 1] = Math.sqrt(e) + sum[y * (w + 1) + x + 1] + sum[(y + 1) * (w + 1) + x] - sum[y * (w + 1) + x];
  }
  for (let y = 0; y + n <= h; y++) for (let x = 0; x + n <= w; x++) { const t = sum[(y + n) * (w + 1) + x + n] - sum[y * (w + 1) + x + n] - sum[(y + n) * (w + 1) + x] + sum[y * (w + 1) + x]; if (t > best) { best = t; at = [x + n / 2, y + n / 2]; } }
  return { x: r.x + at[0] / k, y: r.y + at[1] / k };
}
const DPI_VERDICT = d => (d >= 200 ? ['good', 'Sharp'] : d >= 120 ? ['ok', 'Fine at arm\'s length'] : ['low', 'Soft up close']);
const sizeSet = { w: null, h: null, unit: 'in', target: 300, crisp: 50 };
async function resizeDialog() {
  sizeBuffers(); compose({ x: 0, y: 0, w: doc.w, h: doc.h });
  const W = doc.w, H = doc.h, wide = W >= H, P = 236, presets = CROPS.filter(c => c[3]), show = v => String(+(+v).toFixed(2));
  let pos = .5, spot = null, keep = false;
  const size = el('select', { 'aria-label': 'Print size' }, ...presets.map((c, i) => el('option', { value: i, textContent: c[0] })), el('option', { value: 'custom', textContent: 'Custom' }));
  const w = num('', 'Width', { step: 'any', min: .01 }), h = num('', 'Height', { step: 'any', min: .01 }), unit = el('select', { 'aria-label': 'Units' }, el('option', { value: 'in', textContent: 'inches' }), el('option', { value: 'px', textContent: 'pixels' }));
  const swap = el('button', { textContent: '⇄', title: 'Swap width and height', 'aria-label': 'Swap width and height' }), lock = el('input', { type: 'checkbox' }), fl = field('', el('label', {}, lock, 'Keep the photo\'s shape'));
  const trim = el('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Which part to keep' }), ft = field('Keep part', trim); trim.value = 50;
  const verdict = el('div', { className: 'verdict' }), up = el('input', { type: 'checkbox', id: 'upscale' }), target = num(sizeSet.target, 'Upscale to DPI', { max: 1200 }), fu = el('div', { className: 'f upscale' }, el('label', {}, up, el('b', { textContent: 'Upscale to' })), el('div', {}, target, 'DPI'));
  const crisp = el('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Crispness' }), co = el('output'), fc = field('Crispness', crisp, co), note = el('p'); crisp.value = sizeSet.crisp;
  const map = el('canvas', { className: 'map', title: 'Click to choose the spot to compare' }), k = Math.min(P * 2 / W, 150 / H); map.width = Math.max(1, Math.round(W * k)) * 2; map.height = Math.max(1, Math.round(H * k)) * 2; map.style.width = map.width / 2 + 'px';
  const pane = () => { const c = mk(P, P); c.className = 'pane'; return c; }, was = pane(), now = pane(), cap = el('figcaption', { textContent: 'After' }), pair = el('div', { className: 'pair' }, el('figure', {}, was, el('figcaption', { textContent: 'Before' })), el('figure', {}, now, cap)), tip = el('p', { className: 'tip' });

  /** Everything that follows from the choices so far. */
  const plan = () => {
    const a = +w.value, b = +h.value; if (!(a > 0 && b > 0)) return null;
    const ratio = a / b, off = Math.abs(W / H / ratio - 1) > .005; let r = { x: 0, y: 0, w: W, h: H };
    if (off && W / H > ratio) { r.w = Math.max(1, Math.round(H * ratio)); r.x = Math.round((W - r.w) * pos); } else if (off) { r.h = Math.max(1, Math.round(W / ratio)); r.y = Math.round((H - r.h) * pos); }
    const inches = unit.value === 'in', D = Math.max(1, Math.min(1200, +target.value || 300)), dpi = inches ? r.w / a : null, canUp = inches ? dpi < D - .5 : Math.round(a) > r.w;
    const full = inches ? [Math.round(a * D), Math.round(b * D)] : [Math.round(a), Math.round(b)], out = inches && !(canUp && up.checked) ? [r.w, r.h] : full.map(v => Math.max(1, v));
    return { r, off, inches, D, dpi, canUp, full, out, outDpi: inches ? out[0] / a : doc.dpi, growing: canUp && (!inches || up.checked) };
  };
  const update = () => {
    const p = plan(); fl.hidden = size.value !== 'custom'; target.disabled = !p?.canUp; ft.hidden = !p?.off; fc.hidden = !p?.growing; co.textContent = crisp.value + '%'; paintRange(crisp); paintRange(trim);
    pair.hidden = tip.hidden = !p?.canUp; fu.hidden = !p?.inches || !p.canUp; if (!p) { verdict.replaceChildren('Enter a width and height'); note.textContent = ''; return; }
    if (p.inches) {
      const real = p.dpi / (doc.up || 1), [cls, word] = DPI_VERDICT(real); verdict.className = 'verdict ' + cls;
      verdict.replaceChildren(el('b', { textContent: `${Math.round(p.dpi)} DPI` }), el('span', { textContent: word + (doc.up > 1.02 ? ` (about ${Math.round(real)} before earlier upscaling)` : '') }));
      if (!p.canUp) verdict.append(el('small', { textContent: 'Your photo already has enough pixels, so upscaling isn\'t needed.' }));
    } else { verdict.className = 'verdict'; verdict.replaceChildren(el('b', { textContent: p.canUp ? `${(p.out[0] / p.r.w).toFixed(1).replace('.0', '')}× larger` : p.out[0] < p.r.w ? 'Smaller' : 'Same size' }), el('span', { textContent: `Your photo is ${W} × ${H} pixels` })); if (p.canUp) verdict.append(el('small', { textContent: 'Making it larger than this always uses upscaling.' })); }
    note.textContent = `Result: ${p.out[0]} × ${p.out[1]} pixels` + (p.inches ? `, printing at ${show(w.value)} × ${show(h.value)} in and ${Math.round(p.outDpi)} DPI.` : '.') + (p.off ? ` The photo is a different shape, so the shaded edges get trimmed.` : '');
    cap.textContent = p.growing ? 'After upscaling' : 'If you upscale'; tip.textContent = 'Click the photo above to compare another spot. Shown much larger than it will print.'; draw(p);
  };
  const draw = p => {
    const g = cx(map), z = map.width / W, { r } = p; g.fillStyle = g.createPattern(checker, 'repeat'); g.fillRect(0, 0, map.width, map.height); g.imageSmoothingQuality = 'medium'; g.drawImage(comp, 0, 0, map.width, map.height);
    if (p.off) { g.fillStyle = 'rgba(0,0,0,.65)'; g.beginPath(); g.rect(0, 0, map.width, map.height); g.rect(r.x * z, r.y * z, r.w * z, r.h * z); g.fill('evenodd'); g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(r.x * z + 1, r.y * z + 1, r.w * z - 2, r.h * z - 2); }
    if (!p.canUp) return;
    const s = p.full[0] / r.w, side = P / s, at = spot ||= detailSpot(r, side), fitIn = (v, lo, len) => (len <= side ? lo + (len - side) / 2 : Math.max(lo, Math.min(lo + len - side, v - side / 2))), x = fitIn(at.x, r.x, r.w), y = fitIn(at.y, r.y, r.h);
    g.strokeStyle = '#000'; g.lineWidth = 5; g.strokeRect(x * z, y * z, side * z, side * z); g.strokeStyle = '#f2b84b'; g.lineWidth = 3; g.strokeRect(x * z, y * z, side * z, side * z);
    // Only the visible piece is upscaled, with a margin so its edges match the full result.
    const m = 6, x0 = Math.max(0, Math.floor(x) - m), y0 = Math.max(0, Math.floor(y) - m), x1 = Math.min(W, Math.ceil(x + side) + m), y1 = Math.min(H, Math.ceil(y + side) + m), piece = redrawn(comp, x1 - x0, y1 - y0, q => q.drawImage(comp, -x0, -y0)), pw = Math.round(piece.width * s), ph = Math.round(piece.height * s);
    const big = enlarge(piece, pw, ph, crisp.value / 100);
    for (const [c, src] of [[was, piece], [now, big]]) { const q = cx(c); q.fillStyle = q.createPattern(checker, 'repeat'); q.fillRect(0, 0, P, P); q.imageSmoothingQuality = 'high'; q.drawImage(src, (x0 - x) * s, (y0 - y) * s, pw, ph); }
  };
  const usePreset = () => { const [, L, S] = presets[size.value]; unit.value = 'in'; w.value = wide ? L : S; h.value = wide ? S : L; lock.checked = false; spot = null; update(); };
  const typed = (a, b, ratio) => { size.value = 'custom'; if (lock.checked && +a.value > 0) b.value = unit.value === 'px' ? Math.max(1, Math.round(a.value * ratio)) : show(a.value * ratio); update(); };
  size.onchange = () => { if (size.value !== 'custom') usePreset(); else update(); };
  w.oninput = () => { keep = false; typed(w, h, H / W); }; h.oninput = () => { keep = true; typed(h, w, W / H); };
  lock.onchange = () => { if (lock.checked) typed(...(keep ? [h, w, W / H] : [w, h, H / W])); else update(); };
  unit.onchange = () => { size.value = 'custom'; if (unit.value === 'px') { lock.checked = true; w.value = W; h.value = H; } else { const D = doc.dpi || 300; lock.checked = false; w.value = show(W / D); h.value = show(H / D); } spot = null; update(); };
  swap.onclick = () => { [w.value, h.value] = [h.value, w.value]; size.value = 'custom'; lock.checked = false; spot = null; update(); };
  trim.oninput = () => { pos = trim.value / 100; spot = null; update(); }; up.onchange = target.oninput = crisp.oninput = update;
  const aim = e => { const b = map.getBoundingClientRect(); spot = { x: (e.clientX - b.left) / b.width * W, y: (e.clientY - b.top) / b.height * H }; update(); };
  map.onpointerdown = e => { map.setPointerCapture(e.pointerId); aim(e); }; map.onpointermove = e => { if (map.hasPointerCapture(e.pointerId)) aim(e); };

  // Start from this photo's print size if it has one, then the last size used, then 4 × 6.
  const start = doc.dpi ? [W / doc.dpi, H / doc.dpi] : sizeSet.w ? (sizeSet.w >= sizeSet.h === wide ? [sizeSet.w, sizeSet.h] : [sizeSet.h, sizeSet.w]) : null, match = start ? presets.findIndex(([, L, S]) => Math.abs(Math.max(...start) - L) < .02 && Math.abs(Math.min(...start) - S) < .02) : 0;
  if (match >= 0) { size.value = match; usePreset(); } else { size.value = 'custom'; w.value = show(start[0]); h.value = show(start[1]); update(); }
  const d = $('#dlg'); d.classList.add('wide');
  const go = await dialog('Image size', [el('div', { className: 'cols' }, el('div', {}, field('Print size', size), field('Size', w, '×', h, swap), field('Units', unit), fl, ft, verdict, fu, fc, note), el('div', { className: 'see' }, map, pair, tip))], 'Apply', () => {
    const p = plan(); if (!p) { toast('Enter a width and height'); return false; } if (!validSize(...p.out)) return false;
    const grow = p.out[0] * p.out[1] / (p.r.w * p.r.h), all = doc.layers.reduce((n, l) => n + l.canvas.width * l.canvas.height * grow, 0);
    if (grow > 1 && all > 250e6) { toast('With this many layers, that size needs too much memory. Merge some layers or choose a smaller size.', 6000); return false; }
  });
  d.classList.remove('wide'); if (!go) return; const p = plan(); sizeSet.crisp = +crisp.value; sizeSet.target = p.D; if (p.inches) { sizeSet.w = +w.value; sizeSet.h = +h.value; }
  if (tool === 'crop') setTool('move');
  await guarded(() => sizeTo(p.r, ...p.out, p.outDpi, crisp.value / 100));
}
const exp = { type: 'image/jpeg', q: 92, bg: '#ffffff', chosen: false };
function exportDialog() {
  const name = el('input', { type: 'text', value: `${fileName}-edited` }), type = el('select', {}, ...[['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']].map(([v, t]) => el('option', { value: v, textContent: t })));
  const probe = flat(Math.max(1, Math.min(256, doc.w)), Math.max(1, Math.min(256, doc.h))), px = cx(probe).getImageData(0, 0, probe.width, probe.height).data; let clear = false; for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { clear = true; break; }
  type.value = clear ? 'image/png' : exp.type;
  const q = el('input', { type: 'range', min: 10, max: 100, value: exp.q }), qo = el('output'), w = num(doc.w, 'Width'), hOut = el('span'), bg = colorButton(exp.bg, 'Background color', () => upd()), info = el('p'), fq = field('Quality', q, qo), fb = field('Background', bg, 'replaces transparent areas');
  let t, blob, run = 0; const height = () => Math.max(1, Math.round(doc.h * w.value / doc.w));
  const make = async () => { const W = Math.round(+w.value), k = type.value; if (!validSize(W, height())) return null; return withDpi(await toBlob(flat(W, height(), k === 'image/jpeg' ? bg.color : null), k, q.value / 100), doc.dpi && doc.dpi * W / doc.w); };
  const upd = () => { fq.hidden = type.value === 'image/png'; fb.hidden = type.value !== 'image/jpeg' || !clear; qo.textContent = q.value + '%'; paintRange(q); hOut.textContent = `× ${height()} px`; info.textContent = 'Working out the file size…'; blob = null; clearTimeout(t); const id = ++run; t = setTimeout(async () => { try { const b = await make(); if (id !== run) return; blob = b; info.textContent = b ? `${b.size > 1e6 ? (b.size / 1e6).toFixed(1) + ' MB' : Math.ceil(b.size / 1e3) + ' KB'}, saved to your browser's download folder.` + (type.value !== 'image/jpeg' && clear ? ' Transparency is kept.' : '') : ''; } catch (e) { info.textContent = e.message; } }, 200); };
  for (const n of [type, q, w]) n.oninput = upd; upd();
  dialog('Export', [field('Name', name), field('Format', type), fq, fb, field('Width', w, hOut), info], 'Download', async () => { try { clearTimeout(t); const b = blob || await make(); run++; if (!b) return false; Object.assign(exp, { type: clear ? exp.type : type.value, q: +q.value, bg: bg.color }); download(b, `${name.value.trim().replace(/[/\\:]/g, '-') || 'photo'}.${{ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type.value]}`); dirty = false; toast('Exported'); } catch (e) { toast(e.message); return false; } });
}

/* ---------- commands and shortcuts ---------- */
const edgePx = () => Math.max(1, Math.min(200, +$('#edge').value || 2));
const DO = {
  open: () => chooseFiles(false), new: newProject, blank: newDialog, project: () => saveProject(), projectcopy: () => saveProject(true), undo, redo, resize: resizeDialog, export: exportDialog,
  rotl: () => rotate90(false), rotr: () => rotate90(true), fliph: () => flip(true), flipv: () => flip(false),
  zoomin: () => zoomTo(view.zoom * 1.25), zoomout: () => zoomTo(view.zoom / 1.25), zoom100: () => zoomTo(1), fit: fitView,
  savesel: saveSelection, fill: () => fillSelected(brush.color), erase: () => (!doc.sel && curRadial() ? removeRadial() : deleteSelected()), tolayer: layerFromSelection, cropsel: () => { const b = maskBounds(doc.sel); if (b) cropTo(b); },
  invert: () => modifySelection('Invert selection', inverted), grow: () => modifySelection('Grow selection', s => grown(s, edgePx())), shrink: () => modifySelection('Shrink selection', s => inverted(grown(inverted(s), edgePx()))), feather: () => modifySelection('Soften selection', s => feathered(s, edgePx())),
  deselect: () => { if (doc.sel) act('Deselect', () => { doc.sel = null; }); else if (curRadial()) pickRadial(null); }, selectall: () => act('Select all', () => { doc.sel = shapeCanvas(g => g.fillRect(0, 0, doc.w, doc.h)); }),
  resetadj: () => { const l = active(); if (l && !isNeutral(shownAdj(l))) { editAdj({ ...ADJ_DEFAULT }); commitAdj('Reset adjustments'); } }, resetlevels: () => { if (active()) { editAdj({ black: 0, mid: .5, white: 1 }); commitAdj('Reset levels'); } }, auto: autoLevels,
  addlayer: () => act('New layer', () => insertLayer(newLayer(uniqueName('Layer'), mk(doc.w, doc.h)))), addimage: () => chooseFiles(true), duplicate: duplicateLayer, background: () => addBackground('#ffffff'), mask: addMask, merge: mergeDown, dellayer: deleteLayer,
};
const NO_DOC = new Set(['open', 'blank']);
function run(name) { if (stroke || drag || (!doc && !NO_DOC.has(name))) return; commitText(); if (adjBefore) commitAdj('Adjustment'); try { DO[name](); } catch (e) { console.error(e); toast(e.message, 7000); } }
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) { run(b.dataset.do); if (e.detail) b.blur(); } });
addEventListener('keydown', e => {
  if (e.key === 'Escape' && (colorsOpen() || savedOpen())) return;
  if (e.key === 'Alt') { if (doc && isBrush(tool)) e.preventDefault(); return setAlt(true); }
  if ($('#dlg').open || e.target.matches?.('input[type=text],input[type=number],select,textarea')) return;
  const k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey; let hit = null;
  if (cmd) hit = { z: e.shiftKey ? 'redo' : 'undo', o: 'open', s: 'export', a: 'selectall', d: 'deselect', j: 'tolayer', 0: 'fit', 1: 'zoom100', '=': 'zoomin', '+': 'zoomin', '-': 'zoomout' }[k];
  if (cmd && doc && (k === 'c' || k === 'x')) { e.preventDefault(); return void copyPixels(k === 'x'); }
  if (hit) { e.preventDefault(); return run(hit); }
  if (cmd || !doc) return;
  if (e.key === '\\') { e.preventDefault(); return compare(true); }
  if (e.key === ' ') { if (e.target.tagName !== 'BUTTON') { e.preventDefault(); if (!spaceDown) { spaceDown = true; setCursor(); refreshOver(); } } return; }
  if (e.key === 'Escape') { if (stroke) return cancelStroke(); if (tool === 'crop') return setTool('move'); if (tool === 'neutral') return setTool(prevTool); return run('deselect'); }
  if (e.key === 'Enter' && tool === 'crop' && e.target.tagName !== 'BUTTON') return applyCrop();
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return run('erase'); }
  if ((k === '[' || k === ']') && isBrush(tool)) { const b = brush[tool]; b.size = Math.max(1, Math.min(1000, Math.round(k === ']' ? b.size * 1.15 + 1 : b.size / 1.15 - 1))); syncOptions(); return refreshOver(); }
  const t = TOOLS.find(q => q?.[2] === k); if (t && !e.altKey) setTool(t[0]);
});
addEventListener('keyup', e => { if (e.key === 'Alt') setAlt(false); if (e.key === '\\') compare(false); if (e.key === ' ') { spaceDown = false; setCursor(); if (doc) refreshOver(); } });
addEventListener('blur', () => { spaceDown = false; setAlt(false); compare(false); });
$('#before').onpointerdown = e => { e.target.setPointerCapture(e.pointerId); compare(true); };
$('#before').onpointerup = $('#before').onpointercancel = () => compare(false);
// Styling a text layer without typing counts as one edit per control.
for (const t of ['change', 'click']) $('#options').addEventListener(t, () => { if (textEdit && textBox.hidden) commitText(); });
new ResizeObserver(layoutView).observe(stage);
syncTools(); syncOptions(); syncAdjust(); showPresets();

// Brave can add tiny noise when a page reads canvas pixels. Opened as a file it doesn't, but check anyway.
{
  const c = mk(256, 256), g = cx(c); g.fillStyle = 'rgb(100,150,200)'; g.fillRect(0, 0, 256, 256);
  const d = new Uint32Array(g.getImageData(0, 0, 256, 256).data.buffer);
  if (d.some(v => v !== d[0])) { const w = $('#warn'); w.hidden = false; w.append('Brave Shields is slightly altering image pixels on this page, which would affect exports. Open index.html directly from Finder, or turn Shields off here and reload. ', el('button', { textContent: 'Dismiss', onclick: () => { w.hidden = true; } })); }
}
$('[data-do=projectcopy]').hidden = !canOverwrite();
