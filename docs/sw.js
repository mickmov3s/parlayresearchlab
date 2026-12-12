/* Parlay Research Lab service worker.
   Dec 10 fix: the old worker (cache "prl-v1", cache-first for the
   app shell) kept serving an old index.html with the NaN bug long
   after the fix was uploaded — Brave never fetched the new build.
   It also cached live ESPN scoreboard responses, so old totals
   (e.g. Bulls @ Magic 221.5) stayed on screen after the line moved.
   New rules:
   - Cache name bumped to "prl-v10" (v10 parity pack (dashboard, Live Sweat, slip import, public proof.json); was prl-v9 in v9) so every old cache is deleted
     on activate.
   - index.html (and "/") is NETWORK-FIRST: always try the network,
     update the cache, fall back to cache only when offline.
   - Feed JSON is never cached (prices/totals must be fresh or
     missing, never a stale copy presented as current).
   - Cross-origin requests (ESPN scoreboards, Open-Meteo) are never
     cached — the worker lets them go straight to the network.
   - Only same-origin manifest.json / icon.svg stay cache-first. */
const CACHE = "prl-v10";
const SHELL = ["./", "index.html", "manifest.json", "icon.svg"]; // offline shell

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Never cache feeds, and never cache other sites' data.
  if (url.pathname.endsWith(".json")) return;
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== "GET") return;
  // App shell HTML: network first, cache only as an offline fallback.
  const isHtml = url.pathname === "/" || url.pathname.endsWith("/index.html") || url.pathname.endsWith("index.html");
  if (isHtml) {
    event.respondWith(
      fetch(event.request).then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {});
        return resp;
      }).catch(() => caches.match(event.request))
    );
    return;
  }
  event.respondWith(
    caches.match(event.request).then(
      (hit) =>
        hit ||
        fetch(event.request).then((resp) => {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {});
          return resp;
        })
    )
  );
});
