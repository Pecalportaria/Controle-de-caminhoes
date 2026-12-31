// TransPecal: rede primeiro (sempre a versão mais nova); cache só sem internet
const CACHE = 'transpecal-v20';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  const local = url.origin === location.origin;
  if (req.method !== 'GET' || !(local || /(^|\.)(gstatic\.com|fonts\.googleapis\.com)$/.test(url.hostname))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const rede = fetch(req, local ? { cache: 'no-cache' } : undefined).then((r) => {
      if (r.ok || r.type === 'opaque') cache.put(req, r.clone());
      return r;
    });
    const salvo = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (!salvo) return rede;
    const espera = new Promise((ok) => setTimeout(() => ok(salvo), 4000));
    return Promise.race([rede.catch(() => salvo), espera]);
  })());
});
