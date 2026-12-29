// iPhone photos carry a hidden second picture, a "gain map", saying how much brighter than normal white each spot should glow. The Photos
// app uses it on screens that can do that (HDR), so skies and lights look brighter there than in the ordinary version other
// apps show. This finds the gain map and uses it to brighten an ordinary picture the same way, as far as normal white allows.

/**
 * Find a photo's gain map. Returns null, or { note: what kind it is and how strong, get(): loads its picture }.
 * Apple's own kind, Adobe's and Google's, and the ISO standard one are understood.
 */
function findGain(b, m, heic) {
  try { return heic ? heicGain(heic, m) : m.extras ? jpegGain(b, m) : null; } catch (e) { console.error(e); return null; } // only an extra: never stop a photo from opening
}
function jpegGain(b, m) {
  const t = b.subarray(m.extras), v = new DataView(t.buffer, t.byteOffset, t.byteLength), le = t[0] === 0x49, list = exifList(t, v, le, v.getUint32(4, le)).get(0xb002)?.bytes; if (!list) return null;
  const d = new DataView(list.buffer), o = m.exif ? exifNumber(openExif(m.exif).main.get(0x0112), openExif(m.exif).le) : 1;
  for (let i = 16; i + 16 <= list.length; i += 16) {
    const at = m.extras + d.getUint32(i + 8, le), pic = b.slice(at, at + d.getUint32(i + 4, le)); if (pic[0] !== 0xff || pic[1] !== 0xd8) continue; let xmp = '', iso = null;
    for (const q of jpegParts(pic)) { const tag = chars(pic, q.at, 29); if (q.id === 0xe1 && tag.startsWith('http://ns.adobe.com/xap/1.0/')) xmp = new TextDecoder().decode(pic.subarray(q.at + 29, q.end)); if (q.id === 0xe2 && tag.startsWith('urn:iso:std:iso:ts:21496:-1\0')) iso = pic.slice(q.at + 28, q.end); }
    const curve = gainCurve(xmp, iso, m.exif); if (curve) return { curve, get: async () => { const img = await createImageBitmap(new Blob([pic]), { colorSpaceConversion: 'none', imageOrientation: 'none' }), c = mk(img.width, img.height, 'srgb'); cx(c).drawImage(img, 0, 0); return upright(c, o, 'srgb'); } }; // it lies the way the camera held it, like the photo inside the file
  }
  return null;
}
function heicGain(f, m) {
  for (const it of f.items.values()) {
    const kind = f.prop(it, 'auxC'); if (!kind || !it.refs.auxl?.includes(f.main.id) || !chars(f.b, kind.at + 4, 60).startsWith('urn:com:apple:photo:2020:aux:hdrgainmap\0')) continue;
    const note = [...f.items.values()].find(q => q.type === 'mime' && q.refs.cdsc?.includes(it.id)), curve = gainCurve('HDRGainMap ' + (note ? new TextDecoder().decode(f.data(note)) : ''), null, m.exif);
    return { curve, get: async () => { let c = await heicPicture(f, it, 'srgb'); const turn = f.prop(f.main, 'irot'); if (turn && !f.prop(it, 'irot')) c = upright(c, [1, 8, 3, 6][f.b[turn.at] & 3], 'srgb'); return c; } };
  }
  return null;
}
/** How many times brighter each of the 256 gain map values makes a spot. */
function gainCurve(xmp, iso, exif) {
  const table = fn => Float32Array.from({ length: 256 }, (_, i) => fn(i / 255)), find = k => { const q = new RegExp(`${k}(?:="|>(?:\\s*<rdf:Seq>\\s*<rdf:li>)?)\\s*(-?[\\d.]+(?:e-?\\d+)?)`, 'i').exec(xmp); return q ? +q[1] : NaN; };
  if (/HDRGainMap/.test(xmp)) { const room = find('HDRGainMapHeadroom') || appleHeadroom(exif) || 4, light = v => (v < .081 ? v / 4.5 : ((v + .099) / 1.099) ** (1 / .45)); return room > 1.01 ? table(v => 1 + (room - 1) * light(v)) : null; }
  let lo, hi, gamma;
  if (/hdrgm:GainMapMax/.test(xmp)) { hi = find('hdrgm:GainMapMax'); lo = find('hdrgm:GainMapMin') || 0; gamma = find('hdrgm:Gamma') || 1; if (/BaseRenditionIsHDR="?True/i.test(xmp)) return null; }
  else if (iso?.length > 36) { // the standard's own binary form: whole numbers, each with a divisor
    const v = new DataView(iso.buffer), one = iso[4] & 8, low = one ? 17 : 21, den = v.getUint32(5); [lo, hi, gamma] = one ? [0, 4, 8].map(o => v.getInt32(low + o) / den) : [0, 8, 16].map(o => v.getInt32(low + o) / v.getUint32(low + o + 4));
  }
  return hi > .05 && gamma > 0 ? table(v => 2 ** (lo + (hi - lo) * v ** (1 / gamma))) : null;
}
/** Apple's headroom: how many times brighter than white the photo's highlights may get, from two numbers in the maker's notes. */
function appleHeadroom(exif) {
  const x = exif && openExif(exif), note = x?.shot.get(0x927c)?.bytes; if (!note || !chars(note, 0, 9).startsWith('Apple iOS')) return NaN;
  const list = exifList(note, new DataView(note.buffer), false, 14), a = exifNumber(list.get(33), false), g = exifNumber(list.get(48), false); if (!(a >= 0 && g >= 0)) return NaN;
  const stops = a < 1 ? (g <= .01 ? -20 * g + 1.8 : -.101 * g + 1.601) : g <= .01 ? -70 * g + 3 : -.303 * g + 2.303; return 2 ** Math.max(0, stops);
}

/** A copy of picture c with its lights turned up the way the gain map asks. Bright spots ease toward white instead of going past it, so clouds keep their shape. */
function brightened(c, map, curve) {
  const { width: w, height: h } = c, out = mk(w, h, c._cs), g = cx(out), gain = mk(w, h, 'srgb'), q = cx(gain); q.imageSmoothingQuality = 'high'; q.drawImage(map, 0, 0, w, h);
  const light = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }), STEPS = 8192, code = Uint8ClampedArray.from({ length: STEPS + 1 }, (_, i) => { const v = i / STEPS; return Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)); });
  for (let y = 0; y < h; y += 512) { // in strips, to go easy on memory
    const n = Math.min(512, h - y), img = cx(c).getImageData(0, y, w, n), d = img.data, k = cx(gain).getImageData(0, y, w, n).data;
    for (let i = 0; i < d.length; i += 4) {
      const ask = curve[k[i]]; if (ask <= 1) continue; const r = light[d[i]], e = light[d[i + 1]], b = light[d[i + 2]], top = Math.max(r, e, b);
      const by = (ask - top) / (1 + top * (ask - 2)); // close to what's asked in darker spots, less and less toward white, which stays white
      d[i] = code[Math.min(STEPS, Math.round(r * by * STEPS))]; d[i + 1] = code[Math.min(STEPS, Math.round(e * by * STEPS))]; d[i + 2] = code[Math.min(STEPS, Math.round(b * by * STEPS))];
    }
    g.putImageData(img, 0, y);
  }
  return out;
}

/** The brighter version, or null if it can't be made: that should never stop a photo from opening. */
async function lifted(c, gain) { try { return brightened(c, await gain.get(), gain.curve); } catch (e) { console.error(e); return null; } }

/* ---------- offering it ---------- */
const HDR_KEY = 'photo-editor-match-photos'; // remembers the last choice
const wantsMatch = () => { try { return localStorage.getItem(HDR_KEY) === 'yes'; } catch { return false; } };
const setMatch = on => { try { localStorage.setItem(HDR_KEY, on ? 'yes' : 'no'); } catch { /* asked again next time */ } };
let hdrPhoto = null; // the photo just opened, if it has a gain map: { id: its layer, plain, bright, gain }
/** Switch the photo between the ordinary version and the brighter one, as long as its pixels haven't been edited. */
async function matchPhotos(on) {
  const h = hdrPhoto, l = h && doc?.layers.find(q => q.id === h.id), from = on ? h?.plain : h?.bright; if (!l || l.canvas !== from || from._v !== h.ver) return toast('This photo has been edited since it was opened. Open it again to change its brightness this way.', 6000);
  await guarded(async () => { h.bright ??= brightened(h.plain, await h.gain.get(), h.gain.curve); if (doc?.layers.includes(l) && l.canvas === from) act(on ? 'Match Photos brightness' : 'Standard brightness', () => { l.canvas = on ? h.bright : h.plain; }); });
}
const canMatch = () => { const l = hdrPhoto && doc?.layers.find(q => q.id === hdrPhoto.id); return !!l && [hdrPhoto.plain, hdrPhoto.bright].includes(l.canvas) && l.canvas._v === hdrPhoto.ver; };
const isMatched = () => canMatch() && doc.layers.find(q => q.id === hdrPhoto.id).canvas === hdrPhoto.bright;
async function toggleMatch(on = !isMatched()) { setMatch(on); await matchPhotos(on); }
/** After opening an HDR photo: say why it can look different from Photos, with a button to change it. */
function offerMatch() {
  if (isMatched()) toast('This is an HDR photo. Its bright parts were lifted to look closer to the Photos app.', 12000, ['Use standard version', () => toggleMatch(false)]);
  else if (canMatch()) toast('This is an HDR photo. The Photos app makes its bright parts glow, so it can look flatter here.', 12000, ['Match Photos', () => toggleMatch(true)]);
}
