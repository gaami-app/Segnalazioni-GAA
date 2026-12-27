
/* Segnalazioni GAA — logica della dashboard */
const D = { token: null, me: null, page: 0, thumbs: {}, plate: null, sel: 0, photoKind: 'ann', photoCache: {}, items: [] };
const T = (fn, ...a) => run(fn, D.token, ...a);
const FL = { strada: 'In strada', carica: 'Carica in strada/posteggio', uber: 'Uber', bolt: 'Bolt', fuoriComune: 'Fuori comune', fuoriProvincia: 'Fuori provincia', fuoriRegione: 'Fuori regione' };

function deviceId() { let d = store('device'); if (!d) { d = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); store('device', d); } return d; }

document.addEventListener('DOMContentLoaded', () => {
  $('#lGo').onclick = doLogin;
  $('#lPw').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#colore').onclick = scegliColore;
  $('#logout').onclick = () => { T('logout').catch(() => {}); D.token = null; showLogin(); };
  (async () => {
    const { data } = await sb.auth.getSession();
    if (!data.session) return showLogin();
    try {
      if (!(await API.dispositivoValido(deviceId()))) { await sb.auth.signOut(); showLogin(); return toast('Sei entrato da un altro dispositivo: rientra', 'err'); }
      D.token = 'supabase'; start(await T('me'));
    } catch (e) { if (/SESSIONE/.test(e.message)) showLogin(); else toast(e.message, 'err'); }
  })();
});

function showLogin() { $('#vLogin').hidden = false; $('#vDash').hidden = true; $('#lEmail').value = store('email') || ''; }
async function doLogin() {
  const b = $('#lGo'); b.disabled = true;
  try {
    const r = await run('login', $('#lEmail').value, $('#lPw').value, deviceId(), 'Dashboard ' + (navigator.platform || ''));
    D.token = r.token; store('me', r.me); store('email', $('#lEmail').value.trim()); $('#lPw').value = ''; start(r.me);
  } catch (e) { toast(e.message, 'err'); } finally { b.disabled = false; }
}
function sessErr(e) { if (/SESSIONE_SCADUTA/.test(e.message)) { D.token = null; sb.auth.signOut().catch(() => {}); showLogin(); toast('Accesso scaduto: rientra', 'err'); return true; } return false; }
function fail(e) { if (!sessErr(e)) toast(e.message, 'err'); }

let avviata = false;
function start(me) {
  D.me = me;
  if (me.ruolo !== 'Admin' && me.ruolo !== 'Supervisor') { $('#vLogin').hidden = false; $('#vDash').hidden = true; toast('La dashboard è per Admin e Supervisor', 'err'); return; }
  $('#vLogin').hidden = true; $('#vDash').hidden = false;
  $('#who').textContent = `${me.nome} · ${me.ruolo}`;
  $$('.admin-only').forEach(el => (el.hidden = me.ruolo !== 'Admin'));
  $$('.nav').forEach(n => n.onclick = () => openView(n.dataset.view));
  if (avviata) { loadKpis(); loadReports(false); loadBadges(); return; }
  avviata = true;
  bindFilters(); bindElenco(); bindDrawer();
  { const d = new Date(), g = d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#heroData').textContent = g + ' · Anno ' + d.getFullYear();
    $('#heroAnno').textContent = ' – ' + d.getFullYear(); }
  // telefono: la barra in basso si nasconde scorrendo verso il basso e torna scorrendo verso l'alto (o in cima/fondo pagina)
  { let y0 = scrollY; const mq = matchMedia('(max-width:760px),(max-height:520px)');
    addEventListener('scroll', () => { const y = scrollY, side = $('.side'); if (!mq.matches) { side.classList.remove('via'); y0 = y; return; }
      if (Math.abs(y - y0) < 8) return;
      const fondo = y + innerHeight >= document.documentElement.scrollHeight - 4;
      side.classList.toggle('via', y > y0 && y > 60 && !fondo); y0 = y; }, { passive: true }); } bindVerifica(); bindMulti(); bindNotif(); bindUsers(); bindArchive();
  T('filterOptions').then(o => {
    o.operatori.forEach(x => $('#fOp').insertAdjacentHTML('beforeend', `<option value="${esc(x.email)}">${esc(x.nome)}</option>`));
    o.modalita.forEach(x => $('#fMod').insertAdjacentHTML('beforeend', `<option>${esc(x)}</option>`));
  }).catch(() => {});
  loadKpis(); loadReports(false); loadBadges();
  setInterval(loadBadges, 120000);
}

function openView(v) {
  $$('.nav').forEach(n => n.dataset.view === v ? n.setAttribute('aria-current', 'page') : n.removeAttribute('aria-current'));
  ['Segnalazioni', 'Elenco', 'Verifica', 'Multiplo', 'Analisi', 'Mappa', 'Notifiche', 'Utenti', 'Archivio'].forEach(x => ($('#v' + x).hidden = x !== v));
  window.scrollTo(0, 0);
  if (v !== 'Analisi') entraInSequenza($('#v' + v));
  ({ Mappa: loadMap, Analisi: loadAnalisi, Notifiche: loadNotif, Utenti: loadUsers, Archivio: loadArchive, Verifica: loadStale })[v]?.();
}

async function loadBadges() {
  if (D.me.ruolo !== 'Admin') return;
  try {
    const n = await T('alertCount'); $('#nNotif').textContent = n || ''; $('#nNotif').classList.toggle('hot', !!n);
    const u = await T('listUsers'); const p = u.users.filter(x => x.stato === 'In attesa').length;
    $('#nUsers').textContent = p || ''; $('#nUsers').classList.toggle('hot', !!p);
  } catch (e) { sessErr(e); }
}

/* ---------------------------------------------------------------- segnalazioni */
function bindFilters() {
  let t; const go = () => { clearTimeout(t); t = setTimeout(() => { D.page = 0; loadReports(false); }, 250); };
  try { const so = localStorage.getItem('gaa2.ordina2'); if (so) $('#fSort').value = so; } catch (e) { /* niente */ }
  $('#fSort').addEventListener('change', () => { try { localStorage.setItem('gaa2.ordina2', $('#fSort').value); } catch (e) { /* niente */ } });
  ['fQ', 'fOp', 'fMod', 'fDa', 'fA', 'fNoT', 'fSort'].forEach(id => $('#' + id).addEventListener('input', go));
  $('#more').onclick = () => { D.page++; loadReports(true); };
}
async function loadKpis() {
  try {
    const s = await T('getStats', 30);
    // quando i numeri si aggiornano ripartono da quelli già mostrati (non da zero): salgono o scendono solo se cambiano davvero
    const prima = $$('#kpis .v').map(e => Number(e.dataset.n) || 0);
    $('#kpis').innerHTML = [['Segnalazioni', s.totale, s.foto && s.foto !== s.totale ? `ultimi 30 giorni · ${s.foto} foto` : 'ultimi 30 giorni'], ['Targhe segnalate', s.targhe, `${s.ricorrenti} più di 3 volte`],
      ['Targhe nell\'Indice', s.indice, `${s.incomplete} con dati incompleti`], ['Senza targa', s.senzaTarga, 'da completare']]
      .map((k, i) => `<button class="kpi glass" data-k="${['seg', 'targhe', 'indice', 'senza'][i]}"><div class="l">${k[0]}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></div><div class="v" data-n="${Number(k[1]) || 0}">0</div><div class="s">${k[2]}</div></button>`).join('');
    $$('#kpis .kpi').forEach(b => b.onclick = () => apriElenco(b.dataset.k));
    $$('#kpis .v').forEach((e, i) => { if (prima.length) { e.dataset.ora = prima[i] || 0; e.textContent = (prima[i] || 0).toLocaleString('it-IT'); } });
    contaSu($('#kpis'));
  } catch (e) { fail(e); }
}
async function loadReports(append) {
  const box = $('#rows');
  if (!append) box.innerHTML = Array.from({ length: 6 }, () => '<div class="skeleton" style="height:60px;margin:4px 0"></div>').join('');
  try {
    const r = await T('listReports', { q: $('#fQ').value, operatore: $('#fOp').value, modalita: $('#fMod').value, da: $('#fDa').value, a: $('#fA').value, senzaTarga: $('#fNoT').checked, ordina: $('#fSort').value, page: D.page });
    $('#subRep').textContent = r.totale + (r.totale === 1 ? ' segnalazione' : ' segnalazioni') + ' con questi filtri';
    const canDel = it => D.me && (D.me.ruolo === 'Admin' || it.operatore === D.me.email);
    const html = r.items.map(it => swipeWrap(it.id, `<button class="row" data-plate="${esc(it.targa)}" data-id="${esc(it.id)}">
      <div class="thumb" data-thumb="${esc(thumbKey(it))}"></div>
      <div style="min-width:0"><div style="display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center">${plateHtml(it.targa, 26)}
        ${doveTag(it)}${it.volte > 3 ? `<span class="tag rep">${it.volte} volte</span>` : ''}${it.tipoFoto && it.tipoFoto !== 'VETTURA' ? `<span class="tag imp">${esc(it.tipoFoto)}</span>` : ''}</div>
        <div class="s">${esc(it.luogo || 'Luogo non indicato')}</div></div>
      <div style="min-width:0"><div class="c" style="color:var(--ink)">${esc(it.nome)}</div><div class="s">${esc(it.modalita || '—')}</div></div>
      <div class="c">${esc(it.dataFoto ? fmtDate(it.dataFoto) : '—')}</div>
      <div class="t">${esc(fmtDate(it.ricevuta))}<div class="faint">${esc(ago(it.ricevuta))}</div></div></button>`, canDel(it))).join('');
    if (append) box.insertAdjacentHTML('beforeend', html); else box.innerHTML = html || '<div class="faint" style="padding:30px;text-align:center">Nessuna segnalazione con questi filtri</div>';
    $('#more').hidden = !r.altre;
    $$('.row', box).forEach(b => b.onclick = () => b.dataset.plate ? openPlate(b.dataset.plate, b.dataset.id) : toast('Segnalazione senza targa: si completa da "I miei invii" di chi l\'ha inviata'));
    fillThumbs(box);
    swipeDelete(box, { title: 'Eliminare la segnalazione?', text: 'Verrà tolta dall\'archivio e la foto andrà nel cestino di Drive dell\'account GAA (recuperabile per 30 giorni). L\'operazione resta registrata nelle Notifiche.',
      onDelete: id => T('deleteReport', id) });
  } catch (e) { box.innerHTML = ''; fail(e); }
}
/** Dove si trova la foto, ben visibile: verde = cartella del mese, blu = archivio storico, giallo = in attesa, rosso = errore */
function dove(s) {
  if (s.statoDrive === 'in coda' && s.erroreDrive) return { c: 'err', corto: 'Errore Drive', lungo: 'Non ancora su Drive: ' + s.erroreDrive };
  if (s.statoDrive === 'in coda') return { c: 'att', corto: 'In attesa', lungo: 'In attesa: il ponte la porta su Drive entro un paio di minuti' };
  if (s.mese) return { c: 'mese', corto: s.mese, lungo: 'Su Drive › GAA MILANO › SEGNALAZIONI ' + s.mese };
  return { c: 'st', corto: 'Storico', lungo: 'Su Drive › ARCHIVIO STORICO' };
}
const doveTag = s => { const d = dove(s); return `<span class="dove ${d.c}" title="${esc(d.lungo)}">${esc(d.corto)}</span>`; };
/* ---------------------------------------------------------------- dettaglio dei riquadri in alto */
const EL = { tipo: '', dati: [] };
function bindElenco() {
  $('#elBack').onclick = () => openView('Segnalazioni');
  ['elQ', 'elInc', 'elRic'].forEach(id => $('#' + id).addEventListener('input', disegnaElenco));
}
async function apriElenco(tipo) {
  EL.tipo = tipo; EL.dati = [];
  const tit = { seg: 'Segnalazioni', targhe: 'Targhe segnalate', indice: 'Targhe nell\'Indice', senza: 'Senza targa' }[tipo];
  $('#elTit').firstChild.textContent = tit; $('#elSub').textContent = 'Carico…';
  $('#elQ').value = ''; $('#elInc').checked = false; $('#elRic').checked = false;
  $('#elIncW').hidden = tipo !== 'indice'; $('#elRicW').hidden = tipo !== 'targhe';
  openView('Elenco');
  $$('.nav').forEach(n => n.dataset.view === 'Segnalazioni' ? n.setAttribute('aria-current', 'page') : n.removeAttribute('aria-current'));
  $('#elHead').innerHTML = ''; $('#elRows').innerHTML = Array.from({ length: 6 }, () => '<div class="skeleton" style="height:60px;margin:4px 0"></div>').join('');
  try {
    const d = await T('kpiDettaglio', tipo === 'indice' ? 'indice' : 'seg');
    if (EL.tipo !== tipo) return;
    if (tipo === 'targhe') {
      const per = {};
      d.filter(x => x.targa).forEach(x => { const p = per[x.targa] = per[x.targa] || { targa: x.targa, volte: 0, foto: 0, ultima: x }; p.volte++; p.foto += x.foto; });
      EL.dati = Object.values(per).sort((a, b) => b.volte - a.volte || String(b.ultima.ricevuta).localeCompare(String(a.ultima.ricevuta)));
    } else EL.dati = tipo === 'seg' ? d : tipo === 'senza' ? d.filter(x => !x.targa) : d;
    disegnaElenco();
  } catch (e) { $('#elRows').innerHTML = ''; $('#elSub').textContent = ''; fail(e); }
}
function disegnaElenco() {
  const tipo = EL.tipo, q = $('#elQ').value.trim().toUpperCase(), qt = q.replace(/[^A-Z0-9]/g, '');
  const cerca = (...campi) => !q || campi.some(c => c && (String(c).toUpperCase().includes(q) || (qt && String(c).toUpperCase().replace(/[^A-Z0-9]/g, '').includes(qt))));
  let l = EL.dati, html = '', sub = '';
  if (tipo === 'indice') {
    l = l.filter(v => (!$('#elInc').checked || v.incompleta) && cerca(v.targa, v.comune, v.modello, v.colore, v.titolare, v.nrAut));
    $('#elHead').className = 'rows-head ix'; $('#elHead').innerHTML = '<span>Targa</span><span>Autorizzazione · comune</span><span>Modello · colore</span><span></span>';
    html = l.map(v => `<button class="row ix" data-plate="${esc(v.targa)}"><div>${plateHtml(v.targa, 22)}</div>
      <div style="min-width:0"><div class="c" style="color:var(--ink)">${esc([v.nrAut ? 'N.' + v.nrAut : '', v.comune ? v.comune + (v.sigla ? ' (' + v.sigla + ')' : '') : ''].filter(Boolean).join(' ') || '—')}</div>${v.titolare ? `<div class="s">${esc(v.titolare)}</div>` : ''}</div>
      <div class="c">${esc([v.modello, v.colore].filter(Boolean).join(' ') || '—')}</div>
      <div style="text-align:right">${v.incompleta ? '<span class="tag rep">Incompleta</span>' : ''}</div></button>`).join('');
    sub = `${l.length} targhe` + ($('#elInc').checked ? ' con dati incompleti' : '') + ' · tocca una targa per aprire la scheda';
  } else if (tipo === 'targhe') {
    l = l.filter(p => (!$('#elRic').checked || p.volte > 3) && cerca(p.targa, p.ultima.luogo, p.ultima.nome));
    $('#elHead').className = 'rows-head tg'; $('#elHead').innerHTML = '<span></span><span>Targa · ultimo luogo</span><span>Ultimo operatore</span><span>Ultima foto</span><span style="text-align:right">Volte</span>';
    html = l.map(p => `<button class="row tg" data-plate="${esc(p.targa)}" data-id="${esc(p.ultima.id)}"><div class="thumb" data-thumb="${esc(thumbKey(p.ultima))}"></div>
      <div style="min-width:0"><div style="display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center">${plateHtml(p.targa, 26)}${p.volte > 3 ? '<span class="tag rep">più di 3 volte</span>' : ''}</div><div class="s">${esc(p.ultima.luogo || 'Luogo non indicato')}</div></div>
      <div class="c" style="color:var(--ink)">${esc(p.ultima.nome)}</div>
      <div class="c">${esc(p.ultima.dataFoto ? fmtDate(p.ultima.dataFoto) : '—')}</div>
      <div class="t" style="font:700 20px/1 -apple-system,sans-serif;color:var(--ink)">${p.volte}<div class="faint" style="font-size:11.5px;font-weight:500;margin-top:4px">${p.foto} foto</div></div></button>`).join('');
    sub = `${l.length} targhe negli ultimi 30 giorni · una segnalazione per veicolo`;
  } else {
    l = l.filter(it => cerca(it.targa, it.luogo, it.nome, it.modalita));
    $('#elHead').className = 'rows-head'; $('#elHead').innerHTML = '<span></span><span>Targa · luogo</span><span>Operatore · modo</span><span>Data foto</span><span style="text-align:right">Ricevuta</span>';
    html = l.map(it => `<button class="row" data-plate="${esc(it.targa)}" data-id="${esc(it.id)}"><div class="thumb" data-thumb="${esc(thumbKey(it))}"></div>
      <div style="min-width:0"><div style="display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center">${it.targa ? plateHtml(it.targa, 26) : '<b>Senza targa</b>'}${doveTag(it)}${it.foto > 1 ? `<span class="tag imp">${it.foto} foto</span>` : ''}</div>
        <div class="s">${esc(it.luogo || 'Luogo non indicato')}</div></div>
      <div style="min-width:0"><div class="c" style="color:var(--ink)">${esc(it.nome)}</div><div class="s">${esc(it.modalita || '—')}</div></div>
      <div class="c">${esc(it.dataFoto ? fmtDate(it.dataFoto) : '—')}</div>
      <div class="t">${esc(fmtDate(it.ricevuta))}<div class="faint">${esc(ago(it.ricevuta))}</div></div></button>`).join('');
    const foto = l.reduce((a, it) => a + (it.foto || 1), 0);
    sub = `${l.length} ${l.length === 1 ? 'segnalazione' : 'segnalazioni'} negli ultimi 30 giorni · ${foto} foto` + (tipo === 'senza' ? ' · si completano da "I miei invii" di chi le ha inviate' : '');
  }
  $('#elSub').textContent = sub;
  $('#elRows').innerHTML = html || '<div class="faint" style="padding:30px;text-align:center">Nessuna voce</div>';
  $$('.row', $('#elRows')).forEach(b => b.onclick = () => b.dataset.plate ? openPlate(b.dataset.plate, b.dataset.id) : toast('Segnalazione senza targa: si completa da "I miei invii" di chi l\'ha inviata'));
  fillThumbs($('#elRows'));
}
/** Anteprima: quella piccola salvata in Supabase, altrimenti (foto storiche) quella di Drive */
function thumbKey(it) { return it.miniatura ? 'm:' + it.miniatura : (it.idCopia || it.idFoto) ? 'd:' + (it.idCopia || it.idFoto) : ''; }
async function fillThumbs(root) {
  const els = $$('[data-thumb]', root).filter(el => el.dataset.thumb && !el.style.backgroundImage);
  for (let i = 0; i < els.length; i += 10) {
    const chunk = els.slice(i, i + 10), ids = chunk.map(e => e.dataset.thumb).filter(id => !D.thumbs[id]);
    if (ids.length) Object.assign(D.thumbs, await T('thumbs', ids).catch(() => ({})));
    chunk.forEach(e => { const u = D.thumbs[e.dataset.thumb]; if (u) e.style.backgroundImage = `url('${u}')`; });
  }
}

/* ---------------------------------------------------------------- scheda targa */
function bindDrawer() {
  const host = $('#plateHost'), close = () => { host.hidden = true; D.plate = null; };
  $('#pClose').onclick = close; host.querySelector('.scrim').onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !host.hidden) close(); });
  $$('#photoSeg button').forEach(b => b.onclick = () => { D.photoKind = b.dataset.k; $$('#photoSeg button').forEach(x => x.setAttribute('aria-pressed', x === b)); showPhoto(); });
  $('#eSave').onclick = saveEdit;
  $('#dosDown').onclick = () => dossier('down'); $('#dosSave').onclick = () => dossier('save');
  $('#dosMerge').onclick = () => $('#dosFile').click();
  $('#dosFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) dossier('merge', f); };
  $('#aFileBtn').onclick = () => $('#aFile').click();
  $('#aFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) attach(f); };
  $('#aNoteBtn').onclick = () => attach(null);
}
async function openPlate(targa, selId) {
  $('#plateHost').hidden = false;
  $('#pPlate').innerHTML = plateHtml(targa, 44); $('#pSummary').textContent = 'Carico…';
  $('#bigPhoto').innerHTML = '<span class="spinner"></span>'; $('#strip').innerHTML = ''; $('#pAtt').innerHTML = ''; $('#pFiles').innerHTML = '';
  try {
    D.plate = await T('getPlate', targa);
    const p = D.plate, n = p.volte != null ? p.volte : p.segnalazioni.length, nf = p.segnalazioni.length;
    D.sel = Math.max(0, p.segnalazioni.findIndex(s => s.id === selId));
    $('#openDrive').href = p.cartellaLink || '#';
    $('#pSummary').innerHTML = n ? `Segnalata <b style="color:var(--ink)">${n} ${n === 1 ? 'volta' : 'volte'}</b>${nf > n ? ` · ${nf} foto` : ''} in ${p.giorni} ${p.giorni === 1 ? 'giorno' : 'giorni'} · prima ${esc(fmtDate(p.prima))} · ultima ${esc(fmtDate(p.ultima))}
      <div style="margin-top:6px">${p.mesi.map(m => `<span class="tag imp" style="margin:2px">${esc(m.mese.slice(5))}/${esc(m.mese.slice(2, 4))} · ${m.n}</span>`).join('')}</div>` : 'Nessuna segnalazione registrata nell\'app per questa targa: guarda i file nella cartella.';
    renderVehBox();
    $('#strip').innerHTML = p.segnalazioni.map((s, i) => `<button aria-pressed="${i === D.sel}" data-i="${i}"><div class="thumb" data-thumb="${esc(thumbKey(s))}"></div><small>${esc(fmtDate(s.dataFoto || s.ricevuta))}</small>${!s.mese && s.statoDrive !== 'in coda' ? '<small class="st-arch">Archivio storico</small>' : ''}</button>`).join('');
    $$('#strip button').forEach(b => b.onclick = () => { D.sel = +b.dataset.i; $$('#strip button').forEach(x => x.setAttribute('aria-pressed', x === b)); renderSel(); });
    fillThumbs($('#strip')); renderAtt(); renderSel();
    T('plateFiles', targa).then(fs => {
      const note = new Set(); D.plate.segnalazioni.forEach(x => { if (x.idFoto) note.add(x.idFoto); if (x.idCopia) note.add(x.idCopia); });
      fs = fs.filter(f => !note.has(f.id));
      $('#pFiles').innerHTML = fs.length ? fs.map(f => `<div><button class="linkbtn" style="padding:2px 0" data-f="${esc(f.id)}">${esc(f.nome)}</button> <span class="faint">${esc(f.data)}</span></div>`).join('') : 'Nessun file';
      $$('[data-f]', $('#pFiles')).forEach(b => b.onclick = () => showFile(b.dataset.f));
    }).catch(() => {});
  } catch (e) { $('#pSummary').textContent = e.message; sessErr(e); }
}
function renderVehBox() {
  const v = D.plate.veicolo || {};
  $('#pVeh').innerHTML = `<div class="vform">
      <label class="field"><small>N. autorizzazione</small><input id="wAut" value="${esc(v.autorizzazione || '')}"></label>
      <label class="field"><small>Comune</small><input id="wCom" value="${esc(v.comune || '')}"></label>
      <label class="field"><small>Provincia</small><input id="wProv" value="${esc(v.provincia || '')}" maxlength="2"></label>
      <label class="field"><small>Modello</small><input id="wMod" value="${esc(v.modello || '')}"></label>
      <label class="field"><small>Colore</small><input id="wCol" value="${esc(v.colore || '')}"></label>
      <label class="field"><small>Titolare</small><input id="wTit" value="${esc(v.titolare || '')}"></label></div>
    <label class="field" style="margin-top:8px"><small>Note</small><input id="wNote" value="${esc(v.note || '')}"></label>
    <div style="display:flex;gap:10px;align-items:center;margin-top:10px"><button class="btn btn-ghost btn-sm" id="wSave">Salva dati veicolo</button>
      <span class="faint" style="font-size:12px">Cartella: ${esc(v.nomeCartella || '—')}</span></div>`;
  $$('[data-vf]', $('#pVeh')).forEach(c => c.onclick = () => c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'));
  $('#wSave').onclick = async () => {
    const flags = {}; $$('[data-vf]', $('#pVeh')).forEach(c => (flags[c.dataset.vf] = c.getAttribute('aria-pressed') === 'true'));
    try {
      await T('saveVehicle', D.plate.targa, { autorizzazione: $('#wAut').value, comune: $('#wCom').value, provincia: $('#wProv').value, modello: $('#wMod').value, colore: $('#wCol').value, titolare: $('#wTit').value, note: $('#wNote').value }, flags);
      toast('Dati del veicolo salvati, cartella aggiornata', 'ok'); openPlate(D.plate.targa, (D.plate.segnalazioni[D.sel] || {}).id);
    } catch (e) { fail(e); }
  };
}
const fullDate = v => { const d = new Date(v); return isNaN(d) ? String(v || '') : d.toLocaleString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
const puoEliminare = s => D.me && (D.me.ruolo === 'Admin' || (s.operatore || '').toLowerCase() === (D.me.email || '').toLowerCase());
async function eliminaDaScheda() {
  const s = D.plate && D.plate.segnalazioni[D.sel]; if (!s) return;
  if (!(await confermaElimina('Foto del ' + fmtDate(s.dataFoto || s.ricevuta)))) return;
  try {
    await T('deleteReport', s.id); toast('Segnalazione eliminata', 'ok');
    const resto = D.plate.segnalazioni.filter(x => x.id !== s.id);
    if (!resto.length) $('#pClose').click(); else openPlate(D.plate.targa, resto[Math.min(D.sel, resto.length - 1)].id);
    if (!$('#vSegnalazioni').hidden) loadReports && loadReports(); if (MAPDATA && !$('#vMappa').hidden) loadMap();
  } catch (e) { fail(e); }
}
function renderSel() {
  const s = D.plate.segnalazioni[D.sel];
  $('#pRepBox').hidden = !s;
  $('#eDel').hidden = !s || !puoEliminare(s); if (!$('#eDel').firstChild) slideDelete($('#eDel'), eliminaDaScheda);
  const sc = $('#eScud');
  sc.hidden = !s; if (s) { sc.setAttribute('aria-pressed', !!s.scudettoOk); sc.textContent = s.scudettoOk ? '★ Scudetto leggibile' : '☆ Scudetto leggibile'; }
  sc.onclick = async () => {
    const cur = D.plate.segnalazioni[D.sel]; if (!cur) return;
    try { await T('setScudetto', cur.id, !cur.scudettoOk); cur.scudettoOk = !cur.scudettoOk; renderSel();
      toast(cur.scudettoOk ? 'Segnata come scudetto leggibile' : 'Tolta dagli scudetti leggibili', 'ok'); if (!$('#vAnalisi').hidden) loadSpecchietto(); } catch (e) { fail(e); }
  };
  $('#pDove').hidden = true;
  if (!s) { $('#bigPhoto').innerHTML = '<span class="faint">Nessuna foto registrata nell\'app</span>'; return; }
  { const d = dove(s); $('#pDove').className = 'dove-big ' + d.c; $('#pDove').innerHTML = `<b>${d.c === 'mese' || d.c === 'st' ? '✓' : d.c === 'att' ? '⏳' : '⚠'}</b><span>${esc(d.lungo)}</span>`; $('#pDove').hidden = false; }
  const fl = Object.keys(FL).filter(k => s[k]).map(k => FL[k]).concat(s.segnalaOggi ? ['Segnala oggi'] : []).join(', ');
  $('#pKv').innerHTML = [['Data e ora foto', s.dataFoto ? fullDate(s.dataFoto) : '—'], ['Dove si trova', dove(s).lungo], ['Ricevuta', fullDate(s.ricevuta)], ['Luogo', s.luogo || '—'], ['Coordinate', s.lat !== '' && s.lat != null ? `${Number(s.lat).toFixed(6)}, ${Number(s.lng).toFixed(6)}` : '—'],
    ['Osservato', fl || '—'], ['Tipo foto', s.tipoFoto], ['Inviata da', s.nome], ['Modo', s.modalita || '—'], ['File', s.nomeFoto || '—']]
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('#eTarga').value = s.targa; $('#eLuogo').value = s.luogo; $('#eNota').value = s.nota; $('#eData').value = toLocalInput(s.dataFoto ? new Date(s.dataFoto) : null); $('#eData').dataset.orig = $('#eData').value;
  $('#pHash').textContent = s.hash ? 'SHA-256 della foto archiviata: ' + s.hash : '';
  $('#photoSeg').hidden = !s.idCopia;
  showPhoto();
  T('reportHistory', s.id).then(h => { $('#pHist').innerHTML = h.length ? '<div class="lbl" style="margin:6px 0 2px">Modifiche</div>' + h.map(x => `<div>${esc(fmtDate(x.data))} · ${esc(x.chi)} · ${esc(x.dettaglio)}</div>`).join('') : ''; }).catch(() => {});
}
document.addEventListener('click', e => { const im = e.target.closest && e.target.closest('#bigPhoto img'); if (im) zoomFoto(im.src); });
async function showFile(id) {
  const box = $('#bigPhoto'); box.innerHTML = '<span class="spinner"></span>';
  if (!D.photoCache[id]) D.photoCache[id] = await T('photo', id).catch(() => '');
  box.innerHTML = D.photoCache[id] ? `<img alt="Foto" src="${D.photoCache[id]}">` : '<span class="faint">Anteprima non disponibile</span>';
}
async function showPhoto() {
  const s = D.plate && D.plate.segnalazioni[D.sel]; if (!s) return;
  if (!s.idFoto) {                       // appena arrivata: il ponte non l'ha ancora archiviata su Drive
    const box = $('#bigPhoto'); box.innerHTML = '<span class="spinner"></span>';
    const r = s.miniatura ? await sb.storage.from('miniature').createSignedUrl(s.miniatura, 600) : { data: null };
    box.innerHTML = (r.data && r.data.signedUrl ? `<img alt="Foto" src="${esc(r.data.signedUrl)}">` : '') + '<div class="faint" style="font-size:12.5px;margin-top:6px">Foto in archiviazione su Drive: tra poco qui c\'è l\'originale.</div>';
    return;
  }
  showFile(D.photoKind === 'orig' || !s.idCopia ? s.idFoto : s.idCopia);
}
async function saveEdit() {
  const s = D.plate.segnalazioni[D.sel];
  try {
    const dataCambiata = $('#eData').value && $('#eData').value !== $('#eData').dataset.orig;
    const r = await T('staffUpdateReport', s.id, { targa: normPlate($('#eTarga').value), luogo: $('#eLuogo').value, nota: $('#eNota').value, dataFoto: dataCambiata ? $('#eData').value : '' });
    toast(!r.modifiche ? 'Nessuna modifica' : r.mappa ? 'Modifica salvata · punto sulla mappa aggiornato' : 'Modifica salvata', 'ok');
    if (r.modifiche) { const nt = normPlate($('#eTarga').value) || D.plate.targa; openPlate(nt, s.id); loadReports(false); }
  } catch (e) { fail(e); }
}
function renderAtt() {
  const a = D.plate.allegati;
  $('#pAtt').innerHTML = a.length ? a.map(x => `<div class="att"><span class="tag ${x.tipo === 'Fascicolo' ? 'ok' : 'imp'}">${esc(x.tipo)}</span>
    <div style="flex:1;min-width:0">${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.titolo || x.nome)}</a>` : `<b>${esc(x.titolo || 'Nota')}</b>`}${x.nota ? `<div class="muted" style="font-size:12.5px">${esc(x.nota)}</div>` : ''}</div>
    <span class="faint" style="font-size:12px">${esc(fmtDate(x.data))}</span></div>`).join('') : '<div class="faint" style="font-size:13px">Nessun allegato</div>';
}
function fileToB64(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); }); }
async function attach(file) {
  const note = $('#aNote').value.trim();
  if (!file && !note) return toast('Scrivi una nota o scegli un file', 'err');
  const p = { targa: D.plate.targa, titolo: file ? (note || file.name) : '', nota: file ? '' : note };
  if (file) { if (file.size > 20 * 1048576) return toast('File troppo grande (max 20 MB)', 'err'); p.fileName = file.name; p.mimeType = file.type; p.data = await fileToB64(file); }
  try { await T('addAttachment', p); toast('Salvato nella cartella della targa', 'ok'); $('#aNote').value = ''; D.plate = await T('getPlate', D.plate.targa); renderAtt(); } catch (e) { fail(e); }
}
function downloadB64(b64, name) {
  const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function dossier(mode, esposto) {
  const b = $({ down: '#dosDown', save: '#dosSave', merge: '#dosMerge' }[mode]), label = b.textContent; b.disabled = true; b.innerHTML = '<span class="spinner"></span> Preparo…';
  try {
    const r = await T('buildDossier', D.plate.targa, { salva: mode === 'save' });
    if (mode === 'down') downloadB64(r.data, r.name);
    if (mode === 'save') { toast('Fascicolo salvato nella cartella della targa', 'ok'); D.plate = await T('getPlate', D.plate.targa); renderAtt(); }
    if (mode === 'merge') {
      if (!window.PDFLib) throw new Error('Libreria PDF non caricata, riprova');
      const out = await PDFLib.PDFDocument.create();
      for (const src of [new Uint8Array(await esposto.arrayBuffer()), Uint8Array.from(atob(r.data), c => c.charCodeAt(0))]) {
        const doc = await PDFLib.PDFDocument.load(src, { ignoreEncryption: true });
        (await out.copyPages(doc, doc.getPageIndices())).forEach(pg => out.addPage(pg));
      }
      const b64 = await out.saveAsBase64(), name = D.plate.targa + ' - ESPOSTO CON FASCICOLO.pdf';
      await T('addAttachment', { targa: D.plate.targa, titolo: 'Esposto con fascicolo', fileName: name, mimeType: 'application/pdf', data: b64, tipo: 'fascicolo' });
      downloadB64(b64, name); toast('Esposto e fascicolo uniti: salvati nella cartella e scaricati', 'ok');
      D.plate = await T('getPlate', D.plate.targa); renderAtt();
    }
  } catch (e) { fail(e); } finally { b.disabled = false; b.textContent = label; }
}

/* ---------------------------------------------------------------- verifica targa */
function bindVerifica() {
  $('#vqGo').onclick = verify;
  $('#vqT').addEventListener('keydown', e => { if (e.key === 'Enter') verify(); });
  let tmr = 0;
  $('#vqT').addEventListener('input', e => { e.target.value = normPlate(e.target.value); clearTimeout(tmr); tmr = setTimeout(suggerisci, 220); });
  $('#vqSug').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; $('#vqT').value = b.dataset.t; $('#vqSug').innerHTML = ''; verify(); };
  $('#staleM').onchange = loadStale;
}
/** Mentre si scrive: le targhe che contengono quel pezzo */
async function suggerisci() {
  const q = normPlate($('#vqT').value), box = $('#vqSug');
  if (q.length < 2) { box.innerHTML = ''; return; }
  try {
    const l = await T('suggestPlates', q);
    if (normPlate($('#vqT').value) !== q) return;
    box.innerHTML = l.length ? `<div class="faint" style="font-size:12.5px;margin:2px 0 8px">${l.length === 24 ? 'Le prime 24 targhe' : l.length + (l.length === 1 ? ' targa' : ' targhe')} con «${esc(q)}» · tocca per aprirla</div>` +
      l.map(x => `<button class="sug" data-t="${esc(x.targa)}">${plateHtml(x.targa, 22)}<span>${esc(x.info || 'dati da completare')}${x.volte ? ` · ${x.volte} foto` : ''}</span></button>`).join('')
      : `<div class="faint" style="font-size:12.5px">Nessuna targa contiene «${esc(q)}»</div>`;
    box.dataset.n = l.length; box.dataset.uno = l.length === 1 ? l[0].targa : '';
  } catch (e) { box.innerHTML = ''; }
}
async function verify() {
  let t = normPlate($('#vqT').value); if (!t) return;
  // targa scritta a metà: se c'è una sola targa che la contiene si apre quella, altrimenti si mostrano le possibilità
  if (!/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(t)) {
    const l = await T('suggestPlates', t).catch(() => []);
    if (!l.some(x => x.targa === t)) {
      if (l.length === 1) { t = l[0].targa; $('#vqT').value = t; }
      else if (l.length > 1) { $('#vqOut').innerHTML = ''; return suggerisci(); }
    }
  }
  $('#vqSug').innerHTML = '';
  const out = $('#vqOut'); out.innerHTML = '<span class="spinner"></span>';
  try {
    const r = await T('verifyPlate', t), v = r.veicolo || {};
    const cls = { completa: 'ok', incompleta: 'half', 'non trovata': 'no' }[r.esito];
    const txt = { completa: 'Targa completa', incompleta: 'Targa nell\'Indice, dati incompleti: mancano ' + (v.mancanti || []).join(', '), 'non trovata': 'Targa non presente: compila i dati per crearla' }[r.esito];
    out.innerHTML = `<div class="esito ${cls}">${plateHtml(t, 30)} ${esc(txt)} · ${r.segnalazioni} segnalazioni</div>
      <div class="vform" style="margin-top:12px">
        <label class="field"><small>N. autorizzazione</small><input id="qAut" value="${esc(v.autorizzazione || '')}"></label>
        <label class="field"><small>Comune</small><input id="qCom" value="${esc(v.comune || '')}"></label>
        <label class="field"><small>Provincia</small><input id="qProv" value="${esc(v.provincia || '')}" maxlength="2" placeholder="automatica"></label>
        <label class="field"><small>Modello</small><input id="qMod" value="${esc(v.modello || '')}"></label>
        <label class="field"><small>Colore</small><input id="qCol" value="${esc(v.colore || '')}"></label>
        <label class="field"><small>Titolare</small><input id="qTit" value="${esc(v.titolare || '')}"></label></div>
      <div style="display:flex;gap:10px;margin-top:12px"><button class="btn btn-primary btn-sm" id="qSave">${r.esito === 'non trovata' ? 'Crea targa e cartella' : 'Salva'}</button>
        ${r.esito !== 'non trovata' ? '<button class="btn btn-ghost btn-sm" id="qOpen">Apri la scheda</button>' : ''}</div>`;
    $$('[data-qf]').forEach(c => c.onclick = () => c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'));
    $('#qSave').onclick = async () => {
      const flags = {}; $$('[data-qf]').forEach(c => (flags[c.dataset.qf] = c.getAttribute('aria-pressed') === 'true'));
      try { await T('saveVehicle', t, { autorizzazione: $('#qAut').value, comune: $('#qCom').value, provincia: $('#qProv').value, modello: $('#qMod').value, colore: $('#qCol').value, titolare: $('#qTit').value }, flags); toast('Salvato', 'ok'); verify(); }
      catch (e) { fail(e); }
    };
    if ($('#qOpen')) $('#qOpen').onclick = () => openPlate(t);
  } catch (e) { out.innerHTML = ''; fail(e); }
}
async function loadStale() {
  try {
    const l = await T('stalePlates', $('#staleM').value);
    $('#staleList').innerHTML = l.length ? `<div class="faint" style="margin-bottom:8px">${l.length}${l.length === 300 ? '+' : ''} targhe</div><div class="flags">` +
      l.slice(0, 120).map(x => `<button class="chip" data-st="${esc(x.targa)}" title="${esc(x.nomeCartella)}">${esc(prettyPlate(x.targa))} · ${esc(x.ultima ? fmtDate(x.ultima).split(',')[0] : 'mai')}</button>`).join('') + '</div>' : 'Nessuna';
    $$('[data-st]').forEach(b => b.onclick = () => openPlate(b.dataset.st));
  } catch (e) { fail(e); }
}

/* ---------------------------------------------------------------- caricamento multiplo */
const M = { list: [], busy: false };
function bindMulti() {
  const drop = $('#drop');
  drop.onclick = () => $('#mFiles').click();
  $('#mFiles').onchange = e => { addMulti(e.target.files); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('on'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('on'); }));
  drop.addEventListener('drop', e => addMulti(e.dataTransfer.files));
  $('#mUpload').onclick = uploadMulti;
  $('#mAiAll').onclick = async () => { for (const it of M.list.filter(x => !x.targa && x.stato === 'pronta')) await aiOne(it); };
}
async function addMulti(files) {
  const add = [...files].filter(f => f.type.indexOf('image/') === 0).map(f => ({ f, id: Math.random().toString(36).slice(2), targa: '', data: '', luogo: '', tipo: 'VETTURA', stato: 'lettura', msg: '', lat: '', lng: '' }));
  M.list = M.list.concat(add); renderMulti();
  for (const it of add) {
    const m = it.f.name.toUpperCase().match(/([A-Z]{2})\s?(\d{3})\s?([A-Z]{2})/);
    if (m) it.targa = m[1] + m[2] + m[3];
    if (/SCUDETTO/i.test(it.f.name)) it.tipo = 'SCUDETTO'; else if (/[-_ ]TARGA/i.test(it.f.name)) it.tipo = 'TARGA';
    try { const ex = window.exifr ? await exifr.parse(it.f, { gps: true, pick: ['DateTimeOriginal', 'latitude', 'longitude'] }) : null;
      if (ex && ex.DateTimeOriginal instanceof Date) it.data = toLocalInput(ex.DateTimeOriginal);
      if (ex && typeof ex.latitude === 'number') { it.lat = ex.latitude; it.lng = ex.longitude; } } catch (e) { /* niente dati interni */ }
    const r = await readPhoto(it.f);
    if (!it.targa && r.targa) it.targa = r.targa;
    if (r.date) it.data = toLocalInput(r.date);
    if (r.addr) it.luogo = r.addr;
    it.stato = 'pronta'; renderMulti();
  }
}
function renderMulti() {
  const admin = D.me.ruolo === 'Admin';
  $('#mTable').innerHTML = M.list.length ? `<tr><th></th><th>Targa</th><th>Data e ora</th><th>Luogo</th><th>Tipo</th><th>Stato</th><th></th></tr>` + M.list.map(it => `<tr data-id="${it.id}">
    <td><div class="th" style="background-image:url('${it.url || (it.url = URL.createObjectURL(it.f))}')"></div></td>
    <td><input data-k="targa" value="${esc(it.targa)}" maxlength="10" style="width:110px;font-weight:700;text-transform:uppercase"></td>
    <td><input data-k="data" type="datetime-local" step="1" value="${esc(it.data)}"></td>
    <td><input data-k="luogo" value="${esc(it.luogo)}"></td>
    <td><select data-k="tipo">${['VETTURA', 'TARGA', 'SCUDETTO'].map(t => `<option ${t === it.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
    <td><span class="st ${{ ok: 'ok', errore: 'err', doppia: 'dup', invio: 'run', lettura: 'run', ai: 'run' }[it.stato] || ''}">${esc({ lettura: 'Lettura…', pronta: it.targa ? 'Pronta' : 'Manca la targa', invio: 'Invio…', ok: 'Caricata', doppia: 'Già presente', errore: 'Errore', ai: 'Analisi AI…' }[it.stato])}</span>${it.msg ? `<div class="faint" style="font-size:11.5px">${esc(it.msg)}</div>` : ''}</td>
    <td style="white-space:nowrap">${admin && it.stato === 'pronta' ? `<button class="btn btn-ghost btn-sm" data-ai="${it.id}">AI</button>` : ''}${['pronta', 'errore'].includes(it.stato) ? `<button class="btn btn-sm" style="color:var(--crit)" data-rm="${it.id}">Togli</button>` : ''}</td></tr>`).join('') : '';
  $$('#mTable [data-k]').forEach(inp => inp.onchange = () => { const it = M.list.find(x => x.id === inp.closest('tr').dataset.id); it[inp.dataset.k] = inp.dataset.k === 'targa' ? normPlate(inp.value) : inp.value; if (inp.dataset.k === 'targa') renderMulti(); });
  $$('#mTable [data-ai]').forEach(b => b.onclick = () => aiOne(M.list.find(x => x.id === b.dataset.ai)));
  $$('#mTable [data-rm]').forEach(b => b.onclick = () => { M.list = M.list.filter(x => x.id !== b.dataset.rm); renderMulti(); });
  const ready = M.list.filter(x => x.stato === 'pronta' && x.targa).length, noT = M.list.filter(x => x.stato === 'pronta' && !x.targa).length;
  $('#mUpload').disabled = !ready || M.busy; $('#mAiAll').disabled = !noT || M.busy;
  $('#mInfo').textContent = M.list.length ? `${ready} pronte · ${noT} senza targa · ${M.list.filter(x => x.stato === 'ok').length} caricate` : '';
}
async function aiOne(it) {
  if (!it) return;
  it.stato = 'ai'; renderMulti();
  try {
    const data = await fileToB64(it.f);
    const r = await T('analyzeWithAI', { data, mime: it.f.type || 'image/jpeg' });
    if (r.targa) it.targa = r.targa;
    if (r.dataOra && !it.data) it.data = r.dataOra.replace(' ', 'T');
    if (r.indirizzo && !it.luogo) it.luogo = r.indirizzo;
    if (r.tipoFoto) it.tipo = r.tipoFoto;
    it.msg = r.targa ? `AI: certezza ${Math.round((r.certezza || 0) * 100)}%` : 'AI: targa non leggibile';
  } catch (e) { it.msg = e.message; }
  it.stato = 'pronta'; renderMulti();
}
async function uploadMulti() {
  M.busy = true; renderMulti();
  const todo = M.list.filter(x => x.stato === 'pronta' && x.targa);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const it = todo[i++]; it.stato = 'invio'; renderMulti();
      try {
        const r = await T('multiUpload', { targa: it.targa, tipoFoto: it.tipo, dataFoto: it.data ? new Date(it.data).toISOString() : '', luogo: it.luogo,
          lat: it.lat, lng: it.lng, flags: {}, veicolo: {}, originale: { data: await fileToB64(it.f), mime: it.f.type || 'image/jpeg' } });
        it.stato = r.status === 'duplicato' ? 'doppia' : 'ok'; it.msg = r.status === 'duplicato' ? 'Era già caricata' : (r.nomeFoto || '');
      } catch (e) { it.stato = 'errore'; it.msg = e.message; if (sessErr(e)) return; }
      renderMulti();
    }
  };
  await Promise.all([worker(), worker()]);
  M.busy = false; renderMulti(); toast('Caricamento finito', 'ok');
}

/* ---------------------------------------------------------------- analisi e mappa */
let SPEC = [], SPEC_F = 'ok';
async function loadSpecchietto() {
  try { SPEC = await T('specchietto', $('#aDays').value); drawSpecchietto(); } catch (e) { fail(e); }
}
function drawSpecchietto() {
  const nomi = { ok: 'Leggibile', 'da controllare': 'Da controllare', manca: 'Nessuna foto' }, cls = { ok: 'ok', 'da controllare': 'dc', manca: 'no' };
  const l = SPEC.filter(x => SPEC_F === 'tutte' || x.stato === SPEC_F);
  const nOk = SPEC.filter(x => x.stato === 'ok').length, nDc = SPEC.filter(x => x.stato === 'da controllare').length;
  $('#specSub').textContent = `${nOk} con scudetto leggibile · ${nDc} da controllare · segnale dalla scheda della targa con ☆`;
  $('#specList').innerHTML = l.length ? l.slice(0, 200).map((x, i) => `<button class="spec" data-sp="${esc(x.targa)}" data-id="${esc(x.id)}">
      <span class="pos">${i + 1}</span>${x.thumb ? `<img class="th" data-th="${esc(x.thumb)}" alt="">` : '<span class="th"></span>'}
      ${plateHtml(x.targa, 22)}<span class="n">${x.n}<small>segnalazioni · ultima ${esc(fmtDate(new Date(x.ultima).toISOString()))}</small></span>
      <span class="st ${cls[x.stato]}">${nomi[x.stato]}</span></button>`).join('')
    : `<div class="faint" style="padding:8px 4px">${SPEC_F === 'ok' ? 'Nessuna targa del periodo ha ancora lo scudetto segnato come leggibile. Apri una targa, scegli la foto dello scudetto e premi ☆ Scudetto leggibile.' : 'Nessuna targa in questo elenco.'}</div>`;
  $$('#specList [data-sp]').forEach(b => b.onclick = () => openPlate(b.dataset.sp, b.dataset.id || undefined));
  const keys = [...new Set($$('#specList [data-th]').map(i => i.dataset.th))];
  if (keys.length) T('thumbs', keys).then(m => $$('#specList [data-th]').forEach(i => { if (m[i.dataset.th]) i.src = m[i.dataset.th]; })).catch(() => {});
}
$$('[data-spec]').forEach(b => b.onclick = () => { SPEC_F = b.dataset.spec; $$('[data-spec]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawSpecchietto(); });
async function loadAnalisi() {
  try {
    const [al, s] = await Promise.all([T('getAlerts'), T('getStats', $('#aDays').value)]);
    const icon = { critico: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/>', attenzione: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>' };
    const col = { critico: 'var(--crit)', attenzione: 'var(--warn)', info: 'var(--info)' }, lv = { critico: 'Critico', attenzione: 'Attenzione', info: 'Informazione' };
    $('#alerts').innerHTML = al.length ? al.map(a => `<button class="al glass ${a.livello}" ${a.targa ? `data-plate="${esc(a.targa)}"` : ''}>
      <span class="ic"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" style="stroke:${col[a.livello]}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${icon[a.livello]}</svg></span>
      <span class="lv">${lv[a.livello]} · ${esc(a.tipo)}</span><span class="tt">${esc(a.titolo)}</span><span class="dd">${esc(a.dettaglio)}</span></button>`).join('') : '<div class="card glass faint">Nessun avviso in questo momento</div>';
    $$('#alerts [data-plate]').forEach(b => b.onclick = () => openPlate(b.dataset.plate));
    $('#perDaySub').textContent = `${s.totale} in ${s.giorni} giorni · media ${(s.totale / s.giorni).toFixed(1)} al giorno`;
    chartDays($('#chDays'), s.perGiorno); chartHeat($('#chHeat'), s.orari);
    anello($('#rPos'), s.conPosizione, s.totale, 'Sulla mappa', `${s.conPosizione.toLocaleString('it-IT')} di ${s.totale.toLocaleString('it-IT')} hanno la posizione`);
    anello($('#rLuogo'), s.conLuogo, s.totale, 'Con il luogo', `${s.conLuogo.toLocaleString('it-IT')} hanno via o zona`);
    anello($('#rTarga'), s.conTarga, s.totale, 'Con la targa', `${(s.totale - s.conTarga).toLocaleString('it-IT')} ancora da completare`);
    chartHBars($('#chPlates'), s.topTarghe, { plate: true, onClick: t => openPlate(t) });
    { const g = $('#aDays'); $('#nPlates').textContent = (g.value === '3650' ? 'tutte le foto' : 'foto scattate negli ultimi ' + g.selectedOptions[0].textContent) + (s.topTarghe.length > 8 ? ' · ' + s.topTarghe.length + ' targhe, scorri' : ''); }
    chartDonut($('#chDonut'), s.comuni); chartHBars($('#chMembers'), s.membri);
    chartHBars($('#chFlags'), s.spunte.filter(x => x.n));
    loadSpecchietto();
    entraInSequenza($('#vAnalisi'));
  } catch (e) { fail(e); }
}
$('#aDays') && $('#aDays').addEventListener('change', loadAnalisi);
/* ---------------------------------------------------------------- mappa vera (OpenStreetMap + Leaflet) */
let LMAP = null, LLAYER = null, MAPDATA = null;
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Mappa non raggiungibile: controlla la rete')); document.head.appendChild(s); }); }
async function mapLib() {
  if (window.L && L.markerClusterGroup) return;
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js');
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.min.js');
}
async function loadMap() {
  try {
    await mapLib();
    if (!LMAP) {
      LMAP = L.map('map', { zoomControl: true, attributionControl: true, tap: true }).setView([45.4642, 9.19], 11);
      LMAP.on('popupopen', e => scorriMappa(e.popup));
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'osm-dark',
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(LMAP);
    }
    setTimeout(() => LMAP.invalidateSize(), 50);
    MAPDATA = await T('mapPoints', $('#mDays').value);
    drawPins();
  } catch (e) { fail(e); }
}
function drawPins() {
  if (!LMAP || !MAPDATA) return;
  const q = normPlate($('#mPlate').value || '');
  const pts = MAPDATA.punti.filter(p => !q || (p.targa || '').includes(q));
  if (LLAYER) LMAP.removeLayer(LLAYER);
  LLAYER = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50, spiderfyOnMaxZoom: true,
    iconCreateFunction: c => { const n = c.getChildCount(), d = n < 10 ? 34 : n < 100 ? 42 : 52; return L.divIcon({ html: `<div class="clu" style="width:${d}px;height:${d}px">${n}</div>`, className: '', iconSize: [d, d] }); } });
  const icon = L.divIcon({ html: '<div class="pin"></div>', className: '', iconSize: [14, 14] });
  const riga = p => `<div class="r">${p.targa ? plateHtml(p.targa, 20) : '<b>Senza targa</b>'}<small>${esc(p.t ? fmtDate(new Date(p.t).toISOString()) : '')}${p.ind ? ' · ' + esc(p.ind) : ''}</small><div style="display:flex;gap:6px">${p.targa ? `<button data-open="${esc(p.targa)}">Apri scheda</button>` : ''}</div>${puoEliminare({ operatore: p.op }) ? `<div data-delp="${esc(p.id)}"></div>` : ''}</div>`;
  pts.forEach(p => L.marker([p.lat, p.lng], { icon }).bindPopup(`<div class="pp">${riga(p)}</div>`).addTo(LLAYER));
  LLAYER.on('clusterclick', e => { if (LMAP.getZoom() >= 17) { const ms = e.layer.getAllChildMarkers(); L.popup().setLatLng(e.latlng).setContent(`<div class="pp">${ms.slice(0, 50).map(m => m.getPopup().getContent().replace(/^<div class="pp">|<\/div>$/g, '')).join('')}</div>`).openOn(LMAP); } });
  LMAP.addLayer(LLAYER);
  if (pts.length) LMAP.fitBounds(L.latLngBounds(pts.map(p => [p.lat, p.lng])).pad(0.15), { maxZoom: 15 });
  const senza = MAPDATA.totale - MAPDATA.punti.length;
  $('#mSub').textContent = `${pts.length} segnalazioni sulla mappa` + (senza > 0 ? ` · ${senza} senza posizione GPS non compaiono` : '') + ' · avvicina per vedere i singoli punti';
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.leaflet-popup [data-open]'); if (b) { LMAP.closePopup(); openPlate(b.dataset.open); } });
function scorriMappa(popup) {
  popup.getElement().querySelectorAll('[data-delp]').forEach(h => { if (!h.firstChild) slideDelete(h, async () => {
    LMAP.closePopup();
    if (!(await confermaElimina())) return;
    try { await T('deleteReport', h.dataset.delp); toast('Segnalazione eliminata', 'ok'); MAPDATA.punti = MAPDATA.punti.filter(p => p.id !== h.dataset.delp); MAPDATA.totale--; drawPins(); } catch (err) { fail(err); }
  }); });
}
$('#mDays') && $('#mDays').addEventListener('change', loadMap);
{ let tm; $('#mPlate') && $('#mPlate').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(drawPins, 250); }); }

/* ---------------------------------------------------------------- notifiche (Admin) */
function bindNotif() {
  ['nUnread', 'nImp', 'nTipo'].forEach(id => $('#' + id).addEventListener('change', loadNotif));
  $('#nAllRead').onclick = async () => { const rows = (D.alerts || []).filter(a => !a.letto).map(a => a.row); if (!rows.length) return; try { await T('markAlerts', rows, { letto: true }); loadNotif(); loadBadges(); } catch (e) { fail(e); } };
}
async function loadNotif() {
  try {
    const r = await T('listAlerts', { soloNonLetti: $('#nUnread').checked, soloImportanti: $('#nImp').checked, tipo: $('#nTipo').value });
    D.alerts = r.items;
    const sel = $('#nTipo').value; $('#nTipo').innerHTML = '<option value="">Tutti</option>' + r.tipi.map(t => `<option ${t === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
    $('#notSub').textContent = `${r.nonLetti} non lette`;
    $('#nList').innerHTML = r.items.length ? r.items.map(a => swipeWrap(a.row, `<div class="arow${a.letto ? '' : ' unread'}" data-row="${a.row}">
      <button class="star${a.importante ? ' on' : ''}" data-act="imp" aria-label="Importante">${a.importante ? '★' : '☆'}</button>
      <div class="faint">${esc(fmtDate(a.data))}<div title="${esc(a.operatore)}">${esc(a.operatore)}</div></div>
      <div><div class="t">${esc(a.tipo)}${a.targa ? ' · ' + esc(prettyPlate(a.targa)) : ''}</div>
        ${a.vecchio || a.nuovo ? `<div class="d">${a.vecchio ? esc(a.vecchio) + ' → ' : ''}${esc(a.nuovo)}</div>` : ''}${a.dettaglio ? `<div class="d">${esc(a.dettaglio)}</div>` : ''}</div>
      <div class="acts">${a.targa ? `<button data-act="open">Apri</button>` : ''}<button data-act="read">${a.letto ? 'Da leggere' : 'Letta'}</button></div></div>`, true)).join('')
      : '<div class="faint" style="padding:20px">Nessuna notifica</div>';
    $$('#nList [data-act]').forEach(b => b.onclick = async () => {
      const row = +b.closest('.arow').dataset.row, a = D.alerts.find(x => x.row === row), act = b.dataset.act;
      if (act === 'open') return openPlate(a.targa);
      const what = act === 'imp' ? { importante: !a.importante } : { letto: !a.letto };
      try { await T('markAlerts', [row], what); loadNotif(); loadBadges(); } catch (e) { fail(e); }
    });
    swipeDelete($('#nList'), { confirm: false, done: 'Notifica eliminata',
      onDelete: async id => { await T('markAlerts', [+id], { eliminato: true }); loadBadges(); } });
  } catch (e) { fail(e); }
}

/* ---------------------------------------------------------------- utenti (Admin) */
function bindUsers() {
  $('#nuGo').onclick = async () => {
    const b = $('#nuGo'), nome = $('#nuNome').value.trim(), email = $('#nuEmail').value.trim(), ruolo = $('#nuRuolo').value;
    if (!nome || !email) return toast('Scrivi nome ed email', 'err');
    const tel = telWa($('#nuTel').value);
    if ($('#nuTel').value.trim() && !tel) return toast('Numero di cellulare non valido', 'err');
    // la finestra di WhatsApp si apre subito (al tocco), altrimenti il telefono la blocca; poi ci mettiamo il messaggio
    let wa = tel ? window.open('', '_blank') : null;
    b.disabled = true; b.textContent = 'Creo…';
    try {
      const r = await T('createUser', nome, email, ruolo);
      const app = location.origin + location.pathname.replace(/admin\.html.*$/, '');
      const testo = `Ciao ${r.nome}, ti ho registrato nell'app Segnalazioni GAA.\nApri: ${app}\nEmail: ${r.email}\nPassword provvisoria: ${r.password}\nAl primo accesso ti chiederà di sceglierne una tua.`;
      $('#nuRes').hidden = false;
      $('#nuRes').innerHTML = `<div><b>${esc(r.nome)}</b> creato come <b>${esc(r.ruolo)}</b> · ${esc(r.email)}</div>
        <div>Password provvisoria</div><div class="pw">${esc(r.password)}</div>
        <div class="acts"><button class="btn btn-ghost btn-sm" id="nuCopy">Copia il messaggio</button>
        <a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="https://wa.me/${tel}?text=${encodeURIComponent(testo)}">${tel ? 'Invia su WhatsApp a ' + esc($('#nuTel').value.trim()) : 'Invia su WhatsApp'}</a></div>
        <div class="faint" style="font-size:12.5px">Questa password si vede solo adesso: mandala subito. Se si perde, usa "Password provvisoria" nell'elenco.</div>`;
      $('#nuCopy').onclick = async () => { try { await navigator.clipboard.writeText(testo); toast('Messaggio copiato', 'ok'); } catch (e) { toast('Copia non riuscita: seleziona la password a mano', 'err'); } };
      if (wa) { try { wa.location.href = `https://wa.me/${tel}?text=${encodeURIComponent(testo)}`; } catch (e) { /* resta il pulsante */ } wa = null; }
      $('#nuNome').value = $('#nuEmail').value = $('#nuTel').value = ''; $('#nuRuolo').value = 'Operator';
      loadUsers();
    } catch (e) { if (wa) wa.close(); fail(e); }
    finally { b.disabled = false; b.textContent = 'Crea'; }
  };
  $('#bSend').onclick = async () => { try { const a = $('#bTo').value; await T('broadcast', $('#bTitle').value, $('#bText').value, $('#bDur').value, a); toast(a ? 'Messaggio inviato a ' + $('#bTo').selectedOptions[0].textContent : 'Messaggio inviato a tutti', 'ok'); $('#bTitle').value = $('#bText').value = ''; loadBroadcasts(); } catch (e) { fail(e); } };
}
async function loadUsers() {
  try {
    const r = await T('listUsers');
    const pend = r.users.filter(u => u.stato === 'In attesa');
    $('#pendCard').hidden = !pend.length;
    $('#pendList').innerHTML = `<table class="mtable"><tr><th>Nome</th><th>Email</th><th>Registrato</th><th>Ruolo</th><th></th></tr>${pend.map(u => `<tr data-e="${esc(u.email)}">
      <td><b>${esc(u.nome)}</b></td><td>${esc(u.email)}</td><td>${esc(fmtDate(u.registrato))}</td>
      <td><select class="ctl" data-role-new style="height:34px">${['Operator', 'Supervisor', 'Admin'].map(x => `<option>${x}</option>`).join('')}</select></td>
      <td style="text-align:right;white-space:nowrap"><button class="btn btn-primary btn-sm" data-approve>Approva</button><button class="btn btn-danger btn-sm" data-block>Rifiuta</button></td></tr>`).join('')}</table>`;
    const rest = r.users.filter(u => u.stato !== 'In attesa');
    $('#uTable').innerHTML = `<tr><th>Nome</th><th>Email</th><th>Ruolo</th><th>Stato</th><th>Invii</th><th>Dispositivi</th><th>Ultimo accesso</th><th></th></tr>` + rest.map(u => `<tr data-e="${esc(u.email)}">
      <td><b>${esc(u.nome)}</b></td><td>${esc(u.email)}</td>
      <td><select class="ctl" data-role style="height:34px">${['Operator', 'Supervisor', 'Admin'].map(x => `<option ${x === u.ruolo ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
      <td><span class="tag ${u.stato === 'Autorizzato' ? 'ok' : 'rep'}">${esc(u.stato)}</span></td><td>${u.invii}</td>
      <td>${u.dispositivi.map(d => `<div style="font-size:12.5px">${esc(d.desc || d.id.slice(0, 14))} <button class="linkbtn" style="padding:0 4px;font-size:12px" data-rmdev="${esc(d.id)}">togli</button></div>`).join('') || '—'}</td>
      <td>${esc(u.ultimoAccesso ? fmtDate(u.ultimoAccesso) : '—')}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn btn-ghost btn-sm" data-edit data-nome="${esc(u.nome)}">Modifica</button><button class="btn btn-ghost btn-sm" data-pw>Password provvisoria</button>${u.stato === 'Autorizzato' ? '<button class="btn btn-danger btn-sm" data-block>Blocca</button>' : '<button class="btn btn-ghost btn-sm" data-approve>Riattiva</button>'}</td></tr>`).join('');
    const em = el => el.closest('tr').dataset.e;
    $$('[data-approve]').forEach(b => b.onclick = () => upd(em(b), Object.assign({ stato: 'Autorizzato' }, b.closest('tr').querySelector('[data-role-new]') ? { ruolo: b.closest('tr').querySelector('[data-role-new]').value } : {})));
    $$('[data-block]').forEach(b => b.onclick = () => confirm('Bloccare questo utente? Non potrà più entrare.') && upd(em(b), { stato: 'Bloccato' }));
    $$('[data-role]').forEach(s => s.onchange = () => upd(em(s), { ruolo: s.value }));
    $$('[data-pw]').forEach(b => b.onclick = async () => {
      if (!confirm('Dare a ' + em(b) + ' una password provvisoria? Quella attuale smetterà di funzionare.')) return;
      try { const r2 = await T('adminResetPassword', em(b)); await askConfirm({ title: 'Password provvisoria', text: r2.password + ' — comunicala a ' + em(b) + ': al primo accesso ne sceglierà una sua.', ok: 'Fatto', no: 'Chiudi' }); }
      catch (e) { fail(e); } });
    $$('[data-edit]').forEach(b => b.onclick = () => editUser(em(b), b.dataset.nome));
    $$('[data-rmdev]').forEach(b => b.onclick = async () => { if (!confirm('Togliere questo dispositivo? Su quel dispositivo l\'utente dovrà rientrare con email e password.')) return; try { await T('removeDevice', em(b), b.dataset.rmdev); loadUsers(); } catch (e) { fail(e); } });
    loadBroadcasts(); loadBadges();
  } catch (e) { fail(e); }
}
/** Numero per WhatsApp: solo cifre con prefisso internazionale (i cellulari italiani senza prefisso diventano 39…) */
function telWa(v) {
  let n = String(v || '').replace(/[^\d+]/g, '');
  if (!n) return '';
  if (n.startsWith('+')) n = n.slice(1); else if (n.startsWith('00')) n = n.slice(2); else if (/^3\d{8,9}$/.test(n)) n = '39' + n;
  return /^\d{8,15}$/.test(n) ? n : '';
}
/** Correggi nome ed email di un utente */
function editUser(email, nome) {
  const host = document.createElement('div'); host.className = 'ask';
  host.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true" style="width:min(400px,100%)"><b style="font-size:17px">Modifica utente</b>
    <label class="field" style="margin-top:12px"><small>Nome e cognome</small><input id="euNome" maxlength="60" value="${esc(nome)}"></label>
    <label class="field" style="margin-top:8px"><small>Email</small><input id="euEmail" type="email" autocapitalize="none" value="${esc(email)}"></label>
    <div class="faint" style="font-size:12.5px;margin-top:8px">Se cambi l'email, da quel momento l'utente entra con quella nuova (la password resta la stessa).</div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn btn-ghost btn-sm" data-x>Annulla</button><button class="btn btn-primary btn-sm" data-ok>Salva</button></div></div>`;
  document.body.appendChild(host); requestAnimationFrame(() => host.classList.add('on'));
  const close = () => { host.classList.remove('on'); setTimeout(() => host.remove(), 200); };
  host.querySelector('[data-x]').onclick = close;
  host.onclick = e => { if (e.target === host) close(); };
  host.querySelector('[data-ok]').onclick = async () => {
    const b = host.querySelector('[data-ok]'), n = $('#euNome').value.trim(), m = $('#euEmail').value.trim().toLowerCase();
    if (n.length < 2) return toast('Scrivi il nome', 'err');
    b.disabled = true; b.textContent = 'Salvo…';
    try {
      if (n !== nome) await T('updateUser', email, { nome: n });
      if (m !== email) await T('changeEmail', email, m);
      toast('Utente aggiornato', 'ok'); close(); loadUsers();
    } catch (e) { fail(e); b.disabled = false; b.textContent = 'Salva'; }
  };
}
async function upd(email, ch) { try { await T('updateUser', email, ch); toast('Utente aggiornato', 'ok'); loadUsers(); } catch (e) { fail(e); } }
async function loadBroadcasts() {
  T('messageTargets').then(us => { const sel = $('#bTo'), cur = sel.value;
    sel.innerHTML = '<option value="">Tutti</option>' + us.map(u => `<option value="${esc(u.id)}">${esc(u.nome)}</option>`).join(''); sel.value = cur; }).catch(() => {});
  const l = await T('listBroadcasts').catch(() => []), now = Date.now();
  $('#bList').innerHTML = l.map(b => {
    const scad = b.scade && new Date(b.scade).getTime() <= now;
    const st = !b.scade ? '<span class="st on">Sempre visibile</span>' : scad ? '<span class="st off">Scaduto</span>' : `<span class="st on">Visibile fino a ${esc(fmtDate(b.scade))}</span>`;
    return swipeWrap(b.id, `<div class="bmsg"><div class="tx"><b>${esc(b.titolo)}</b>${b.testo ? ' — ' + esc(b.testo) : ''}<div class="faint" style="font-size:12px;margin-top:2px">${b.a ? 'Solo a <b>' + esc(b.a) + '</b>' : 'A tutti'} · inviato ${esc(fmtDate(b.data))}</div></div>
      ${st}</div>`, true);
  }).join('') || '<div class="faint">Nessun messaggio inviato</div>';
  swipeDelete($('#bList'), { title: 'Eliminare questo messaggio?', text: 'Sparisce subito dall\'app di tutti.', done: 'Messaggio eliminato',
    onDelete: async id => { await T('deleteBroadcast', id); } });
}

/* ---------------------------------------------------------------- archivio e indice (Admin) */
function bindArchive() {
  $('#revGo').onclick = review;
  const lav = (tipo, msg) => async () => {
    if (!confirm(msg)) return;
    try { const r = await T('avviaLavoro', tipo); toast(r.gia ? 'Questo lavoro è già in corso' : 'Lavoro avviato: il ponte lo fa a blocchi, anche se chiudi la pagina', 'ok'); loadArchive(); }
    catch (e) { fail(e); }
  };
  $('#moveAll').onclick = lav('riordina_archivio', 'Spostare dentro ARCHIVIO STORICO tutte le cartelle delle targhe che stanno altrove?');
  $('#renAll').onclick = lav('rinomina_tutte', 'Rinominare tutte le cartelle con la regola GAA (TARGA - NR.AUT COMUNE (SIGLA) - MODELLO COLORE - TITOLARE)?');
  $('#impDb').onclick = lav('importa_database', 'Portare nella nuova app le targhe, le cartelle e le segnalazioni del vecchio foglio "Database APP GAA"? Poi le foto rimaste nelle cartelle diventano segnalazioni storiche. Non tocca né il foglio né i file su Drive e non crea doppioni. Ci vuole qualche minuto: puoi chiudere la pagina.');
  $('#fillIdx').onclick = lav('completa_indice', 'Completare i dati delle targhe nell\'Indice? Li prendo dal vecchio foglio "Database APP GAA" e dal nome delle cartelle su Drive (autorizzazione, comune, provincia, modello, colore, titolare). Riempio solo i campi vuoti: quelli già scritti non li tocco e non rinomino nessuna cartella. Ci vogliono pochi minuti.');
  $('#fillMesi').onclick = lav('riempi_mesi', 'Sistemare le cartelle mensili? Ogni cartella di veicolo che ha la foto più recente negli ultimi 7 mesi viene SPOSTATA intera (con tutte le sue foto, niente copie) da ARCHIVIO STORICO alla cartella "SEGNALAZIONI MM-AAAA" del mese di quella foto, dentro GAA MILANO. Le cartelle con foto solo più vecchie restano in ARCHIVIO STORICO. Quando il mese scade la cartella torna da sola in ARCHIVIO STORICO.');
  $('#dupFix').onclick = lav('doppioni', 'Sistemare i doppioni? Per le foto con stessa targa e stessa ora: le copie IDENTICHE dello stesso file vanno nella sottocartella "_DOPPIONI" della targa (su Drive non si cancella nulla) e non contano più come segnalazioni; le altre foto dello stesso momento restano dove sono e diventano un\'unica segnalazione.');
  $('#countDrive').onclick = lav('conta_archivio', 'Contare i file in ARCHIVIO STORICO? Conta cartelle, foto, copie "CON DATA" e altri file, e quante foto non sono nell\'app. Non tocca niente. Ci vogliono pochi minuti.');
  $('#readStamps').onclick = lav('leggi_timbri', 'Leggere il timbro sovrimpresso sulle foto storiche senza posizione? Ne ricavo luogo, data (se mancava) e il punto sulla mappa dall\'indirizzo. Le foto non vengono toccate. Ci vuole circa un\'ora per 2.000 foto: puoi chiudere la pagina.');
  $('#impHist').onclick = lav('importa_storico', 'Trasformare le foto già presenti nelle cartelle delle targhe in segnalazioni storiche? Non tocca i file su Drive e non crea doppioni.');
  setInterval(() => { if (!$('#vArchivio').hidden) loadArchive(); }, 15000);
}
async function review() {
  $('#revInfo').textContent = 'Controllo in corso…'; $('#revOut').innerHTML = '';
  try {
    const r = await T('reviewIndex');
    const groups = {}; r.problemi.forEach(p => (groups[p.tipo] = groups[p.tipo] || []).push(p));
    $('#revInfo').textContent = `${r.controllate} targhe · ${r.problemi.length} cose da guardare · ${r.inCoda} foto in coda per Drive`;
    $('#revOut').innerHTML = Object.keys(groups).map(g => `<details class="box" style="margin-bottom:8px" ${groups[g].length < 15 ? 'open' : ''}><summary style="cursor:pointer;font-weight:650">${esc(g)} · ${groups[g].length}</summary>
      ${groups[g].slice(0, 200).map(p => `<div class="issue" data-a="${esc(p.azione || '')}" data-t="${esc(p.targa)}"><span>${p.targa ? plateHtml(p.targa, 24) : '<span class="tag rep">senza targa</span>'}</span>
        <span class="muted" style="font-size:12.5px;word-break:break-word">${esc(p.attuale || '')}</span>
        <span>${p.azione === 'crea' ? '<button class="btn btn-ghost btn-sm" data-fix>Crea cartella</button>' : p.targa ? '<button class="btn btn-ghost btn-sm" data-openp>Apri</button>' : ''}</span></div>`).join('')}</details>`).join('') || '<div class="esito ok">Tutto in ordine</div>';
    $$('[data-fix]').forEach(b => b.onclick = async () => { const d = b.closest('.issue').dataset; b.disabled = true; try { await T('fixIndex', 'crea', d.t); b.textContent = 'In coda'; } catch (e) { b.disabled = false; fail(e); } });
    $$('[data-openp]').forEach(b => b.onclick = () => openPlate(b.closest('.issue').dataset.t));
  } catch (e) { $('#revInfo').textContent = ''; fail(e); }
}
const NOMI_LAVORI = { riempi_mesi: 'Cartelle mensili riempite', doppioni: 'Sistemazione doppioni', completa_indice: 'Completamento dati Indice', conta_archivio: 'Conteggio file su Drive', leggi_timbri: 'Lettura timbri', importa_database: 'Importazione dal vecchio database', importa_storico: 'Importazione storico', riordina_archivio: 'Riordino in Archivio Storico', rinomina_tutte: 'Rinomina cartelle',
  crea_cartella: 'Crea cartella', rinomina_cartella: 'Rinomina cartella', sposta_segnalazione: 'Sposta foto', cestina: 'Cestino', togli_in_arrivo: 'Pulizia' };
async function loadArchive() {
  try {
    const m = await T('migrationStatus');
    const grossi = m.lavori.filter(j => ['riempi_mesi', 'doppioni', 'completa_indice', 'conta_archivio', 'leggi_timbri', 'importa_database', 'importa_storico', 'riordina_archivio', 'rinomina_tutte'].includes(j.tipo)).slice(0, 10);
    const errori = m.lavori.filter(j => j.stato === 'errore');
    $('#migOut').innerHTML = `<div style="color:var(--ink)">Ultimi ${m.totale} lavori · ${Object.keys(m.perStato).map(k => `${esc(k)}: <b>${m.perStato[k]}</b>`).join(' · ') || 'nessuno'}</div>` +
      (grossi.length ? `<div class="hist" style="margin-top:8px">${grossi.map(j => `<div>${esc(NOMI_LAVORI[j.tipo] || j.tipo)} · <b>${esc(j.stato)}</b>${j.dati && j.dati.dopo ? ' · arrivato a ' + esc(prettyPlate(j.dati.dopo)) : ''}${j.dati && j.dati.importate ? ' · ' + j.dati.importate + ' foto importate' : ''}${j.tipo === 'conta_archivio' && j.dati && j.dati.cartelle != null ? ' · ' + [`${j.dati.cartelle} cartelle`, `${j.dati.foto} foto`, `${j.dati.conData} copie CON DATA`, `${j.dati.altri} altri file`, `${j.dati.vuote} cartelle vuote`, `<b>${j.dati.fuoriApp} foto non presenti nell'app</b>`].join(' · ') + (j.stato === 'da fare' ? ' (conteggio in corso)' : '') : ''}${j.tipo === 'riempi_mesi' && j.dati ? ' · ' + (j.stato === 'da fare' ? 'in corso' + (j.dati.spostate ? ` (${j.dati.spostate} spostate)` : '') : `<b>${j.dati.spostate || 0} cartelle di veicoli spostate nelle cartelle mensili</b>` + (j.dati.perMese ? ' · ' + Object.keys(j.dati.perMese).sort((a, b) => a.slice(3) + a.slice(0, 2) < b.slice(3) + b.slice(0, 2) ? -1 : 1).map(m => `${m}: ${j.dati.perMese[m]}`).join(' · ') : '') + (j.dati.dove ? ` · cartella: ${esc(j.dati.dove)}` : '')) : ''}${j.tipo === 'doppioni' && j.dati ? ' · ' + (j.stato === 'da fare' ? 'in corso' + (j.dati.casi ? ` (${j.dati.casi} casi controllati)` : '') : `<b>${j.dati.spostati || 0} copie identiche spostate in _DOPPIONI</b> · ${j.dati.uniti || 0} foto unite alla stessa segnalazione · ${j.dati.casi || 0} casi controllati`) : ''}${j.tipo === 'completa_indice' && j.dati ? ' · ' + (j.stato === 'da fare' ? 'in corso' + (j.dati.fase ? ' (' + ({ foglio: 'vecchio foglio', cartelle: 'nomi delle cartelle', province: 'province' }[j.dati.fase] || j.dati.fase) + ')' : '') : [`${j.dati.dalFoglio || 0} targhe completate dal vecchio foglio`, `${j.dati.dallaCartella || 0} dal nome della cartella`, `${j.dati.province || 0} province aggiunte`, j.dati.totale != null ? `<b>${j.dati.complete} complete su ${j.dati.totale}</b> · ${j.dati.senzaComune} ancora senza comune` : ''].filter(Boolean).join(' · ')) + (j.dati.colonne ? `<div class="faint" style="font-size:12px">Colonne del vecchio foglio: ${esc(j.dati.colonne)}</div>` : '') : ''}${j.tipo === 'leggi_timbri' && j.dati ? ' · ' + [j.dati.lette ? j.dati.lette + ' timbri letti' : '', j.dati.posizioni ? j.dati.posizioni + ' messe sulla mappa' : '', j.dati.illeggibili ? j.dati.illeggibili + ' illeggibili' : '', j.dati.attesa && j.stato === 'da fare' ? 'in pausa per il limite giornaliero delle mappe, riprende da solo' : ''].filter(Boolean).join(' · ') : ''}${j.tipo === 'importa_database' && j.dati ? ' · ' + [j.stato === 'da fare' && j.dati.fase ? 'fase: ' + ({ indice: 'Indice', cartelle: 'cartelle', log: 'segnalazioni', storico: 'fine' }[j.dati.fase] || j.dati.fase) : '', j.dati.veicoli ? j.dati.veicoli + ' targhe' : '', j.dati.cartelle ? j.dati.cartelle + ' cartelle' : '', j.dati.segnalazioni ? j.dati.segnalazioni + ' segnalazioni' : ''].filter(Boolean).join(' · ') : ''} · ${esc(fmtDate(j.creato))}</div>`).join('')}</div>` : '') +
      (errori.length ? `<details style="margin-top:8px"><summary style="cursor:pointer">Lavori con errore (${errori.length})</summary><div class="hist" style="margin-top:6px">${errori.map(j => `<div>${esc(NOMI_LAVORI[j.tipo] || j.tipo)} · ${esc(j.errore || '')}</div>`).join('')}</div></details>` : '');
  } catch (e) { fail(e); }
}
