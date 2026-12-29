// Printing: lay the picture out on paper, brighten the print (and only the print) to make up for paper looking darker than a
// screen, and print a test strip to find out how much brightening this printer needs.

const PAPERS = [['4 × 6 in', 4, 6], ['5 × 7 in', 5, 7], ['8 × 10 in', 8, 10], ['Letter, 8.5 × 11 in', 8.5, 11], ['Legal, 8.5 × 14 in', 8.5, 14], ['Square, 5 × 5 in', 5, 5], ['A4', 8.27, 11.69]];
const PRINT_KEY = 'photo-editor-print', STRIP = [0, .1, .2, .3, .4], EDGE = .25; // test strip steps, and the white edge left around a fitted picture, in inches
const printSet = { paper: 0, fit: 'fill', turn: 'auto', w: 6, light: 10 }; // used last time; light starts at 10 because prints usually come out a little darker than the screen
try { const s = JSON.parse(localStorage.getItem(PRINT_KEY)); if (s && PAPERS[s.paper] && ['fill', 'fit', 'actual', 'custom'].includes(s.fit) && ['auto', 'tall', 'wide'].includes(s.turn) && s.w > 0 && s.light >= 0 && s.light <= 60) Object.assign(printSet, s); } catch { /* start with the defaults */ }
const rememberPrint = () => { try { localStorage.setItem(PRINT_KEY, JSON.stringify(printSet)); } catch { /* not remembered */ } };

/** Lift the middle tones of a finished picture for paper. Black stays black and white stays white. amount runs from 0 to 1. */
const forPaper = (c, amount) => (amount > 0 ? Adjuster.get('main').render(c, { ...ADJ_DEFAULT, brightness: amount }) : c);

/** Where the picture goes: the page and the picture's box, in inches. */
function printPlan(s = printSet) {
  let [, W, H] = PAPERS[s.paper]; const ratio = doc.w / doc.h; if (s.turn === 'wide' || (s.turn === 'auto' && ratio > 1)) [W, H] = [H, W];
  let w, h; if (s.fit === 'fill') { w = Math.max(W, H * ratio); h = w / ratio; } else if (s.fit === 'fit') { w = Math.min(W - 2 * EDGE, (H - 2 * EDGE) * ratio); h = w / ratio; } else { w = s.fit === 'custom' ? s.w : doc.w / (doc.dpi || 300); h = w / ratio; }
  return { W, H, w, h, x: (W - w) / 2, y: (H - h) / 2, dpi: doc.w / w, cut: w > W + .01 || h > H + .01 };
}
async function printDialog() {
  const pick = (label, key, list) => { const s = el('select', { 'aria-label': label, onchange: () => { printSet[key] = key === 'paper' ? +s.value : s.value; update(); } }, ...list.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = printSet[key]; return s; };
  const paper = pick('Paper', 'paper', PAPERS.map((p, i) => [i, p[0]])), turn = pick('Direction', 'turn', [['auto', 'Match the picture'], ['tall', 'Portrait'], ['wide', 'Landscape']]), fit = pick('Size', 'fit', [['fill', 'Fill the paper (trims edges)'], ['fit', 'Whole picture, white border'], ['actual', 'Actual size'], ['custom', 'Custom width']]);
  const wide = num(printSet.w, 'Width in inches', { step: 'any', min: .1, max: 40, oninput: () => { if (+wide.value > 0) { printSet.w = +wide.value; update(); } } }), fw = field('Width', wide, 'in');
  const light = el('input', { type: 'range', min: 0, max: 60, value: printSet.light, 'aria-label': 'Brighten the print', oninput: () => { printSet.light = +light.value; update(); } }), lo = el('output'), sheet = el('canvas', { className: 'sheet' }), note = el('p'), small = flat(...(k => [doc.w * k, doc.h * k])(Math.min(1, 900 / Math.max(doc.w, doc.h))), '#fff');
  const update = () => {
    const p = printPlan(), k = 2 * Math.min(330 / p.W, 380 / p.H), g = (sheet.width = Math.round(p.W * k), sheet.height = Math.round(p.H * k), sheet.style.width = sheet.width / 2 + 'px', cx(sheet)); g.fillStyle = '#fff'; g.fillRect(0, 0, sheet.width, sheet.height); g.imageSmoothingQuality = 'high'; g.drawImage(small, p.x * k, p.y * k, p.w * k, p.h * k);
    lo.textContent = `+${light.value}`; paintRange(light); fw.hidden = printSet.fit !== 'custom';
    const dpi = Math.round(p.dpi); note.textContent = `Prints ${+Math.min(p.w, p.W).toFixed(2)} × ${+Math.min(p.h, p.H).toFixed(2)} in at ${dpi} DPI${dpi < 150 ? ', which may look soft' : ''}.` + (p.cut ? ' Edges past the paper are trimmed.' : '');
  };
  update(); const d = $('#dlg'); d.classList.add('printing'); let strip = false;
  const test = el('button', { textContent: 'Print a test strip…', title: 'One sheet showing this picture at several brightnesses', onclick: () => { strip = true; d.close(); } });
  const go = await dialog('Print', [el('div', { className: 'cols' }, el('div', {}, field('Paper', paper), field('Direction', turn), field('Size', fit), fw, field('Brighten', light, lo),
    el('p', { textContent: 'A screen glows and paper doesn\'t, so prints tend to look darker. This brightens only the print, and is remembered for next time. Not sure how much? Print a test strip and compare it with your screen.' }), test, note,
    el('p', { className: 'tip', textContent: 'In the next window, choose the same paper size. For paper type and borderless printing, use "Print using system dialog" at the bottom of that window.' })), sheet)], 'Print…');
  d.classList.remove('printing'); rememberPrint(); if (go || strip) await guarded(() => (strip ? printStrip() : printPicture()));
}
/** The finished picture as an image for paper: standard colors, and no more pixels than a printer can use. */
async function paperImage(c) { const url = URL.createObjectURL(await toBlob(c, 'image/jpeg', .97)), img = el('img', { src: url, alt: '' }); await img.decode(); return img; }
const inches = v => +v.toFixed(4) + 'in';
async function printPicture() {
  const p = printPlan(), k = Math.min(1, 720 / p.dpi), c = forPaper(flat(doc.w * k, doc.h * k, '#fff'), printSet.light / 100), out = mk(c.width, c.height, 'srgb'); cx(out).drawImage(c, 0, 0);
  const img = await paperImage(out); img.style = `left:${inches(p.x)};top:${inches(p.y)};width:${inches(p.w)};height:${inches(p.h)}`; await sendToPrinter(p.W, p.H, [img]);
}
/** One sheet with the same part of the picture at five brightnesses, each labelled with its setting. */
async function printStrip() {
  const p = printPlan(), tall = p.H >= p.W, n = STRIP.length, gap = .06, m = EDGE, [bw, bh] = tall ? [p.W - 2 * m, (p.H - 2 * m - gap * (n - 1)) / n] : [(p.W - 2 * m - gap * (n - 1)) / n, p.H - 2 * m], W = Math.round(bw * 300), H = Math.round(bh * 300);
  const k = Math.max(W / doc.w, H / doc.h), base = flat(Math.ceil(doc.w * k), Math.ceil(doc.h * k), '#fff'), kids = []; // the middle of the picture, cropped to the strip
  for (const [i, v] of STRIP.entries()) {
    const piece = mk(W, H); cx(piece).drawImage(base, (W - base.width) / 2, (H - base.height) / 2); const c = mk(W, H, 'srgb'); cx(c).drawImage(forPaper(piece, v), 0, 0);
    const img = await paperImage(c), x = m + (tall ? 0 : i * (bw + gap)), y = m + (tall ? i * (bh + gap) : 0); img.style = `left:${inches(x)};top:${inches(y)};width:${inches(bw)};height:${inches(bh)}`;
    kids.push(img, el('b', { textContent: `+${Math.round(v * 100)}`, style: `left:${inches(x)};top:${inches(y)}` }));
  }
  await sendToPrinter(p.W, p.H, kids); toast('Compare the strip with your screen in good light. Then set Brighten to the number that matches best.', 12000, ['Set it now', () => run('print')]);
}
/** Hand one page to the browser's print window. */
async function sendToPrinter(W, H, kids) {
  const page = $('#paper'), rule = el('style', { textContent: `@page { size: ${inches(W)} ${inches(H)}; margin: 0; }` }); page.style = `width:${inches(W)};height:${inches(H)}`; page.replaceChildren(...kids); document.head.append(rule);
  try { await pause(); await new Promise(ok => { addEventListener('afterprint', ok, { once: true }); print(); setTimeout(ok, 120000); }); } finally { rule.remove(); for (const i of page.querySelectorAll('img')) URL.revokeObjectURL(i.src); page.replaceChildren(); }
}
