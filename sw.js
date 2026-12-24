/* Keeps every file of the app on the device so it runs offline. The build fills in VERSION and FILES. */
const VERSION = "2ee72fea6f4f", FILES = ["./","core.js","fonts/f1.woff2","fonts/f10.woff2","fonts/f2.woff2","fonts/f3.woff2","fonts/f4.woff2","fonts/f5.woff2","fonts/f6.woff2","fonts/f7.woff2","fonts/f8.woff2","fonts/f9.woff2","fonts/fonts.css","icon-180.png","icon-192.png","icon-512.png","manifest.webmanifest","run.js","sched.js","store.js","ui.js","fsrs.js","items.json"], CACHE = "lj-" + VERSION;
/* Install only a whole version: each file is fetched with ?v=VERSION, so a CDN can't answer from a stale copy, and every
   script must carry this version's stamp. Otherwise the install fails, the old version stays, and the next visit retries. */
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(async c => {
  for (const f of FILES) {
    const res = await fetch(new Request(f + "?v=" + VERSION, { cache: "reload" }));
    if (!res.ok) throw new Error(f + " " + res.status);
    if (f.endsWith(".js") && !(await res.clone().text()).includes('"' + VERSION + '"')) throw new Error(f + " is from another version");
    await c.put(f, res);
  }
}).catch(async err => { await caches.delete(CACHE); throw err; }).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("lj-") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const r = e.request; if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(r, { ignoreSearch: true }) || (r.mode === "navigate" ? await c.match("./") : null);
    return hit || fetch(r);
  }));
});
