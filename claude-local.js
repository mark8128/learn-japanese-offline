/* Offline stand-in for the claude.ai runtime. The app's `db` capability is served from this device's
   localStorage; content comes from items.json and first-run progress from seed.json. `sample` is absent,
   so typed answers outside the accepted list are graded without a model. See offline/README.md. */
(function () {
  "use strict";
  const P = "ljo:", META = "ljo-meta", ls = window.localStorage;
  const json = u => fetch(u, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
  const once = f => { let p = null; return () => p || (p = f().catch(e => { p = null; throw e; })); };
  const items = once(() => json("items.json"));
  const clone = d => JSON.parse(JSON.stringify(d));
  const read = path => { const v = ls.getItem(P + path); return v == null ? undefined : JSON.parse(v); };
  const paths = () => { const out = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k.startsWith(P)) out.push(k.slice(P.length)); } return out; };
  const write = (path, d) => {
    try { ls.setItem(P + path, JSON.stringify(d)); }
    catch (e) { throw { code: e && e.name === "QuotaExceededError" ? "quota_exceeded" : "write_failed", message: String(e && e.message || e) }; }
  };
  const ready = once(async () => {
    if (ls.getItem(META)) return;
    const seed = await json("seed.json");
    for (const [p, d] of Object.entries(seed.docs)) write(p, d);
    ls.setItem(META, JSON.stringify({ seeded: seed.at, created: new Date().toISOString() }));
  });
  const snap = (id, d) => ({ id, exists: d !== undefined, data: () => clone(d) });
  function query(coll, filters, max) {
    return {
      where(f, op, v) { if (op !== "==") throw new Error("Only == is supported offline"); return query(coll, [...filters, [f, v]], max); },
      limit(n) { return query(coll, filters, n); },
      async get() {
        await ready();
        let docs = coll === "items" ? (await items()).map(d => [d.id, d])
          : paths().filter(p => p.startsWith(coll + "/") && p.indexOf("/", coll.length + 1) < 0).map(p => [p.slice(coll.length + 1), read(p)]);
        docs = docs.filter(([, d]) => filters.every(([f, v]) => d[f] === v)).slice(0, max || 1000).map(([id, d]) => snap(id, d));
        return { docs, size: docs.length, empty: !docs.length };
      }
    };
  }
  const db = {
    doc: path => ({
      async get() { await ready(); const [c, id] = path.split("/"); return snap(id, c === "items" ? (await items()).find(i => i.id === id) : read(path)); },
      async set(d) { await ready(); write(path, clone(d)); },
      async delete() { await ready(); ls.removeItem(P + path); }
    }),
    collection: name => query(name, [], 0)
  };

  /* backups: every document but the content, as one JSON file */
  const local = {
    async exportAll() {
      await ready(); const docs = {};
      for (const p of paths()) docs[p] = read(p);
      return { app: "learn-japanese", type: "progress", exported: new Date().toISOString(), meta: JSON.parse(ls.getItem(META) || "{}"), docs };
    },
    summary(b) {
      if (!b || b.app !== "learn-japanese" || b.type !== "progress" || !b.docs || typeof b.docs !== "object") return null;
      const ps = Object.keys(b.docs);
      return { exported: b.exported, cards: ps.filter(p => p.startsWith("cards/")).length, sessions: ps.filter(p => p.startsWith("sessions/")).length };
    },
    async importAll(b) {
      if (!local.summary(b)) throw new Error("This file isn't a Learn Japanese backup.");
      await ready(); for (const p of paths()) ls.removeItem(P + p);
      for (const [p, d] of Object.entries(b.docs)) if (/^[a-z]+\/[^/]+$/.test(p) && !p.startsWith("items/")) write(p, d);
    },
    /* "ready" once the service worker holds every file; "wait" while it fetches; "none" where unsupported */
    offline(onChange) {
      if (!("serviceWorker" in navigator)) return "none";
      navigator.serviceWorker.ready.then(() => onChange && onChange("ready"));
      return navigator.serviceWorker.controller ? "ready" : "wait";
    }
  };
  window.claude = { use: async name => name === "db" ? db : null, local };

  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => { }));
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { }
})();
