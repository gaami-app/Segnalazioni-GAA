
/* Segnalazioni GAA — funzioni comuni del browser (app e dashboard) */
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));

/** Chiama una funzione dell'archivio (vedi api.js) e restituisce una Promise */
function run(fn, ...args) {
  if (!window.API || !API[fn]) return Promise.reject(new Error('Funzione non disponibile: ' + fn));
  try { return Promise.resolve(API[fn](...args)); } catch (e) { return Promise.reject(e); }
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Le targhe si mostrano sempre tutte attaccate, come sono salvate (es. GR408RD): così si cercano e si confrontano senza errori */
function prettyPlate(t) { return String(t || '').toUpperCase().replace(/\s+/g, ''); }

/** Targa disegnata come quella vera */
function plateHtml(t, h) {
  const txt = t ? esc(prettyPlate(t)) : 'SENZA TARGA';
  return `<span class="plate${t ? '' : ' noplate'}" style="--ph:${h || 30}px"><span class="eu">I</span><span class="tx">${txt}</span><span class="pr"></span></span>`;
}

const PLATE_RE = /[A-HJ-NPR-TV-Z]{2}[0-9]{3}[A-HJ-NPR-TV-Z]{2}/;
function normPlate(v) { return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10); }

function toast(msg, kind) {
  let wrap = $('.toast-wrap');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; wrap.setAttribute('role', 'status'); document.body.appendChild(wrap); }
  const t = document.createElement('div');
  t.className = 'toast glass';
  const color = kind === 'err' ? 'var(--crit)' : kind === 'ok' ? 'var(--ok)' : 'var(--amb)';
  t.innerHTML = `<span class="dot" style="background:${color}"></span><span></span>`;
  t.lastChild.textContent = msg;
  wrap.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, kind === 'err' ? 5000 : 3000);
}

function store(k, v) {
  try { if (v === undefined) return JSON.parse(localStorage.getItem('gaa.' + k)); if (v === null) localStorage.removeItem('gaa.' + k); else localStorage.setItem('gaa.' + k, JSON.stringify(v)); }
  catch (e) { return null; }
}

function fmtDate(s) {
  const d = new Date(String(s).replace(' ', 'T'));
  if (isNaN(d)) return String(s || '');
  return d.toLocaleString('it-IT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function ago(s) {
  const d = new Date(String(s).replace(' ', 'T')); if (isNaN(d)) return '';
  const m = Math.round((Date.now() - d) / 60000);
  if (m < 1) return 'adesso'; if (m < 60) return m + ' min fa';
  const h = Math.round(m / 60); if (h < 24) return h + ' h fa';
  const g = Math.round(h / 24); return g === 1 ? 'ieri' : g + ' giorni fa';
}


const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Molla (stile Apple: smorzamento ~ 1, risposta ~0.35 s) ---------- */
function spring({ from, to, velocity = 0, response = 0.35, damping = 1, onUpdate, onDone }) {
  if (reduceMotion()) { onUpdate(to); onDone && onDone(); return { stop() {} }; }
  const k = Math.pow(2 * Math.PI / response, 2), c = 4 * Math.PI * damping / response;
  let x = from, v = velocity, last = performance.now(), raf, stopped = false;
  function step(now) {
    if (stopped) return;
    const dt = Math.min(0.032, (now - last) / 1000); last = now;
    const a = -k * (x - to) - c * v; v += a * dt; x += v * dt;
    onUpdate(x);
    if (Math.abs(v) < 2 && Math.abs(x - to) < 0.5) { onUpdate(to); onDone && onDone(); return; }
    raf = requestAnimationFrame(step);
  }
  raf = requestAnimationFrame(step);
  return { stop() { stopped = true; cancelAnimationFrame(raf); }, get value() { return x; }, get velocity() { return v; } };
}

/* ---------- Pannello dal basso che segue il dito ---------- */
function Sheet(el, { onClose } = {}) {
  const panel = el.querySelector('.sheet');
  const scrim = el.querySelector('.scrim');
  let y = 0, anim = null, h = 0, drag = null;
  const set = v => { y = v; panel.style.transform = `translateY(${Math.max(v, -40)}px)`; scrim.style.opacity = String(Math.max(0, 1 - v / (h || 1))); };
  function open() {
    el.hidden = false; h = panel.offsetHeight; anim && anim.stop();
    set(h); anim = spring({ from: h, to: 0, response: 0.4, onUpdate: set });
    const f = panel.querySelector('[autofocus]'); f && setTimeout(() => f.focus(), 250);
  }
  function close(vel) {
    anim && anim.stop(); h = panel.offsetHeight;
    anim = spring({ from: y, to: h, velocity: vel || 0, response: 0.3, onUpdate: set, onDone: () => { el.hidden = true; onClose && onClose(); } });
  }
  const grab = panel.querySelector('.grab-zone') || panel;
  grab.addEventListener('pointerdown', e => {
    if (e.target.closest('input,textarea,select,button,a,.no-drag')) return;
    anim && anim.stop(); drag = { id: e.pointerId, y0: e.clientY - y, hist: [[e.timeStamp, e.clientY]], moved: false };
    grab.setPointerCapture(e.pointerId);
  });
  grab.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    let v = e.clientY - drag.y0;
    if (Math.abs(v - y) > 4) drag.moved = true;
    if (v < 0) v = -(40 * -v) / (40 + -v); // resistenza in alto
    set(v);
    drag.hist.push([e.timeStamp, e.clientY]); if (drag.hist.length > 5) drag.hist.shift();
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const hs = drag.hist, a = hs[0], b = hs[hs.length - 1];
    const vel = b[0] > a[0] ? (b[1] - a[1]) / ((b[0] - a[0]) / 1000) : 0;
    drag = null;
    const projected = y + (vel / 1000) * 0.998 / (1 - 0.998);
    if (projected > h * 0.5) close(vel); else { anim = spring({ from: y, to: 0, velocity: vel, response: 0.3, damping: 0.85, onUpdate: set }); }
  };
  grab.addEventListener('pointerup', end); grab.addEventListener('pointercancel', end);
  scrim.addEventListener('click', () => close());
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  return { open, close, el };
}

/* ---------------------------------------------------------------- scorri per eliminare + doppia conferma
   1) si scorre la riga verso sinistra (o si preme il cestino su computer) e compare "Elimina";
   2) premendo "Elimina" si apre la richiesta di conferma. Solo dopo il secondo sì si elimina. */
const ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
function swipeWrap(id, inner, canDelete) {
  if (!canDelete) return `<div class="sw-plain">${inner}</div>`;
  return `<div class="sw" data-swid="${esc(id)}"><div class="sw-act"><button type="button" class="sw-del" aria-label="Elimina">${ICON_TRASH}Elimina</button></div>` +
    `<div class="sw-item">${inner}</div><button type="button" class="sw-peek" aria-label="Elimina">${ICON_TRASH}</button></div>`;
}
function askConfirm({ title, text, ok = 'Elimina', no = 'Annulla' }) {
  return new Promise(res => {
    const el = document.createElement('div');
    el.className = 'ask'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="ask-box"><h3></h3><p></p><div class="ask-btns"><button type="button" class="ask-no"></button><button type="button" class="ask-yes"></button></div></div>`;
    el.querySelector('h3').textContent = title; el.querySelector('p').textContent = text;
    el.querySelector('.ask-no').textContent = no; el.querySelector('.ask-yes').textContent = ok;
    const done = v => { el.classList.remove('on'); setTimeout(() => el.remove(), 180); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(false); };
    el.onclick = e => { if (e.target === el) done(false); };
    el.querySelector('.ask-no').onclick = () => done(false);
    el.querySelector('.ask-yes').onclick = () => done(true);
    document.addEventListener('keydown', key);
    document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    setTimeout(() => el.querySelector('.ask-no').focus(), 30);
  });
}
/** Chiede la targa quando manca. Restituisce la targa scritta, '' per "invia senza targa", null per "torna indietro" */
function askTarga(n, completa) {
  return new Promise(res => {
    const el = document.createElement('div');
    el.className = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = `<div class="ask-box"><h3>Manca la targa</h3><p>${n > 1 ? `Scrivi la targa del veicolo delle ${n} foto.` : 'Scrivi la targa del veicolo.'} Senza targa la segnalazione resta "da completare" e non si unisce alle altre dello stesso veicolo.</p>
      <input class="ask-in" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="AB123CD" aria-label="Targa">
      <div class="ask-btns"><button type="button" class="ask-no">Invia senza targa</button><button type="button" class="ask-yes">Invia</button></div>
      <button type="button" class="ask-back">Torna alla segnalazione</button></div>`;
    const inp = el.querySelector('.ask-in'), yes = el.querySelector('.ask-yes');
    if (completa) { el.querySelector('p').textContent = 'Scrivi la targa del veicolo.'; el.querySelector('.ask-no').textContent = 'Annulla'; yes.textContent = 'Salva'; el.querySelector('.ask-back').remove(); }
    const done = v => { el.classList.remove('on'); setTimeout(() => el.remove(), 180); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    const vale = () => { const t = normPlate(inp.value); inp.value = t; yes.disabled = !/^[A-Z0-9]{5,10}$/.test(t); return t; };
    inp.addEventListener('input', vale);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !yes.disabled) done(vale()); });
    yes.onclick = () => { const t = vale(); if (!yes.disabled) done(t); };
    el.querySelector('.ask-no').onclick = () => done('');
    const back = el.querySelector('.ask-back'); if (back) back.onclick = () => done(null);
    el.onclick = e => { if (e.target === el) done(null); };
    document.addEventListener('keydown', key);
    document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    vale(); setTimeout(() => inp.focus(), 60);
  });
}
/** Chiede data e ora dello scatto quando la foto non le ha (né stampate né nel file). Restituisce una Date, o null per tornare indietro */
function askData(n) {
  return new Promise(res => {
    const el = document.createElement('div');
    el.className = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    const max = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    el.innerHTML = `<div class="ask-box"><h3>Quando è stata scattata?</h3><p>Non trovo la data ${n > 1 ? 'sulle foto' : 'sulla foto'}, né stampata né nel file. Scrivi giorno e ora dello scatto: serve per metterla nel mese giusto.</p>
      <input class="ask-in ask-dt" type="datetime-local" max="${max}" aria-label="Data e ora dello scatto">
      <div class="ask-btns"><button type="button" class="ask-no">Torna indietro</button><button type="button" class="ask-yes" disabled>Continua</button></div></div>`;
    const inp = el.querySelector('.ask-dt'), yes = el.querySelector('.ask-yes');
    const val = () => { const d = inp.value ? new Date(inp.value) : null; yes.disabled = !d || isNaN(d) || d.getTime() > Date.now() + 60000 || d.getFullYear() < 2015; return d; };
    const done = v => { el.classList.remove('on'); setTimeout(() => el.remove(), 180); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') done(null); };
    inp.addEventListener('input', val); inp.addEventListener('change', val);
    yes.onclick = () => { const d = val(); if (!yes.disabled) done(d); };
    el.querySelector('.ask-no').onclick = () => done(null);
    el.onclick = e => { if (e.target === el) done(null); };
    document.addEventListener('keydown', key);
    document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    setTimeout(() => inp.focus(), 60);
  });
}
function swipeDelete(container, { title, text, onDelete, confirm = true, done = 'Segnalazione eliminata' }) {
  const W = 96;
  const rubber = (o, d) => (o * d * 0.55) / (d + 0.55 * Math.abs(o));
  container.querySelectorAll('.sw').forEach(row => {
    if (row._sw) return; row._sw = true;
    const item = row.querySelector('.sw-item');
    let x = 0, sx = 0, sy = 0, base = 0, down = false, decided = false, horiz = false, moved = false, anim = null, hist = [];
    const set = v => { x = v; item.style.transform = v ? `translate3d(${v}px,0,0)` : ''; row.classList.toggle('sw-open', v < -4); };
    const to = (target, vel) => { if (anim) anim.stop(); anim = spring({ from: x, to: target, velocity: vel || 0, response: 0.32, damping: vel ? 0.86 : 1, onUpdate: set }); };
    row._close = () => to(0);
    const closeOthers = () => container.querySelectorAll('.sw.sw-open').forEach(o => { if (o !== row && o._close) o._close(); });
    item.addEventListener('pointerdown', e => {
      if (e.button) return;
      if (anim) anim.stop();
      down = true; decided = false; horiz = false; moved = false; sx = e.clientX; sy = e.clientY; base = x; hist = [[e.clientX, e.timeStamp]];
    });
    item.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!decided) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        decided = true; horiz = Math.abs(dx) > Math.abs(dy);
        if (horiz) { try { item.setPointerCapture(e.pointerId); } catch (er) { /* niente */ } closeOthers(); row.classList.add('sw-drag'); }
      }
      if (!horiz) return;
      moved = true;
      let v = base + dx;
      if (v > 0) v = rubber(v, 120);
      const max = row.clientWidth * 0.9;
      if (v < -max) v = -max - rubber(-v - max, 120);
      set(v);
      hist.push([e.clientX, e.timeStamp]); if (hist.length > 6) hist.shift();
    });
    const end = () => {
      if (!down) return; down = false; row.classList.remove('sw-drag');
      if (!horiz) return;
      const a = hist[0], b = hist[hist.length - 1], vel = b && a && b[1] > a[1] ? (b[0] - a[0]) / ((b[1] - a[1]) / 1000) : 0;
      const projected = x + (vel / 1000) * 0.99 / (1 - 0.99);
      if (x < -row.clientWidth * 0.55) { to(-W, vel); ask(); }          // scorsa fino in fondo: chiede subito conferma
      else if (projected < -W / 2) to(-W, vel);
      else to(0, vel);
    };
    item.addEventListener('pointerup', end); item.addEventListener('pointercancel', end);
    // un tocco su una riga aperta la chiude, e non apre la segnalazione
    row.addEventListener('click', e => {
      if (e.target.closest('.sw-del') || e.target.closest('.sw-peek')) return;
      if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; return; }   // fine di uno scorrimento: non è un tocco
      if (x < -4) { e.stopPropagation(); e.preventDefault(); to(0); }
    }, true);
    const ask = async () => {
      const yes = !confirm || await askConfirm({ title, text });
      if (!yes) return to(0);
      row.style.pointerEvents = 'none';
      try {
        await onDelete(row.dataset.swid);
        const h = row.offsetHeight;
        row.style.overflow = 'hidden';
        spring({ from: 1, to: 0, response: 0.3, onUpdate: p => { row.style.height = (h * p) + 'px'; row.style.opacity = p; row.style.marginTop = p < 0.05 ? '0' : ''; }, onDone: () => row.remove() });
        if (done) toast(done, 'ok');
      } catch (er) { row.style.pointerEvents = ''; to(0); toast(er.message, 'err'); }
    };
    row.querySelector('.sw-del').onclick = e => { e.stopPropagation(); ask(); };
    row.querySelector('.sw-peek').onclick = e => { e.stopPropagation(); closeOthers(); to(-W); };
  });
}

/* ---------------------------------------------------------------- foto a tutto schermo: pizzica per ingrandire, trascina per spostare,
   doppio tocco per ingrandire/tornare, X o trascina in giù (a foto non ingrandita) per chiudere */
function zoomFoto(src) {
  if (!src) return;
  const host = document.createElement('div');
  host.className = 'zv';
  host.innerHTML = '<img alt="Foto ingrandita"><button class="zv-x" type="button" aria-label="Chiudi">×</button><div class="zv-hint">Pizzica o tocca due volte per ingrandire</div>';
  const img = host.querySelector('img'); img.src = src;
  document.body.appendChild(host);
  requestAnimationFrame(() => host.classList.add('on'));
  let s = 1, x = 0, y = 0, dy = 0;
  const pts = new Map(); let start = null, lastTap = 0;
  const apply = (anim) => {
    img.style.transition = anim ? 'transform .28s cubic-bezier(.2,.9,.3,1)' : 'none';
    img.style.transform = `translate(${x}px, ${y + dy}px) scale(${s})`;
    host.style.background = `rgba(0,0,0,${s === 1 ? Math.max(.35, .94 - Math.abs(dy) / 500) : .94})`;
  };
  const limits = () => {                       // la foto ingrandita non esce dallo schermo
    const r = img.getBoundingClientRect(), w = r.width / s, h = r.height / s;
    const mx = Math.max(0, (w * s - innerWidth) / 2), my = Math.max(0, (h * s - innerHeight) / 2);
    x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
  };
  const close = () => { host.classList.remove('on'); setTimeout(() => host.remove(), 220); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  host.querySelector('.zv-x').onclick = e => { e.stopPropagation(); close(); };
  host.addEventListener('pointerdown', e => {
    if (e.target.closest('.zv-x')) return;
    host.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = Date.now();
    if (pts.size === 1 && now - lastTap < 280) {          // doppio tocco: ingrandisce dove tocchi, o torna normale
      if (s > 1) { s = 1; x = y = 0; } else { s = 2.5; x = (innerWidth / 2 - e.clientX) * 1.5; y = (innerHeight / 2 - e.clientY) * 1.5; limits(); }
      apply(true); lastTap = 0; start = null; return;
    }
    lastTap = now;
    const p = [...pts.values()];
    start = { s, x, y, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, cx: p.length > 1 ? (p[0].x + p[1].x) / 2 : p[0].x, cy: p.length > 1 ? (p[0].y + p[1].y) / 2 : p[0].y };
  });
  host.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.values()];
    if (p.length > 1 && start.d) {
      const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), cx = (p[0].x + p[1].x) / 2, cy = (p[0].y + p[1].y) / 2;
      s = Math.min(6, Math.max(1, start.s * d / start.d));
      x = start.x + (cx - start.cx); y = start.y + (cy - start.cy);
    } else if (start.s > 1) { x = start.x + (p[0].x - start.cx); y = start.y + (p[0].y - start.cy); limits(); }
    else dy = p[0].y - start.cy;                             // foto normale: trascinando in giù si chiude
    apply(false);
  });
  const end = e => {
    pts.delete(e.pointerId);
    if (pts.size) { const p = [...pts.values()][0]; start = { s, x, y, d: 0, cx: p.x - x + x, cy: p.y }; start.cx = p.x; return; }
    if (s <= 1.02) { s = 1; x = y = 0; if (Math.abs(dy) > 110) return close(); }
    dy = 0; limits(); apply(true); start = null;
  };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
}

/** Ingrandisce la foto DENTRO il suo riquadro: un tocco ingrandisce nel punto toccato, un altro torna normale;
    con due dita si regola, con un dito (se ingrandita) si sposta. Il riquadro è il genitore di img. */
function zoomRiquadro(img) {
  const box = img.parentElement; box.classList.add('zf');
  let s = 1, x = 0, y = 0, start = null, moved = false;
  const pts = new Map();
  const apply = anim => {
    const W = box.clientWidth, H = box.clientHeight, r = img.naturalWidth / img.naturalHeight || W / H;
    const w = Math.min(W, H * r), h = Math.min(H, W / r);            // la foto vista per intero dentro il riquadro
    const mx = Math.max(0, (w * s - W) / 2), my = Math.max(0, (h * s - H) / 2);
    x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
    img.style.transition = anim && !reduceMotion() ? 'transform .26s cubic-bezier(.2,.9,.3,1)' : 'none';
    img.style.transform = s > 1 ? `translate(${x}px,${y}px) scale(${s})` : '';
    box.classList.toggle('zf-on', s > 1);
  };
  const rel = (cx, cy) => { const r = box.getBoundingClientRect(); return { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 }; };
  const zoomA = (p, n, from) => { x = p.x - (from.p.x - from.x) * n / from.s; y = p.y - (from.p.y - from.y) * n / from.s; s = n; };
  const snap = () => {                                                // punto di partenza del gesto in corso
    const p = [...pts.values()], two = p.length > 1;
    start = p.length ? { s, x, y, d: two ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0,
      p: two ? rel((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2) : rel(p[0].x, p[0].y) } : null;
  };
  img.draggable = false;
  img.onpointerdown = e => {
    if (!pts.size) moved = false; else moved = true;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { img.setPointerCapture(e.pointerId); } catch (er) { /* niente */ }
    snap();
  };
  img.onpointermove = e => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.values()];
    if (p.length > 1 && start.d) {
      const n = Math.min(6, Math.max(1, start.s * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / start.d));
      zoomA(rel((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2), n, start); apply();
    } else {
      const c = rel(p[0].x, p[0].y);
      if (Math.hypot(c.x - start.p.x, c.y - start.p.y) > 8) moved = true;
      if (s > 1 && moved) { x = start.x + c.x - start.p.x; y = start.y + c.y - start.p.y; apply(); }
    }
  };
  const end = e => {
    if (!pts.delete(e.pointerId)) return;
    if (e.type === 'pointercancel') moved = true;
    if (!pts.size && !moved) { const c = rel(e.clientX, e.clientY); if (s > 1) { s = 1; x = y = 0; } else zoomA(c, 3, { s: 1, x: 0, y: 0, p: c }); apply(true); }
    snap();
  };
  img.onpointerup = end; img.onpointercancel = end;
  img.onload = () => { s = 1; x = y = 0; pts.clear(); apply(); };    // foto nuova: si riparte non ingrandita
}

/** Dove non c'è una riga da scorrere (scheda, mappa): la levetta si trascina fino in fondo verso destra, poi parte l'azione */
function slideDelete(host, onSlide, label = 'Scorri per eliminare') {
  host.classList.add('slide');
  host.innerHTML = `<span class="slide-fill"></span><span class="slide-txt"></span><button type="button" class="slide-knob">${ICON_TRASH}</button>`;
  host.querySelector('.slide-txt').textContent = label + ' ›';
  const knob = host.querySelector('.slide-knob'), fill = host.querySelector('.slide-fill'), txt = host.querySelector('.slide-txt');
  knob.setAttribute('aria-label', label);
  let x = 0, sx = 0, base = 0, max = 1, down = false, busy = false, anim = null;
  const set = v => {
    x = v; knob.style.transform = `translate3d(${v}px,0,0)`;
    fill.style.width = v > 0 ? (v + knob.offsetWidth + 4) + 'px' : '0';
    txt.style.opacity = String(Math.max(0, 1 - v / (max * 0.6)));
  };
  const to = (t, vel) => { if (anim) anim.stop(); anim = spring({ from: x, to: t, velocity: vel || 0, response: 0.3, damping: vel ? 0.86 : 1, onUpdate: set }); };
  const fire = async () => { if (busy) return; busy = true; try { await onSlide(); } finally { busy = false; to(0); } };
  knob.addEventListener('pointerdown', e => {
    if (e.button || busy) return;
    if (anim) anim.stop();
    down = true; sx = e.clientX; base = x; max = Math.max(1, host.clientWidth - knob.offsetWidth - 8);
    try { knob.setPointerCapture(e.pointerId); } catch (er) { /* niente */ }
  });
  knob.addEventListener('pointermove', e => { if (down) set(Math.min(max, Math.max(0, base + e.clientX - sx))); });
  knob.addEventListener('pointerup', () => { if (!down) return; down = false; if (x >= max * 0.9) { set(max); fire(); } else to(0); });
  knob.addEventListener('pointercancel', () => { down = false; to(0); });
  knob.addEventListener('click', e => { if (e.detail === 0) fire(); });   // tastiera: Invio chiede la conferma
}

/** Doppia conferma prima di eliminare una segnalazione (scheda e mappa) */
async function confermaElimina(chi) {
  if (!(await askConfirm({ title: 'Eliminare la segnalazione?', text: (chi ? chi + ' · ' : '') + 'Verrà tolta dall\'archivio e la foto andrà nel cestino di Drive (recuperabile per 30 giorni).' }))) return false;
  return askConfirm({ title: 'Sei sicuro?', text: 'Confermi l\'eliminazione? L\'operazione resta registrata nelle notifiche.', ok: 'Sì, elimina' });
}

/* ---------------------------------------------------------------- colore dell'app (resta scelto anche dopo il riavvio) */
const TEMI = [
  { id: 'blu', nome: 'Blu scuro', c1: '#0a1328', c2: '#f6a723', meta: '#070b14' },
  { id: 'bianco', nome: 'Bianco', c1: '#f3f5f9', c2: '#f2a01b', meta: '#f3f5f9' },
  { id: 'giallino', nome: 'Giallino', c1: '#fbf5e3', c2: '#ffcf6b', meta: '#fbf5e3' },
  { id: 'ardesia', nome: 'Ardesia', c1: '#eef1f5', c2: '#3b7bf0', meta: '#eef1f5' },
  { id: 'cielo', nome: 'Cielo', c1: '#edf5fb', c2: '#2b9ae0', meta: '#edf5fb' },
  { id: 'salvia', nome: 'Salvia', c1: '#eef3ef', c2: '#3aa168', meta: '#eef3ef' },
  { id: 'sabbia', nome: 'Sabbia', c1: '#f4f1ec', c2: '#c98a2e', meta: '#f4f1ec' }];
function coloreAttuale() { try { return localStorage.getItem('gaa-colore') || 'blu'; } catch (e) { return 'blu'; } }
function applicaColore(id) {
  const t = TEMI.find(x => x.id === id) || TEMI[0], h = document.documentElement;
  if (t.id === 'blu') { delete h.dataset.tema; delete h.dataset.colore; } else { h.dataset.tema = 'chiaro'; h.dataset.colore = t.id; }
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t.meta);
  try { localStorage.setItem('gaa-colore', t.id); } catch (e) { /* senza memoria vale solo per questa volta */ }
}
function luceAttuale() { try { return +(localStorage.getItem('gaa-luce') || 100); } catch (e) { return 100; } }
/** Luminosità dal 60 al 100%: un velo scuro sopra tutta la pagina, che non blocca i tocchi */
function applicaLuce(v) {
  v = Math.max(60, Math.min(100, +v || 100));
  document.documentElement.style.setProperty('--velo', String((100 - v) / 100));
  try { localStorage.setItem('gaa-luce', String(v)); } catch (e) { /* niente */ }
}
function scegliColore() {
  const el = document.createElement('div');
  el.className = 'ask'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="ask-box ask-colore" style="width:min(420px,100%)"><h3>Colore e luminosità</h3><p>Restano quelli scelti anche quando riapri l'app, su questo telefono o computer.</p><div class="temi"></div>
    <label class="luce"><span>Luminosità <b></b></span><input type="range" min="60" max="100" step="5" aria-label="Luminosità"></label>
    <div class="ask-btns"><button type="button" class="ask-yes">Fatto</button></div></div>`;
  const r = el.querySelector('.luce input'), lb = el.querySelector('.luce b');
  r.value = luceAttuale(); lb.textContent = r.value + '%';
  r.oninput = () => { applicaLuce(+r.value); lb.textContent = r.value + '%'; };
  const box = el.querySelector('.temi');
  const disegna = () => { const cur = coloreAttuale(); box.innerHTML = TEMI.map(t => `<button type="button" data-t="${t.id}" aria-pressed="${t.id === cur}"><span class="cam" style="background:${t.c1};--c2:${t.c2}"></span>${t.nome}</button>`).join(''); };
  disegna();
  box.onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; applicaColore(b.dataset.t); disegna(); };
  const done = () => { el.classList.remove('on'); setTimeout(() => el.remove(), 180); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') done(); };
  el.onclick = e => { if (e.target === el) done(); };
  el.querySelector('.ask-yes').onclick = done;
  document.addEventListener('keydown', key);
  document.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
}
