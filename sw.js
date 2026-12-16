/* Segnalazioni GAA — funzionamento senza rete: le pagine dell'app restano sul telefono.
   I dati (Supabase) passano sempre dalla rete; le foto non inviate stanno nella coda dell'app. */
const VERSIONE = 'gaa2-v36';
const FILE = ['./', 'index.html', 'admin.html', 'config.js', 'css/stile.css', 'css/temi.css', 'js/utilita.js', 'js/ocr.js', 'js/api.js', 'js/app.js', 'js/api-admin.js', 'js/admin.js', 'js/grafici.js', 'js/anima.js', 'js/calcoli.js',
  'vendor/supabase.js', 'vendor/591.supabase.js', 'manifest.webmanifest', 'img/gaa-192.png', 'img/gaa-180.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSIONE).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Supabase, mappe, OCR: sempre dalla rete
  // prima la rete (così gli aggiornamenti arrivano subito), senza rete la copia salvata
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(VERSIONE).then(x => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
