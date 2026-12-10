/* Segnalazioni GAA · animazioni della dashboard
   Le schede entrano in sequenza, i numeri salgono contando, i grafici si disegnano.
   Tutto parte dal valore attuale, non blocca mai i clic e si spegne con "Riduci movimento". */
const ANIMA_OFF = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Esegue fn quando l'elemento entra nello schermo (subito se è già visibile) */
function quandoVisibile(el, fn) {
  if (!('IntersectionObserver' in window)) return fn();
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: 0.15 });
  io.observe(el);
}
/** Fa entrare in sequenza le schede di una pagina (nell'ordine in cui si leggono);
 *  quelle più in basso partono quando ci arrivi scorrendo */
function entraInSequenza(root) {
  if (!root || ANIMA_OFF()) return;
  const els = $$('.head, .kpi, .rings > *, .alerts > *, .grid2 > .card, .grid3 > .card, section > .card', root).filter(e => e.offsetParent !== null).slice(0, 30);
  let k = 0;
  els.forEach(e => {
    e.classList.remove('rise', 'wait'); void e.offsetWidth;
    const sotto = e.getBoundingClientRect().top > innerHeight - 40;
    e.style.setProperty('--d', (sotto ? 0 : Math.min(k++, 12) * 55) + 'ms');
    e.classList.add('rise');
    if (sotto) { e.classList.add('wait'); quandoVisibile(e, () => e.classList.remove('wait')); }
  });
}

/** I numeri con data-n salgono contando fino al loro valore */
function contaSu(root) {
  $$('[data-n]', root).forEach(el => {
    const fine = Number(el.dataset.n) || 0, suff = el.dataset.suff || '';
    const scrivi = v => (el.textContent = Math.round(v).toLocaleString('it-IT') + suff);
    if (ANIMA_OFF() || fine === Number(el.dataset.ora || 0)) return scrivi(fine);
    const da = Number(el.dataset.ora || 0), t0 = performance.now(), dur = Math.min(1400, 600 + Math.log10(fine + 1) * 220);
    cancelAnimationFrame(el._raf);
    const passo = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.dataset.ora = da + (fine - da) * e; scrivi(da + (fine - da) * e); if (k < 1) el._raf = requestAnimationFrame(passo); };
    el._raf = requestAnimationFrame(passo);
  });
}

/** Anello di percentuale che si riempie girando (come il 4,1% del video) */
function anello(host, parte, totale, titolo, sotto) {
  const pct = totale ? parte / totale : 0, R = 52, C = 2 * Math.PI * R;
  host.innerHTML = `<div class="ring"><svg viewBox="0 0 128 128" aria-hidden="true">
      <circle cx="64" cy="64" r="${R}" fill="none" style="stroke:rgba(var(--fg),.08)" stroke-width="11"/>
      <circle class="arc" cx="64" cy="64" r="${R}" fill="none" stroke="url(#gArc)" stroke-width="11" stroke-linecap="round"
        stroke-dasharray="${C}" stroke-dashoffset="${C}" style="--to:${C * (1 - pct)}" transform="rotate(-90 64 64)"/>
      <defs><linearGradient id="gArc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd27a"/><stop offset="1" stop-color="#f6a723"/></linearGradient></defs></svg>
    <div class="ring-n"><b data-n="${Math.round(pct * 100)}" data-suff="%">0%</b></div></div>
    <div class="ring-t"><b>${esc(titolo)}</b><span>${esc(sotto)}</span></div>`;
  const arc = host.querySelector('.arc');
  if (ANIMA_OFF()) arc.style.strokeDashoffset = C * (1 - pct);
  else quandoVisibile(host, () => requestAnimationFrame(() => { arc.classList.add('go'); contaSu(host); }));
  if (ANIMA_OFF()) contaSu(host);
}
