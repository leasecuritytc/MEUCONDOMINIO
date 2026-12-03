/* Service worker do app de campo. Escopo /campo.
 * - Arquivos estáticos do Next (/_next/static, imutáveis): cache primeiro.
 * - Telas /campo e /campo/os: rede primeiro; sem rede, a última versão aberta (sem dados da API).
 * - Nunca guarda respostas de /api (os dados offline ficam no IndexedDB, que é apagado ao sair).
 */
const SHELL = 's3c-campo-shell-v1';
const STATIC = 's3c-campo-static-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (!e.data) return;
  if (e.data.type === 'clear') e.waitUntil(Promise.all([caches.delete(SHELL), caches.delete(STATIC)]));
  if (e.data.type === 'warm') e.waitUntil(warm());
});

/* Guarda as duas telas do app e os arquivos estáticos que elas pedem, para abrir sem sinal mesmo na primeira visita. */
async function warm() {
  const shell = await caches.open(SHELL);
  const stat = await caches.open(STATIC);
  for (const path of ['/campo', '/campo/os']) {
    try {
      const res = await fetch(path, { credentials: 'same-origin' });
      if (!res.ok || res.redirected) continue;
      const html = await res.clone().text();
      await shell.put(path, res);
      const assets = new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || []);
      await Promise.all([...assets].map(async (a) => { if (!(await stat.match(a))) { const r = await fetch(a); if (r.ok) await stat.put(a, r); } }));
    } catch (_) { /* sem rede agora: tenta na próxima abertura */ }
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.open(STATIC).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === 'navigate' && (url.pathname === '/campo' || url.pathname === '/campo/os')) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) caches.open(SHELL).then((c) => c.put(url.pathname, res.clone()));
          return res;
        })
        .catch(async () => (await caches.open(SHELL).then((c) => c.match(url.pathname))) || new Response('Sem conexão e sem versão guardada. Abra o app com sinal ao menos uma vez.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })),
    );
  }
});
