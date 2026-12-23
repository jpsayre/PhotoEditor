// Text layers. l.text holds the wording and style; l.canvas is redrawn from it.

const FONTS = ['Helvetica Neue', 'Arial', 'Avenir Next', 'Futura', 'Verdana', 'Trebuchet MS', 'Impact', 'Georgia', 'Times New Roman', 'Baskerville', 'Didot', 'American Typewriter', 'Courier New', 'Menlo', 'Copperplate', 'Marker Felt', 'Noteworthy', 'Chalkboard SE', 'Bradley Hand', 'Snell Roundhand', 'Brush Script MT'];
let textStyle = { font: 'Helvetica Neue', size: 0, color: '#000000', bold: false, italic: false, align: 'left' };
let textEdit = null; // {id, before, isNew}
const textBox = document.createElement('textarea');
Object.assign(textBox, { id: 'textbox', hidden: true, spellcheck: false, wrap: 'off', placeholder: 'Type here' }); textBox.setAttribute('aria-label', 'Text'); stage.append(textBox);

const textFont = (t, k = 1) => `${t.italic ? 'italic ' : ''}${t.bold ? 700 : 400} ${t.size * k}px "${t.font}", sans-serif`;
const textPad = t => Math.ceil(t.size * .3);
const LINE = 1.25;
function renderText(l) {
  const t = l.text, m = cx(mk(1, 1)); m.font = textFont(t);
  const lines = t.str.split('\n'), widths = lines.map(s => m.measureText(s).width), box = m.measureText('Mg'), lh = t.size * LINE, p = textPad(t), w = Math.max(t.size * .3, ...widths);
  const W = Math.ceil(w) + 2 * p, H = Math.ceil(lh * lines.length) + 2 * p; if (W > MAX_SIDE || H > MAX_SIDE || W * H > MAX_PIXELS) return false;
  const base = (lh - box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2 + box.fontBoundingBoxAscent, old = l.canvas;
  l.canvas = redrawn(old, W, H, g => { g.font = textFont(t); g.fillStyle = t.color; lines.forEach((s, i) => g.fillText(s, p + (w - widths[i]) * { left: 0, center: .5, right: 1 }[t.align], p + i * lh + base)); });
  if (old.width !== W || old.height !== H) {
    if (l.mask) { l.mask = redrawn(l.mask, W, H, (g, c) => { g.fillStyle = '#fff'; g.beginPath(); g.rect(0, 0, W, H); g.rect(0, 0, c.width, c.height); g.fill('evenodd'); g.save(); g.beginPath(); g.rect(0, 0, c.width, c.height); g.clip(); g.clearRect(0, 0, c.width, c.height); g.drawImage(c, 0, 0); g.restore(); }); }
    if (l.adjMask) l.adjMask = redrawn(l.adjMask, W, H, (g, c) => g.drawImage(c, 0, 0));
  }
  return true;
}
const canRescaleText = l => l.text && !l.mask && !l.adjMask;
function rescaleText(l, k) {
  const t = l.text; l.text = { ...t, size: Math.max(2, t.size * k) }; if (renderText(l)) { mapRadials(l, (g, c) => g.drawImage(c, 0, 0, c.width * k, c.height * k)); return true; } l.text = t; return false;
}
const textAt = p => [...doc.layers].reverse().find(l => l.text && l.visible && p.x >= l.x && p.y >= l.y && p.x <= l.x + l.canvas.width && p.y <= l.y + l.canvas.height);

function editText(l, at) {
  commitText(); const before = snapshot(), isNew = !l;
  if (isNew) {
    const size = textStyle.size || Math.max(12, Math.round(Math.min(doc.w, doc.h) / 12)), text = { ...textStyle, size, str: '', auto: true }, p = textPad(text);
    l = newLayer('Text', mk(1, 1), Math.round(at.x) - p, Math.round(at.y - size * LINE / 2) - p); l.text = text; renderText(l); insertLayer(l);
  } else { doc.activeId = l.id; editMask = false; }
  textEdit = { id: l.id, before, isNew }; textBox.value = l.text.str; textBox.hidden = false; changed(); placeText();
  setTimeout(() => { if (textEdit) { textBox.focus(); if (!isNew) textBox.select(); } }, 0);
}
function setText(patch) {
  if (!textEdit) { const l = active(); if (!l?.text) { textStyle = { ...textStyle, ...patch }; return; } textEdit = { id: l.id, before: snapshot(), isNew: false }; }
  const l = doc.layers.find(q => q.id === textEdit.id), old = l.text; l.text = { ...old, ...patch };
  if (!renderText(l)) { l.text = old; textBox.value = old.str; return toast('That text is too big for the editor'); }
  const { font, size, color, bold, italic, align } = l.text; textStyle = { font, size, color, bold, italic, align };
  dirty = true; invalidate(); placeText();
}
function placeText() {
  const l = textEdit && doc?.layers.find(q => q.id === textEdit.id); if (!l || textBox.hidden) return;
  const t = l.text, z = view.zoom, p = textPad(t);
  Object.assign(textBox.style, { left: view.x + (l.x + p) * z + 'px', top: view.y + (l.y + p) * z + 'px', width: Math.max(l.canvas.width - 2 * p + t.size * .3, t.str ? 0 : t.size * 5) * z + 'px', height: (l.canvas.height - 2 * p) * z + 'px', font: textFont(t, z), lineHeight: t.size * LINE * z + 'px', textAlign: t.align, caretColor: t.color });
}
function commitText() {
  const e = textEdit; if (!e) return; textEdit = null; textBox.hidden = true; textBox.blur();
  const l = doc.layers.find(q => q.id === e.id), was = e.before.layers.find(q => q.id === e.id);
  if (!l) return;
  if (!l.text.str.trim()) { restore(e.before); changed(); if (!e.isNew) { doc.activeId = e.id; deleteLayer(); } return; }
  if (was && JSON.stringify(was.text) === JSON.stringify(l.text)) { l.canvas = was.canvas; l.mask = was.mask; l.adjMask = was.adjMask; return changed(); }
  if (l.text.auto) l.name = l.text.str.trim().split('\n')[0].slice(0, 24);
  pushState(e.isNew ? 'Add text' : 'Edit text', e.before);
}
textBox.addEventListener('input', () => setText({ str: textBox.value }));
textBox.addEventListener('scroll', () => { textBox.scrollLeft = textBox.scrollTop = 0; });
textBox.addEventListener('keydown', e => {
  e.stopPropagation(); const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (e.key === 'Escape' || (cmd && e.key === 'Enter')) { e.preventDefault(); commitText(); }
  else if (cmd && (k === 's' || k === 'o')) { e.preventDefault(); run(k === 's' ? 'export' : 'open'); }
  else if (cmd && (k === 'b' || k === 'i')) { e.preventDefault(); const key = k === 'b' ? 'bold' : 'italic'; setText({ [key]: !active().text[key] }); syncOptions(); }
});
