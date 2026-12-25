/* Segnalazioni GAA — avvisi automatici e statistiche.
   Lavora sulle righe compatte di dash_righe(): { ric, t, targa, lat, lng, ind, op, mod, com, sigla, flags }.
   Lo stesso file è usato dalla dashboard e dal ponte (che manda la mail per gli avvisi critici). */
const ALERT_CFG = { RAFFICA_N: 5, RAFFICA_ORE: 72, RICORRENTE_GIORNI: 4, RICORRENTE_FINESTRA: 30, ZONA_MOLT: 3, ZONA_MIN: 10, ZONA_GRIGLIA: 0.005, SILENZIO_ORE: 48 };
const LOMBARDIA = ['MI', 'MB', 'BG', 'BS', 'CO', 'CR', 'LC', 'LO', 'MN', 'PV', 'SO', 'VA'];
const HOUR = 36e5, DAY = 864e5;
const FLAG_LABELS = { strada: 'Parcheggiata in strada', carica: 'Carica in strada/posteggio', uber: 'Brandizzata Uber', bolt: 'Brandizzata Bolt',
  fuoriComune: 'Rimessata fuori comune', fuoriProvincia: 'Rimessata fuori provincia', fuoriRegione: 'Rimessata fuori regione' };

const _fmtParts = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
function partsRome(t) { const o = {}; _fmtParts.formatToParts(new Date(t)).forEach(p => (o[p.type] = p.value)); return o; }
function dayKey(t) { const p = partsRome(t); return `${p.year}-${p.month}-${p.day}`; }
function shortWhen(t) { const p = partsRome(t); return `${p.day}/${p.month} ${p.hour}:${p.minute}`; }
const DOW = { lun: 0, mar: 1, mer: 2, gio: 3, ven: 4, sab: 5, dom: 6 };
function prettyTarga(t) { const m = String(t || '').match(/^([A-Z]{2})(\d{3})([A-Z]{2})$/); return m ? `${m[1]} ${m[2]} ${m[3]}` : String(t || ''); }

function comuneGroup(r) {
  const com = String(r.com || '').trim().toUpperCase(), prov = String(r.sigla || '').trim().toUpperCase();
  if (!com && !prov) return 'Non indicato';
  if (com === 'MILANO') return 'Milano';
  if (!prov || prov === '??') return 'Non indicato';
  return LOMBARDIA.indexOf(prov) >= 0 ? 'Altri comuni lombardi' : 'Fuori regione';
}

/** Una segnalazione = tutte le foto dello stesso veicolo fatte insieme.
 *  Stessa targa e foto a meno di 30 minuti l'una dall'altra (oppure inviate insieme, stesso "gruppo") contano come UNA.
 *  Le foto senza targa restano separate. Restituisce una riga per segnalazione, con il numero di foto in n. */
const EPISODIO_MIN = 30;
function episodi(rows) {
  const per = {}, out = [];
  rows.forEach(r => { if (!r.targa) out.push(Object.assign({ n: 1 }, r)); else (per[r.targa] = per[r.targa] || []).push(r); });
  Object.keys(per).forEach(t => {
    const l = per[t].sort((a, b) => (a.t || a.ric) - (b.t || b.ric));
    let cur = null, last = 0;
    l.forEach(r => {
      const tt = r.t || r.ric;
      if (cur && ((r.gr && r.gr === cur.gr) || tt - last <= EPISODIO_MIN * 60000)) {
        cur.n++; last = Math.max(last, tt);
        if (cur.lat == null && r.lat != null) { cur.lat = r.lat; cur.lng = r.lng; }
        if (!cur.ind && r.ind) cur.ind = r.ind;
        if (r.flags) cur.flags = [...new Set((cur.flags || []).concat(r.flags))];
        if (r.ric > cur.ricUltima) cur.ricUltima = r.ric;
      } else { cur = Object.assign({ n: 1, ricUltima: r.ric }, r); out.push(cur); last = tt; }
    });
  });
  return out.sort((a, b) => a.ric - b.ric);
}

function computeAlerts(rows, now) {
  rows = episodi(rows);
  const out = [], byPlate = {};
  rows.forEach(r => { if (r.targa) (byPlate[r.targa] = byPlate[r.targa] || []).push(r); });
  Object.keys(byPlate).forEach(targa => {
    const list = byPlate[targa].sort((a, b) => a.t - b.t);
    const win = list.filter(r => now - r.t <= ALERT_CFG.RAFFICA_ORE * HOUR && r.t <= now && r.mod !== 'Storico importato');
    if (win.length >= ALERT_CFG.RAFFICA_N) out.push({ livello: 'critico', tipo: 'Raffica', targa,
      titolo: `${prettyTarga(targa)}: ${win.length} segnalazioni in ${ALERT_CFG.RAFFICA_ORE} ore`,
      dettaglio: `Dal ${shortWhen(win[0].t)} al ${shortWhen(win[win.length - 1].t)}. Ultima: ${win[win.length - 1].ind || '—'}`, chiave: `raffica|${targa}|${dayKey(now)}` });
    const recent = list.filter(r => now - r.t <= ALERT_CFG.RICORRENTE_FINESTRA * DAY);
    const days = new Set(recent.map(r => dayKey(r.t)));
    if (days.size >= ALERT_CFG.RICORRENTE_GIORNI) {
      const z = {}; recent.forEach(r => { if (r.ind) z[r.ind] = (z[r.ind] || 0) + 1; });
      const top = Object.keys(z).sort((a, b) => z[b] - z[a])[0];
      out.push({ livello: 'attenzione', tipo: 'Ricorrente', targa, titolo: `${prettyTarga(targa)}: vista in ${days.size} giorni diversi`,
        dettaglio: `Ultimi ${ALERT_CFG.RICORRENTE_FINESTRA} giorni${top ? ' · posto più frequente: ' + top : ''}`, chiave: `ricorrente|${targa}|${days.size}` });
    }
  });
  const g = ALERT_CFG.ZONA_GRIGLIA, cells = {};
  rows.forEach(r => {
    if (r.lat == null || r.lng == null || now - r.t > 31 * DAY) return;
    const k = Math.round(r.lat / g) + ':' + Math.round(r.lng / g);
    const c = cells[k] = cells[k] || { oggi: 0, prima: 0, ind: r.ind };
    if (now - r.t <= DAY) { c.oggi++; c.ind = r.ind || c.ind; } else c.prima++;
  });
  Object.keys(cells).forEach(k => {
    const c = cells[k], media = c.prima / 30;
    if (c.oggi >= ALERT_CFG.ZONA_MIN && c.oggi >= ALERT_CFG.ZONA_MOLT * Math.max(media, 1)) out.push({ livello: 'attenzione', tipo: 'Zona calda', targa: '',
      titolo: `Zona calda: ${c.oggi} segnalazioni nelle ultime 24 ore`, dettaglio: `${c.ind || 'zona ' + k} · di solito ${media.toFixed(1)} al giorno`, chiave: `zona|${k}|${dayKey(now)}` });
  });
  const lastT = rows.filter(r => r.mod !== 'Storico importato').reduce((m, r) => Math.max(m, r.ric), 0);
  if (lastT && now - lastT > ALERT_CFG.SILENZIO_ORE * HOUR) out.push({ livello: 'info', tipo: 'Silenzio', targa: '',
    titolo: `Nessuna segnalazione da ${Math.floor((now - lastT) / HOUR)} ore`, dettaglio: `Ultima ricevuta il ${shortWhen(lastT)}. Controlla che l'app funzioni.`,
    chiave: `silenzio|${dayKey(lastT)}` });
  const ord = { critico: 0, attenzione: 1, info: 2 };
  return out.sort((a, b) => ord[a.livello] - ord[b.livello]);
}

function computeStats(rows, giorni, names, indice, now) {
  const n = Math.min(Math.max(Number(giorni) || 30, 1), 3650), from = now - n * DAY;
  const foto = rows.filter(r => (r.t || r.ric) >= from).length;
  rows = episodi(rows).filter(r => (r.t || r.ric) >= from);   // periodo contato sulla data della foto; una segnalazione per veicolo
  const perDay = {}, heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const gruppi = { 'Milano': 0, 'Altri comuni lombardi': 0, 'Fuori regione': 0, 'Non indicato': 0 };
  const targhe = {}, membri = {}, flagCount = {};
  rows.forEach(r => {
    const k = dayKey(r.t || r.ric); perDay[k] = (perDay[k] || 0) + 1;
    const p = partsRome(r.t), dow = DOW[String(p.weekday).toLowerCase().slice(0, 3)];
    if (dow != null) heat[dow][Number(p.hour) % 24]++;
    if (r.targa) targhe[r.targa] = (targhe[r.targa] || 0) + 1;
    gruppi[comuneGroup(r)]++;
    const nm = (names && names[r.op]) || r.op; if (nm) membri[nm] = (membri[nm] || 0) + 1;
    (r.flags || []).forEach(f => (flagCount[f] = (flagCount[f] || 0) + 1));
  });
  const top = (o, k) => Object.keys(o).sort((a, b) => o[b] - o[a]).slice(0, k).map(x => ({ nome: x, n: o[x] }));
  const days = [];
  for (let i = Math.min(n, 365) - 1; i >= 0; i--) { const k = dayKey(now - i * DAY); days.push({ giorno: k, n: perDay[k] || 0 }); }
  return {
    giorni: n, totale: rows.length, foto, targhe: Object.keys(targhe).length, ricorrenti: Object.keys(targhe).filter(t => targhe[t] > 3).length,
    indice: indice.totale, incomplete: indice.incomplete,
    perGiorno: days, orari: heat, comuni: Object.keys(gruppi).map(g => ({ nome: g, n: gruppi[g] })),
    topTarghe: top(targhe, 500), membri: top(membri, 8),
    spunte: Object.keys(FLAG_LABELS).map(k => ({ nome: FLAG_LABELS[k], n: flagCount[k] || 0 })),
    senzaTarga: rows.filter(r => !r.targa).length,
    conPosizione: rows.filter(r => r.lat != null).length, conLuogo: rows.filter(r => r.ind).length, conTarga: rows.filter(r => r.targa).length
  };
}
if (typeof module !== 'undefined') module.exports = { computeAlerts, computeStats, dayKey, comuneGroup, episodi };
