/* Service worker: abre o app sem internet (a leitura por foto precisa de conexão). */
const CACHE = 'caixa-v161';
const FILES = ['./', 'index.html', 'style.css?v=102', 'app.js?v=130', 'folha.js?v=12', 'leitor.js?v=21', 'vendor/nacl-fast.min.js?v=1', 'licenca-config.js?v=2', 'versao-app.js?v=1', 'fonts/caveat-600.woff2', 'vendor/anthropic.js', 'icon.svg', 'icon-natal.svg', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Rede primeiro (para pegar atualizações), cache se estiver offline.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
