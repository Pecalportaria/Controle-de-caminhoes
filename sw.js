// Service Worker do TransPecal
// Permite abrir e usar o app mesmo sem internet, guardando neste aparelho
// uma cópia dos arquivos necessários (a página, os ícones, etc.). Assim que
// o app for aberto pelo menos uma vez com internet, essa cópia fica salva
// e passa a ser usada automaticamente quando não houver conexão.
//
// Isso NÃO substitui a internet para sincronizar dados novos entre
// aparelhos — os registros continuam sincronizando pelo Firestore quando a
// conexão voltar (a persistência offline dele já está habilitada no
// próprio index.html). Este arquivo cuida apenas de o APP conseguir abrir.
//
// Se quiser forçar todos os aparelhos a buscar uma versão nova do app da
// próxima vez (ex: depois de uma atualização importante), basta mudar o
// número da versão abaixo (v1 → v2, etc.).
const CACHE_NAME = 'transpecal-cache-v4';

// Arquivos essenciais para o app abrir (o resto — fontes, Firebase — vai
// sendo guardado automaticamente conforme é usado, na função fetch abaixo).
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
];

// A página principal (navegação e index.html) é aberta DIRETO da cópia guardada
// neste aparelho — instantâneo, sem esperar a internet. Por trás, o app busca a
// versão mais nova e atualiza a cópia; quando há versão nova, as telas abertas
// recebem um aviso e a nova versão passa a valer na próxima abertura do app.
function ehPaginaPrincipal(req) {
  if (req.mode === 'navigate') return true;
  try {
    const url = new URL(req.url);
    return url.pathname.endsWith('/index.html') || url.pathname.endsWith('/');
  } catch (e) {
    return false;
  }
}

// Diz se a resposta nova é diferente da cópia guardada (ETag, tamanho ou data).
async function versaoMudou(antiga, nova) {
  try {
    const eA = antiga.headers.get('etag'), eN = nova.headers.get('etag');
    if (eA && eN) return eA !== eN;
    const lA = antiga.headers.get('last-modified'), lN = nova.headers.get('last-modified');
    if (lA && lN) return lA !== lN;
    const tA = (await antiga.clone().text()).length, tN = (await nova.clone().text()).length;
    return tA !== tN;
  } catch (e) {
    return false;
  }
}

async function avisarTelasAbertas() {
  const telas = await self.clients.matchAll({ type: 'window' });
  telas.forEach((t) => t.postMessage({ tipo: 'nova-versao' }));
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // Guarda cada arquivo individualmente: se um faltar (ex: ícone ainda
      // não publicado), não impede que os outros — principalmente o
      // index.html — fiquem salvos para uso offline.
      Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => {})))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(
        nomes.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;

  // Só cuidamos de requisições de leitura (GET). As chamadas do Firestore
  // usam WebSocket/streams e não passam por aqui.
  if (req.method !== 'GET') return;

  // Página principal: abre na hora da cópia guardada e atualiza por trás.
  if (ehPaginaPrincipal(req)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cacheado = await cache.match(req, { ignoreSearch: true }) || await cache.match('./index.html');

      const atualizar = fetch(req).then(async (res) => {
        if (res && res.ok) {
          await cache.put(req, res.clone());
          if (cacheado && await versaoMudou(cacheado, res)) await avisarTelasAbertas();
        }
        return res;
      }).catch(() => null);

      if (cacheado) {
        event.waitUntil(atualizar); // continua atualizando por trás, sem atrasar a abertura
        return cacheado;
      }
      // Primeiríssima abertura (ainda não há cópia): só resta esperar a rede.
      const res = await atualizar;
      return res || Response.error();
    })());
    return;
  }

  // Demais arquivos (fontes, ícones, SDK do Firebase, etc.): cache primeiro
  // (resposta instantânea, funciona offline), atualizando em segundo plano.
  event.respondWith(
    caches.match(req).then((cacheado) => {
      const buscarEAtualizarCache = fetch(req)
        .then((res) => {
          if (res) {
            const copia = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copia)).catch(() => {});
          }
          return res;
        })
        .catch(() => cacheado);

      return cacheado || buscarEAtualizarCache;
    })
  );
});
