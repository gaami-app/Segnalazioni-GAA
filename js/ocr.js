
/* Segnalazioni GAA — lettura foto (comune ad app e dashboard): immagini, timbro, targa */
function readAsDataURL(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Foto non leggibile')); r.readAsDataURL(file); }); }
async function loadImage(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) { const img = new Image(); img.src = URL.createObjectURL(file); await img.decode(); return img; }
}

async function smallThumb(file) {
  const img = await loadImage(file), ts = 200 / Math.max(img.width, img.height);
  const t = document.createElement('canvas'); t.width = Math.round(img.width * ts); t.height = Math.round(img.height * ts);
  t.getContext('2d').drawImage(img, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', .7);
}


const pad2 = n => String(n).padStart(2, '0');
function toLocalInput(d) { return d && !isNaN(d) ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}` : ''; }
/* ---------------------------------------------------------------- lettura del timbro (OCR gratuito)
   Provato su foto vere di Timestamp Camera: il timbro è bianco, in alto o in basso a destra.
   La targa NON si legge dalla foto intera: dava falsi positivi (es. "Monte Rosa 119" letto come targa).
   La targa la scrive l'operatore; in dashboard arriva dal nome del file o da "Analizza con AI". */
let ocrText = null;
async function ocrWorkers() {
  if (!window.Tesseract) return false;
  if (!ocrText) {
    try { ocrText = await Tesseract.createWorker('ita'); } catch (e) { ocrText = await Tesseract.createWorker('eng'); }
    await ocrText.setParameters({ tessedit_pageseg_mode: '6' });
  }
  return true;
}
/* Ritaglia una zona (in frazioni della foto), la porta alla larghezza "larg" e,
   se c'è una soglia, tiene solo i pixel bianchi/grigi chiari (il testo del timbro) come nero su bianco. */
function canvasOf(img, x0, y0, x1, y1, larg, soglia, ingrossa) {
  const sx = Math.round(img.width * x0), sy = Math.round(img.height * y0);
  const sw = Math.round(img.width * (x1 - x0)), sh = Math.round(img.height * (y1 - y0));
  const W = larg, H = Math.max(1, Math.round(sh * larg / sw)), c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!soglia) { g.filter = 'grayscale(1) contrast(1.5)'; g.drawImage(img, sx, sy, sw, sh, 0, 0, W, H); return c; }
  g.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H), a = d.data, nero = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < a.length; i += 4, p++) {
    const mx = Math.max(a[i], a[i + 1], a[i + 2]), mn = Math.min(a[i], a[i + 1], a[i + 2]);
    nero[p] = mn > soglia && mx - mn < 35 ? 1 : 0;
  }
  let fin = nero;
  if (ingrossa) {                       // ingrossa il testo di 1 pixel: lettere più piene
    fin = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = 0;
      for (let dy = -1; dy <= 1 && !v; dy++) for (let dx = -1; dx <= 1 && !v; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < H && xx >= 0 && xx < W && nero[yy * W + xx]) v = 1;
      }
      fin[y * W + x] = v;
    }
  }
  for (let i = 0, p = 0; i < a.length; i += 4, p++) { const v = fin[p] ? 0 : 255; a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  return c;
}
const MESI = { gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12, die: 12, dlc: 12, jan: 1, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, dec: 12 };
function parseStamp(text) {
  const t = String(text || '').replace(/[|“”‘’"«»]/g, ' ');
  let d = null, m;
  const time = t.match(/\b([01]?\d|2[0-3])[:.;]([0-5]\d)(?:[:.;]([0-5]\d))?\b/);
  if ((m = t.match(/\b(20\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/))) d = [m[1], m[2], m[3]];
  else if ((m = t.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/))) d = [m[3].length === 2 ? '20' + m[3] : m[3], m[2], m[1]];
  else if ((m = t.match(/(\d{1,2})[\s.:,]+([a-zA-Z]{3})[a-z]*[\s.:,;]+(20\d{2})/)) && MESI[m[2].toLowerCase()]) d = [m[3], MESI[m[2].toLowerCase()], m[1].slice(-2)];
  else if ((m = t.match(/\b([a-zA-Z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/)) && MESI[m[1].toLowerCase()]) d = [m[3], MESI[m[1].toLowerCase()], m[2]];
  let date = null;
  if (d) {
    date = new Date(+d[0], +d[1] - 1, +d[2], time ? +time[1] : 12, time ? +time[2] : 0, time && time[3] ? +time[3] : 0);
    if (isNaN(date) || date.getDate() !== +d[2] || date > new Date(Date.now() + 36e5) || date.getFullYear() < 2015) date = null;
  }
  // luogo: la riga della via (da "Via ..." in poi) e quella con il CAP; si tolgono i residui ai bordi
  const KW = /\b(via|viale|v\.le|piazza|p\.za|piazzale|corso|c\.so|largo|strada|vicolo|alzaia|bastioni|ss|sp)[\s\-.]+[A-Za-zÀ-ú]/i;
  const pick = [];
  for (const raw of t.split(/\n+/)) {
    if (/\d{1,2}[:.;]\d{2}/.test(raw)) continue;
    let s = null, k;
    if ((k = raw.match(KW))) s = raw.slice(k.index).replace(/^(\w+)[\-.]+/, '$1 ');
    else if ((k = raw.match(/\b\d{5}\s+[A-ZÀ-Ú][a-zà-ú']+/))) s = raw.slice(k.index);
    else if (/\bmilano\b/i.test(raw)) s = raw.slice(raw.search(/milano/i));
    if (s && (s.match(/[A-Za-zÀ-ú]/g) || []).length >= 5) pick.push(s.replace(/[^\wÀ-ú'\/., ]/g, ' ').replace(/\s{2,}/g, ' ').replace(/[\s.,]+$/, '').replace(/\s+\S$/, '').trim());
    if (pick.length === 2) break;
  }
  return { date, addr: pick.join(', ').slice(0, 160) };
}
/* Prove in ordine, ci si ferma appena data e luogo sono trovati: [x0, y0, x1, y1, larghezza, soglia, ingrossa] */
const STAMP_TRIES = [
  [0, 0, 1, .22, 1600, 240, 1],        // timbro in alto
  [.38, .8, 1, 1, 1600, 240, 1],       // timbro in basso a destra (evita la mappa in basso a sinistra)
  [.38, .8, 1, 1, 1600, 225, 1],
  [.3, .72, 1, 1, 1800, 200, 0],
  [.3, .72, 1, 1, 1800, 170, 0],
  [0, 0, 1, .32, 2000, 0, 0],          // ultime prove: fasce intere in grigio
  [0, .62, 1, 1, 2000, 0, 0]
];
async function readPhoto(file) {
  // Più prove: una data si accetta subito solo se due prove la leggono uguale (evita date sbagliate);
  // se nessuna è confermata si prende la più frequente. L'operatore la controlla comunque prima di inviare.
  const out = { targa: '', date: null, addr: '' };
  try {
    if (!(await ocrWorkers())) return out;
    const img = await loadImage(file), voti = {};
    let best = null, indirizzi = [];
    for (const t of STAMP_TRIES) {
      const s = await ocrText.recognize(canvasOf(img, ...t));
      const r = parseStamp(s.data.text);
      if (r.date) {
        const k = r.date.getTime();
        voti[k] = (voti[k] || 0) + 1;
        if (!best || voti[k] > voti[best]) best = k;
      }
      if (r.addr) indirizzi.push(r.addr);
      const completo = indirizzi.some(x => x.indexOf(', ') > 0);
      if (best && voti[best] >= 2 && completo) break;
    }
    if (best) out.date = new Date(+best);
    out.addr = indirizzi.find(x => x.indexOf(', ') > 0) || indirizzi[0] || '';
  } catch (e) { /* la lettura è solo un aiuto */ }
  return out;
}


/* ---------------------------------------------------------------- lettura della targa
   Cerca nella foto le bande blu della targa italiana (a sinistra "I" con le stelle, a destra anno/provincia),
   ritaglia la parte bianca in mezzo e legge solo lettere e numeri. Si accetta SOLO il formato AA 000 AA:
   così scritte come "Monte Rosa 119" non vengono mai scambiate per una targa. È una proposta: l'operatore la controlla. */
let ocrTarga = null;
async function ocrTargaWorker() {
  if (!window.Tesseract) return null;
  if (!ocrTarga) {
    ocrTarga = await Tesseract.createWorker('eng');
    await ocrTarga.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: 'ABCDEFGHJKLMNPRSTVWXYZ0123456789' });
  }
  return ocrTarga;
}
const T_LETT = { '0': 'D', '1': 'L', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '7': 'T', '8': 'B', 'O': 'D', 'Q': 'D', 'U': 'V', 'I': 'L' };
const T_NUM = { 'O': '0', 'D': '0', 'Q': '0', 'U': '0', 'I': '1', 'L': '1', 'T': '7', 'Z': '2', 'S': '5', 'B': '8', 'G': '6', 'A': '4' };
/** Testo letto -> targa italiana AA000AA, correggendo le lettere/cifre che si confondono a seconda della posizione */
function targaDaTesto(t) {
  const s = String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (let i = 0; i + 7 <= s.length; i++) {
    const w = s.slice(i, i + 7).split('');
    let corr = 0;
    const fix = w.map((c, k) => { const lett = k < 2 || k > 4, ok = lett ? /[A-HJ-NPR-TV-Z]/.test(c) : /\d/.test(c); if (ok) return c; corr++; return (lett ? T_LETT : T_NUM)[c] || c; }).join('');
    // al massimo 2 caratteri corretti: con più correzioni è più probabile una scritta qualsiasi che una targa
    if (corr <= 2 && /^[A-HJ-NPR-TV-Z]{2}\d{3}[A-HJ-NPR-TV-Z]{2}$/.test(fix)) return fix;
  }
  return '';
}
/** Zone della foto che sembrano una targa: due bande blu alla stessa altezza con il bianco in mezzo */
function zoneTarga(img) {
  const W = Math.min(900, img.width), H = Math.round(img.height * W / img.width), sc = img.width / W;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  const a = g.getImageData(0, 0, W, H).data, blu = new Uint8Array(W * H), lum = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < a.length; i += 4, p++) {
    const r = a[i], gg = a[i + 1], b = a[i + 2];
    blu[p] = b > 70 && b > r + 45 && b > gg + 15 ? 1 : 0;
    lum[p] = (r * 3 + gg * 6 + b) / 10;
  }
  // macchie blu (componenti connesse)
  const seen = new Uint8Array(W * H), blobs = [], st = [];
  for (let p0 = 0; p0 < W * H; p0++) {
    if (!blu[p0] || seen[p0]) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0; st.push(p0); seen[p0] = 1;
    while (st.length) {
      const p = st.pop(), x = p % W, y = (p / W) | 0; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - W, p + W]) if (q >= 0 && q < W * H && blu[q] && !seen[q] && Math.abs((q % W) - x) <= 1) { seen[q] = 1; st.push(q); }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (h >= 7 && w >= 3 && w / h > 0.18 && w / h < 0.9 && n > w * h * 0.45) blobs.push({ x0, y0, x1, y1, w, h });
  }
  const bianco = (x0, y0, x1, y1) => { let s = 0, k = 0; for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { s += lum[y * W + x] > 150 ? 1 : 0; k++; } return k ? s / k : 0; };
  const zone = [];
  blobs.forEach(L => {
    // banda destra alla stessa altezza, a 3,2–5,8 volte l'altezza
    const R = blobs.find(B => B !== L && B.x0 > L.x1 && Math.abs(B.h - L.h) < L.h * 0.35 && Math.abs(B.y0 - L.y0) < L.h * 0.3 && (B.x0 - L.x0) / L.h > 3.2 && (B.x0 - L.x0) / L.h < 5.8);
    const xa = L.x1 + 1, xb = R ? R.x0 - 1 : Math.min(W - 1, Math.round(L.x0 + 4.3 * L.h)), ya = L.y0, yb = L.y1;
    if (xb - xa < L.h * 2.2) return;
    const w = bianco(xa, ya, xb, yb);
    if (w < 0.35) return;
    zone.push({ x0: xa * sc, y0: ya * sc, x1: xb * sc, y1: yb * sc, voto: (R ? 2 : 1) + w });
  });
  return zone.sort((p, q) => q.voto - p.voto).slice(0, 4);
}
/** Targa letta da una foto: { targa } oppure { targa: '' } */
async function leggiTarga(file) {
  try {
    const w = await ocrTargaWorker(); if (!w) return { targa: '' };
    const img = await loadImage(file), voti = {};
    for (const z of zoneTarga(img)) {
      const pad = (z.y1 - z.y0) * 0.08;
      for (const soglia of [0, 115]) {
        const c = document.createElement('canvas'), sw = z.x1 - z.x0, sh = z.y1 - z.y0 + 2 * pad, H = 90, W = Math.round(sw * H / sh);
        c.width = W + 20; c.height = H + 20;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.filter = 'grayscale(1) contrast(1.6)';
        g.drawImage(img, z.x0, Math.max(0, z.y0 - pad), sw, sh, 10, 10, W, H);
        if (soglia) { const d = g.getImageData(0, 0, c.width, c.height), a = d.data; for (let i = 0; i < a.length; i += 4) { const v = a[i] < soglia ? 0 : 255; a[i] = a[i + 1] = a[i + 2] = v; } g.putImageData(d, 0, 0); }
        const t = targaDaTesto((await w.recognize(c)).data.text);
        if (t) { voti[t] = (voti[t] || 0) + 1; if (voti[t] >= 2) return { targa: t }; }
      }
    }
    const best = Object.keys(voti).sort((p, q) => voti[q] - voti[p])[0];
    return { targa: best || '' };
  } catch (e) { return { targa: '' }; }
}
if (typeof module !== 'undefined') module.exports = { targaDaTesto };
