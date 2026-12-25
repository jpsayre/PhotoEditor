// Named selections, kept in the project. Each is a compressed picture of the selection
// and a matrix placing it in the photo. Cropping, resizing and turning the photo only change the matrix, so nothing is
// lost and undo is free. { id, name, blob, m }

async function saveSelection() {
  if (!doc?.sel) return toast('Select something first'); const sel = doc.sel, here = doc, names = new Set(doc.saved.map(s => s.name)); let n = 1; while (names.has(`Selection ${n}`)) n++;
  const name = el('input', { type: 'text', maxLength: 40, value: `Selection ${n}`, onfocus: () => name.select() });
  if (!(await dialog('Save selection', [field('Name', name), el('p', { textContent: 'Kept in this project, so you can use it again later. Using a name you already have replaces that selection.' })], 'Save', () => { if (!name.value.trim()) { toast('Give the selection a name'); return false; } }))) return;
  await guarded(async () => {
    const blob = await toBlob(sel, 'image/png'); if (doc !== here) return;
    const s = { id: nextId++, name: name.value.trim(), blob, m: new DOMMatrix() }, i = doc.saved.findIndex(q => q.name === s.name);
    act('Save selection', () => { doc.saved = i < 0 ? [...doc.saved, s] : doc.saved.with(i, s); }); toast(`"${s.name}" added. Save the project to keep it.`);
  });
}
/** Bring a saved selection back. mode: 'new' replaces the current one, 'add' and 'subtract' combine with it. */
async function loadSelection(s, mode) {
  const here = doc; if (stroke || drag) return; commitText();
  await guarded(async () => {
    const c = await decode(s.blob).catch(() => { throw new Error(`Couldn't read the saved selection "${s.name}". The project file may be damaged.`); }); if (doc !== here) return;
    const shape = redrawn(c, doc.w, doc.h, g => { g.setTransform(s.m); g.drawImage(c, 0, 0); });
    if (!maskBounds(shape)) return toast(`"${s.name}" is outside the part of the photo you kept`);
    if (mode === 'subtract' && !doc.sel) return toast('Select something first, then Option-click to take this away from it');
    combineSelection(shape, mode);
  });
}
/** Keep saved selections lined up when the whole photo is cropped, resized or turned. */
function moveSaved(m) { if (doc.saved.length) doc.saved = doc.saved.map(s => ({ ...s, m: m.multiply(s.m) })); }
function syncSaved() {
  const box = $('#saved'); box.hidden = !doc.saved.length; if (box.hidden) return;
  $('#savedlist').replaceChildren(...doc.saved.map(s => el('span', { className: 'preset' },
    el('button', { textContent: s.name, title: `Select "${s.name}". Shift-click adds it to the current selection, Option-click takes it away.`, onclick: e => loadSelection(s, e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'new') }),
    el('button', { textContent: '×', title: `Delete "${s.name}"`, 'aria-label': `Delete saved selection ${s.name}`, onclick: () => act('Delete saved selection', () => { doc.saved = doc.saved.filter(q => q.id !== s.id); }) }))));
}
