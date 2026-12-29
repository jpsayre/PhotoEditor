// Pop-up menus: right-click menus for the photo, layers and masks, the More menu, the list of steps, and the shortcut list.

let menuClosed = 0; const menuBox = $('#menu'), menuOpen = () => menuBox.matches(':popover-open'); menuBox.tabIndex = -1;
menuBox.addEventListener('beforetoggle', e => { if (e.newState === 'closed') menuClosed = performance.now(); });
// Closing is handled here rather than by the browser: on a Mac a right-click menu opens while the button is still down, and letting go would close it.
document.addEventListener('pointerdown', e => { if (!menuOpen() || menuBox.contains(e.target)) return; menuBox.hidePopover(); if (e.target === overC) { e.stopPropagation(); e.preventDefault(); } }, true); // the click that closes a menu shouldn't also paint
for (const t of ['blur', 'resize']) addEventListener(t, () => { if (menuOpen()) menuBox.hidePopover(); });
/** Open a menu under a button or at a point { x, y }. items: [label, action, { key: shortcut, on: ticked, off: unavailable }], or null for a line. */
function openMenu(at, items, label = 'Menu') {
  if (menuOpen()) menuBox.hidePopover(); else if (at.getBoundingClientRect && performance.now() - menuClosed < 250) return; // this click just closed it
  items = items.filter((q, i, all) => q || (i && i < all.length - 1 && all[i - 1])); // no doubled or dangling lines
  menuBox.setAttribute('aria-label', label); const ticks = items.some(q => q?.[2]?.on !== undefined);
  menuBox.replaceChildren(...items.map(q => { if (!q) return el('hr'); const [text, go, { key = '', on, off } = {}] = q; return el('button', { role: on === undefined ? 'menuitem' : 'menuitemcheckbox', ...(on === undefined ? {} : { 'aria-checked': on }), disabled: !!off, onclick: () => { menuBox.hidePopover(); go(); } }, ...(ticks ? [el('i', { textContent: on ? '✓' : '' })] : []), el('span', { textContent: text }), el('kbd', { textContent: key })); }));
  menuBox.showPopover(); const r = at.getBoundingClientRect?.(), w = menuBox.offsetWidth, h = menuBox.offsetHeight, x = r ? r.left : at.x, y = r ? r.bottom + 6 : at.y;
  menuBox.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; menuBox.style.top = Math.max(8, y + h > innerHeight - 8 ? (r ? r.top - h - 6 : innerHeight - h - 8) : y) + 'px';
  (at.matches?.(':focus-visible') && menuBox.querySelector('button:not(:disabled)') || menuBox).focus(); // opened with the mouse, nothing is highlighted yet
}
menuBox.addEventListener('keydown', e => {
  e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return menuBox.hidePopover(); } const all = [...menuBox.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (to !== undefined) { e.preventDefault(); all.at(to % all.length)?.focus(); }
});

/* ---------- what's in them ---------- */
const maskItems = l => (!l.mask ? [[doc.sel ? 'Add mask from selection' : 'Add mask', addMask]] : [
  ['Paint on the mask', () => { editMask = true; if (!['marker', 'eraser', 'fill'].includes(tool)) setTool('marker'); changed(); }, { off: editMask && tool === 'marker' }],
  [maskView ? 'Stop viewing the mask' : 'View the mask', () => viewMask(!maskView), { key: '⌥-click' }],
  [l.maskOff ? 'Turn mask on' : 'Turn mask off', toggleMask, { key: '⇧-click' }], ['Invert mask', invertMask, { key: editMask ? '⌘I' : '' }], ['Select from mask', () => selectFrom(l, true), { key: '⌘-click' }], null,
  ...(l.fx ? [] : [['Apply mask to the layer', applyMask]]), ['Delete mask', deleteMask, { key: editMask ? '⌫' : '' }],
]);
const maskMenu = at => { const l = active(); if (l) openMenu(at, maskItems(l), 'Mask'); };
/** The footer's mask button: adds a mask, or shows what can be done with the one that's there. */
const maskButton = () => { const l = active(); if (!l) return; if (l.mask) maskMenu($('#layers [data-do=mask]')); else addMask(); };
function layerMenu(at) {
  const l = active(); if (!l) return; const i = doc.layers.indexOf(l), many = doc.layers.length > 1;
  openMenu(at, [['Duplicate', duplicateLayer, { key: doc.sel ? '' : '⌘J' }], ['Rename…', () => renameLayer(l.id)], ['Delete layer', deleteLayer], null,
    ['Merge down', mergeDown, { key: '⌘E', off: !i }], ['Merge visible', () => mergeVisible(), { key: '⇧⌘E', off: !many }], ['Flatten image', () => mergeVisible(true), { off: !many }], ['Copy visible to a new layer', stampVisible, { key: '⌥⇧⌘E' }], null,
    ...maskItems(l), null, ['Select what\'s on this layer', () => selectFrom(l), { off: l.fx }], ['Flip layer horizontally', () => flipLayer(true), { off: l.fx }], ['Flip layer vertically', () => flipLayer(false), { off: l.fx }], ['Center in the picture', () => centerLayer(true, true), { off: l.fx }], null,
    ['Move up', () => shiftLayer(1), { key: '⌘]', off: i === doc.layers.length - 1 }], ['Move down', () => shiftLayer(-1), { key: '⌘[', off: !i }]], 'Layer');
}
/** Right-click on the photo. With the Move tool, first the layers under the pointer. */
function photoMenu(p) {
  const under = tool === 'move' ? layersAt(toDoc(p)) : [], at = stage.getBoundingClientRect(), go = n => [() => run(n)];
  openMenu({ x: at.left + p.x, y: at.top + p.y }, [...under.map(l => [`Choose "${l.name}"`, () => pickLayer(l.id), { on: l.id === doc.activeId }]), null,
    ...(doc.sel ? [['Deselect', ...go('deselect'), { key: '⌘D' }], ['Invert selection', ...go('invert'), { key: '⇧⌘I' }], ['Save selection…', ...go('savesel')], null, ['Copy to a new layer', ...go('tolayer'), { key: '⌘J' }], ['Fill with color', ...go('fill'), { key: '⌥⌫' }], [onMask(active()) ? 'Hide on mask' : 'Erase', ...go('erase'), { key: '⌫' }], ['Crop to selection', ...go('cropsel')]]
      : [['Select all', ...go('selectall'), { key: '⌘A' }], ['Reselect', ...go('reselect'), { key: '⇧⌘D', off: !lastSel }]]), null,
    ['Copy', () => copyPixels(false), { key: '⌘C' }], ['Copy everything visible', () => copyPixels(false, true), { key: '⇧⌘C' }]], 'Photo');
}
const moreMenu = at => openMenu(at, [['Canvas size…', () => run('canvas')], ...(canMatch() ? [['Match Photos brightness', () => toggleMatch(), { on: isMatched() }]] : []), null,
  ['Merge visible layers', () => run('mergevisible'), { key: '⇧⌘E' }], ['Flatten image', () => run('flatten')], ['Copy visible to a new layer', () => run('stamp'), { key: '⌥⇧⌘E' }], null, ['Undo history…', () => openHistory($('[data-do=more]'))], ['Keyboard shortcuts', showShortcuts, { key: '?' }]], 'More');

/* ---------- list of steps ---------- */
/** Every step so far, newest last. Click one to go back to just after it. */
function openHistory(at) {
  const { past, future } = history, steps = [fileName === 'untitled' ? 'Start' : 'Opened', ...past.map(e => e.label), ...[...future].reverse().map(e => e.label)], now = past.length, first = Math.max(0, steps.length - 200); // the newest 200 are plenty for a menu
  menuClosed = 0; openMenu(at, steps.slice(first).map((t, i) => [t, () => travel(first + i), { on: first + i === now }]), 'Undo history'); menuBox.querySelectorAll('button').forEach((b, i) => b.classList.toggle('later', first + i > now)); const b = menuBox.querySelector('[aria-checked=true]'); b?.scrollIntoView({ block: 'center' }); b?.focus();
}

/* ---------- shortcut list ---------- */
const SHORTCUTS = {
  File: [['Open', '⌘O'], ['Save project', '⌘S'], ['Save a copy', '⇧⌘S'], ['Export', '⌥⇧⌘S'], ['Print', '⌘P']],
  Edit: [['Undo, redo', '⌘Z, ⇧⌘Z'], ['Copy, cut, paste', '⌘C, ⌘X, ⌘V'], ['Copy everything visible', '⇧⌘C'], ['Fill with main color', '⌥⌫'], ['Fill with second color', '⌘⌫'], ['Erase selection', '⌫'], ['Invert colors, or a mask', '⌘I']],
  Selection: [['Select all', '⌘A'], ['Deselect and clear outlines', '⌘D or Esc'], ['Reselect', '⇧⌘D'], ['Invert selection', '⇧⌘I'], ['Add to it, take away', 'Shift, Option'], ['Nudge selection or layer', 'Arrows (Shift: 10 px)']],
  Layers: [['Duplicate, or copy selection', '⌘J'], ['Merge down', '⌘E'], ['Merge visible', '⇧⌘E'], ['Copy visible to a new layer', '⌥⇧⌘E'], ['Move up, down', '⌘], ⌘['], ['Mask: view, on/off, select', '⌥, ⇧, ⌘-click it']],
  Painting: [['Swap the two colors', 'X'], ['Back to black and white', 'D'], ['Brush size', '[ and ]'], ['Brush hardness', '⇧[ and ⇧]'], ['Opacity', '1 to 9, 0 for 100%'], ['Pick a color while painting', 'Option-click'], ['Straight line', 'Shift-click or Shift-drag']],
  View: [['Zoom', 'Pinch, ⌘-scroll or ⌘+ ⌘−'], ['Fit, actual size', '⌘0, ⌘1'], ['Pan', 'Space-drag'], ['Compare with the original', 'Hold \\']],
};
function showShortcuts() {
  const tools = {}; for (const t of TOOLS) if (t) (tools[t[2].toUpperCase()] ??= []).push(t[1].split(/[:(]/)[0].trim()); const d = $('#dlg'); d.classList.add('keys');
  dialog('Keyboard shortcuts', [el('div', { className: 'keylist' }, ...Object.entries({ Tools: Object.entries(tools).map(([k, names]) => [names.join(', '), k]), ...SHORTCUTS }).map(([name, list]) => el('section', {}, el('h3', { textContent: name }), ...list.map(([what, k]) => el('div', {}, el('span', { textContent: what }), el('kbd', { textContent: k })))))), el('p', { textContent: 'When two tools share a letter, press it again to switch between them.' })], 'Done', null, [], false).then(() => d.classList.remove('keys'));
}
