/* Offline support: app shell + Quran text cached; audio streams online.
   Strictly scoped to `hifz-*` caches so Tilawa's Cache API model storage
   (https://tilawa.dev/) is never intercepted or deleted on service worker updates. */
const CACHE = "hifz-v5";
const SHELL = [
  "./",
  "index.html",
  "data/quran.json",
  "manifest.webmanifest",
  "icon.svg",
];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(
        ks
          .filter(k => k.startsWith("hifz-") && k !== CACHE)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);

  // Never intercept Tilawa model/reference/WASM downloads or EveryAyah audio.
  if (u.hostname === "tilawa.dev" || u.hostname.endsWith(".tilawa.dev")) return;
  if (u.hostname === "everyayah.com" || u.hostname.endsWith(".everyayah.com")) return;

  if (u.origin === location.origin) {
    // Network first for same-origin app shell & assets; cache fallback offline.
    e.respondWith(
      fetch(e.request)
        .then(r => {
          if (r && r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then(ca => ca.put(e.request, copy));
          }
          return r;
        })
        .catch(() =>
          caches.match(e.request, { ignoreSearch: true }).then(m => {
            if (m) return m;
            if (e.request.mode === "navigate") {
              return caches.match("index.html").then(idx => idx || caches.match("./"));
            }
            return new Response("Offline", { status: 503, statusText: "Offline" });
          })
        )
    );
  } else if (u.host.includes("fonts.g")) {
    e.respondWith(
      caches.match(e.request).then(m => m || fetch(e.request).then(r => {
        if (r && r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then(ca => ca.put(e.request, copy));
        }
        return r;
      }).catch(() => new Response("", { status: 504, statusText: "Font unavailable offline" })))
    );
  }
});
