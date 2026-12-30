/* Segnalazioni GAA — collegamento all'archivio (Supabase) e al ponte Drive.
   Le funzioni hanno gli stessi nomi della versione precedente, così le schermate restano uguali. */
const CFG = window.GAA_CONFIG || {};
const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'gaa2-accesso' }
});

const FLAG_COL = { segnalaOggi: 'segnala_oggi', strada: 'strada', carica: 'carica', uber: 'uber', bolt: 'bolt',
  fuoriComune: 'fuori_comune', fuoriProvincia: 'fuori_provincia', fuoriRegione: 'fuori_regione' };

/** Messaggi d'errore comprensibili */
function errore(e) {
  const m = String((e && (e.message || e.error_description)) || e || '');
  if (/Invalid login credentials/i.test(m)) return new Error('Email o password non corretti');
  if (/Email not confirmed/i.test(m)) return new Error('Conferma prima la tua email: trovi il link nella posta (guarda anche nello spam)');
  if (/rate limit|too many/i.test(m)) return new Error('Troppi tentativi: riprova tra qualche minuto');
  if (/Password should be|weak/i.test(m)) return new Error('Password troppo debole: almeno 8 caratteri, lettere e numeri');
  if (/JWT expired|not authenticated|Auth session missing|refresh token/i.test(m)) return new Error('SESSIONE_SCADUTA');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return new Error('Rete assente o lenta: riprova');
  if (/profili_nome_unico/i.test(m)) return new Error('Questo nome è già usato da un altro utente');
  if (/row-level security|permission denied/i.test(m)) return new Error('Operazione non permessa');
  return new Error(m || 'Errore');
}
async function ok(p) { const r = await p; if (r.error) throw errore(r.error); return r; }
async function utenteId() { const { data } = await sb.auth.getSession(); if (!data.session) throw new Error('SESSIONE_SCADUTA'); return data.session.user.id; }
const validPw = p => /^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(p || '');

/** Converte una riga del database nel formato usato dalle schermate */
function pubReport(r) {
  const o = { id: r.id, ricevuta: r.ricevuta, dataFoto: r.data_foto || '', targa: r.targa || '', luogo: r.luogo || '', nota: r.nota || '',
    modalita: r.modalita || '', tipoFoto: r.tipo_foto || 'VETTURA', hash: r.hash || '', idFoto: r.foto_id || '', idCopia: r.copia_id || '',
    nomeFoto: r.nome_foto || '', operatore: r.autore_email || '', lat: r.lat, lng: r.lng, statoDrive: r.stato_drive, miniatura: r.miniatura_path || '', scudettoOk: !!r.scudetto_ok, mese: r.mese || '', erroreDrive: r.errore_drive || '' };
  Object.keys(FLAG_COL).forEach(k => (o[k] = !!r[FLAG_COL[k]]));
  return o;
}
async function signedThumbs(rows) {
  const paths = rows.map(r => r.miniatura).filter(Boolean);
  if (!paths.length) return;
  const { data } = await sb.storage.from('miniature').createSignedUrls(paths, 3600);
  const map = {}; (data || []).forEach(d => { if (d.signedUrl) map[d.path] = d.signedUrl; });
  rows.forEach(r => (r.thumb = map[r.miniatura] || ''));
}
function b64ToBlob(b64, mime) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: mime });
}
async function sha256Hex(blob) {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function thumbBlob(blob, max) {
  const img = await loadImage(blob), sc = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.78));
}
async function upload(bucket, path, blob) {
  const r = await sb.storage.from(bucket).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false });
  if (r.error && !/exists|Duplicate/i.test(r.error.message)) throw errore(r.error);
}
/** Sveglia il ponte Drive perché archivi subito la foto (se non risponde, ci pensa il giro di ogni minuto) */
async function sveglia(id) {
  if (!CFG.ponteUrl) return;
  try {
    const { data } = await sb.auth.getSession();
    fetch(CFG.ponteUrl, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ t: data.session.access_token, id }) }).catch(() => {});
  } catch (e) { /* niente */ }
}

/** Indirizzo scritto a mano -> punto sulla mappa (OpenStreetMap). null se non trovato. */
async function posizioneDa(luogo) {
  const l = String(luogo || '').trim(); if (l.length < 5) return null;
  const q = /milano|\b\d{5}\b|\([A-Z]{2}\)|,\s*[A-Za-zÀ-ú' ]{3,}$/i.test(l) ? l : l + ', Milano';
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=it&accept-language=it&q=' + encodeURIComponent(q));
    if (!r.ok) return null;
    const j = (await r.json())[0];
    return j ? { lat: Number(j.lat), lng: Number(j.lon) } : null;
  } catch (e) { return null; }
}
/** Se il luogo è stato corretto, sposta anche il punto sulla mappa (tranne per le foto con il GPS del telefono) */
async function conPosizione(id, upd) {
  const { data: r } = await ok(sb.from('segnalazioni').select('luogo,lat,modalita').eq('id', id).maybeSingle());
  if (!r || !upd.luogo || (upd.luogo || '') === (r.luogo || '')) return false;
  if (r.lat != null && r.modalita === 'Fotocamera app') return false;
  const p = await posizioneDa(upd.luogo);
  if (p) { upd.lat = p.lat; upd.lng = p.lng; }
  return !!p;
}

window.API = {
  /* ------------------------------------------------ accesso */
  async login(email, pw, device, desc) {
    await ok(sb.auth.signInWithPassword({ email: String(email).trim(), password: pw }));
    const { data, error } = await sb.rpc('registra_dispositivo', { p_device: device, p_descrizione: desc });
    if (error) { await sb.auth.signOut(); throw errore(error); }
    if (!data.ok) {
      await sb.auth.signOut();
      throw new Error(data.motivo === 'Bloccato' ? 'Il tuo accesso è stato sospeso: contatta un amministratore'
        : 'La tua registrazione è in attesa di approvazione da parte di un amministratore');
    }
    return { token: 'supabase', me: await API.me() };
  },
  async register(p) {
    const nome = String(p.nome || '').trim(), email = String(p.email || '').trim().toLowerCase();
    if (nome.length < 2) throw new Error('Scrivi il tuo nome');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email non valida');
    if (!validPw(p.password)) throw new Error('La password deve avere almeno 8 caratteri, con lettere e numeri');
    const libero = await sb.rpc('nome_libero', { p_nome: nome });
    if (libero.data === false) throw new Error('Questo nome è già usato da un altro socio: aggiungi il cognome o un\'iniziale');
    await ok(sb.auth.signUp({ email, password: p.password, options: { data: { nome }, emailRedirectTo: location.origin + location.pathname } }));
    return true;
  },
  /** Avvisa gli amministratori, che danno una password provvisoria dalla dashboard */
  async forgotPassword(email) {
    const e = String(email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Scrivi la tua email');
    await ok(sb.rpc('chiedi_password', { p_email: e }));
    return true;
  },
  async me() {
    const id = await utenteId();
    const { data } = await ok(sb.from('profili').select('email,nome,ruolo,stato,deve_cambiare').eq('id', id).single());
    if (data.stato !== 'Autorizzato') throw new Error('SESSIONE_SCADUTA');
    API._recupero = !!(API._recupero || data.deve_cambiare);
    return { email: data.email, nome: data.nome, ruolo: data.ruolo, devePwd: API._recupero };
  },
  async dispositivoValido(device) {
    const { data, error } = await sb.rpc('dispositivo_valido', { p_device: device });
    if (error) throw errore(error);
    return !!data;
  },
  async logout() { await sb.auth.signOut(); return true; },
  async changePassword(_t, oldPw, newPw) {
    if (!validPw(newPw)) throw new Error('La password deve avere almeno 8 caratteri, con lettere e numeri');
    if (!API._recupero) {
      const { data } = await sb.auth.getSession();
      const r = await sb.auth.signInWithPassword({ email: data.session.user.email, password: oldPw || '' });
      if (r.error) throw new Error('Password attuale non corretta');
    }
    await ok(sb.auth.updateUser({ password: newPw }));
    await sb.rpc('password_cambiata');
    API._recupero = false;
    return true;
  },
  dashUrl() { return 'admin.html'; },

  /* ------------------------------------------------ veicoli e luoghi */
  async checkVehicle(_t, targa) {
    const { data } = await ok(sb.from('veicoli').select('*').eq('targa', targa).maybeSingle());
    if (!data) return null;
    const o = { targa: data.targa, autorizzazione: data.nr_aut || '', comune: data.comune || '', provincia: data.sigla || '',
      modello: data.modello || '', colore: data.colore || '', titolare: data.titolare || '', note: data.note || '', aggiornato: data.aggiornato };
    o.mancanti = ['autorizzazione', 'comune', 'modello', 'colore'].filter(k => !o[k]); o.completa = !o.mancanti.length;
    return o;
  },
  async listComuni() {
    try { const c = JSON.parse(localStorage.getItem('gaa2.comuni') || 'null'); if (c && Date.now() - c.t < 7 * 864e5) return c.list; } catch (e) { /* niente */ }
    let list = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await ok(sb.from('comuni').select('comune,sigla').order('comune').range(from, from + 999));
      list = list.concat(data.map(r => ({ n: r.comune, p: r.sigla })));
      if (data.length < 1000) break;
    }
    try { localStorage.setItem('gaa2.comuni', JSON.stringify({ t: Date.now(), list })); } catch (e) { /* memoria piena */ }
    return list;
  },
  async reverseGeocode(_t, lat, lng) {
    const u = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=it&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
    const r = await fetch(u); if (!r.ok) return '';
    const j = await r.json(), a = j.address || {};
    const via = [a.road || a.pedestrian || a.square || a.footway || '', a.house_number || ''].join(' ').trim();
    const com = a.city || a.town || a.village || a.municipality || '';
    return [via, [a.postcode, com].filter(Boolean).join(' ')].filter(Boolean).join(', ') || j.display_name || '';
  },

  /* ------------------------------------------------ segnalazioni */
  async submitReport(_t, p) {
    const id = await utenteId(), base = `${id}/${p.clientId}`;
    const gia = await sb.from('segnalazioni').select('id').eq('client_id', p.clientId).maybeSingle();
    if (gia.data) return { id: gia.data.id, duplicato: true };
    const orig = b64ToBlob(p.originale.data, p.originale.mime || 'image/jpeg');
    const hash = await sha256Hex(orig);
    const ext = /png/.test(orig.type) ? 'png' : /heic/.test(orig.type) ? 'heic' : 'jpg';
    await upload('in-arrivo', `${base}.${ext}`, orig);
    let copia = null;
    if (p.annotata) { copia = `${base}-data.jpg`; await upload('in-arrivo', copia, b64ToBlob(p.annotata.data, 'image/jpeg')); }
    let mini = null;
    try { mini = `${base}.jpg`; await upload('miniature', mini, await thumbBlob(p.annotata ? b64ToBlob(p.annotata.data, 'image/jpeg') : orig, 480)); } catch (e) { mini = null; }
    const v = p.veicolo || {}, row = {
      client_id: p.clientId, gruppo: p.gruppo || null, targa: p.targa || null, tipo_foto: p.tipoFoto || 'VETTURA', modalita: p.modalita,
      data_foto: p.dataFoto || null, luogo: p.luogo || null, lat: p.lat === '' ? null : p.lat, lng: p.lng === '' ? null : p.lng,
      nota: p.nota || null, hash, foto_path: `${base}.${ext}`, copia_path: copia, miniatura_path: mini,
      veicolo_proposto: Object.keys(v).length ? { nr_aut: v.autorizzazione, comune: v.comune, sigla: v.provincia ? String(v.provincia).toUpperCase().slice(0, 2) : undefined, modello: v.modello, colore: v.colore, titolare: v.titolare } : null
    };
    Object.keys(FLAG_COL).forEach(k => (row[FLAG_COL[k]] = !!(p.flags && p.flags[k])));
    const { data, error } = await sb.from('segnalazioni').insert(row).select('id').single();
    if (error) {
      if (/duplicate key|client_id/i.test(error.message)) return { duplicato: true };
      throw errore(error);
    }
    sveglia(data.id);
    return { id: data.id, targa: row.targa };
  },
  async myReports(_t, page) {
    const id = await utenteId(), n = 20, pg = Math.max(0, Number(page) || 0);
    const { data, count } = await ok(sb.from('segnalazioni').select('*', { count: 'exact' }).eq('autore', id)
      .order('ricevuta', { ascending: false }).range(pg * n, pg * n + n - 1));
    const items = data.map(pubReport);
    await signedThumbs(items);
    // quante segnalazioni (non foto): le foto dello stesso veicolo fatte insieme contano una volta sola
    let segnalazioni = count || 0;
    if (pg === 0 && typeof episodi === 'function') {
      const { data: tutte } = await ok(sb.from('segnalazioni').select('targa,data_foto,ricevuta,gruppo').eq('autore', id).range(0, 9999));
      segnalazioni = episodi(tutte.map(r => ({ targa: r.targa, ric: Date.parse(r.ricevuta), t: Date.parse(r.data_foto || r.ricevuta), gr: r.gruppo }))).length;
    }
    return { totale: count || 0, segnalazioni, altre: (count || 0) > (pg + 1) * n, items };
  },
  async updateMyReport(_t, id, f) {
    const upd = { targa: normPlate(f.targa || '') || null, luogo: (f.luogo || '').trim() || null, nota: f.nota || null };
    Object.keys(FLAG_COL).forEach(k => (upd[FLAG_COL[k]] = !!(f.flags && f.flags[k])));
    const mappa = await conPosizione(id, upd);
    const { data } = await ok(sb.from('segnalazioni').update(upd).eq('id', id).select('id'));
    if (!data.length) throw new Error('Segnalazione non trovata');
    return { modifiche: 1, mappa };
  },
  async completeTarga(_t, id, targa) {
    const { data } = await ok(sb.from('segnalazioni').update({ targa: normPlate(targa) }).eq('id', id).select('id'));
    if (!data.length) throw new Error('Segnalazione non trovata');
    return true;
  },
  async deleteReport(_t, id) {
    const { data } = await ok(sb.from('segnalazioni').delete().eq('id', id).select('id'));
    if (!data.length) throw new Error('Puoi eliminare solo le tue segnalazioni');
    return true;
  },
  async myLeaderboard() { const { data } = await ok(sb.rpc('classifica_periodi')); return data || []; },
  /** Avvisa subito quando un messaggio arriva o viene tolto (tempo reale di Supabase) */
  ascoltaMessaggi(cb) {
    try {
      const ch = sb.channel('messaggi-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messaggi' }, p => cb(p.eventType))
        .subscribe();
      return () => sb.removeChannel(ch);
    } catch (e) { return () => {}; }
  },
  async myNotifications() {
    // anche un Admin, nell'app, vede solo i messaggi per tutti e quelli per lui (in dashboard li vede tutti)
    const me = await utenteId();
    const { data } = await ok(sb.from('messaggi').select('id,creato,titolo,testo,scade,destinatario')
      .or('destinatario.is.null,destinatario.eq.' + me).order('creato', { ascending: false }).limit(30));
    const now = Date.now();   // i messaggi scaduti spariscono anche se l'app è rimasta aperta
    return data.filter(m => !m.scade || new Date(m.scade).getTime() > now).map(m => ({ id: String(m.id), data: m.creato, titolo: m.titolo, testo: m.testo || '', personale: !!m.destinatario }));
  }
};

/* Arrivo dal link "password dimenticata": l'app chiede subito la nuova password */
sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { API._recupero = true; window.dispatchEvent(new Event('gaa-recupero')); } });
