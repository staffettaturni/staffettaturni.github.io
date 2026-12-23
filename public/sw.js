// Service worker minimo: rende l'app installabile e la fa aprire anche con la rete che va e viene.
// I dati arrivano sempre dalla rete (Supabase), mai dalla cache.
const CACHE = "staffetta-shell-v2";
const MAX = 60; // i file delle versioni vecchie escono da soli
self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
async function keep(req, res) {
  const c = await caches.open(CACHE);
  await c.delete(req); // rimesso in fondo: si tolgono per primi quelli non più usati
  await c.put(req, res);
  const keys = await c.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX)).map((k) => c.delete(k)));
}
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // rete prima, cache come riserva; gli errori non si conservano e la pagina iniziale sostituisce solo un'altra pagina
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok && res.type === "basic") e.waitUntil(keep(e.request, res.clone()).catch(() => undefined));
      return res;
    } catch (err) {
      const hit = await caches.match(e.request) || (e.request.mode === "navigate" ? await caches.match("./") : undefined);
      if (hit) return hit;
      throw err;
    }
  })());
});
