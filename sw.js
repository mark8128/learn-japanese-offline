/* Keeps every file of the app on the device so it runs offline. The build fills in VERSION and FILES. */
const VERSION = "89c076a58312", FILES = ["./","core.js","fonts/f1.woff2","fonts/f10.woff2","fonts/f2.woff2","fonts/f3.woff2","fonts/f4.woff2","fonts/f5.woff2","fonts/f6.woff2","fonts/f7.woff2","fonts/f8.woff2","fonts/f9.woff2","fonts/fonts.css","icon-180.png","icon-192.png","icon-512.png","manifest.webmanifest","sched.js","store.js","ui.js","fsrs.js","items.json"], CACHE = "lj-" + VERSION;
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("lj-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(r, { ignoreSearch: true }) || (r.mode === "navigate" ? await c.match("./") : null);
    return hit || fetch(r);
  }));
});
