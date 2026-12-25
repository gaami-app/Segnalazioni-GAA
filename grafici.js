
/* Segnalazioni GAA — grafici della dashboard (SVG disegnati a mano, con suggerimenti al passaggio del mouse) */
const AMB = '#f6a723';
const DONUT_COLORS = { 'Fuori regione': '#338ced', 'Milano': '#e76624', 'Altri comuni lombardi': '#9887ef', 'Non indicato': '#5b6478' };

function tipFor(host) {
  let t = host.querySelector('.tip');
  if (!t) { t = document.createElement('div'); t.className = 'tip glass-dark'; host.appendChild(t); }
  return t;
}
function showTip(host, x, y, title, sub) {
  const t = tipFor(host); t.innerHTML = `${esc(sub)}<b>${esc(title)}</b>`;
  t.style.left = x + 'px'; t.style.top = (y - 8) + 'px'; t.style.opacity = 1;
}
function hideTip(host) { const t = host.querySelector('.tip'); if (t) t.style.opacity = 0; }

/** Barre verticali: segnalazioni al giorno */
function chartDays(host, days) {
  const W = 680, H = 230, padL = 30, padB = 22;
  const max = Math.max(5, ...days.map(d => d.n));
  const step = Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
  const top = Math.ceil(max / step) * step;
  const bw = (W - padL) / days.length, y = v => (H - padB) - v / top * (H - padB - 6);
  let g = '';
  for (let v = 0; v <= top; v += step) g += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" style="stroke:rgba(var(--fg),${v ? .07 : .2})"/><text class="axis" x="${padL - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const bars = days.map((d, i) => {
    const x = padL + i * bw + 1.5, w = Math.max(2, bw - 3), h = (H - padB) - y(d.n);
    const r = Math.min(4, w / 2, h);
    return `<path data-i="${i}" style="--k:${i}" d="M${x} ${H - padB} V${y(d.n) + r} q0 -${r} ${r} -${r} h${w - 2 * r} q${r} 0 ${r} ${r} V${H - padB}Z" fill="${AMB}" opacity=".85"/>`;
  }).join('');
  const every = Math.ceil(days.length / 6);
  const xl = days.map((d, i) => i % every === 0 || i === days.length - 1 ? `<text class="axis" x="${padL + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${new Date(d.giorno + 'T12:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</text>` : '').join('');
  const hits = days.map((d, i) => `<rect data-i="${i}" x="${padL + i * bw}" y="0" width="${bw}" height="${H - padB}" fill="transparent"/>`).join('');
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Segnalazioni al giorno">${g}${bars}${xl}${hits}</svg>`;
  const svg = host.querySelector('svg');
  svg.addEventListener('pointermove', e => {
    const i = e.target.dataset && e.target.dataset.i; if (i === undefined) return hideTip(host);
    const d = days[i], r = svg.getBoundingClientRect(), s = r.width / W;
    $$('path[data-i]', svg).forEach(p => p.setAttribute('opacity', p.dataset.i === i ? '1' : '.55'));
    showTip(host, (padL + i * bw + bw / 2) * s, y(d.n) * s, d.n + (d.n === 1 ? ' segnalazione' : ' segnalazioni'),
      new Date(d.giorno + 'T12:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'long' }));
  });
  svg.addEventListener('pointerleave', () => { hideTip(host); $$('path[data-i]', svg).forEach(p => p.setAttribute('opacity', '.85')); });
}

/** Mappa di calore: giorno della settimana × ora */
function chartHeat(host, m) {
  const days = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
  const max = Math.max(1, ...m.flat());
  const cw = 17, ch = 24, x0 = 34;
  let s = '';
  m.forEach((row, r) => {
    s += `<text class="axis" x="${x0 - 8}" y="${r * ch + 15}" text-anchor="end">${days[r]}</text>`;
    row.forEach((v, h) => { const a = v ? 0.12 + 0.88 * Math.sqrt(v / max) : 0.05;
      s += `<rect data-r="${r}" data-h="${h}" style="--k:${h + r}" x="${x0 + h * cw}" y="${r * ch}" width="${cw - 2}" height="${ch - 3}" rx="4" fill="rgba(246,167,35,${a.toFixed(2)})"/>`; });
  });
  [0, 6, 12, 18, 23].forEach(h => (s += `<text class="axis" x="${x0 + h * cw + 7.5}" y="${7 * ch + 12}" text-anchor="middle">${h}</text>`));
  let best = [0, 0, 0]; m.forEach((row, r) => row.forEach((v, h) => { if (v > best[0]) best = [v, r, h]; }));
  host.innerHTML = `<svg viewBox="0 0 ${x0 + 24 * cw + 4} ${7 * ch + 18}" role="img" aria-label="Segnalazioni per giorno e ora">${s}</svg>
    <div class="faint" style="font-size:12.5px;margin-top:8px">${best[0] ? `Momento più attivo: ${['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'][best[1]]} tra le ${best[2]} e le ${(best[2] + 1) % 24}` : 'Nessun dato nel periodo'}</div>`;
  const svg = host.querySelector('svg');
  svg.addEventListener('pointermove', e => {
    const d = e.target.dataset; if (d.r === undefined) return hideTip(host);
    const r = svg.getBoundingClientRect(), sc = r.width / (x0 + 24 * cw + 4);
    showTip(host, (x0 + d.h * cw + 8) * sc, d.r * ch * sc, m[d.r][d.h] + ' segnalazioni', `${days[d.r]} ore ${d.h}–${(+d.h + 1) % 24}`);
  });
  svg.addEventListener('pointerleave', () => hideTip(host));
}

/** Ciambella: comune che ha rilasciato l'autorizzazione */
function chartDonut(host, parts) {
  const tot = parts.reduce((a, p) => a + p.n, 0);
  const shown = parts.filter(p => p.n > 0);
  const R = 68, C = 2 * Math.PI * R, gap = shown.length > 1 ? 4 : 0;
  let acc = 0, segs = '';
  shown.forEach(p => {
    const len = Math.max(0, p.n / tot * C - gap);
    segs += `<circle class="dn-seg" cx="100" cy="100" r="${R}" fill="none" stroke="${DONUT_COLORS[p.nome]}" stroke-width="24"
      stroke-dasharray="${len} ${C}" stroke-dashoffset="${len}" data-off="0" transform="rotate(${-90 + acc / C * 360} 100 100)"/>`;
    acc += p.n / tot * C;
  });
  host.innerHTML = `<svg viewBox="0 0 200 200" style="max-width:210px;margin:0 auto" role="img" aria-label="Segnalazioni per comune di autorizzazione">
    <circle cx="100" cy="100" r="${R}" fill="none" style="stroke:rgba(var(--fg),.08)" stroke-width="24"/>${segs}
    <text x="100" y="98" text-anchor="middle" style="font:700 28px -apple-system,Inter,sans-serif;fill:var(--ink)" data-n="${tot}">0</text>
    <text x="100" y="118" text-anchor="middle" class="axis">segnalazioni</text></svg>
    <div class="legend">${parts.map(p => `<div><i style="background:${DONUT_COLORS[p.nome]}"></i>${esc(p.nome)}<b>${tot ? Math.round(p.n / tot * 100) : 0}% · ${p.n}</b></div>`).join('')}</div>`;
  const go = () => $$('.dn-seg', host).forEach((c, i) => setTimeout(() => (c.style.strokeDashoffset = 0), i * 120));
  if (typeof ANIMA_OFF === 'function' && ANIMA_OFF()) $$('.dn-seg', host).forEach(c => (c.style.strokeDashoffset = 0));
  else if (typeof quandoVisibile === 'function') quandoVisibile(host, () => { go(); contaSu(host); });
  else requestAnimationFrame(go);
  if (typeof contaSu !== 'function' || ANIMA_OFF()) $$('[data-n]', host).forEach(e => (e.textContent = e.dataset.n));
}

/** Barre orizzontali (targhe o membri) */
function chartHBars(host, items, opts) {
  opts = opts || {};
  if (!items.length) { host.innerHTML = '<div class="faint">Nessun dato nel periodo</div>'; return; }
  const max = Math.max(...items.map(i => i.n));
  host.innerHTML = items.map(i => `<button class="hbar" ${opts.plate ? `data-plate="${esc(i.nome)}"` : ''} style="grid-template-columns:${opts.plate ? 'auto' : '110px'} 1fr 34px">
    ${opts.plate ? plateHtml(i.nome, 24) : `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.nome)}</span>`}
    <span class="tr" style="width:${Math.max(2, i.n / max * 100)}%;--k:${items.indexOf(i)}"></span><span class="muted">${i.n}</span></button>`).join('');
  if (opts.onClick) $$('[data-plate]', host).forEach(b => b.onclick = () => opts.onClick(b.dataset.plate));
}

/* ---------------------------------------------------------------- mappa 3D */
const MAP_C = { lat: 45.4642, lng: 9.1900 };  // Duomo
function mapXY(p) {
  const kx = 111.32 * Math.cos(MAP_C.lat * Math.PI / 180), ky = 110.57;
  const dx = (p.lng - MAP_C.lng) * kx, dy = (p.lat - MAP_C.lat) * ky;     // km
  const d = Math.sqrt(dx * dx + dy * dy); if (!d) return { x: 450, y: 450, d: 0 };
  const rr = 62 * Math.sqrt(d);                                            // scala compressa
  return { x: 450 + dx / d * rr, y: 450 - dy / d * rr, d };
}
const PLACES = [
  { n: 'Duomo', lat: 45.4642, lng: 9.1900 }, { n: 'Stazione Centrale', lat: 45.4861, lng: 9.2045 },
  { n: 'Linate', lat: 45.4451, lng: 9.2767 }, { n: 'Malpensa', lat: 45.6301, lng: 8.7231 },
  { n: 'Orio al Serio', lat: 45.6689, lng: 9.7003 }, { n: 'Porta Garibaldi', lat: 45.4846, lng: 9.1873 }, { n: 'Rho Fiera', lat: 45.5207, lng: 9.0846 }
];

let mapRot = { x: 58, z: -24 }, mapAnim = null;
function drawMap(host, points) {
  const plane = host.querySelector('.plane');
  let svg = `<svg viewBox="0 0 900 900"><defs><radialGradient id="mg" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#1b2a52" stop-opacity=".95"/><stop offset="1" stop-color="#0b1226" stop-opacity="0"/></radialGradient></defs>
    <circle cx="450" cy="450" r="450" fill="url(#mg)"/>`;
  [1, 3, 8, 20, 45].forEach((km, i) => { const r = 62 * Math.sqrt(km);
    svg += `<circle cx="450" cy="450" r="${r}" fill="none" stroke="rgba(160,185,255,${(.34 - i * .05).toFixed(2)})" stroke-width="${i ? 1.5 : 2.5}"/>
      <text x="${450 + r + 4}" y="446" style="font:600 13px -apple-system,sans-serif;fill:rgba(160,185,255,.55)">${km} km</text>`; });
  for (let a = 0; a < 360; a += 30) { const t = a * Math.PI / 180; svg += `<line x1="${450 + 40 * Math.cos(t)}" y1="${450 + 40 * Math.sin(t)}" x2="${450 + 440 * Math.cos(t)}" y2="${450 + 440 * Math.sin(t)}" stroke="rgba(160,185,255,.1)"/>`; }
  PLACES.forEach(p => { const q = mapXY(p); svg += `<circle cx="${q.x}" cy="${q.y}" r="4" fill="rgba(160,185,255,.7)"/><text x="${q.x + 8}" y="${q.y + 4}" style="font:600 14px -apple-system,sans-serif;fill:rgba(200,215,255,.75)">${p.n}</text>`; });
  svg += '</svg>';

  // raggruppa i punti in celle di circa 400 m
  const cells = {};
  points.forEach(p => {
    if (!isFinite(p.lat) || !isFinite(p.lng)) return;
    const k = Math.round(p.lat / 0.004) + ':' + Math.round(p.lng / 0.004);
    const c = cells[k] = cells[k] || { n: 0, lat: 0, lng: 0, ind: {} };
    c.n++; c.lat += p.lat; c.lng += p.lng; if (p.ind) c.ind[p.ind] = (c.ind[p.ind] || 0) + 1;
  });
  const list = Object.values(cells).map(c => { c.lat /= c.n; c.lng /= c.n; c.name = Object.keys(c.ind).sort((a, b) => c.ind[b] - c.ind[a])[0] || ''; return c; })
    .sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...list.map(c => c.n));
  const cols = list.slice(0, 60).map((c, i) => {
    const q = mapXY(c), h = 14 + 170 * c.n / max;
    const label = i < 3 ? `<div class="lab" style="transform:translateZ(${h + 10}px) rotateZ(${-mapRot.z}deg) rotateX(${-mapRot.x}deg)"><div class="glass">${esc((c.name || '').split(',')[0] || 'Zona')} · ${c.n}</div></div>` : '';
    return `<div class="col" style="left:${q.x}px;top:${q.y}px" title="${esc(c.name)} · ${c.n}"><div class="base"></div><div class="f1" style="height:${h}px"></div><div class="f2" style="height:${h}px"></div>${label}</div>`;
  }).join('');
  plane.innerHTML = svg + cols;
  applyRot(plane);
  if (!points.length) plane.insertAdjacentHTML('beforeend', '<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotateZ(24deg) rotateX(-58deg);" class="glass" ><div style="padding:10px 16px">Nessuna segnalazione con posizione nel periodo</div></div>');

  if (host._bound) return; host._bound = true;
  let drag = null;
  host.addEventListener('pointerdown', e => { mapAnim && mapAnim.stop(); drag = { x: e.clientX, y: e.clientY, rx: mapRot.x, rz: mapRot.z, h: [[e.timeStamp, e.clientX]] }; host.setPointerCapture(e.pointerId); });
  host.addEventListener('pointermove', e => {
    if (!drag) return;
    mapRot.z = drag.rz + (e.clientX - drag.x) * 0.3;
    mapRot.x = Math.max(25, Math.min(75, drag.rx - (e.clientY - drag.y) * 0.2));
    drag.h.push([e.timeStamp, e.clientX]); if (drag.h.length > 5) drag.h.shift();
    applyRot(plane);
  });
  const end = () => {
    if (!drag) return; const a = drag.h[0], b = drag.h[drag.h.length - 1];
    const v = b[0] > a[0] ? (b[1] - a[1]) / ((b[0] - a[0]) / 1000) * 0.3 : 0; drag = null;
    const target = mapRot.z + (v / 1000) * 0.99 / (1 - 0.99);
    mapAnim = spring({ from: mapRot.z, to: target, velocity: v, response: 0.6, onUpdate: z => { mapRot.z = z; applyRot(plane); } });
  };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
}
function applyRot(plane) {
  plane.style.transform = `rotateX(${mapRot.x}deg) rotateZ(${mapRot.z}deg)`;
  $$('.lab', plane).forEach(l => { const z = l.style.transform.match(/translateZ\(([^)]+)\)/); l.style.transform = `translateZ(${z ? z[1] : '0px'}) rotateZ(${-mapRot.z}deg) rotateX(${-mapRot.x}deg)`; });
}
