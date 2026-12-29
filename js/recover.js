// Crash recovery: unsaved work is copied to this browser's own storage a few seconds after each change, so a crash, a closed
// tab or a flat battery doesn't lose it. The copy is deleted once the project is saved, or when you choose to let it go.

const KEEP = 3, QUIET = 4000, LONGEST = 45000; // how many unsaved pictures to hold on to, how long to wait after the last change, and the longest to put it off while someone keeps working
const sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; // this tab's copy
let db = null, recoverTimer = null, waitingSince = 0, copying = false, copiedAt = null; const stored = new Map(); // pictures already in storage: blob → key
const ask1 = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = t => new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
async function openDb() {
  if (db) return db; const r = indexedDB.open('photo-editor', 1); r.onupgradeneeded = () => { r.result.createObjectStore('work', { keyPath: 'id' }); r.result.createObjectStore('pixels'); }; db = await ask1(r); db.onversionchange = db.onclose = () => { db?.close(); db = null; }; return db;
}
/** Hold a lock while this tab is open, so another tab can tell a picture that's still being edited from one left behind. */
const alive = id => `photo-editor ${id}`; try { navigator.locks?.request(alive(sessionId), () => new Promise(() => {})).catch(() => {}); } catch { /* then times are used instead */ }
async function openElsewhere() { try { return new Set((await navigator.locks.query()).held.map(l => l.name)); } catch { return new Set(); } }

/** Called after every change: make a copy once things have been quiet for a moment. */
function queueRecovery(atLeast = 0) {
  clearTimeout(recoverTimer); recoverTimer = null; if (!doc || !dirty) { waitingSince = 0; return; } waitingSince ||= Date.now();
  recoverTimer = setTimeout(() => { recoverTimer = null; saveRecovery(); }, Math.max(atLeast, Math.min(QUIET, waitingSince + LONGEST - Date.now())));
}
async function saveRecovery() {
  if (copying) return; if (!doc || !dirty || copiedAt === history.past.at(-1)) { waitingSince = 0; return; } if (stroke || drag || textEdit || saving) return queueRecovery(400);
  const here = doc, at = history.past.at(-1); copying = true; waitingSince = 0;
  try { await copyWork(here); } catch (e) { console.warn('Couldn\'t keep a recovery copy:', e); } finally { copying = false; copiedAt = at; } // after a failure, wait for the next change before trying again
  if (doc !== here || !dirty) { forgetRecovery(); queueRecovery(); } else if (copiedAt !== history.past.at(-1)) queueRecovery();
}
async function copyWork(here) {
  const { head, blobs } = await packProject(), k = Math.min(1, 320 / Math.max(here.w, here.h)); if (doc !== here || !dirty) return;
  const thumb = await toBlob(flat(here.w * k, here.h * k, '#fff', 'srgb'), 'image/jpeg', .8); if (doc !== here || !dirty) return;
  const t = (await openDb()).transaction(['work', 'pixels'], 'readwrite'), done = finished(t), work = t.objectStore('work'), pixels = t.objectStore('pixels');
  if (!await ask1(work.getKey(sessionId))) stored.clear(); // nothing there yet, or another tab took it over: write everything
  const keys = blobs.map(b => stored.get(b) || `${sessionId}/${nextId++}`);
  blobs.forEach((b, i) => { if (!stored.has(b)) pixels.put(b, keys[i]); }); for (const [b, key] of stored) if (!blobs.includes(b)) pixels.delete(key); // only what changed is written again
  work.put({ id: sessionId, time: Date.now(), head, keys, thumb }); await done; stored.clear(); blobs.forEach((b, i) => stored.set(b, keys[i]));
}
async function dropRecovery(id) {
  try { const t = (await openDb()).transaction(['work', 'pixels'], 'readwrite'); t.objectStore('work').delete(id); t.objectStore('pixels').delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`)); await finished(t); } catch (e) { console.warn(e); }
}
/** The picture is safe elsewhere, or not wanted: delete this tab's copy. */
function forgetRecovery() { clearTimeout(recoverTimer); recoverTimer = copiedAt = null; if (copying) return; stored.clear(); dropRecovery(sessionId); }

/** On the opening screen, offer unsaved work left behind by an earlier session. */
async function showRecovery() {
  const box = $('#recover'); box.hidden = true; let list = []; try { list = await ask1((await openDb()).transaction('work').objectStore('work').getAll()); } catch { return; }
  const busy = await openElsewhere(); list = list.filter(w => w.id !== sessionId && !busy.has(alive(w.id))).sort((a, b) => b.time - a.time); for (const w of list.splice(KEEP)) dropRecovery(w.id); if (!list.length || doc) return;
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} minute${m > 1 ? 's' : ''} ago` : m < 1440 ? `${Math.round(m / 60)} hour${m >= 90 ? 's' : ''} ago` : new Date(t).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }); };
  box.replaceChildren(el('h2', { textContent: 'Unsaved work' }), el('ul', {}, ...list.map(w => { const url = URL.createObjectURL(w.thumb); return el('li', {}, el('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }), el('span', {}, el('b', { textContent: w.head.name }), el('small', { textContent: `Last changed ${ago(w.time)}` })), el('button', { className: 'primary', textContent: 'Open', onclick: () => restoreWork(w) }), el('button', { textContent: 'Delete', onclick: async () => { if (await ask('Delete this unsaved work?', `Your changes to "${w.head.name}" will be gone for good.`, 'Delete')) { await dropRecovery(w.id); showRecovery(); } } })); })));
  box.hidden = false;
}
async function restoreWork(w) {
  await guarded(async () => {
    const pixels = (await openDb()).transaction('pixels').objectStore('pixels'), blobs = await Promise.all(w.keys.map(k => ask1(pixels.get(k)))); if (blobs.some(b => !b)) throw new Error('That unsaved work is incomplete, so it can\'t be opened.');
    await openProject(w.head, i => blobs[i]); dirty = true; await saveRecovery(); if (stored.size) dropRecovery(w.id); toast('Your unsaved work is back. Save the project to keep it.', 6000); // the old copy goes only once there's a new one
  });
}
