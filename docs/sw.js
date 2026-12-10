/* Parlay Research Lab service worker — cache-first for the app shell
   only. Feed JSON (scan.json / tail.json / totals.json) is always
   fetched fresh from the network, never served stale from cache. */
const CACHE = "prl-v1";
const SHELL = ["index.html", "manifest.json", "icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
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
  // Never cache feeds: prices and totals must be fresh or missing,
  // never a stale copy presented as current.
  if (url.pathname.endsWith(".json")) return;
  if (event.request.method !== "GET") return;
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
