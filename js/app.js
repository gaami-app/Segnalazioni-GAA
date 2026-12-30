/* Segnalazioni GAA — logica dell'app */
const S = { token: null, me: store('me'), gps: null, addr: '', addrAt: null, page: 0, current: null, editing: null,
  sending: false, lastSeen: store('lastSeen') || '', veh: null, tipo: 'VETTURA' };

/** ID di questo dispositivo (serve per il limite dei dispositivi) */
function deviceId() {
  let d = store('device');
  if (!d) { d = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); store('device', d); }
  return d;
}
function deviceDesc() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Dispositivo';
  const br = /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : /Firefox/.test(ua) ? 'Firefox' : '';
  return (os + ' ' + br).trim();
}

/* ---------------------------------------------------------------- avvio */
document.addEventListener('DOMContentLoaded', () => {
  bindAuth(); bindMain(); bindForm(); bindMenu();
  $$('[data-eye]').forEach(b => b.onclick = () => { const i = $('#' + b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Mostra' : 'Nascondi'; });
  window.addEventListener('gaa-recupero', () => { if (S.token) openMenu(true); });
  (async () => {
    try {
      const { data } = await sb.auth.getSession();
      if (!data.session) return show('vLogin');
      if (!(await API.dispositivoValido(deviceId()))) {
        await sb.auth.signOut();
        show('vLogin'); return toast('Sei entrato da un altro telefono: qui serve di nuovo l\'accesso', 'err');
      }
      S.token = 'supabase'; enterApp();
    } catch (e) {
      // senza rete: se c'era un accesso si entra lo stesso, le foto partono quando torna il segnale
      const { data } = await sb.auth.getSession().catch(() => ({ data: {} }));
      if (data && data.session) { S.token = 'supabase'; enterApp(); } else show('vLogin');
    }
  })();
});

function show(id) {
  ['vLogin', 'vRegister', 'vForgot', 'vSent', 'vMain'].forEach(v => ($('#' + v).hidden = v !== id));
  window.scrollTo(0, 0);
}

function sessionError(e) {
  if (String(e && e.message).indexOf('SESSIONE_SCADUTA') >= 0) {
    S.token = null; sb.auth.signOut().catch(() => {});
    toast('Accesso scaduto: rientra con email e password', 'err'); show('vLogin'); return true;
  }
  return false;
}

function busy(b, on, label) { b.disabled = on; if (on) { b.dataset.l = b.textContent; b.innerHTML = '<span class="spinner"></span>'; } else b.textContent = label || b.dataset.l; }

/* ---------------------------------------------------------------- accesso */
function bindAuth() {
  $('#lEmail').value = store('email') || '';
  $('#lGo').onclick = async () => {
    const email = $('#lEmail').value.trim(), pw = $('#lPw').value;
    if (!email || !pw) return toast('Scrivi email e password', 'err');
    const b = $('#lGo'); busy(b, true);
    try {
      const r = await run('login', email, pw, deviceId(), deviceDesc());
      S.token = r.token; S.me = r.me; store('me', r.me); store('email', email);
      $('#lPw').value = ''; enterApp();
    } catch (e) { toast(e.message, 'err'); if (navigator.vibrate) navigator.vibrate(60); }
    finally { busy(b, false, 'Entra'); }
  };
  $('#toRegister').onclick = () => show('vRegister');
  $('#toForgot').onclick = () => { $('#fEmail').value = $('#lEmail').value; show('vForgot'); };
  $('#toLogin').onclick = () => show('vLogin');
  $('#fpBack').onclick = () => show('vLogin');
  $('#sentBack').onclick = () => show('vLogin');
  $('#rSend').onclick = async () => {
    if ($('#rPw').value !== $('#rPw2').value) return toast('Le due password non coincidono', 'err');
    const b = $('#rSend'); busy(b, true);
    try {
      await run('register', { nome: $('#rNome').value, email: $('#rEmail').value, password: $('#rPw').value });
      store('email', $('#rEmail').value.trim());
      $('#sentTitle').textContent = 'Registrazione inviata';
      $('#sentText').textContent = 'Quando un amministratore approva la registrazione potrai entrare con la tua email e la password scelta.';
      show('vSent');
    } catch (e) { toast(e.message, 'err'); }
    finally { busy(b, false, 'Invia la registrazione'); }
  };
  $('#fpSend').onclick = async () => {
    const b = $('#fpSend'); busy(b, true);
    try {
      await run('forgotPassword', $('#fEmail').value);
      $('#sentTitle').textContent = 'Richiesta inviata';
      $('#sentText').textContent = 'Abbiamo avvisato gli amministratori: ti daranno una password provvisoria. Entra con quella e l\'app ti farà scegliere la tua.';
      show('vSent');
    } catch (e) { toast(e.message, 'err'); }
    finally { busy(b, false, 'Avvisa gli amministratori'); }
  };
}

/* ---------------------------------------------------------------- app */
let started = false;
function enterApp() {
  show('vMain');
  // Su iPhone/iPad fuori dall'icona della Home, Safari dimentica l'accesso: lo diciamo una volta
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), home = window.navigator.standalone === true;
  $('#homeHint').hidden = !(ios && !home && !store('homeHint'));
  $('#homeHintOk').onclick = () => { store('homeHint', 1); $('#homeHint').hidden = true; };
  $('#meName').textContent = S.me ? S.me.nome : '';
  run('me', S.token).then(m => {
    S.me = m; store('me', m); $('#meName').textContent = m.nome;
    if (m.devePwd) openMenu(true);
  }).catch(sessionError);
  if (started) return; started = true;
  setGps('', 'Posizione spenta', 'Si attiva solo quando scatti con l\'app'); loadComuni(); refreshQueuePill(); processQueue(); loadNotifications(); ascoltaMessaggi();
  setInterval(loadNotifications, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadNotifications(); else if (!S.current) stopGps(); });
  setInterval(processQueue, 30000);
}

function bindMain() {
  $$('.tab').forEach(t => t.onclick = () => openTab(t.dataset.tab));
  $('#btnUpload').onclick = () => $('#inUpload').click();
  // se la fotocamera viene chiusa senza scattare, la posizione si spegne da sola dopo 2 minuti
  $('#btnCamera').onclick = () => { startGps(); stopGps(120000); $('#inCamera').click(); };
  $('#inUpload').onchange = e => { const fs = Array.from(e.target.files || []); e.target.value = ''; if (fs.length) openNew(fs[0], 'Foto caricata', fs.slice(1)); };
  $('#inCamera').onchange = e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (S.addingCam && S.current) { S.addingCam = false; addPhotos([f], 'Fotocamera app'); } else openNew(f, 'Fotocamera app');
  };
  $('#inMore').onchange = e => { const fs = Array.from(e.target.files || []); e.target.value = ''; if (fs.length && S.current) addPhotos(fs, 'Foto caricata'); };
  $('#queuePill').onclick = () => openTab('Invii');
  $('#inviiMore').onclick = () => { S.page++; loadInvii(true); };
  window.addEventListener('online', processQueue);
}

function openTab(name) {
  S.tab = name;
  $$('.tab').forEach(t => t.dataset.tab === name ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current'));
  ['Scatta', 'Invii', 'Classifica', 'Avvisi'].forEach(n => ($('#tab' + n).hidden = n !== name));
  window.scrollTo(0, 0);
  if (name === 'Invii') { S.page = 0; loadInvii(false); }
  if (name === 'Classifica') loadRank();
  if (name === 'Avvisi') renderNotifications(true);
}

/* ---------------------------------------------------------------- posizione (solo per "Scatta con l'app") */
let gpsWatch = null, gpsStop = null;
/** La posizione si accende solo quando si scatta con l'app e si spegne poco dopo aver chiuso la segnalazione */
function startGps() {
  clearTimeout(gpsStop);
  if (gpsWatch !== null) return;
  if (!navigator.geolocation) return setGps('no', 'Posizione non disponibile', 'Il telefono non fornisce la posizione');
  setGps('weak', 'Cerco la posizione…', 'Resta attiva solo mentre scatti');
  gpsWatch = navigator.geolocation.watchPosition(p => {
    const prev = S.gps;
    S.gps = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
    const weak = p.coords.accuracy > 60;
    setGps(weak ? 'weak' : 'ok', weak ? `Posizione approssimativa (±${Math.round(p.coords.accuracy)} m)` : `Posizione attiva (±${Math.round(p.coords.accuracy)} m)`, S.addr || 'Cerco l\'indirizzo…');
    const moved = !prev || !S.addrAt || dist(prev, S.gps) > 40 || Date.now() - S.addrAt > 120000;
    if (moved && navigator.onLine) {
      S.addrAt = Date.now();
      run('reverseGeocode', S.token, S.gps.lat, S.gps.lng).then(a => { S.addr = a || ''; $('#gpsSub').textContent = a || 'Indirizzo non trovato'; }).catch(e => sessionError(e));
    }
    // la foto è già stata scattata ma la posizione è arrivata dopo: la aggiungo alla segnalazione aperta
    const cur = S.current;
    if (cur && cur.modalita === 'Fotocamera app' && !cur.pos) {
      cur.pos = S.gps; (cur.photos || []).forEach(ph => { if (ph.modalita === 'Fotocamera app' && !ph.pos) ph.pos = S.gps; });
      if (!$('#fLuogo').value) run('reverseGeocode', S.token, S.gps.lat, S.gps.lng).then(a => { if (S.current === cur && !$('#fLuogo').value) $('#fLuogo').value = a || ''; }).catch(() => {});
    }
  }, err => setGps('no', 'Posizione non disponibile', err.code === 1 ? 'Consenti la posizione nelle impostazioni del browser' : 'Al chiuso o senza GPS: scriverai il luogo a mano'),
  { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
}
function stopGps(dopo) {
  clearTimeout(gpsStop);
  gpsStop = setTimeout(() => {
    if (gpsWatch !== null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
    S.gps = null; setGps('', 'Posizione spenta', 'Si attiva solo quando scatti con l\'app');
  }, dopo || 0);
}
function setGps(cls, title, sub) { $('#gpsDot').className = 'gps-dot ' + cls; $('#gpsTitle').textContent = title; $('#gpsSub').textContent = sub || ''; }
function dist(a, b) { const R = 6371e3, r = Math.PI / 180; const x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.sqrt(x * x + y * y) * R; }
function freshGps() { return S.gps && Date.now() - S.gps.t < 120000 ? S.gps : null; }

/* ---------------------------------------------------------------- foto */
/** Foto con data, ora, luogo e coordinate stampati (fotocamera dell'app): è l'unica che si conserva */
async function stampImage(file, lines) {
  const img = await loadImage(file);
  const w0 = img.width, h0 = img.height, sc = Math.min(1, 4096 / Math.max(w0, h0), Math.sqrt(16000000 / (w0 * h0)));
  const w = Math.round(w0 * sc), h = Math.round(h0 * sc);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
  const fs = Math.max(16, Math.round(w / 42)), pad = Math.round(fs * .8), L = lines.filter(Boolean);
  const bandH = pad * 2 + L.length * fs * 1.35;
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, h - bandH, w, bandH);
  g.font = `600 ${fs}px ui-monospace, Menlo, monospace`; g.fillStyle = '#ffd27a'; g.textBaseline = 'top';
  L.forEach((l, i) => g.fillText(l, pad, h - bandH + pad + i * fs * 1.35, w - pad * 2));
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  return { data: (await readAsDataURL(blob)).split(',')[1], mime: 'image/jpeg' };
}

function uid() { return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }

/* ---------------------------------------------------------------- pannello segnalazione */
let formSheet, menuSheet;
function bindForm() {
  zoomRiquadro($('#fImg'));
  formSheet = Sheet($('#formHost'), { onClose: () => { S.current = null; S.editing = null; stopGps(20000); } });
  $$('#fFlags .chip').forEach(c => c.onclick = () => c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'));
  $$('#fTipo button').forEach(b => b.onclick = () => setTipo(b.dataset.t));
  $('#fCancel').onclick = () => formSheet.close();
  slideDelete($('#fDel'), async () => {
    const it = S.editing; if (!it) return;
    if (!(await confermaElimina('Foto del ' + fmtDate(it.dataFoto || it.ricevuta)))) return;
    try { await run('deleteReport', S.token, it.id); S.items = (S.items || []).filter(x => x.id !== it.id); formSheet.close(); toast('Segnalazione eliminata', 'ok'); loadInvii(false); }
    catch (e) { if (!sessionError(e)) toast(e.message, 'err'); }
  });
  $('#fAddCam').onclick = () => { S.addingCam = true; startGps(); $('#inCamera').click(); };
  $('#fAddGal').onclick = () => $('#inMore').click();
  $('#fSend').onclick = submitForm;
  let tm;
  $('#fTarga').addEventListener('input', e => {
    if (S.current) S.current.targaManuale = true;   // l'operatore l'ha scritta o corretta: la lettura automatica non la tocca più
    const v = normPlate(e.target.value); if (v !== e.target.value) e.target.value = v;
    clearTimeout(tm); tm = setTimeout(() => lookupVehicle(v), 400);
  });
  ['vAut', 'vComune', 'vProv', 'vModello', 'vColore', 'vTitolare'].forEach(id => $('#' + id).addEventListener('input', renderVehicle));
  // scegliendo "RHO (MI)" dall'elenco il comune e la provincia si separano da soli
  // scrivendo il nome del comune la provincia si compila da sola (se il nome è di un solo comune)
  $('#vComune').addEventListener('input', e => {
    const m = e.target.value.match(/^(.*?)\s*\(([A-Za-z]{2})\)\s*$/);
    if (m) { e.target.value = m[1].toUpperCase(); $('#vProv').value = m[2].toUpperCase(); $('#vProv').dataset.auto = '1'; return renderVehicle(); }
    const sig = SIGLE[normComune(e.target.value)];
    if (sig && (!$('#vProv').value || $('#vProv').dataset.auto)) { $('#vProv').value = sig; $('#vProv').dataset.auto = '1'; renderVehicle(); }
    else if (!sig && $('#vProv').dataset.auto) { $('#vProv').value = ''; delete $('#vProv').dataset.auto; }
  });
  $('#vProv').addEventListener('input', () => delete $('#vProv').dataset.auto);
  $('#vComune').addEventListener('change', e => { const m = e.target.value.match(/^(.*?)\s*\(([A-Za-z]{2})\)\s*$/); if (m) { e.target.value = m[1].toUpperCase(); $('#vProv').value = m[2].toUpperCase(); renderVehicle(); } });
  $('#vProv').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2); });
}
function setTipo(t) { S.tipo = t; if (S.current && S.current.photos) S.current.photos[0].tipo = t; $$('#fTipo button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t)); }

/* ---------------------------------------------------------------- più foto della stessa auto */
/** Data e posizione di una foto aggiunta: dalla fotocamera dell'app quelle di adesso, dalla galleria quelle salvate nel file */
async function photoInfo(file, modalita) {
  if (modalita === 'Fotocamera app') { const pos = freshGps(); return { when: new Date(), pos }; }
  try {
    const ex = window.exifr ? await exifr.parse(file, { gps: true, pick: ['DateTimeOriginal', 'latitude', 'longitude'] }) : null;
    return { when: ex && ex.DateTimeOriginal instanceof Date ? ex.DateTimeOriginal : null, pos: ex && typeof ex.latitude === 'number' ? { lat: ex.latitude, lng: ex.longitude, acc: 0 } : null };
  } catch (e) { return { when: null, pos: null }; }
}
async function addPhotos(files, modalita) {
  const cur = S.current; if (!cur) return;
  for (const f of files) {
    if (cur.photos.length >= 10) { toast('Al massimo 10 foto per volta', 'err'); break; }
    const info = await photoInfo(f, modalita);
    if (S.current !== cur) return;
    cur.photos.push({ file: f, modalita, when: info.when, pos: info.pos, tipo: 'VETTURA', url: URL.createObjectURL(f) });
  }
  renderPhotos();
  if (navigator.vibrate) navigator.vibrate(15);
  if (!cur.targaTrovata && !cur.targaManuale) proponiTarga(files);
}
function renderPhotos() {
  const cur = S.current; if (!cur) return;
  const ph = cur.photos, many = ph.length > 1;
  $('#fPreview').hidden = many; $('#fTipo').hidden = many; $('#fMulti').hidden = !many;
  $('#fAddRow').hidden = !!S.editing;
  $('#fTitle').textContent = many ? ph.length + ' foto della stessa auto' : (cur.modalita === 'Fotocamera app' ? 'Nuova segnalazione' : 'Foto caricata');
  $('#fSend').textContent = many ? 'Invia ' + ph.length + ' foto' : 'Invia segnalazione';
  if (!many) { setTipo(ph[0].tipo); return; }
  const lab = { VETTURA: 'Vettura', TARGA: 'Targa', SCUDETTO: 'Scudetto' };
  $('#fMulti').innerHTML = ph.map((p, i) => `<div class="mph" data-i="${i}"><div><img src="${p.url}" alt="Foto ${i + 1}"></div><span class="n">${i + 1}</span>
    <button class="x" type="button" data-del="${i}" aria-label="Togli la foto ${i + 1}">×</button>
    <span class="zl">Tocca per ingrandire</span><div class="seg3" role="group" aria-label="Tipo della foto ${i + 1}">${Object.keys(lab).map(t => `<button type="button" data-i="${i}" data-t="${t}" aria-pressed="${p.tipo === t}">${lab[t]}</button>`).join('')}</div></div>`).join('');
  $$('#fMulti .seg3 button').forEach(b => b.onclick = () => { ph[+b.dataset.i].tipo = b.dataset.t; $$(`#fMulti .seg3 button[data-i="${b.dataset.i}"]`).forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $$('#fMulti .mph img').forEach(zoomRiquadro);
  $$('#fMulti [data-del]').forEach(b => b.onclick = () => { const i = +b.dataset.del; URL.revokeObjectURL(ph[i].url); ph.splice(i, 1); renderPhotos(); });
}
function setFlags(o) { $$('#fFlags .chip').forEach(c => c.setAttribute('aria-pressed', o && o[c.dataset.flag] ? 'true' : 'false')); }
function getFlags() { const o = {}; $$('#fFlags .chip').forEach(c => (o[c.dataset.flag] = c.getAttribute('aria-pressed') === 'true')); return o; }
const VFIELDS = { autorizzazione: 'vAut', comune: 'vComune', provincia: 'vProv', modello: 'vModello', colore: 'vColore', titolare: 'vTitolare' };
const VLABEL = { autorizzazione: 'Autorizzazione', comune: 'Comune', provincia: 'Provincia', modello: 'Modello', colore: 'Colore', titolare: 'Titolare' };
function vehInput() { const o = {}; Object.keys(VFIELDS).forEach(k => { const v = $('#' + VFIELDS[k]).value.trim(); if (v) o[k] = v.replace(/\s*\([A-Z]{2}\)\s*$/, ''); }); return o; }

async function lookupVehicle(t) {
  S.veh = null; renderVehicle();
  if (!/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(t)) return;
  try { const v = await run('checkVehicle', S.token, t); if (normPlate($('#fTarga').value) === t) { S.veh = v || { nuova: true, targa: t }; renderVehicle(); } } catch (e) { sessionError(e); }
}

/** Mostra i dati dell'Indice e segnala subito se quelli scritti non coincidono */
function renderVehicle() {
  const box = $('#fVeh'), v = S.veh;
  if (!v || S.editing) { box.hidden = true; return; }
  box.hidden = false;
  if (v.nuova) { box.className = 'vcard'; box.innerHTML = '<b>Targa nuova</b> · verrà creata la sua cartella. Se puoi, aggiungi i dati del veicolo.'; return; }
  const mine = vehInput(), diffs = Object.keys(mine).filter(k => v[k] && mine[k].toUpperCase() !== String(v[k]).toUpperCase());
  const known = ['autorizzazione', 'comune', 'provincia', 'modello', 'colore', 'titolare'].filter(k => v[k]).map(k => `${VLABEL[k]}: <b>${esc(v[k])}</b>`);
  box.className = 'vcard' + (diffs.length ? ' warn' : '');
  box.innerHTML = `<div><b>Già nell'Indice</b>${v.ultimaSegnalazione ? ' · ultima segnalazione ' + esc(fmtDate(v.ultimaSegnalazione)) : ''}</div>
    <div class="muted" style="margin-top:4px">${known.join(' · ') || 'Nessun dato del veicolo: aggiungili se li conosci.'}</div>
    ${diffs.length ? `<div class="diff" style="margin-top:6px">Attenzione: ${diffs.map(k => `${VLABEL[k]} diverso (Indice "${esc(v[k])}", tu "${esc(mine[k])}")`).join('; ')}. Verrà segnalato all'amministratore.</div>` : ''}`;
}

async function openNew(file, modalita, altre) {
  S.editing = null; S.veh = null;
  $('#fDel').hidden = true;
  const camera = modalita === 'Fotocamera app';
  if (camera) clearTimeout(gpsStop);
  let when = camera ? new Date() : null, pos = camera ? freshGps() : null;
  let luogo = camera && pos ? S.addr : '';
  if (!camera) {
    try {
      const ex = window.exifr ? await exifr.parse(file, { gps: true, pick: ['DateTimeOriginal', 'latitude', 'longitude'] }) : null;
      if (ex && ex.DateTimeOriginal instanceof Date) when = ex.DateTimeOriginal;
      if (ex && typeof ex.latitude === 'number') pos = { lat: ex.latitude, lng: ex.longitude, acc: 0 };
    } catch (e) { /* foto senza dati interni */ }
  }
  S.current = { file, modalita, pos, photos: [{ file, modalita, when, pos, tipo: 'VETTURA', url: URL.createObjectURL(file), primo: true }] };
  $('#fTitle').textContent = camera ? 'Nuova segnalazione' : 'Foto caricata';
  $('#fPreview').hidden = false; $('#fImg').src = URL.createObjectURL(file);
  ['fTarga', 'fNota', 'vAut', 'vComune', 'vProv', 'vModello', 'vColore', 'vTitolare'].forEach(id => ($('#' + id).value = '')); delete $('#vProv').dataset.auto;
  $('#fData').value = toLocalInput(when); $('#fLuogo').value = luogo || '';
  setFlags({}); setTipo('VETTURA'); renderVehicle();
  $('#fSend').textContent = 'Invia segnalazione'; $('#fHash').hidden = true; $('#fTarga').disabled = false;
  $('#fOcr').hidden = camera;
  $('#fOcr').innerHTML = '<span class="spinner" style="width:14px;height:14px"></span> Leggo data e luogo dal timbro…';
  $('#fTargaOcr').hidden = true;
  renderPhotos();
  formSheet.open();
  proponiTarga([file]);
  if (altre && altre.length) addPhotos(altre, modalita);
  if (pos && !luogo) run('reverseGeocode', S.token, pos.lat, pos.lng).then(a => { if (S.current && S.current.file === file && !$('#fLuogo').value) $('#fLuogo').value = a || ''; }).catch(() => {});
  if (camera) return;                    // con la fotocamera dell'app data e luogo sono già quelli veri
  const r = await readPhoto(file);
  if (!S.current || S.current.file !== file) return;
  const found = [];
  if (r.targa && !$('#fTarga').value) { $('#fTarga').value = r.targa; found.push('targa'); lookupVehicle(r.targa); }
  if (r.date) { $('#fData').value = toLocalInput(r.date); found.push('data'); }
  if (r.addr && !$('#fLuogo').value) { $('#fLuogo').value = r.addr; found.push('luogo'); }
  $('#fOcr').innerHTML = found.length ? `<span style="color:var(--ok)">✓</span> Letti in automatico: ${found.join(', ')}. Controllali.` : 'Timbro non leggibile: controlla data e luogo.';
}

/** Legge la targa dalle foto (una alla volta) e la propone; non sovrascrive mai quella scritta a mano */
async function proponiTarga(files) {
  const cur = S.current; if (!cur || S.editing || typeof leggiTarga !== 'function') return;
  const box = $('#fTargaOcr');
  if (!cur.targaTrovata && !cur.targaManuale) { box.hidden = false; box.innerHTML = '<span class="spinner" style="width:13px;height:13px"></span> Cerco la targa nella foto…'; }
  for (const f of files) {
    if (S.current !== cur || cur.targaTrovata || cur.targaManuale) break;
    const r = await leggiTarga(f);
    if (S.current !== cur) return;
    if (r.targa && !cur.targaManuale && !cur.targaTrovata) {
      cur.targaTrovata = r.targa;
      $('#fTarga').value = r.targa; lookupVehicle(r.targa);
      box.innerHTML = `<span style="color:var(--ok)">✓</span> Targa letta dalla foto: <b>${esc(r.targa)}</b> · controllala, puoi correggerla`;
      if (navigator.vibrate) navigator.vibrate(12);
    }
  }
  if (S.current === cur && !cur.targaTrovata && !cur.targaManuale) box.innerHTML = 'Targa non letta dalla foto: scrivila tu';
}

async function submitForm() {
  let targa = normPlate($('#fTarga').value);
  if (targa && !/^[A-Z0-9]{5,10}$/.test(targa)) return toast('Targa non valida', 'err');
  if (!targa && !S.editing) {                       // manca la targa: la chiedo prima di inviare
    const c0 = S.current, n = (c0 && c0.photos && c0.photos.length) || 1;
    const t = await askTarga(n);
    if (t === null) return;                         // torna alla segnalazione
    targa = t; if (t) { $('#fTarga').value = t; if (c0) c0.targaManuale = true; }
  }
  const flags = getFlags(), b = $('#fSend');
  let dataFoto = $('#fData').value ? new Date($('#fData').value) : null;
  if (!S.editing && S.current) {
    // foto caricate: la data è quella della foto (timbro, poi file); se non c'è la chiedo. Mai la data di caricamento.
    const ph = S.current.photos || [], senza = ph.filter(p => p.modalita !== 'Fotocamera app' && !(p.primo ? dataFoto : p.when || dataFoto));
    if (senza.length) {
      const d = await askData(senza.length);
      if (!d) return;
      dataFoto = dataFoto || d; if (!$('#fData').value) $('#fData').value = toLocalInput(d);
      senza.forEach(p => { if (!p.primo && !p.when) p.when = d; });
    }
  }

  if (S.editing) {
    busy(b, true);
    try {
      const r = await run('updateMyReport', S.token, S.editing.id, { targa, luogo: $('#fLuogo').value, nota: $('#fNota').value, flags });
      toast(!r.modifiche ? 'Nessuna modifica' : r.mappa ? 'Modifica salvata · posizione aggiornata' : 'Modifica salvata', 'ok'); formSheet.close(); loadInvii(false);
    } catch (e) { if (!sessionError(e)) toast(e.message, 'err'); }
    finally { busy(b, false, 'Salva le modifiche'); }
    return;
  }
  const cur = S.current; if (!cur) return;
  if (!targa && !confirm('Inviare senza targa? Potrai completarla dopo da "I miei invii".')) return;
  const luogo = $('#fLuogo').value.trim(), nota = $('#fNota').value.trim(), veicolo = vehInput();
  const photos = cur.photos && cur.photos.length ? cur.photos : [{ file: cur.file, modalita: cur.modalita, pos: cur.pos, tipo: S.tipo, primo: true }];
  if (photos.length === 1) photos[0].tipo = S.tipo;
  const big = photos.find(p => p.file.size > 15 * 1048576);
  if (big) return toast('Foto ' + (photos.indexOf(big) + 1) + ' troppo grande (max 15 MB)', 'err');
  busy(b, true);
  try {
    const t0 = Date.now(), gruppo = photos.length > 1 && crypto.randomUUID ? crypto.randomUUID() : null;
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i], file = p.file, pos = p.pos || cur.pos;
      // la prima foto usa la data del modulo; le altre la propria, se ce l'hanno
      const quando = p.primo ? dataFoto : (p.when || dataFoto);
      const original = await readAsDataURL(file);
      const mime = original.slice(5, original.indexOf(';')) || 'image/jpeg';
      let annotata = null;
      if (p.modalita === 'Fotocamera app') {
        const when = (quando || new Date()).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
        annotata = await stampImage(file, [when, luogo, pos ? `${pos.lat.toFixed(5)} N  ${pos.lng.toFixed(5)} E  ±${Math.round(pos.acc || 0)} m` : 'Posizione GPS non disponibile']);
      }
      const id = uid();
      await qAdd({ clientId: id, createdAt: t0 + i, thumb: await smallThumb(file), error: '', payload: {
        clientId: id, gruppo, targa, tipoFoto: p.tipo || 'VETTURA', modalita: p.modalita, dataFoto: quando ? quando.toISOString() : '', luogo,
        lat: pos ? pos.lat : '', lng: pos ? pos.lng : '', nota, flags, veicolo: i === 0 ? veicolo : {},
        // si conserva UNA sola foto: per la fotocamera dell'app quella con data, luogo e coordinate stampati (l'impronta è calcolata su questa)
        originale: annotata || { data: original.split(',')[1], mime }, annotata: null } });
    }
    photos.forEach(p => p.url && URL.revokeObjectURL(p.url));
    formSheet.close();
    if (navigator.vibrate) navigator.vibrate(30);
    const n = photos.length;
    toast(navigator.onLine ? (n > 1 ? `1 segnalazione con ${n} foto in invio` : 'Segnalazione in invio') : 'Senza rete: le invio appena torna il segnale', 'ok');
    refreshQueuePill(); processQueue();
  } catch (e) { toast(e.message, 'err'); }
  finally { busy(b, false); }
}

/* ---------------------------------------------------------------- coda (funziona anche senza rete) */
let dbp = null, memQ = [];
function db() {
  if (dbp) return dbp;
  dbp = new Promise(res => {
    try { const r = indexedDB.open('gaa-segnalazioni', 1); r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'clientId' }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }
    catch (e) { res(null); }
  });
  return dbp;
}
async function qTx(mode, fn) {
  const d = await db(); if (!d) return fn(null);
  return new Promise((res, rej) => { const tx = d.transaction('queue', mode); const out = fn(tx.objectStore('queue')); tx.oncomplete = () => res(out && out.result !== undefined ? out.result : out); tx.onerror = () => rej(tx.error); });
}
async function qAdd(item) { const d = await db(); if (!d) { memQ = memQ.filter(x => x.clientId !== item.clientId).concat(item); return; } return qTx('readwrite', st => st.put(item)); }
async function qAll() { const d = await db(); if (!d) return memQ.slice(); return qTx('readonly', st => st.getAll()).then(r => (r || []).sort((a, b) => a.createdAt - b.createdAt)); }
async function qDel(id) { const d = await db(); if (!d) { memQ = memQ.filter(x => x.clientId !== id); return; } return qTx('readwrite', st => st.delete(id)); }

async function refreshQueuePill() {
  const all = await qAll();
  $('#queuePill').hidden = !all.length;
  $('#queueTxt').textContent = all.length === 1 ? '1 in invio' : all.length + ' in invio';
  if (!$('#tabInvii').hidden) renderQueue(all);
}

async function processQueue() {
  if (S.sending || !S.token || !navigator.onLine) return;
  S.sending = true;
  try {
    for (const it of await qAll()) {
      if (it.error) continue;
      try {
        const r = await run('submitReport', S.token, it.payload);
        await qDel(it.clientId);
        if (r && r.differenze && Object.keys(r.differenze).length) toast('Inviata. I dati del veicolo erano diversi dall\'Indice: avvisato l\'amministratore', 'ok');
        else if (Date.now() - it.createdAt > 60000) toast('Una foto rimasta in attesa è stata inviata', 'ok');
      } catch (e) {
        if (sessionError(e)) break;
        const msg = String(e.message || '');
        if (/network|rete|failed to fetch|timeout|NetworkError/i.test(msg) || !navigator.onLine) break;
        it.error = msg; await qAdd(it);
      }
      refreshQueuePill();
    }
  } finally { S.sending = false; refreshQueuePill(); }
}

function renderQueue(items) {
  const box = $('#queueList');
  if (!items.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="lbl section-title" style="margin-top:0">In attesa di invio</div><div class="list">${items.map(it => swipeWrap(it.clientId, `
    <div class="item glass"><div class="thumb" style="background-image:url('${it.thumb}')"></div>
      <div class="meta"><div class="pl">${plateHtml(it.payload.targa, 26)} ${it.error ? '<span class="tag rep">Errore</span>' : '<span class="tag pend">In attesa</span>'}</div>
        <div class="s">${esc(it.error || (navigator.onLine ? 'Invio in corso…' : 'Senza rete: parte appena torna il segnale'))}</div></div>
      <div class="rt">${it.error ? `<button class="btn btn-ghost btn-sm" data-retry="${esc(it.clientId)}">Riprova</button>` : ''}</div>
    </div>`, !!it.error)).join('')}</div>`;
  $$('[data-retry]', box).forEach(b => b.onclick = async () => { const it = (await qAll()).find(x => x.clientId === b.dataset.retry); if (it) { it.error = ''; await qAdd(it); processQueue(); } });
  swipeDelete(box, { title: 'Eliminare la foto in attesa?', text: 'Non è ancora stata inviata: eliminandola va persa.', done: 'Foto eliminata',
    onDelete: async id => { await qDel(id); refreshQueuePill(); } });
}

/* ---------------------------------------------------------------- i miei invii */
async function loadInvii(append) {
  qAll().then(renderQueue);
  const list = $('#inviiList');
  if (!append) list.innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton" style="height:76px"></div>').join('');
  try {
    const r = await run('myReports', S.token, S.page);
    if (!append) $('#inviiTot').textContent = r.totale ? (r.segnalazioni === r.totale ? r.totale + ' segnalazioni' : `${r.segnalazioni} segnalazion${r.segnalazioni === 1 ? 'e' : 'i'} · ${r.totale} foto`) : '';
    const staff = eStaff();   // gli operatori vedono solo targa, data e luogo
    const html = r.items.map(it => swipeWrap(it.id, `<button class="item glass${staff ? '' : ' solo'}" data-id="${esc(it.id)}">
        ${staff ? `<div class="thumb" style="${it.thumb ? `background-image:url('${it.thumb}')` : ''}"></div>` : ''}
        <div class="meta"><div class="pl">${plateHtml(it.targa, 26)} ${!it.targa ? '<span class="tag pend">Da completare</span>' : staff && it.tipoFoto !== 'VETTURA' ? `<span class="tag imp">${esc(it.tipoFoto)}</span>` : ''}</div>
          <div class="s">${esc(it.luogo || 'Luogo non indicato')}</div></div>
        <div class="rt">${esc(fmtDate(it.dataFoto || it.ricevuta))}</div></button>`, true)).join('');
    if (append) list.insertAdjacentHTML('beforeend', html);
    else list.innerHTML = html || '<div class="empty"><b>Nessun invio</b>Le tue segnalazioni compariranno qui.</div>';
    S.items = (append ? (S.items || []) : []).concat(r.items);
    $('#inviiMore').hidden = !r.altre;
    $$('.item[data-id]', list).forEach(b => b.onclick = () => { const it = S.items.find(x => x.id === b.dataset.id); if (staff) openEdit(it); else if (it && !it.targa) completaTarga(it); });
    swipeDelete(list, { title: 'Eliminare la segnalazione?', text: 'Verrà tolta dall\'archivio e la foto andrà nel cestino di Drive (recuperabile per 30 giorni dagli amministratori).',
      onDelete: async id => { await run('deleteReport', S.token, id); S.items = S.items.filter(x => x.id !== id); } });
  } catch (e) { if (!sessionError(e)) list.innerHTML = `<div class="empty"><b>Non riesco a caricare</b>${esc(e.message)}</div>`; }
}

const eStaff = () => !!S.me && (S.me.ruolo === 'Admin' || S.me.ruolo === 'Supervisor');
/** L'operatore, su una segnalazione rimasta senza targa, può scrivere solo quella */
async function completaTarga(it) {
  const t = await askTarga(1, true); if (!t) return;
  try { await run('completeTarga', S.token, it.id, t); toast('Targa salvata', 'ok'); loadInvii(false); }
  catch (e) { if (!sessionError(e)) toast(e.message, 'err'); }
}
function openEdit(it) {
  if (!it) return;
  S.editing = it; S.current = null; S.veh = null;
  $('#fTitle').textContent = it.targa ? 'Modifica segnalazione' : 'Completa la segnalazione';
  $('#fPreview').hidden = !it.thumb; $('#fImg').src = it.thumb || ''; $('#fDel').hidden = false; $('#fTargaOcr').hidden = true; $('#fMulti').hidden = true; $('#fAddRow').hidden = true; $('#fTipo').hidden = false;
  $('#fTarga').value = it.targa; $('#fLuogo').value = it.luogo; $('#fNota').value = it.nota;
  $('#fData').value = toLocalInput(it.dataFoto ? new Date(it.dataFoto.replace(' ', 'T')) : null); $('#fData').disabled = true;
  setFlags(it); setTipo(it.tipoFoto || 'VETTURA');
  $('#fOcr').hidden = false; $('#fOcr').textContent = 'La foto non si può modificare: puoi correggere targa, luogo, spunte e note.';
  renderVehicle();
  $('#fHash').hidden = !it.hash; $('#fHash').textContent = 'Impronta della foto: ' + it.hash;
  $('#fSend').textContent = 'Salva le modifiche';
  formSheet.open();
  setTimeout(() => ($('#fData').disabled = false), 0);
}

/* ---------------------------------------------------------------- classifica, avvisi, comuni */
let RANK = null, RANK_PER = 'mese';
async function loadRank() {
  const box = $('#rankList');
  box.innerHTML = Array.from({ length: 5 }, () => '<div class="skeleton" style="height:58px"></div>').join('');
  $$('#rankSeg button').forEach(b => b.onclick = () => { RANK_PER = b.dataset.p; renderRank(); });
  try { RANK = await run('myLeaderboard', S.token); renderRank(); }
  catch (e) { if (!sessionError(e)) box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function renderRank() {
  const p = RANK_PER, oggi = new Date();
  $$('#rankSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === p));
  $('#rankQuando').textContent = p === 'globale' ? 'dall’inizio' : oggi.toLocaleDateString('it-IT', p === 'mese' ? { month: 'long', year: 'numeric', timeZone: 'Europe/Rome' } : { year: 'numeric', timeZone: 'Europe/Rome' });
  const r = (RANK || []).filter(x => Number(x[p]) > 0).sort((a, b) => b[p] - a[p] || a.nome.localeCompare(b.nome)).slice(0, 50);
  $('#rankList').innerHTML = r.length ? r.map((x, i) => `<div class="rank glass${x.io ? ' me' : ''}${i < 3 ? ' podium' : ''}"><span class="p">${i + 1}</span>
    <b>${esc(x.nome)}${x.io ? ' <span class="faint" style="font-weight:500">(tu)</span>' : ''}</b><span class="n">${x[p]}</span></div>`).join('')
    : `<div class="empty"><b>Ancora nessuna segnalazione</b>${p === 'mese' ? 'Questo mese' : p === 'anno' ? 'Quest\'anno' : 'Per ora'} la classifica è ancora vuota.</div>`;
}
async function loadNotifications(nuovo) {
  if (!S.token) return;
  try {
    const prima = new Set((S.notif || []).map(n => n.id));
    S.notif = await run('myNotifications', S.token);
    const aperta = S.tab === 'Avvisi' && !document.hidden;
    renderNotifications(aperta);
    const arrivati = S.notif.filter(n => !prima.has(n.id));
    if (nuovo && arrivati.length) {
      const m = arrivati[0];
      toast((m.personale ? 'Messaggio per te: ' : 'Nuovo avviso: ') + m.titolo, 'ok');
      if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
    }
  } catch (e) { sessionError(e); }
}
let stopMessaggi = null;
function ascoltaMessaggi() {
  if (stopMessaggi || !API.ascoltaMessaggi) return;
  stopMessaggi = API.ascoltaMessaggi(ev => loadNotifications(ev === 'INSERT'));
}
function renderNotifications(markSeen) {
  const list = S.notif || [], unseen = list.filter(n => n.data > S.lastSeen).length;
  $('#notifBadge').hidden = !unseen || markSeen; $('#notifBadge').textContent = unseen;
  $('#notifList').innerHTML = list.length ? list.map(n => `<div class="notif glass${n.data > S.lastSeen ? ' new' : ''}">${n.personale ? '<span class="tag imp" style="margin-bottom:4px;display:inline-block">Solo per te</span><br>' : ''}<b>${esc(n.titolo)}</b><div>${esc(n.testo)}</div><div class="d">${esc(fmtDate(n.data))}</div></div>`).join('')
    : '<div class="empty"><b>Nessun avviso</b>Qui trovi i messaggi del sindacato.</div>';
  if (markSeen && list.length) { S.lastSeen = list[0].data; store('lastSeen', S.lastSeen); }
}
const SIGLE = {};   // nome comune -> sigla provincia (solo se il nome è di un comune solo)
const normComune = v => String(v || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z' ]/g, ' ').replace(/\s+/g, ' ').trim();
async function loadComuni() {
  try {
    const list = await run('listComuni', S.token), dl = $('#comuniList'), frag = document.createDocumentFragment();
    dl.innerHTML = '';
    list.forEach(c => { const o = document.createElement('option'); o.value = c.p ? `${c.n} (${c.p})` : c.n; frag.appendChild(o); });
    dl.appendChild(frag);
    $('#provList').innerHTML = [...new Set(list.map(c => c.p).filter(Boolean))].sort().map(p => `<option>${p}</option>`).join('');
    const visti = {};
    list.forEach(c => { const k = normComune(c.n); if (!c.p) return; if (visti[k] && visti[k] !== c.p) SIGLE[k] = ''; else { visti[k] = c.p; if (SIGLE[k] !== '') SIGLE[k] = c.p; } });
    Object.keys(SIGLE).forEach(k => { if (!SIGLE[k]) delete SIGLE[k]; });
  } catch (e) { sessionError(e); }
}

/* ---------------------------------------------------------------- profilo */
function bindMenu() {
  menuSheet = Sheet($('#menuHost'), { onClose: () => { if (S.me && S.me.devePwd) setTimeout(() => openMenu(true), 50); } });
  $('#menuBtn').onclick = () => openMenu(false);
  $('#mChange').onclick = async () => {
    const b = $('#mChange'); busy(b, true);
    try {
      if ($('#mNew').value !== $('#mNew2').value) throw new Error('Le due password nuove non sono uguali');
      await run('changePassword', S.token, $('#mOld').value, $('#mNew').value);
      toast('Password cambiata', 'ok'); $('#mOld').value = $('#mNew').value = $('#mNew2').value = '';
      if (S.me) { S.me.devePwd = false; store('me', S.me); }
      $('#mPwHint').hidden = true; menuSheet.close();
    } catch (e) { if (!sessionError(e)) toast(e.message, 'err'); }
    finally { busy(b, false, 'Salva la nuova password'); }
  };
  $('#mColore').onclick = scegliColore; $('#mLogout').onclick = async () => {
    const pending = (await qAll()).length;
    if (pending && !confirm(`Hai ${pending} foto non ancora inviate. Resteranno sul telefono e partiranno al prossimo accesso. Uscire?`)) return;
    run('logout').catch(() => {});
    S.token = null; if (S.me) S.me.devePwd = false; menuSheet.close(); show('vLogin');
  };
}
function openMenu(forced) {
  $('#mWho').textContent = S.me ? `${S.me.nome} · ${S.me.ruolo} · ${S.me.email}` : '';
  $('#mUser').value = S.me ? S.me.email : '';
  $('#mPwHint').hidden = !forced;
  $('#mOldRow').hidden = !!forced;            // dopo una password provvisoria non serve riscrivere quella attuale
  const staff = S.me && (S.me.ruolo === 'Admin' || S.me.ruolo === 'Supervisor');
  $('#mDash').hidden = !staff;
  if (staff) $('#mDash').href = 'admin.html';
  menuSheet.open();
  if (forced) setTimeout(() => $('#mNew').focus(), 300);
}
