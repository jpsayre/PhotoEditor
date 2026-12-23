// The color panel: palette, hex entry, recents and favorites. Used wherever a color is chosen.

const COLOR_KEY = 'photo-editor-colors', RECENT_MAX = 12, FAVORITE_MAX = 36;
const hslHex = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${f(0)}${f(8)}${f(4)}`; };
const PALETTE = [ // a row of grays, then twelve hues from light to dark
  ...Array.from({ length: 12 }, (_, i) => hslHex(0, 0, 1 - i / 11)),
  ...[[.93, 1], [.85, 1], [.75, 1], [.63, .95], [.5, 1], [.4, .95], [.3, .9], [.19, .85]].flatMap(([l, s]) => [0, 20, 38, 60, 90, 120, 160, 180, 210, 240, 275, 300].map(h => hslHex(h, s, l))),
];
/** Accepts fff, #fff, ffffff or #FFFFFF; returns #rrggbb, or null if it isn't a color. */
function parseHex(t) { const m = /^\s*#?([0-9a-f]{3}|[0-9a-f]{6})\s*$/i.exec(t); return m ? '#' + (m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]).toLowerCase() : null; }

function readColors() {
  let d = {}; try { d = JSON.parse(localStorage.getItem(COLOR_KEY)) || {}; } catch { /* unreadable: start fresh */ }
  const clean = (v, n) => [...new Set((Array.isArray(v) ? v : []).filter(c => typeof c === 'string').map(parseHex).filter(Boolean))].slice(0, n);
  return { recent: clean(d.recent, RECENT_MAX), favorites: clean(d.favorites, FAVORITE_MAX) };
}
function writeColors(d) { try { localStorage.setItem(COLOR_KEY, JSON.stringify(d)); return true; } catch { return false; } }
function rememberColor(c) { const d = readColors(); d.recent = [c, ...d.recent.filter(q => q !== c)].slice(0, RECENT_MAX); writeColors(d); }
function toggleFavorite(c) {
  const d = readColors(), had = d.favorites.includes(c); if (!had && d.favorites.length >= FAVORITE_MAX) return toast(`You can keep up to ${FAVORITE_MAX} favorites. Remove one first.`);
  d.favorites = had ? d.favorites.filter(q => q !== c) : [...d.favorites, c]; if (!writeColors(d)) toast('Brave wouldn\'t let the editor save that. Check that site data isn\'t blocked.');
}

/** A swatch button that opens the panel. onPick(color, done): done is false while still dragging or typing. */
function colorButton(value, label, onPick) {
  const b = el('button', { className: 'colorbtn', title: label, 'aria-label': label, 'aria-haspopup': 'dialog', style: `background:${value}` }); b.color = value;
  b.onclick = () => openColors(b, b.color, (c, done) => { b.color = c; b.style.background = c; onPick(c, done); }); return b;
}
let colorPanel = null;
const colorsOpen = () => !!colorPanel?.matches(':popover-open');
function openColors(anchor, start, pick) {
  colorPanel?.remove(); let now = start, pending = false;
  const p = colorPanel = el('div', { id: 'colors', role: 'dialog', 'aria-label': 'Choose a color' }); p.popover = 'auto';
  const big = el('span', { className: 'now' }), hexBox = el('input', { type: 'text', spellcheck: false, maxLength: 9, 'aria-label': 'Hex color' }), star = el('button', { className: 'icon star' }), more = el('input', { type: 'color', 'aria-label': 'Mix any color', title: 'Mix any color' });
  const lists = { favorites: el('div', { className: 'sw', 'data-list': 'favorites' }), recent: el('div', { className: 'sw', 'data-list': 'recent' }) };
  const chip = c => el('button', { style: `background:${c}`, title: c, 'aria-label': c, 'data-c': c, onclick: () => { choose(c, true); p.hidePopover(); } });
  const grid = el('div', { className: 'sw palette' }, ...PALETTE.map((c, i) => { const b = chip(c); b.tabIndex = i ? -1 : 0; return b; }));
  const paint = () => { big.style.background = now; if (document.activeElement !== hexBox) hexBox.value = now; more.value = now; const f = readColors().favorites.includes(now); star.textContent = f ? '★' : '☆'; star.title = f ? 'Remove from favorites' : 'Add to favorites'; star.setAttribute('aria-label', star.title); star.setAttribute('aria-pressed', f); p.querySelectorAll('[data-c]').forEach(b => b.classList.toggle('on', b.dataset.c === now)); };
  const fill = () => { const d = readColors(); lists.favorites.replaceChildren(...d.favorites.length ? d.favorites.map(chip) : [hint('Click ☆ to keep the current color here')]); lists.recent.replaceChildren(...d.recent.length ? d.recent.map(chip) : [hint('Colors you use will show up here')]); paint(); };
  const choose = (c, done) => { now = c; pending = !done; if (done) rememberColor(c); pick(c, done); paint(); };
  hexBox.oninput = () => { const c = parseHex(hexBox.value); hexBox.classList.toggle('bad', !c); if (c) choose(c, false); };
  hexBox.onblur = () => { hexBox.value = now; hexBox.classList.remove('bad'); };
  more.oninput = () => choose(more.value, false); more.onchange = () => { choose(more.value, true); fill(); };
  star.onclick = () => { toggleFavorite(now); fill(); };
  grid.onkeydown = e => { const all = [...grid.children], i = all.indexOf(e.target) + ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -12, ArrowDown: 12 }[e.key] || NaN); if (!all[i]) return; e.preventDefault(); e.target.tabIndex = -1; all[i].tabIndex = 0; all[i].focus(); };
  p.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && e.target === hexBox) { e.preventDefault(); if (parseHex(hexBox.value)) p.hidePopover(); else toast('Enter a hex color such as #ff8800'); } };
  p.addEventListener('toggle', e => { if (e.newState !== 'closed') return; if (pending) { pending = false; rememberColor(now); pick(now, true); } if (textEdit && !textBox.hidden) textBox.focus(); });
  p.append(el('div', { className: 'top' }, big, hexBox, star, el('label', {}, more, 'Mix')), el('h3', { textContent: 'Favorites' }), lists.favorites, el('h3', { textContent: 'Recent' }), lists.recent, el('h3', { textContent: 'Palette' }), grid);
  const r = anchor.getBoundingClientRect(); (anchor.closest('dialog') || document.body).append(p); fill(); p.showPopover();
  p.style.left = Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left)) + 'px'; p.style.top = Math.max(8, Math.min(innerHeight - p.offsetHeight - 8, r.bottom + 8)) + 'px';
  hexBox.focus(); hexBox.select();
}
