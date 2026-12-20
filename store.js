(self.LJ_V = self.LJ_V || {})["store.js"] = "fbe3d6f7fefa";
/* Progress storage (docs/learning.md §9). Every document lives in this device's localStorage, so the app
   works offline. Once a GitHub token is set, changes upload to the private progress repo by themselves:
   a while after the last answer, when the app is hidden, and when the connection returns.
   Content is the bundled items.json. */
(function (G) {
  "use strict";
  const P = "ljo:", ls = G.localStorage;
  const K = { token: "lj.sync.token", repo: "lj.sync.repo", dirty: "lj.sync.dirty", last: "lj.sync.last", err: "lj.sync.err", api: "lj.sync.api" };
  const REPO = "mark8128/learn-japanese-progress", DELAY = 20000, RETRY = 60000;
  const get = k => { try { return ls.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { v == null ? ls.removeItem(k) : ls.setItem(k, v); } catch { } };
  // a mock API for tests, only on this machine
  const API = () => (/^(localhost|127\.0\.0\.1)$/.test(G.location.hostname) && get(K.api)) || "https://api.github.com";
  const once = f => { let p = null; return () => p || (p = f().catch(e => { p = null; throw e; })); };
  const items = once(() => fetch("items.json" + (G.LJ_V && G.LJ_V["store.js"] ? "?v=" + G.LJ_V["store.js"] : "")).then(r => { if (!r.ok) throw new Error("items.json " + r.status); return r.json(); }));
  const clone = d => JSON.parse(JSON.stringify(d));
  const read = path => { const v = get(P + path); return v == null ? undefined : JSON.parse(v); };
  const paths = () => { const out = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k.startsWith(P)) out.push(k.slice(P.length)); } return out; };
  const write = (path, d) => {
    try { ls.setItem(P + path, JSON.stringify(d)); }
    catch (e) { throw { code: e && e.name === "QuotaExceededError" ? "quota_exceeded" : "write_failed", message: String(e && e.message || e) }; }
    touch(path);
  };

  /* ---------- the db calls the app makes ---------- */
  const snap = (id, d) => ({ id, exists: d !== undefined, data: () => clone(d) });
  function query(coll, filters, max) {
    return {
      where(f, op, v) { if (op !== "==") throw new Error("Only == is supported"); return query(coll, [...filters, [f, v]], max); },
      limit(n) { return query(coll, filters, n); },
      async get() {
        let docs = coll === "items" ? (await items()).map(d => [d.id, d])
          : paths().filter(p => p.startsWith(coll + "/") && p.indexOf("/", coll.length + 1) < 0).map(p => [p.slice(coll.length + 1), read(p)]);
        docs = docs.filter(([, d]) => filters.every(([f, v]) => d[f] === v)).slice(0, max || 1000).map(([id, d]) => snap(id, d));
        return { docs, size: docs.length, empty: !docs.length };
      }
    };
  }
  const db = {
    doc: path => ({
      async get() { const [c, id] = path.split("/"); return snap(id, c === "items" ? (await items()).find(i => i.id === id) : read(path)); },
      async set(d) { write(path, clone(d)); },
      async delete() { ls.removeItem(P + path); touch(path); }
    }),
    collection: name => query(name, [], 0)
  };

  /* ---------- the progress repo: cards.json, placements.json, sessions/<id>.json ---------- */
  const fileOf = path => { const [c, id] = path.split("/"); return c === "cards" || c === "placements" ? c + ".json" : c === "sessions" ? "sessions/" + id + ".json" : null; };
  const table = coll => { const ps = paths().filter(p => p.startsWith(coll + "/")).sort();
    return "{\n" + ps.map(p => JSON.stringify(p.slice(coll.length + 1)) + ": " + JSON.stringify(read(p))).join(",\n") + "\n}\n"; };
  const content = f => f.startsWith("sessions/") ? (d => d === undefined ? null : JSON.stringify(d, null, 1) + "\n")(read(f.slice(0, -5))) : table(f.slice(0, -5));
  let gen = 0, dirty = (() => { try { return JSON.parse(get(K.dirty)) || {}; } catch { return {}; } })();
  const saveDirty = () => set(K.dirty, JSON.stringify(dirty));
  function touch(path) { const f = fileOf(path); if (!f) return; dirty[f] = ++gen + Date.now(); saveDirty(); later(DELAY); emit(); }
  const markAll = () => { for (const p of paths()) { const f = fileOf(p); if (f) dirty[f] = ++gen + Date.now(); } dirty["cards.json"] = dirty["placements.json"] = ++gen + Date.now(); saveDirty(); };

  class SyncError extends Error { constructor(m, status) { super(m); this.status = status; } }
  async function gh(method, url, body, raw) {
    let r;
    try {
      r = await fetch(API() + url, { method, cache: "no-store", body: body && JSON.stringify(body),
        headers: { Authorization: "Bearer " + get(K.token), Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", ...(body ? { "Content-Type": "application/json" } : {}) } });
    } catch { throw new SyncError("offline", 0); }
    if (!r.ok) throw new SyncError((await r.text().catch(() => "")).slice(0, 200), r.status);
    return raw ? r.text() : r.status === 204 ? null : r.json();
  }
  const repo = () => get(K.repo) || REPO;
  const why = e => !e.status ? "offline" : e.status === 401 ? "GitHub refused the token. Check it was copied whole, or create a new one." : e.status === 403 || e.status === 404 ? "The token can't write to " + repo() + "." : "GitHub said " + e.status + ".";

  let busy = null, timer = null, listeners = [];
  const emit = () => { const s = status(); for (const f of listeners) try { f(s); } catch { } };
  function later(ms) { if (!get(K.token) || timer) return; timer = setTimeout(() => { timer = null; push(); }, ms); }
  /* one commit holding every changed file; retried from the top if the branch moved meanwhile */
  async function pushOnce() {
    const files = Object.keys(dirty); if (!files.length) return;
    const stamp = { ...dirty }, r = repo();
    const ref = await gh("GET", `/repos/${r}/git/ref/heads/main`);
    const base = await gh("GET", `/repos/${r}/git/commits/${ref.object.sha}`);
    const tree = files.map(f => [f, content(f)]).filter(([, c]) => c != null).map(([path, c]) => ({ path, mode: "100644", type: "blob", content: c }));
    if (tree.length) {
      const t = await gh("POST", `/repos/${r}/git/trees`, { base_tree: base.tree.sha, tree });
      const n = files.filter(f => f.startsWith("sessions/")).length;
      const c = await gh("POST", `/repos/${r}/git/commits`, { message: "Progress from the phone" + (n ? ", " + n + (n === 1 ? " session" : " sessions") : ""), tree: t.sha, parents: [ref.object.sha] });
      await gh("PATCH", `/repos/${r}/git/refs/heads/main`, { sha: c.sha });
    }
    for (const f of files) if (dirty[f] === stamp[f]) delete dirty[f];
    saveDirty();
  }
  function push() {
    if (!get(K.token)) return Promise.resolve();
    if (busy) return busy;
    busy = (async () => {
      await null;
      try { for (let i = 0; i < 3; i++) { try { await pushOnce(); break; } catch (e) { if (e.status !== 422 && e.status !== 409 || i === 2) throw e; } }
        set(K.last, new Date().toISOString()); set(K.err, null); }
      catch (e) { set(K.err, why(e)); later(RETRY); }
      finally { busy = null; emit(); if (Object.keys(dirty).length) later(DELAY); }
    })();
    emit(); return busy;
  }
  function status() {
    if (!get(K.token)) return { state: "off" };
    const pending = Object.keys(dirty).length, err = get(K.err), last = get(K.last);
    return { state: busy ? "syncing" : err === "offline" ? "waiting" : err ? "error" : pending ? "pending" : "synced", pending, err, last, repo: repo() };
  }
  /* connect: check the token, then either upload this phone's progress or report that the repo already holds some */
  async function connect(token) {
    const was = get(K.token); set(K.token, token.trim());
    try {
      const info = await gh("GET", `/repos/${repo()}`);
      if (info.permissions && !info.permissions.push) throw new SyncError("", 403);
      let remote = null;
      try { remote = JSON.parse(await gh("GET", `/repos/${repo()}/contents/cards.json`, null, true)); } catch (e) { if (e.status !== 404) throw e; }
      const local = paths().filter(p => p.startsWith("cards/")).length;
      if (remote && Object.keys(remote).length && !get(K.last)) return { choose: true, remote: Object.keys(remote).length, local };
      await keepLocal(); return { ok: true };
    } catch (e) { set(K.token, was); throw new Error(e.status === 0 ? "No connection. Connect once you're online." : why(e)); }
  }
  async function keepLocal() { set(K.err, null); markAll(); await push(); if (get(K.err)) throw new Error(get(K.err)); }
  async function useRemote() {
    const r = repo(), pull = async f => { try { return JSON.parse(await gh("GET", `/repos/${r}/contents/${f}`, null, true)); } catch (e) { if (e.status === 404) return {}; throw e; } };
    const [cards, places] = await Promise.all([pull("cards.json"), pull("placements.json")]);
    for (const p of paths()) if (p.startsWith("cards/") || p.startsWith("placements/")) ls.removeItem(P + p);
    for (const [id, d] of Object.entries(cards)) ls.setItem(P + "cards/" + id, JSON.stringify(d));
    for (const [id, d] of Object.entries(places)) ls.setItem(P + "placements/" + id, JSON.stringify(d));
    dirty = {}; saveDirty(); set(K.err, null); set(K.last, new Date().toISOString()); emit();
  }
  function disconnect() { clearTimeout(timer); timer = null; for (const k of [K.token, K.err, K.last]) set(k, null); emit(); }

  /* "ready" once the service worker holds every file; "wait" while it fetches; "none" where unsupported */
  function offline(onChange) {
    if (!("serviceWorker" in navigator)) return "none";
    navigator.serviceWorker.ready.then(() => onChange && onChange("ready"));
    return navigator.serviceWorker.controller ? "ready" : "wait";
  }

  G.Store = { db, offline, sync: { status, push, connect, keepLocal, useRemote, disconnect, on: f => listeners.push(f), repo, tokenUrl:
    "https://github.com/settings/personal-access-tokens/new?name=Learn+Japanese+phone&description=Saves+progress+from+the+Learn+Japanese+app&target_name=mark8128&expires_in=366&contents=write" } };

  G.addEventListener("online", () => { set(K.err, null); push(); });
  G.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") push(); });
  G.addEventListener("pagehide", () => push());
  if (get(K.token)) setTimeout(push, 2000);
  if ("serviceWorker" in navigator) G.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => { }));
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { }
})(window);
