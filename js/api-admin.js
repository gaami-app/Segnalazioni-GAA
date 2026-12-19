/* Segnalazioni GAA — funzioni della dashboard (Admin e Supervisor).
   I dati arrivano da Supabase (le regole di sicurezza del database decidono chi vede cosa);
   tutto ciò che tocca Google Drive passa dal ponte. */

/** Chiama il ponte Drive (Apps Script dell'account GAA) */
async function ponte(azione, dati) {
  if (!CFG.ponteUrl || !/^(https:\/\/|http:\/\/localhost)/.test(CFG.ponteUrl)) throw new Error('Ponte Drive non configurato (config.js)');
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('SESSIONE_SCADUTA');
  const r = await fetch(CFG.ponteUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ azione, t: data.session.access_token }, dati || {})) });
  const j = await r.json();
  if (j && j.errore) throw new Error(j.errore);
  return j;
}
let NOMI = null;
async function nomi() { if (!NOMI) { const { data } = await ok(sb.rpc('dash_nomi')); NOMI = data || {}; } return NOMI; }
let RIGHE = {};
async function righe(giorni) {
  const k = String(giorni), c = RIGHE[k];
  if (c && Date.now() - c.t < 60000) return c.rows;
  const { data } = await ok(sb.rpc('dash_righe', { p_giorni: Number(giorni) || 30 }));
  RIGHE[k] = { t: Date.now(), rows: data || [] };
  return RIGHE[k].rows;
}
const fileB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
const cleanVeh = v => ({ nr_aut: (v.autorizzazione || '').trim() || null, comune: (v.comune || '').trim().toUpperCase() || null,
  sigla: (v.provincia || '').trim().toUpperCase().slice(0, 2) || null, modello: (v.modello || '').trim().toUpperCase() || null,
  colore: (v.colore || '').trim().toUpperCase() || null, titolare: (v.titolare || '').trim().toUpperCase() || null });

Object.assign(window.API, {
  /* ------------------------------------------------ segnalazioni */
  async filterOptions() { const { data } = await ok(sb.rpc('dash_filtri')); return data || { operatori: [], modalita: [] }; },
  async listReports(_t, f) {
    const n = 50, pg = Math.max(0, Number(f.page) || 0);
    let q = sb.from('segnalazioni').select('*', { count: 'exact' });
    const s = String(f.q || '').trim();
    if (s) { const t = s.toUpperCase().replace(/[^A-Z0-9]/g, ''), safe = s.replace(/[,()%*]/g, ' ');
      q = q.or(`targa.ilike.%${t || 'NESSUNA'}%,luogo.ilike.%${safe}%,nota.ilike.%${safe}%`); }
    if (f.operatore) q = q.eq('autore_email', f.operatore);
    if (f.modalita) q = q.eq('modalita', f.modalita);
    if (f.da) q = q.gte('ricevuta', new Date(f.da + 'T00:00:00').toISOString());
    if (f.a) q = q.lte('ricevuta', new Date(f.a + 'T23:59:59').toISOString());
    if (f.senzaTarga) q = q.is('targa', null);
    const o = f.ordina || 'ric_desc';
    if (o === 'foto_desc' || o === 'foto_asc') q = q.order('data_foto', { ascending: o === 'foto_asc', nullsFirst: false }).order('ricevuta', { ascending: o === 'foto_asc' });
    else if (o === 'targa_asc' || o === 'targa_desc') q = q.order('targa', { ascending: o === 'targa_asc', nullsFirst: false }).order('data_foto', { ascending: false, nullsFirst: false });
    else q = q.order('ricevuta', { ascending: false });
    const { data, count } = await ok(q.order('id').range(pg * n, pg * n + n - 1));
    const nm = await nomi(), targhe = [...new Set(data.map(r => r.targa).filter(Boolean))];
    const volte = targhe.length ? (await ok(sb.rpc('dash_volte', { p_targhe: targhe }))).data || {} : {};
    const items = data.map(r => Object.assign(pubReport(r), { nome: nm[r.autore_email] || r.autore_email || '—', volte: volte[r.targa] || 0 }));
    return { totale: count || 0, altre: (count || 0) > (pg + 1) * n, items };
  },
  /** Miniature: "m:percorso" (anteprima in Supabase) oppure "d:id" (foto su Drive, via ponte) */
  async thumbs(_t, keys) {
    const out = {}, m = keys.filter(k => k.startsWith('m:')).map(k => k.slice(2)), d = keys.filter(k => k.startsWith('d:')).map(k => k.slice(2));
    if (m.length) { const { data } = await sb.storage.from('miniature').createSignedUrls(m, 3600); (data || []).forEach(x => { if (x.signedUrl) out['m:' + x.path] = x.signedUrl; }); }
    if (d.length) { const r = await ponte('mini', { ids: d }).catch(() => ({})); Object.keys(r).forEach(id => (out['d:' + id] = r[id])); }
    return out;
  },
  async photo(_t, id) { const r = await ponte('foto', { id }); return r.dataUrl || ''; },
  async deleteReport(_t, id) { const { data } = await ok(sb.from('segnalazioni').delete().eq('id', id).select('id')); if (!data.length) throw new Error('Solo gli Admin eliminano le segnalazioni degli altri'); for (const k in RIGHE) delete RIGHE[k]; return true; },
  /** Segna (o toglie) la foto come "scudetto leggibile" */
  async setScudetto(_t, id, val) {
    const { data } = await ok(sb.from('segnalazioni').update({ scudetto_ok: !!val }).eq('id', id).select('id'));
    if (!data.length) throw new Error('Segnalazione non trovata'); return true;
  },
  /** Specchietto: targhe più segnalate nel periodo, con lo stato della foto dello scudetto */
  async specchietto(_t, giorni) {
    const rows = await righe(Number(giorni) || 30), conta = {}, ultima = {};
    rows.forEach(r => { if (!r.targa) return; conta[r.targa] = (conta[r.targa] || 0) + 1; const t = r.t || r.ric; if (!ultima[r.targa] || t > ultima[r.targa]) ultima[r.targa] = t; });
    const targhe = Object.keys(conta);
    const sc = {};
    for (let i = 0; i < targhe.length; i += 150) {
      const { data } = await ok(sb.from('segnalazioni').select('id,targa,scudetto_ok,tipo_foto,miniatura_path,foto_id,data_foto')
        .in('targa', targhe.slice(i, i + 150)).or('scudetto_ok.eq.true,tipo_foto.eq.SCUDETTO').order('data_foto', { ascending: false, nullsFirst: false }).range(0, 4999));
      data.forEach(r => {
        const cur = sc[r.targa], meglio = !cur || (r.scudetto_ok && !cur.scudetto_ok);
        if (meglio) sc[r.targa] = r;
      });
    }
    return targhe.map(t => {
      const r = sc[t];
      return { targa: t, n: conta[t], ultima: ultima[t], stato: r ? (r.scudetto_ok ? 'ok' : 'da controllare') : 'manca',
        id: r ? r.id : '', thumb: r ? (r.miniatura_path ? 'm:' + r.miniatura_path : r.foto_id ? 'd:' + r.foto_id : '') : '' };
    }).sort((a, b) => b.n - a.n || (Number(new Date(b.ultima)) || 0) - (Number(new Date(a.ultima)) || 0));
  },
  async staffUpdateReport(_t, id, f) {
    const upd = { targa: normPlate(f.targa || '') || null, luogo: (f.luogo || '').trim() || null, nota: f.nota || null };
    if (f.dataFoto) { const d = new Date(f.dataFoto); if (!isNaN(d)) upd.data_foto = d.toISOString(); }
    const mappa = await conPosizione(id, upd);
    const { data } = await ok(sb.from('segnalazioni').update(upd).eq('id', id).select('id'));
    return { modifiche: data.length, mappa };
  },
  async reportHistory(_t, id) {
    const { data } = await ok(sb.from('storico_modifiche').select('creato,autore,prima,dopo').eq('tabella', 'segnalazioni').eq('record_id', id).order('creato', { ascending: false }));
    const nomiCampo = { targa: 'targa', luogo: 'luogo', nota: 'note', data_foto: 'data', tipo_foto: 'tipo foto' };
    return data.map(h => ({ data: h.creato, chi: h.autore || '—', dettaglio: Object.keys(nomiCampo).filter(k => (h.prima || {})[k] !== (h.dopo || {})[k])
      .map(k => `${nomiCampo[k]}: ${(h.prima || {})[k] || '—'} → ${(h.dopo || {})[k] || '—'}`).join('; ') || 'spunte' }));
  },

  /* ------------------------------------------------ targhe */
  async getPlate(_t, targa) {
    const [v, s, a] = await Promise.all([
      ok(sb.from('veicoli').select('*').eq('targa', targa).maybeSingle()),
      ok(sb.from('segnalazioni').select('*').eq('targa', targa).order('data_foto', { ascending: true, nullsFirst: false }).order('ricevuta', { ascending: true }).range(0, 999)),
      ok(sb.from('allegati').select('*').eq('targa', targa).order('creato', { ascending: false }))]);
    const nm = await nomi(), seg = s.data.map(r => Object.assign(pubReport(r), { nome: nm[r.autore_email] || r.autore_email || '—' }));
    const when = r => r.dataFoto || r.ricevuta, mesi = {};
    const ep = episodi(s.data.map(r => ({ targa: r.targa, gr: r.gruppo, t: Date.parse(r.data_foto || r.ricevuta), ric: Date.parse(r.ricevuta) })));
    ep.forEach(e => { const k = new Date(e.t).toISOString().slice(0, 7); mesi[k] = (mesi[k] || 0) + 1; });
    const vv = v.data, veicolo = vv ? { autorizzazione: vv.nr_aut || '', comune: vv.comune || '', provincia: vv.sigla || '', modello: vv.modello || '',
      colore: vv.colore || '', titolare: vv.titolare || '', note: vv.note || '', nomeCartella: vv.cartella_nome || '' } : null;
    return { targa, veicolo, segnalazioni: seg, volte: ep.length, giorni: new Set(seg.map(r => dayKey(Date.parse(when(r))))).size,
      prima: seg.length ? when(seg[0]) : '', ultima: seg.length ? when(seg[seg.length - 1]) : '',
      mesi: Object.keys(mesi).sort().map(k => ({ mese: k, n: mesi[k] })),
      cartellaLink: vv && vv.cartella_id ? 'https://drive.google.com/drive/folders/' + vv.cartella_id : '',
      allegati: a.data.map(x => ({ tipo: x.tipo, titolo: x.titolo, nome: x.nome, nota: x.nota, link: x.link, data: x.creato })) };
  },
  async plateFiles(_t, targa) { return ponte('cartella', { targa }); },
  async saveVehicle(_t, targa, v) {
    const row = cleanVeh(v);
    const ex = await ok(sb.from('veicoli').select('targa').eq('targa', targa).maybeSingle());
    if (ex.data) await ok(sb.from('veicoli').update(Object.assign(row, { aggiornato: new Date().toISOString(), aggiornato_da: (await API.me()).email })).eq('targa', targa));
    else await ok(sb.from('veicoli').insert(Object.assign({ targa }, row)));
    return true;
  },
  async verifyPlate(_t, targa) {
    const v = await API.checkVehicle(null, targa);
    const { count } = await ok(sb.from('segnalazioni').select('id', { count: 'exact' }).eq('targa', targa).range(0, 0));
    return { esito: !v ? 'non trovata' : v.completa ? 'completa' : 'incompleta', veicolo: v, segnalazioni: count || 0 };
  },
  /** Targhe che contengono quello che si è scritto (anche solo un pezzo): dall'Indice e dalle segnalazioni */
  async suggestPlates(_t, q) {
    q = String(q || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (q.length < 2) return [];
    const [v, s] = await Promise.all([
      ok(sb.from('veicoli').select('targa,comune,sigla,modello,colore').ilike('targa', `%${q}%`).order('targa').limit(30)),
      ok(sb.from('segnalazioni').select('targa').ilike('targa', `%${q}%`).limit(300))]);
    const m = {};
    v.data.forEach(x => (m[x.targa] = { targa: x.targa, info: [x.comune ? x.comune + (x.sigla ? ' (' + x.sigla + ')' : '') : '', [x.modello, x.colore].filter(Boolean).join(' ')].filter(Boolean).join(' · '), volte: 0 }));
    s.data.forEach(x => { if (!x.targa) return; (m[x.targa] = m[x.targa] || { targa: x.targa, info: 'non nell\'Indice', volte: 0 }).volte++; });
    return Object.values(m).sort((a, b) => (b.targa.startsWith(q) - a.targa.startsWith(q)) || a.targa.localeCompare(b.targa)).slice(0, 24);
  },
  async stalePlates(_t, mesi) { const { data } = await ok(sb.rpc('dash_dimenticate', { p_mesi: Number(mesi) || 3 })); return data || []; },
  async addAttachment(_t, p) {
    if (!p.data) { await ok(sb.from('allegati').insert({ targa: p.targa, tipo: 'Nota', titolo: p.titolo || 'Nota', nota: p.nota })); return true; }
    return ponte('allegato', { targa: p.targa, titolo: p.titolo, nome: p.fileName, mime: p.mimeType, data: p.data, tipo: p.tipo === 'fascicolo' ? 'Esposto' : 'Documento' });
  },
  async buildDossier(_t, targa, o) { return ponte('dossier', Object.assign({ targa }, o || {})); },

  /* ------------------------------------------------ caricamento multiplo */
  async multiUpload(_t, p) {
    const orig = b64ToBlob(p.originale.data, p.originale.mime), hash = await sha256Hex(orig);
    const dup = await ok(sb.from('segnalazioni').select('id').eq('hash', hash).limit(1));
    if (dup.data.length) return { status: 'duplicato' };
    const r = await API.submitReport(null, Object.assign({ clientId: 'm-' + hash.slice(0, 24), modalita: 'Caricamento multiplo' }, p));
    return r.duplicato ? { status: 'duplicato' } : { status: 'ok', nomeFoto: 'in archiviazione' };
  },
  async analyzeWithAI(_t, img) { return ponte('ai', img); },

  /* ------------------------------------------------ analisi, mappa, avvisi */
  async getStats(_t, giorni) {
    const [rows, nm, tot, inc] = await Promise.all([righe(Math.max(Number(giorni) || 30, 30)), nomi(),
      ok(sb.from('veicoli').select('targa', { count: 'exact' }).range(0, 0)),
      ok(sb.from('veicoli').select('targa', { count: 'exact' }).or('nr_aut.is.null,nr_aut.eq.,comune.is.null,comune.eq.,modello.is.null,modello.eq.,colore.is.null,colore.eq.').range(0, 0))]);
    return computeStats(rows, giorni, nm, { totale: tot.count || 0, incomplete: inc.count || 0 }, Date.now());
  },
  /** Dettaglio dei riquadri in alto: le segnalazioni degli ultimi 30 giorni (una per veicolo) oppure l'Indice */
  async kpiDettaglio(_t, tipo) {
    if (tipo === 'indice') {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await ok(sb.from('veicoli').select('targa,nr_aut,comune,sigla,modello,colore,titolare').order('targa').range(from, from + 999));
        out.push(...data); if (data.length < 1000) break;
      }
      return out.map(v => ({ targa: v.targa, nrAut: v.nr_aut || '', comune: v.comune || '', sigla: v.sigla || '', modello: v.modello || '', colore: v.colore || '', titolare: v.titolare || '',
        incompleta: !v.nr_aut || !v.comune || !v.modello || !v.colore }));
    }
    const da = new Date(Date.now() - 30 * 864e5).toISOString(), tutte = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await ok(sb.from('segnalazioni').select('*').or(`data_foto.gte.${da},ricevuta.gte.${da}`).order('ricevuta').order('id').range(from, from + 999));
      tutte.push(...data.filter(r => (r.data_foto || r.ricevuta) >= da)); if (data.length < 1000) break;
    }
    const nm = await nomi();
    const ep = episodi(tutte.map(r => ({ r, targa: r.targa, gr: r.gruppo, t: Date.parse(r.data_foto || r.ricevuta), ric: Date.parse(r.ricevuta) })));
    return ep.sort((a, b) => b.ric - a.ric).map(e => Object.assign(pubReport(e.r), { nome: nm[e.r.autore_email] || e.r.autore_email || '—', foto: e.n }));
  },
  async getAlerts() { return computeAlerts(await righe(120), Date.now()); },
  async mapPoints(_t, giorni) {
    const da = new Date(Date.now() - (Number(giorni) || 30) * 864e5).toISOString(), pts = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await ok(sb.from('segnalazioni').select('id,lat,lng,targa,luogo,data_foto,ricevuta,autore_email')
        .or(`data_foto.gt.${da},ricevuta.gt.${da}`).not('lat', 'is', null).not('lng', 'is', null).order('ricevuta').range(from, from + 999));
      data.filter(r => (r.data_foto || r.ricevuta) > da).forEach(r => pts.push({ id: r.id, lat: Number(r.lat), lng: Number(r.lng), targa: r.targa || '', ind: r.luogo || '', t: Date.parse(r.data_foto || r.ricevuta), op: r.autore_email || '' }));
      if (data.length < 1000) break;
    }
    const tutte = await righe(Number(giorni) || 30);
    return { punti: pts, totale: Math.max(tutte.length, pts.length) };
  },

  /* ------------------------------------------------ notifiche */
  async alertCount() { const { count } = await ok(sb.from('notifiche').select('id', { count: 'exact' }).eq('letta', false).eq('eliminata', false).range(0, 0)); return count || 0; },
  async listAlerts(_t, f) {
    let q = sb.from('notifiche').select('*').eq('eliminata', false);
    if (f.soloNonLetti) q = q.eq('letta', false);
    if (f.soloImportanti) q = q.eq('importante', true);
    if (f.tipo) q = q.eq('tipo', f.tipo);
    const [{ data }, tipi, nl] = await Promise.all([ok(q.order('creato', { ascending: false }).range(0, 299)),
      ok(sb.from('notifiche').select('tipo').eq('eliminata', false).range(0, 999)), API.alertCount()]);
    return { nonLetti: nl, tipi: [...new Set(tipi.data.map(x => x.tipo))].sort(),
      items: data.map(n => ({ row: n.id, data: n.creato, operatore: n.autore || '', tipo: n.tipo, targa: n.targa || '', dettaglio: n.dettaglio || '', letto: n.letta, importante: n.importante })) };
  },
  async markAlerts(_t, ids, what) {
    const upd = {}; if ('letto' in what) upd.letta = !!what.letto; if ('importante' in what) upd.importante = !!what.importante; if (what.eliminato) upd.eliminata = true;
    await ok(sb.from('notifiche').update(upd).in('id', ids)); return true;
  },

  /* ------------------------------------------------ utenti */
  async listUsers() {
    const [p, d, inv] = await Promise.all([ok(sb.from('profili').select('*').order('creato', { ascending: false }).range(0, 999)),
      ok(sb.from('dispositivi').select('*').range(0, 4999)), ok(sb.rpc('dash_invii'))]);
    const inviiPer = inv.data || {};
    return { richieste: [], users: p.data.map(u => ({ id: u.id, nome: u.nome, email: u.email, ruolo: u.ruolo, stato: u.stato, registrato: u.creato, ultimoAccesso: u.ultimo_accesso,
      invii: inviiPer[u.email] || 0, dispositivi: d.data.filter(x => x.utente === u.id).map(x => ({ id: x.device_id, desc: x.descrizione })) })) };
  },
  async updateUser(_t, email, ch) { const { data } = await ok(sb.from('profili').update(ch).eq('email', email).select('id')); if (!data.length) throw new Error('Utente non trovato'); NOMI = null; return true; },
  async removeDevice(_t, email, device) {
    const u = await ok(sb.from('profili').select('id').eq('email', email).single());
    await ok(sb.from('dispositivi').delete().eq('utente', u.data.id).eq('device_id', device)); return true;
  },
  /** Password provvisoria (la imposta il ponte con la chiave segreta); al primo accesso il socio ne sceglie una sua */
  async adminResetPassword(_t, email) { return ponte('password_provvisoria', { email }); },
  async changeEmail(_t, email, nuova) { return ponte('modifica_email', { email, nuova }); },
  async createUser(_t, nome, email, ruolo) { return ponte('crea_utente', { nome, email, ruolo }); },
  async broadcast(_t, titolo, testo, minuti, a) {
    if (!String(titolo || '').trim()) throw new Error('Scrivi un titolo');
    const min = Number(minuti) || 0, row = { titolo: String(titolo).trim(), testo: String(testo || '').trim() || null,
      scade: min ? new Date(Date.now() + min * 60000).toISOString() : null };
    if (a) row.destinatario = a;
    await ok(sb.from('messaggi').insert(row)); return true;
  },
  async listBroadcasts() {
    const [{ data }, ut] = await Promise.all([ok(sb.from('messaggi').select('*').order('creato', { ascending: false }).limit(40)),
      ok(sb.from('profili').select('id,nome,email'))]);
    const nomi = {}; ut.data.forEach(u => (nomi[u.id] = u.nome || u.email));
    return data.map(m => ({ id: m.id, data: m.creato, titolo: m.titolo, testo: m.testo || '', scade: m.scade || null, a: m.destinatario ? nomi[m.destinatario] || 'utente eliminato' : '' }));
  },
  async messageTargets() {
    const { data } = await ok(sb.from('profili').select('id,nome,email,stato').eq('stato', 'Autorizzato').order('nome'));
    return data.map(u => ({ id: u.id, nome: u.nome || u.email, email: u.email }));
  },
  async deleteBroadcast(_t, id) {
    const { data } = await ok(sb.from('messaggi').delete().eq('id', id).select('id'));
    if (!data.length) throw new Error('Messaggio non trovato'); return true;
  },

  /* ------------------------------------------------ archivio e lavori del ponte */
  async reviewIndex() {
    const [senza, inc, err, coda] = await Promise.all([
      ok(sb.from('veicoli').select('targa,cartella_nome').is('cartella_id', null).range(0, 999)),
      ok(sb.from('veicoli').select('targa,cartella_nome').not('cartella_id', 'is', null).or('nr_aut.is.null,nr_aut.eq.,comune.is.null,comune.eq.,modello.is.null,modello.eq.,colore.is.null,colore.eq.').range(0, 999)),
      ok(sb.from('segnalazioni').select('id,targa,errore_drive,ricevuta').not('errore_drive', 'is', null).range(0, 199)),
      ok(sb.from('segnalazioni').select('id', { count: 'exact' }).eq('stato_drive', 'in coda').range(0, 0))]);
    const problemi = [].concat(
      senza.data.map(v => ({ tipo: 'Targa senza cartella su Drive', targa: v.targa, azione: 'crea' })),
      inc.data.map(v => ({ tipo: 'Dati del veicolo incompleti', targa: v.targa, attuale: v.cartella_nome || '' })),
      err.data.map(s => ({ tipo: 'Foto non archiviate (errore)', targa: s.targa || '', attuale: s.errore_drive })));
    const tot = await ok(sb.from('veicoli').select('targa', { count: 'exact' }).range(0, 0));
    return { controllate: tot.count || 0, inCoda: coda.count || 0, problemi };
  },
  async fixIndex(_t, azione, targa) {
    if (azione !== 'crea') throw new Error('Azione non disponibile');
    await ok(sb.from('lavori_drive').insert({ tipo: 'crea_cartella', dati: { targa } })); return true;
  },
  /** Mette in coda un lavoro lungo per il ponte (continua anche a pagina chiusa) */
  async avviaLavoro(_t, tipo) {
    const gia = await ok(sb.from('lavori_drive').select('id').eq('tipo', tipo).eq('stato', 'da fare').limit(1));
    if (gia.data.length) return { id: gia.data[0].id, gia: true };
    const { data } = await ok(sb.from('lavori_drive').insert({ tipo, dati: {} }).select('id').single());
    return { id: data.id };
  },
  async migrationStatus() {
    const { data } = await ok(sb.from('lavori_drive').select('id,creato,tipo,stato,dati,errore,tentativi,fatto').order('creato', { ascending: false }).range(0, 199));
    const perStato = {}; data.forEach(j => (perStato[j.stato] = (perStato[j.stato] || 0) + 1));
    return { totale: data.length, perStato, lavori: data };
  }
});
