/* Parlay Research Lab service worker — v15 (cache bump; v12 SPEED rules kept).

   History: the old worker (cache "prl-v23", cache-first app shell)
   kept serving an old index.html long after a fix was uploaded,
   and cached live ESPN responses so old totals stayed on screen.
   v10 rules kept: index.html NETWORK-FIRST (cache only offline),
   cross-origin (ESPN, Open-Meteo) never cached, manifest/icon
   cache-first.

   v12 change — feed JSON stale-while-revalidate, done honestly:
   - scan/tail/totals/proof.json: serve the last loaded copy
     instantly, marked with header "x-prl-cached: 1" so the page
     shows its real generated-at timestamp plus a "showing the
     last loaded copy while a fresh one loads" note. Cached
     prices are never presented as current.
   - The fresh copy is always fetched in the background; if it
     differs from the cached copy, the worker posts
     {type:"prl-feed-updated", file} and the page refetches that
     feed with ?prl_fresh=… (network-first here) and re-renders.
   - First visit (no cache) is a plain network fetch, then cached.
   - Offline: last copy serves with its honest timestamp. */
const CACHE = "prl-v38";
const SHELL = ["./", "index.html", "manifest.json", "icon.svg", "icon-192.png", "icon-512.png"]; // offline shell
const FEEDS = ["scan.json", "tail.json", "totals.json", "proof.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))));
  self.skipWaiting();
});

/* v30: page update toast asks a waiting worker to take over. */
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "prl-skip-waiting") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function feedName(url) {
  for (const f of FEEDS) if (url.pathname.endsWith("/" + f) || url.pathname.endsWith(f)) return f;
  return null;
}

async function notifyFeedUpdated(file) {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const c of clients) c.postMessage({ type: "prl-feed-updated", file });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET") return;
  // Never cache other sites' data (ESPN scoreboards, Open-Meteo).
  if (url.origin !== self.location.origin) return;

  const feed = feedName(url);
  if (feed) {
    const cacheKey = new URL(url.origin + url.pathname); // strip ?prl_fresh
    const wantsFresh = url.searchParams.has("prl_fresh");
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = wantsFresh ? null : await cache.match(cacheKey);
      const network = fetch(event.request).then(async (resp) => {
        if (resp.ok) {
          const freshText = await resp.clone().text();
          let changed = true;
          if (cached) {
            try { changed = (await cached.clone().text()) !== freshText; } catch (e) {}
          }
          await cache.put(cacheKey, new Response(freshText, {
            status: resp.status,
            headers: { "Content-Type": resp.headers.get("Content-Type") || "application/json" }
          }));
          if (cached && changed) notifyFeedUpdated(feed);
        }
        return resp;
      });
      if (cached) {
        // Serve last copy now (honestly marked), refresh behind it.
        event.waitUntil(network.catch(() => {}));
        const body = await cached.clone().text();
        return new Response(body, {
          status: cached.status,
          headers: {
            "Content-Type": cached.headers.get("Content-Type") || "application/json",
            "x-prl-cached": "1"
          }
        });
      }
      // Network-first (first visit or ?prl_fresh): if the network
      // fails but a copy exists, serve it marked cached rather
      // than erroring the section out.
      return network.catch(async (e) => {
        const fallback = await cache.match(cacheKey);
        if (!fallback) throw e;
        return new Response(await fallback.clone().text(), {
          status: fallback.status,
          headers: {
            "Content-Type": fallback.headers.get("Content-Type") || "application/json",
            "x-prl-cached": "1"
          }
        });
      });
    })());
    return;
  }
  if (url.pathname.endsWith(".json")) return; // other JSON: plain network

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

/* v18 Phase 2 Web Push: inert until a server sends pushes with the
   VAPID private key (never in this repo). Payload JSON
   {title, body, url}; anything unparsable shows a plain fallback,
   never invented pick content. */
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  const title = data.title || "Parlay Research Lab";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "Open the lab for the latest research.",
    icon: "icon-192.png",
    badge: "icon-192.png",
    data: { url: data.url || "./" }
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "./";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return clients.openWindow(url);
  }));
});
