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
    if (mode === 'subtract' && !doc.sel) return toast('Select something first, then take this away from it');
    combineSelection(shape, mode);
  });
}
/** Keep saved selections lined up when the whole photo is cropped, resized or turned. */
function moveSaved(m) { if (doc.saved.length) doc.saved = doc.saved.map(s => ({ ...s, m: m.multiply(s.m) })); }

/* ---------- the pop-up, opened from the selection tools ---------- */
let savedClosed = 0; const savedPanel = $('#saved'), savedOpen = () => savedPanel.matches(':popover-open');
const savedButton = () => el('button', { textContent: 'Saved selections' + (doc?.saved.length ? ` (${doc.saved.length})` : '…'), 'aria-haspopup': 'dialog', onclick: e => openSaved(e.currentTarget) });
function openSaved(anchor) {
  if (performance.now() - savedClosed < 250) return; // this click just closed it
  const r = anchor.getBoundingClientRect(); savedPanel.showPopover(); syncSaved();
  savedPanel.style.left = Math.max(8, Math.min(innerWidth - savedPanel.offsetWidth - 8, r.left)) + 'px'; savedPanel.style.top = r.bottom + 8 + 'px';
}
savedPanel.addEventListener('beforetoggle', e => { if (e.newState === 'closed') savedClosed = performance.now(); });
function syncSaved() {
  if (!savedOpen()) return; if (!doc) return savedPanel.hidePopover();
  const use = (s, mode) => () => { savedPanel.hidePopover(); loadSelection(s, mode); }, icon = (t, title, onclick, disabled) => el('button', { className: 'icon', textContent: t, title, 'aria-label': title, onclick, disabled: !!disabled });
  savedPanel.replaceChildren(el('h3', { textContent: 'Saved selections' }),
    doc.saved.length ? el('ul', {}, ...doc.saved.map(s => el('li', {},
      el('button', { className: 'pick', textContent: s.name, title: `Select "${s.name}"`, onclick: use(s, 'new') }),
      icon('+', `Add "${s.name}" to the current selection`, use(s, 'add'), !doc.sel), icon('−', `Take "${s.name}" away from the current selection`, use(s, 'subtract'), !doc.sel),
      icon('×', `Delete "${s.name}"`, () => act('Delete saved selection', () => { doc.saved = doc.saved.filter(q => q.id !== s.id); }))))) : el('p', { className: 'hint', textContent: 'None yet. Select an area, then save it here to use again later.' }),
    el('button', { textContent: 'Save current selection…', className: 'keep', disabled: !doc.sel, onclick: () => { savedPanel.hidePopover(); saveSelection(); } }));
}
