(self.LJ_V = self.LJ_V || {})["ui.js"] = "fbe3d6f7fefa";
/* Screens, storage and speech. Teaching rules live in core.js; see docs/design.md and docs/learning.md. */
/* A mixed set of files (scripts from two versions) can't run. Online, clear the offline copy once and reload from the
   network; the service worker then installs a whole version. */
(() => {
  const vs = new Set(Object.values(self.LJ_V || {}));
  if (vs.size > 1 && navigator.onLine && !sessionStorage.getItem("lj.heal")) {
    sessionStorage.setItem("lj.heal", "1");
    Promise.all([caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))), navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))) : null])
      .finally(() => location.reload());
    throw new Error("Mixed app versions; reloading.");
  }
})();

{
"use strict";
const APP = "1.0.0", Core = window.Core;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  learn: ic('<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>'), find: ic('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  x: ic('<path d="M6 6l12 12M18 6L6 18"/>'), prev: ic('<path d="M14.5 5.5L8 12l6.5 6.5"/>'), next: ic('<path d="M9.5 5.5L16 12l-6.5 6.5"/>'), ok: ic('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  snd: ic('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'),
  mute: ic('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>'), near: ic('<circle cx="12" cy="12" r="7"/>')
};
const KIND = { hira: ["Hiragana", "あ", "hiragana"], kata: ["Katakana", "ア", "katakana"], kanji: ["Kanji", "字", "kanji"], word: ["Words", "語", "words"], phrase: ["Phrases", "話", "phrases"], grammar: ["Grammar", "文", "grammar"] };
const SINGULAR = { hira: "hiragana", kata: "katakana", kanji: "kanji", word: "word", phrase: "phrase", grammar: "grammar point" };
const TOPIC = { particles: "Particles", basic: "Basic", marks: "With marks", combined: "Combined", numbers: "Numbers and time", station: "Station", food: "Restaurant", basics: "Basics", store: "Convenience store", hotel: "Hotel", help: "Getting help" };
const isKanji = it => it.kind === "kanji";
const RULE = { long: "Long vowel", gemination: "Small っ (doubled sound)", voicing: "Voicing marks (゛ ゜)", small: "Small kana", particle: "Particle spelling (は is said wa, を is said o)",
  script: "Wrong script: hiragana and katakana swapped", n: "The ん sound", other: "One kana off", unlisted: "Not in the accepted answers yet" };

/* ---------- state ---------- */
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { } };
const MODES_OK = m => ["mixed", "review", "new", "recall"].includes(m) ? m : "mixed";
const S = { status: "loading", db: null, items: {}, list: [], cards: {}, cfg: { ...Core.DEFAULTS }, placements: new Set(), sessionsToday: 0,
  voice: null, quiet: lsGet("lj.quiet") === "1", mode: MODES_OK(lsGet("lj.mode")), F: null, quiz: null, tab: "hira", base: "learn", find: "", set: null, full: false,
  saving: { failed: false, fatal: null }, contentHash: "", err: "" };
const today = () => Core.day(new Date());
const nowIso = () => new Date().toISOString();
const audioOk = () => !!S.voice && !S.quiet;
const cardsOf = id => Core.skillsOf(S.items[id]).map(s => S.cards[Core.cardId(id, s)]).filter(Boolean);
const levelOf = id => Core.level(cardsOf(id));
const strengthOf = id => Core.strength(cardsOf(id));
const taught = () => new Set(Object.values(S.cards).map(c => c.item));
const ofKind = k => S.list.filter(i => i.kind === k).sort((a, b) => a.order - b.order);

/* ---------- storage: one write at a time per document, retried ---------- */
const Q = {};
const pending = () => Object.values(Q).some(e => e.running || e.data);
function save(path, data) {
  const e = Q[path] || (Q[path] = {}); e.data = JSON.parse(JSON.stringify(data));
  if (!e.running) flush(path); paintSave();
}
async function flush(path) {
  const e = Q[path]; e.running = true; let wait = 2000;
  while (e.data) {
    const d = e.data; e.data = null;
    try { await S.db.doc(path).set(d); S.saving.failed = false; }
    catch (err) {
      const code = err && err.code;
      if (code === "quota_exceeded" || code === "invalid_argument" || code === "revoked") { S.saving.fatal = code; break; }
      if (!e.data) e.data = d; S.saving.failed = true; paintSave();
      await new Promise(r => setTimeout(r, wait)); wait = Math.min(30000, wait * 2);
    }
  }
  e.running = false; paintSave();
}
function paintSave() {
  const el = $(".saveln"); if (!el) return;
  const t = S.saving.fatal ? "Progress can't be saved (" + S.saving.fatal + ")." : S.saving.failed ? "Not saved. Retrying…" : pending() ? "Saving…" : "";
  el.textContent = t; el.classList.toggle("bad", !!(S.saving.fatal || S.saving.failed));
}
addEventListener("beforeunload", e => { if (pending()) { e.preventDefault(); e.returnValue = ""; } });

/* ---------- loading ---------- */
async function boot() {
  S.status = "loading"; S.err = ""; paint();
  const slow = setTimeout(() => { if (S.status === "loading") { S.status = "slow"; paint(); } }, 10000);
  try {
    if (!window.FSRS) throw { code: "scheduler", message: "The scheduler library did not load." };
    S.db = window.Store.db;
    const kinds = Object.keys(KIND), t = today();
    const [itemSnaps, cardSnaps, places, sess] = await Promise.all([
      Promise.all(kinds.map(k => S.db.collection("items").where("kind", "==", k).limit(1000).get())),
      Promise.all(kinds.map(k => S.db.collection("cards").where("kind", "==", k).limit(1000).get())),
      S.db.collection("placements").limit(1000).get(),
      S.db.collection("sessions").where("day", "==", t).limit(1000).get()]);
    S.items = {}; S.list = [];
    for (const snap of itemSnaps) for (const d of snap.docs) { const it = { ...d.data(), id: d.id }; S.items[it.id] = it; S.list.push(it); }
    S.list.sort((a, b) => a.id < b.id ? -1 : 1);
    S.kanjiReadings = null; S.cards = {}; for (const snap of cardSnaps) for (const d of snap.docs) S.cards[d.id] = JSON.parse(JSON.stringify(d.data()));
    S.placements = new Set(places.docs.map(d => d.id));
    // items marked known in the content (Mark said he knows them): enter them into Review once, rated Easy, as a right placement is
    for (const it of S.list) if (it.known && !cardsOf(it.id).length) for (const sk of Core.skillsOf(it)) {
      const c = Core.place(it, sk, true, today(), nowIso(), window.makeScheduler(window.FSRS, Core, S.cfg), "Easy"); S.cards[c.id] = c; save("cards/" + c.id, c); }
    for (const it of S.list) { const c = it.gen && S.cards[it.id + ".s"]; if (c && !c.cases) c.cases = seedCases(it.id); }
    // cards from before strength counted recent attempts: rebuild them once from this phone's session logs
    const old = Object.values(S.cards).filter(c => !c.recent);
    if (old.length) {
      const all = await S.db.collection("sessions").limit(5000).get(), rec = Core.recentFrom(all.docs.map(d => d.data()));
      for (const c of old) { c.recent = rec[c.id] || []; save("cards/" + c.id, c); }
    }
    S.sessionsToday = sess.size;
    S.F = window.makeScheduler(window.FSRS, Core, S.cfg);
    S.contentHash = Core.hash(JSON.stringify(S.list.map(i => [i.id, i.order, i.forms, i.readings, i.en]))).toString(16);
    clearTimeout(slow);
    S.status = S.list.length ? "ready" : "empty";
  } catch (e) { clearTimeout(slow); S.status = "error"; S.err = (e && (e.message || e.code)) || "Unknown error"; }
  paint(); route();
}

/* ---------- speech ---------- */
const findVoice = () => { try { return speechSynthesis.getVoices().find(v => /^ja/i.test(v.lang)) || null; } catch { return null; } };
S.voice = findVoice();
try { speechSynthesis.addEventListener("voiceschanged", () => { const had = !!S.voice; S.voice = findVoice(); if (had !== !!S.voice) redraw(); }); } catch { }
function speak(text, btn) {
  if (!audioOk()) return;
  try {
    const u = new SpeechSynthesisUtterance(text); u.lang = "ja-JP"; u.voice = S.voice; u.rate = .85;
    const lab = btn && btn.querySelector("span");
    u.onstart = () => { if (btn) { btn.classList.add("on"); if (lab) lab.textContent = "Playing"; } };
    u.onend = u.onerror = () => { if (btn) { btn.classList.remove("on"); if (lab) lab.textContent = "Hear it"; } };
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { }
}
const sayText = it => it.kind === "grammar" && it.chunkKana ? it.chunkKana.join("") : it.readings ? it.readings[0] : it.jp;
const hearBtn = it => (it.gen || it.frame) && !it.inst ? "" : audioOk() ? `<button class="hear" data-a="hear" data-v="${esc(it.id)}">${I.snd}<span>Hear it</span></button>` : "";
const quietBtn = () => `<button class="quiet" data-a="quiet" aria-pressed="${S.quiet}" aria-label="Quiet mode, ${S.quiet ? "on" : "off"}">${S.quiet ? I.mute : I.snd}<span>${S.quiet ? "Quiet" : "Sound"}</span></button>`;

/* ---------- pieces ---------- */
// numbers are shown as Japan writes them, in digits (learning.md §2 Numbers)
const display = it => it.pos === "number" ? it.en : it.jp;
// under a number's digits, its meaning in words ("three hundred") instead of repeating the digits
const meaning = it => it.pos === "number" ? it.meanings[0].charAt(0).toUpperCase() + it.meanings[0].slice(1) : it.en;
const face = (jp, cls = "") => { const n = [...jp].length; return `<div lang="ja" class="big ${n === 1 ? "l" : n < 5 ? "m" : ""} ${cls}">${esc(jp)}</div>`; };
// the level bar fills with strength (learning.md §2 Item level), so items at the same level still rank by how well they're known
const hasRuby = it => (it.kind === "word" || it.kind === "phrase") && it.pos !== "number" && Core.hasKanji(it.jp);
const faceRuby = it => hasRuby(it) ? face(it.jp).replace(esc(it.jp) + "</div>", ruby(it) + "</div>") : face(display(it));
const bar = f => `<span class="bar" aria-hidden="true"><i style="width:${Math.round(f * 100)}%"></i></span>`;
const nav = cur => `<nav aria-label="Main">${[["learn", "Learn", I.learn], ["lookup", "Look up", I.find]].map(([v, n, i]) => `<button data-a="nav" data-v="${v}" ${cur === v ? 'aria-current="page"' : ""}>${i}${n}</button>`).join("")}</nav>`;
const reading = it => isKanji(it) ? it.readings.join("・") : !Core.isKanaKind(it.kind) && it.readings[0] !== Core.stripEnd(it.forms[0]) ? it.readings[0] : "";
/* An item's Japanese with furigana above its kanji, for looking things up; never in a quiz, where it would give the answer. */
const kanjiReadings = () => { const m = {}; for (const i of S.list) if (isKanji(i)) m[i.jp] = i.readings; return m; };
const ruby = it => {
  if (Core.isKanaKind(it.kind) || isKanji(it) || it.pos === "number" || !Core.hasKanji(it.jp)) return esc(display(it));
  const known = S.kanjiReadings || (S.kanjiReadings = kanjiReadings());
  const parts = it.chunks ? it.chunks.map((c, i) => [c, it.chunkKana[i]]) : [[it.jp, it.readings[0]]];
  return parts.map(([t, k]) => (Core.furigana(t, k, known) || [Core.hasKanji(t) ? { t, r: k } : { t }]).map(g => g.r ? `<ruby>${esc(g.t)}<rt>${esc(g.r)}</rt></ruby>` : esc(g.t)).join("")).join("");
};
const subline = it => Core.isKanaKind(it.kind) ? it.romaji[0] + ", " + KIND[it.kind][0].toLowerCase() : isKanji(it) ? it.readings.join("・") + " · " + it.en : it.pos === "number" ? it.readings[0] : it.en;
const row = it => `<button class="row ${it.kind}" data-a="item" data-v="${esc(it.id)}"><span><b lang="ja">${ruby(it)}</b><span class="mute sm">${esc(subline(it))}</span></span><span role="img" aria-label="${Core.LEVELS[levelOf(it.id)]}">${bar(strengthOf(it.id))}</span></button>`;

/* ---------- Learn ---------- */
const MODES = { mixed: "Mixed", review: "Review", new: "New", recall: "Recall" };
const DRILL_N = 20;
function preview(mode = S.mode, seed = 1) {
  const now = nowIso(), t = today();
  if (mode === "recall") { const steps = Core.drill(S.cards, S.items, seed, DRILL_N, today()); return { steps, fresh: [], place: [], reviews: 0, due: 0, drill: true }; }
  return Core.plan({ list: S.list, items: S.items, cards: S.cards, today: t, now, seed, cfg: S.cfg, audio: audioOk(), placements: [...S.placements], R: c => S.F.R(c, now), mode });
}
function nextDue() {
  const ctx = { list: S.list, taught: taught() };
  const days = Object.values(S.cards).filter(c => c.state !== "suspended" && S.items[c.item] && (c.skill !== "h" || audioOk()) && Core.askable(c, S.items[c.item], ctx)).map(Core.dueDay).sort();
  return days[0];
}
const niceDay = d => { const t = today(); if (d <= Core.addDays(t, 1)) return d <= t ? "today" : "tomorrow"; const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }); };
function learnView() {
  const head = `<div class="ttl"><h1 tabindex="-1">Learn</h1>${S.status === "ready" ? quietBtn() : ""}</div>`;
  if (S.status !== "ready") return `<div class="scroll"><div class="pad">${head}${stateCard()}</div></div>${nav("learn")}`;
  const q = S.quiz && !S.quiz.done ? S.quiz : null;
  let card;
  if (q) card = `<section class="next"><h2>${esc(q.name)}, paused</h2><p class="mute">${q.steps.length - q.n} of ${q.steps.length} steps left</p><button class="btn" data-a="resume">Resume</button><button class="btn alt" style="margin-top:8px" data-a="drop">End it here</button></section>`;
  else {
    const p = preview(), asks = p.steps.filter(s => s.t === "ask").length, mins = Math.max(1, Math.round(p.steps.length * (p.drill ? 20 : 12) / 60));
    const unseen = S.list.filter(i => !cardsOf(i.id).length).length, nd = nextDue(), drillable = Core.drillable(S.cards, S.items).length;
    const what = {
      mixed: "Reviews that are due, then new items.",
      review: "Only reviews that are due: keeps what you know from fading.",
      new: "Only new items: teach, then check each one twice.",
      recall: "Type the Japanese for things you've learned, weakest first. Builds recall from memory."
    }[S.mode];
    const empty = {
      mixed: nd ? `Nothing due and nothing new. Next review ${niceDay(nd)}.` : "Everything is learned.",
      review: nd ? `Nothing due. Next review ${niceDay(nd)}.` : "Nothing learned yet to review.",
      new: "No new items left.",
      recall: "Learn a few words or kana first."
    }[S.mode];
    const counts = p.drill ? `<span><b>${p.steps.length}</b>to recall</span><span><b>${drillable}</b>can be drilled</span>`
      : `${S.mode === "new" ? "" : `<span><b>${p.reviews}</b>to review</span>`}${S.mode === "review" ? "" : `<span><b>${p.fresh.length}</b>new</span>`}${S.mode === "new" ? `<span><b>${unseen}</b>left to learn</span>` : ""}${p.place.length ? `<span><b>${p.place.length}</b>to check</span>` : ""}`;
    const label = { mixed: "Start session", review: "Start review", new: "Learn new items", recall: "Start recall drill" }[S.mode];
    card = `<section class="next"><h2>Next session</h2>
      <div class="len modes" role="group" aria-label="What to practise">${Object.entries(MODES).map(([v, n]) => `<button data-a="mode" data-v="${v}" aria-pressed="${S.mode === v}">${n}</button>`).join("")}</div>
      <p class="mute" style="margin-top:10px">${what}</p>
      ${p.steps.length ? `<p class="sm mute">About ${mins} min, ${asks} questions</p><div class="counts">${counts}</div>
      ${S.mode !== "new" && p.due > p.reviews ? `<p class="sm mute" style="margin-top:10px">${p.due - p.reviews} more due ${p.due - p.reviews === 1 ? "waits" : "wait"} for the next session.${S.mode === "mixed" && !p.fresh.length ? " New items pause until you catch up." : ""}</p>` : ""}
      <button class="btn" data-a="start">${label}</button>` : `<p class="sm" style="margin-top:10px">${esc(empty)}</p>`}</section>`;
  }
  const tiles = Object.entries(KIND).map(([k, [name, g]]) => {
    const n = ofKind(k).filter(i => cardsOf(i.id).length).length;
    return `<button class="tile ${k}" data-a="setup" data-v="${k}" ${n ? "" : "disabled"}><b lang="ja" aria-hidden="true">${g}</b><span><strong>${name}</strong><span class="mute sm">${n ? n + " learned" : "None learned yet"}</span></span></button>`;
  }).join("");
  const checks = q ? "" : ["hira", "kata"].map(k => { const n = Core.check(S.list, S.cards, k).length;
    return n ? `<button class="row ${k}" data-a="check" data-v="${k}"><span><b>Check ${KIND[k][0].toLowerCase()} you know</b><span class="mute sm">${n} not yet in your set. Type each sound; right ones skip teaching.</span></span><span class="hue" aria-hidden="true">${I.next}</span></button>` : ""; }).join("");
  return `<div class="scroll"><div class="pad">${head}${card}${checks ? `<h2>Already know some?</h2><div class="checks">${checks}</div>` : ""}<h2>Quiz yourself</h2><div class="tiles">${tiles}</div>${deviceView()}</div></div>${nav("learn")}`;
}

function stateCard() {
  if (S.status === "loading") return `<div class="ph" role="status" aria-label="Loading"></div>`;
  const msg = {
    slow: ["Still loading", "This is taking longer than usual.", true],
    error: ["Couldn't load", S.err, true],
    empty: ["Content is on its way", "No lessons have been added yet. Content comes from the PC and appears here once it lands.", true]
  }[S.status];
  return `<div class="state" role="status"><h2>${esc(msg[0])}</h2><p class="mute">${esc(msg[1])}</p>${msg[2] ? `<button class="btn alt" data-a="retry">Retry</button>` : ""}</div>`;
}

/* ---------- this phone: offline readiness and syncing progress to GitHub (store.js) ---------- */
const SY = window.Store.sync;
const OFF = { ready: ["ok", "Ready to use offline", "Works without a connection."],
  wait: ["near", "Getting ready for offline…", "Keep this page open while online until this says ready."],
  none: ["bad", "Offline not supported here", "This browser can't keep the app for offline use. Try Chrome or Safari."] };
S.off = window.Store.offline(st => { S.off = st; const e = $("#offst"); if (e) e.outerHTML = offRow(); });
const offRow = () => { const [c, t, d] = OFF[S.off]; return `<div class="row dev" id="offst" role="status"><span><b><i class="dot ${c}"></i>${t}</b><span class="mute sm">${d}</span></span></div>`; };
const ago = iso => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }); };
function syncRow() {
  const st = SY.status(), f = S.syncForm;
  if (f && f.choose) return `<div class="row dev ask" id="syncst" role="alert"><span><b>GitHub already has progress</b><span class="mute sm">It holds ${f.choose.remote} cards; this phone has ${f.choose.local}. Which should continue?</span>
    <div class="pair" style="margin-top:12px"><button class="btn" data-a="useRemote">Use GitHub's</button><button class="btn alt" data-a="keepLocal">Keep this phone's</button></div>${f.err ? `<p class="sm bad" role="alert">${esc(f.err)}</p>` : ""}</span></div>`;
  if (f) return `<form class="row dev ask" id="syncst" data-f="token"><div class="stack"><b>Save progress to GitHub</b>
    <p class="mute sm">1. <a class="lnk" href="${SY.tokenUrl}" target="_blank" rel="noopener">Create a token on GitHub</a>. Under Repository access, choose Only select repositories, then <strong>learn-japanese-progress</strong>. Generate it and copy it.</p>
    <p class="mute sm">2. Paste it here. It stays on this phone.</p>
    <div class="field"><input id="tok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="GitHub token" placeholder="Paste the token" value="${esc(f.tok || "")}"><button class="btn" ${f.tok && !f.busy ? "" : "disabled"}>${f.busy ? "Checking…" : "Connect"}</button></div>
    ${f.err ? `<p class="sm bad" role="alert">${esc(f.err)}</p>` : ""}<button type="button" class="linkish" data-a="syncCancel">Cancel</button></div></form>`;
  if (st.state === "off") return `<button class="row" id="syncst" data-a="syncSetup"><span><b><i class="dot near"></i>Progress is only on this phone</b><span class="mute sm">Connect GitHub once and every answer saves to your private progress repo by itself, where the lesson planner reads it.</span></span><span class="hue" aria-hidden="true">${I.next}</span></button>`;
  const [c, t, d] = {
    synced: ["ok", "Progress saves to GitHub", "Last saved " + (st.last ? ago(st.last) : "just now") + "."],
    pending: ["ok", "Progress saves to GitHub", "New answers upload in a moment."],
    syncing: ["ok", "Saving to GitHub…", "Uploading new answers."],
    waiting: ["near", "Waiting for a connection", "New answers are safe on this phone and upload once you're online."],
    error: ["bad", "Can't save to GitHub", (st.err || "") + " Your progress is safe on this phone."]
  }[st.state];
  return `<div class="row dev" id="syncst" role="status"><span><b><i class="dot ${c}"></i>${t}</b><span class="mute sm">${esc(d)}</span>
    <div class="acts">${st.state === "error" ? `<button class="linkish" data-a="syncSetup">Reconnect</button>` : st.pending && st.state !== "syncing" ? `<button class="linkish" data-a="syncNow">Upload now</button>` : ""}<button class="linkish" data-a="syncOff">Disconnect</button></div></span></div>`;
}
const paintSync = () => { const e = $("#syncst"); if (!e) return; const had = document.activeElement && e.contains(document.activeElement) && document.activeElement.dataset.a; e.outerHTML = syncRow(); if (had) { const b = $(`#syncst [data-a=${had}]`); if (b) b.focus(); } };
SY.on(() => { if (!S.syncForm) paintSync(); });
setInterval(() => { if (!S.syncForm) paintSync(); }, 30000);
const deviceView = () => `<h2>This phone</h2><div class="checks">${offRow()}${syncRow()}</div>`;
async function connectSync() {
  const f = S.syncForm; if (!f || !f.tok || f.busy) return;
  f.busy = true; f.err = ""; paintSync();
  try { const r = await SY.connect(f.tok); if (r.choose) { S.syncForm = { choose: r }; paintSync(); $("[data-a=useRemote]").focus(); return; } S.syncForm = null; }
  catch (e) { f.err = e.message; f.busy = false; paintSync(); const i = $("#tok"); if (i) i.focus(); return; }
  paintSync(); const r = $("#syncst"); if (r) r.focus();
}
async function chooseSync(remote) {
  const f = S.syncForm; f.err = "";
  try { if (remote) { await SY.useRemote(); S.syncForm = null; await boot(); return; } await SY.keepLocal(); S.syncForm = null; paintSync(); }
  catch (e) { f.err = e.message; paintSync(); }
}

/* ---------- Look up ---------- */
function chart(k) {
  const its = ofKind(k), secs = ["basic", "marks", "combined"];
  return `<div class="${k}"><div class="key" aria-hidden="true">${Core.LEVELS.map((n, s) => `<span>${n}${bar([0, 0.25, 0.65, 1][s])}</span>`).join("")}</div>${secs.map((sec, si) => {
    const part = its.filter(i => i.topic === sec); if (!part.length) return "";
    const cols = sec === "combined" ? ["ya", "yu", "yo"] : ["a", "i", "u", "e", "o"];
    const rows = []; for (const it of part) { let r = rows[rows.length - 1]; if (!r || r.lab !== it.row || r.cells[it.col]) rows.push(r = { lab: it.row, cells: [] }); r.cells[it.col] = it; }
    return `${si ? `<h2 class="part">${TOPIC[sec]}</h2>` : ""}<div class="chart ${cols.length === 3 ? "c3" : ""}"><b></b>${cols.map(c => `<b>${c}</b>`).join("")}${rows.map(r => `<em>${esc(r.lab)}</em>${cols.map((_, c) => { const x = r.cells[c]; const lv = x && levelOf(x.id); return x ? `<button class="cell" data-a="item" data-v="${esc(x.id)}" aria-label="${esc(x.jp)}, ${esc(x.romaji[0])}, ${Core.LEVELS[lv]}"><span lang="ja">${esc(x.jp)}</span><small>${esc(x.romaji[0])}</small>${bar(strengthOf(x.id))}</button>` : "<span></span>"; }).join("")}`).join("")}</div>`;
  }).join("")}</div>`;
}
const plain = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function results() {
  const raw = S.find.trim(), q = plain(raw);
  if (!q) {
    if (Core.isKanaKind(S.tab)) return chart(S.tab);
    const its = ofKind(S.tab).filter(i => !i.retired), rank = t => { const i = Object.keys(TOPIC).indexOf(t); return i < 0 ? 99 : i; }, topics = [...new Set(its.map(i => i.topic))].sort((a, b) => rank(a) - rank(b));
    return its.length ? topics.map(tp => `<h2 class="grp ${S.tab}">${esc(TOPIC[tp] || tp)}</h2>${its.filter(i => i.topic === tp).map(row).join("")}`).join("") : `<div class="none mute">No ${KIND[S.tab][0].toLowerCase()} yet.</div>`;
  }
  const hit = S.list.map(i => {
    const f = Core.isKanaKind(i.kind) ? [i.jp, ...i.romaji] : [i.jp, ...i.readings, ...i.romaji, i.en];
    const e = f.some(x => x === raw || plain(x) === q), st = f.some(x => x.startsWith(raw) || plain(x).startsWith(q)), m = !Core.isKanaKind(i.kind) && f.some(x => x.includes(raw) || plain(x).includes(q));
    return [i, e ? 0 : st ? 1 : m ? 2 : 9];
  }).filter(x => x[1] < 9).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  return hit.length ? `<h2 class="grp" style="color:var(--mute)" role="status">${hit.length} ${hit.length === 1 ? "match" : "matches"}</h2>` + hit.map(row).join("")
    : `<div class="none" role="status"><p>Nothing found for “${esc(raw)}”.</p><p class="mute">Try a sound like “nu” or an English word like “ticket”.</p></div>`;
}
function lookView() {
  if (S.status !== "ready") return `<div class="scroll"><div class="pad"><div class="ttl"><h1>Look up</h1></div>${stateCard()}</div></div>${nav("lookup")}`;
  return `<header class="head"><div class="find">${I.find}<input id="find" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search everything" placeholder="Sound, English or Japanese" value="${esc(S.find)}"><button class="ib" data-a="clear" aria-label="Clear search" ${S.find ? "" : "hidden"}>${I.x}</button></div><div class="tabs" role="group" aria-label="Browse">${Object.entries(KIND).map(([k, [n]]) => `<button class="${k}" data-a="tab" data-v="${k}" ${S.tab === k && !S.find ? 'aria-current="true"' : ""}>${n}</button>`).join("")}</div></header><div class="scroll" id="res">${results()}</div>${nav("lookup")}`;
}

/* ---------- details sheet ---------- */
function describeCard(c) {
  if (!c) return "not started";
  if (c.state === "suspended") return "paused";
  const lad = Core.ladder(S.items[c.item], c.skill), fmt = { choose: "choosing", cued: "typing with a cue", free: "typing" };
  if (c.state === "learning") return "learning, " + fmt[lad[c.rung]];
  const d = Math.round(c.fsrs.stability);
  return (c.state === "relearning" ? "relearning" : "remembered") + " about " + d + (d === 1 ? " day" : " days") + ", next " + niceDay(Core.dueDay(c));
}
/* A phrase part by part: each chunk, its kana where written in kanji, and what it means (learning.md §7 Teaching). */
const parts = it => it.kind === "phrase" && it.chunks && it.chunkEn ? `<dl class="parts" aria-label="Word by word">${it.chunks.map((c, i) => `<div><dt lang="ja">${esc(c)}${it.chunkKana[i] !== c ? `<small>${esc(it.chunkKana[i])}</small>` : ""}</dt><dd>${esc(it.chunkEn[i])}</dd></div>`).join("")}</dl>` : "";
function itemSheet(it) {
  const k = Core.isKanaKind(it.kind), lv = levelOf(it.id), cs = cardsOf(it.id);
  const l = S.base === "look" && !S.find ? ofKind(it.kind) : null, n = l ? l.indexOf(it) : 0;
  const mates = it.alike ? S.list.filter(o => o.alike === it.alike && o.id !== it.id) : [];
  const other = k ? S.list.find(o => o.kind !== it.kind && Core.isKanaKind(o.kind) && o.id.slice(1) === it.id.slice(1)) : null;
  const chip = (o, t) => `<button class="chip" data-a="swap" data-v="${esc(o.id)}"><span lang="ja">${esc(o.jp)}</span><small>${esc(t)}</small></button>`;
  const placed = S.placements.has(it.id), allReview = cs.length && cs.every(c => c.state === "review");
  const skills = Core.skillsOf(it).filter(s => s !== "h" || S.voice).map(s => `<span>${it.kind === "grammar" ? { s: "Use", r: "Meaning" }[s] : Core.SKILL_NAME[s]}: <b>${esc(describeCard(S.cards[Core.cardId(it.id, s)]))}</b></span>`).join("");
  return `<div class="shead">${l ? `<button class="ib" data-a="step" data-v="-1" aria-label="Previous" ${n ? "" : "disabled"}>${I.prev}</button><button class="ib" data-a="step" data-v="1" aria-label="Next" ${n < l.length - 1 ? "" : "disabled"}>${I.next}</button>` : '<span class="ib"></span>'}<h2 class="hue" style="flex:1;text-align:center;${l ? "padding-right:44px" : ""}">${esc(KIND[it.kind][0].replace(/s$/, ""))}</h2><button class="ib" data-a="close" aria-label="Close">${I.x}</button></div>
  ${it.kind === "grammar" ? `<div class="face grammar">${grammarCard(it)}</div>` : `<div class="face">${faceRuby(it)}${k ? `<strong>${esc(it.romaji[0])}</strong>` : `${reading(it) && !hasRuby(it) ? `<p class="mute" lang="ja">${esc(reading(it))}</p>` : ""}<strong>${esc(meaning(it))}</strong>${isKanji(it) ? "" : `<p class="mute">${esc(it.romaji[0])}</p>`}`}${hearBtn(it)}</div>`}
  ${isKanji(it) ? examples(it) : ""}
  ${isRule(it) ? `<div class="sect"><h3>How it works</h3><p class="sm rule" lang="ja">${esc(it.hint)}</p>${soundTable(it)}<p class="sm mute" style="margin-top:8px">Coloured sounds change. Underlined: you had it right last time.</p></div>` : it.gen && !it.retired ? (() => { const ex = [1, 2, 3].map(k => Core.instance(it, Core.hash(it.id + k))); return `<div class="sect"><h3>How it works</h3><p class="sm" lang="ja">${esc(it.hint)}</p><dl class="parts" style="margin-top:8px">${ex.map(e => `<div><dt lang="ja">${esc(e.jp)}<small>${esc(e.readings[0])}</small></dt><dd>${esc(e.en)}</dd></div>`).join("")}</dl><p class="sm mute" style="margin-top:8px">Each question uses a new number.</p></div>`; })() : ""}
  ${it.frame ? (() => { const wf = jp => S.list.find(o => o.kind === "word" && o.jp === jp), ex = [1, 2, 3].map(k => Core.frameInstance(it, Core.hash(it.id + k), frameNouns(it), wf));
    return `<div class="sect"><h3>How it works</h3><p class="sm" lang="ja">${esc(it.hint)}</p><dl class="parts" style="margin-top:8px">${ex.map(e => `<div><dt lang="ja">${esc(e.jp)}<small>${esc(e.readings[0])}</small></dt><dd>${esc(e.en)}</dd></div>`).join("")}</dl><p class="sm mute" style="margin-top:8px">Each question picks a thing you've learned and a new count; the thing and the count are tracked as their own words.</p></div>`; })() : ""}
  ${it.kind === "phrase" && it.chunkEn && !it.frame ? `<div class="sect"><h3>Word by word</h3>${parts(it)}${it.hint ? `<p class="sm mute" style="margin-top:8px" lang="ja">${esc(it.hint)}</p>` : ""}</div>` : ""}
  ${mates.length ? `<div class="sect"><h3>Easily confused with</h3><div class="chips">${mates.map(o => chip(o, o.romaji[0])).join("")}</div>${it.alikeNote ? `<p class="sm" style="margin-top:8px" lang="ja">${esc(it.alikeNote)}</p>` : ""}</div>` : ""}
  ${other ? `<div class="sect"><h3>Same sound in ${KIND[other.kind][0].toLowerCase()}</h3><div class="chips">${chip(other, other.romaji[0])}</div></div>` : ""}
  ${it.retired ? `<div class="sect"><h3>Practised as part of</h3><div class="chips">${it.partOf && S.items[it.partOf] ? `<button class="chip" data-a="swap" data-v="${esc(it.partOf)}"><span>${esc(S.items[it.partOf].en)}</span></button>` : `<p class="sm">ひとつ to ここのつ, each as its own word.</p>`}</div></div>` : `<div class="sect"><h3>How well you know it</h3><div class="lvl"><b>${Core.LEVELS[lv]}</b>${bar(strengthOf(it.id))}</div><div class="skills">${skills}</div>
  ${allReview ? "" : placed ? `<p class="sm mute" style="margin-top:12px">A quick check is queued for your next session.</p><button class="linkish" data-a="unplace">Cancel the check</button>`
    : `<button class="btn alt" style="margin-top:12px" data-a="place">I know this</button><p class="sm mute" style="margin-top:6px">Your next session checks it once instead of teaching it.</p>`}</div>`}
  ${it.kind === "phrase" ? `<button class="btn" data-a="full">Show full screen</button>` : ""}`;
}

/* ---------- quiz yourself ---------- */
function covers(k) {
  const its = ofKind(k).filter(i => cardsOf(i.id).length), stab = i => strengthOf(i.id);
  const out = [["Weakest first", [...its].sort((a, b) => stab(a) - stab(b) || a.order - b.order)]];
  for (const tp of [...new Set(ofKind(k).map(i => i.topic))]) out.push([TOPIC[tp] || tp, its.filter(i => i.topic === tp)]);
  return out;
}
function examples(it) {
  const ex = S.list.filter(o => (o.kind === "word" || o.kind === "phrase") && o.forms[0].includes(it.jp)).slice(0, 4);
  return ex.length ? `<div class="sect"><h3>Used in</h3><div class="chips">${ex.map(o => `<button class="chip" data-a="swap" data-v="${esc(o.id)}"><span lang="ja">${ruby(o)}</span><small>${esc(o.en)}</small></button>`).join("")}</div></div>` : "";
}
function setupSheet(k) {
  const s = S.set, c = covers(k), list = c[s.cover][1], kana = Core.isKanaKind(k);
  const dirs = k === "kanji" ? [["r", "Kanji to reading"]] : [["r", kana ? "Kana to sound" : "To English"], ["s", kana ? "Sound to kana" : "To Japanese"], ["b", "Both"]];
  const pool = practiceCards(k), max = pool.length, n = Math.min(s.len, max);
  const seg = (a, v, t, on, dis) => `<button data-a="${a}" data-v="${v}" aria-pressed="${on}" ${dis ? "disabled" : ""}>${t}</button>`;
  return `<div class="shead"><h2 style="font-size:20px;padding-left:10px">${KIND[k][0]} quiz</h2><button class="ib" data-a="close" aria-label="Close">${I.x}</button></div>
  <div class="sect cover" style="border:0"><h3>What to cover</h3>${c.map(([nm, l], i) => `<button data-a="cover" data-v="${i}" aria-pressed="${s.cover === i}" ${l.length ? "" : "disabled"}><i></i><span>${esc(nm)}</span><span class="mute sm" style="flex:none">${l.length}</span></button>`).join("")}</div>
  <div class="sect"><h3>Direction</h3><div class="len">${dirs.map(([v, t]) => seg("dir", v, t, s.dir === v)).join("")}</div></div>
  <div class="sect"><h3>Questions</h3><div class="len">${[...[5, 10, 20].filter(v => v < max), ...(max <= 20 ? [max] : [])].map(v => seg("len", v, v === max ? "All " + v : v, n === v)).join("") || '<p class="mute sm" style="padding:10px">Nothing to ask in this direction yet.</p>'}</div></div>
  <div class="dock">${S.quiz && !S.quiz.done ? `<p class="sm mute" style="padding-bottom:10px">Starting this ends your paused ${esc(S.quiz.name.toLowerCase())}.</p>` : ""}<button class="btn" data-a="begin" ${n ? "" : "disabled"}>Start ${n} questions</button></div>`;
}
function practiceCards(k) {
  const s = S.set, items = covers(k)[s.cover][1], skills = k === "kanji" ? ["r"] : s.dir === "b" ? ["r", "s"].concat(audioOk() && !Core.isKanaKind(k) ? ["h"] : []) : [s.dir];
  const out = []; for (const it of items) for (const sk of skills) { const c = S.cards[Core.cardId(it.id, sk)]; if (c && c.state !== "suspended") out.push(c); }
  return out;
}

/* ---------- sessions ---------- */
function newRun(mode, name, steps, extra = {}) {
  const t = today(), n = ++S.sessionsToday, id = t + "-" + n, seed = Core.hash(t + "#" + n);
  const run = { id, mode, name, seed, r: Core.rng(seed ^ 0x9e3779b9), steps, n: 0, rights: {}, intro: new Set(extra.fresh || []), done: false, day: t,
    doc: { id, day: t, started: nowIso(), ended: null, seed, mode, appVersion: APP, contentHash: S.contentHash, configVersion: S.cfg.version || 0,
      voice: !!S.voice, quiet: S.quiet, plan: steps.map(s => s.t === "ask" ? s.card : s.t + ":" + (s.item || s.items.join("+"))), answers: [] } };
  S.quiz = run; save("sessions/" + id, run.doc);
  return run;
}
function startSession() {
  const t = today(), n = S.sessionsToday + 1, seed = Core.hash(t + "#" + n);
  const p = preview(S.mode, seed);
  if (!p.steps.length) return redraw();
  const name = { mixed: "Session", review: "Review", new: "New items", recall: "Recall drill" }[S.mode];
  const run = newRun(S.mode === "recall" ? "drill" : "session", name, p.steps, { fresh: p.fresh }); run.doc.sessionMode = S.mode;
  openQuiz();
}
function openQuiz() { advanceSkips(); if (location.hash === "#quiz") route(); else go("quiz"); }
/* Recent results for one piece of a number (learning.md §2, Numbers): a fact's word, or a case of a rule's card. */
const caseMem = kc => { if (kc.w) { const w = S.list.find(o => o.kind === "word" && o.jp === kc.w), c = w && S.cards[Core.cardId(w.id, "s")]; return c && (c.recent || []); }
  const c = S.cards[Core.cardId(kc.o, "s")]; return c && ((c.cases || {})[kc.k] || []); };
/* Answers to words a rule has absorbed (三本, 六百) start its cases off, so nothing already shown has to be shown again. */
const seedCases = id => { const m = {}; for (const w of S.list) if (w.partOf === id && w.was) { const c = S.cards[Core.cardId(w.id, "s")]; if (c && c.recent && c.recent.length) m[w.was] = [...(m[w.was] || []), ...c.recent].slice(-5); } return m; };
const frameNouns = f => { const all = (f.nouns || []).map(n => ({ ...S.items[n.id], counters: n.counters })).filter(n => n.id);
  const taught = all.filter(n => cardsOf(n.id).length); return (taught.length ? taught : all).sort((a, b) => strengthOf(a.id) - strengthOf(b.id)); };
const knownPhrases = () => S.list.filter(p => p.kind === "phrase" && cardsOf(p.id).length);
const stepItem = s => {
  if (s.inst) return s.inst;
  const it = S.items[s.item || (S.cards[s.card] && S.cards[s.card].item) || (s.card ? s.card.slice(0, s.card.lastIndexOf(".")) : "")];
  // a generated number item gets this step's own number, fixed by the session seed and the step's place (learning.md §2, Numbers)
  const seed = () => Core.hash((S.quiz ? S.quiz.id : "") + ":" + (S.quiz ? S.quiz.steps.indexOf(s) : 0) + ":" + (s.card || s.item));
  if (it && it.gen && S.quiz) s.inst = Core.instance(it, seed(), caseMem);
  // a pattern fills its slots from taught words, weakest first (learning.md §2, Patterns)
  if (it && it.frame && S.quiz) s.inst = Core.frameInstance(it, seed(), frameNouns(it), jp => S.list.find(o => o.kind === "word" && o.jp === jp));
  // a grammar question uses a sentence Mark has been taught (learning.md §2, Grammar)
  if (it && it.kind === "grammar" && S.quiz) s.inst = Core.grammarInstance(it, seed(), knownPhrases()) || Core.grammarInstance(it, seed(), S.list.filter(p => p.kind === "phrase"));
  return s.inst || it;
};
const stepSkill = s => s.card ? s.card.slice(s.card.lastIndexOf(".") + 1) : null;
/* Build each question once, when first shown; skip what can't be asked now. */
function prepare(step) {
  if (step.t !== "ask" || step.q !== undefined) return;
  const it = stepItem(step), skill = stepSkill(step);
  if (!it || (skill === "h" && !audioOk())) { step.q = null; return; }
  const card = S.cards[step.card] || Core.newCard(it, skill, today());
  step.q = Core.question(card, it, { list: S.list, taught: taught(), cards: S.cards }, S.quiz.r, { top: !!(step.place || step.drill) });
}
function advanceSkips() {
  const q = S.quiz; if (!q) return;
  while (q.n < q.steps.length) {
    const s = q.steps[q.n];
    if (s.t === "ask" && !s.res) { if (stepSkill(s) === "h" && !audioOk()) { s.q = undefined; s.skipped = true; q.n++; continue; } prepare(s); if (!s.q) { s.skipped = true; q.n++; continue; } s.skipped = false; }
    if (s.t === "teach" && !stepItem(s)) { q.n++; continue; }
    break;
  }
  if (q.n >= q.steps.length) finishRun();
}
function finishRun() {
  const q = S.quiz; if (!q || q.done) return;
  q.done = true; q.doc.ended = nowIso(); save("sessions/" + q.id, q.doc);
}
function teachItem(it) {
  const t = today();
  for (const s of Core.skillsOf(it)) { const id = Core.cardId(it.id, s); if (!S.cards[id]) { S.cards[id] = Core.newCard(it, s, t); if (it.gen) S.cards[id].cases = seedCases(it.id); save("cards/" + id, S.cards[id]); } }
}
function snapshot(c) { return c ? { state: c.state, rung: c.rung, S: c.fsrs ? +c.fsrs.stability.toFixed(3) : null, D: c.fsrs ? +c.fsrs.difficulty.toFixed(3) : null } : null; }
/* Record an answer: update the card by the ladder and FSRS, log it, requeue misses. */
/* A pattern's own result (learning.md §2, Patterns) comes from its fixed parts (を, the ending); the noun and the count are
   credited to their own words by creditParts, so a wrong noun doesn't count against the pattern. */
function frameRes(it, parts) {
  const own = parts.filter(p => !(it.slots || []).includes(p.i)), bad = own.filter(p => !p.ok);
  return !bad.length ? "right" : bad.every(p => p.near) ? "near" : "wrong";
}
/* A number pattern's own result: a sound change that belongs to another rule (はっぷん in a clock time) is that rule's miss. */
function ownRes(it, parts, res) {
  if (!parts) return res; if (it.frame) return frameRes(it, parts); if (!it.segs) return res;
  const bad = parts.filter(p => !p.ok && !(p.err[0] === "sound" && it.segs[p.i].kc.o !== it.id));
  return !bad.length ? "right" : bad.every(p => p.near) ? "near" : "wrong";
}
/* Credit each piece of a number to the rule or fact it belongs to, wherever it came up: a number question, an order, a time.
   はちほん for はっぽん is right but shows nothing about the sound change, so it isn't credited. */
function creditCases(it, step, extra, res, t, now, own) {
  const seen = [];
  if (it.segs && extra.parts) for (const p of extra.parts) { if (!(it.segs[p.i].soft || []).includes(p.typed)) seen.push([it.segs[p.i].kc, p]); }
  else if (it.segs && (step.q.format === "choose" || extra.typed === null)) seen.push([it.segs[it.segs.length - 1].kc, { ok: res === "right", err: ["sound"] }]);
  else if (it.segAt) for (const p of extra.parts || (step.q.blank != null ? [{ i: step.q.blank, ok: res === "right", typed: extra.norm, err: [] }] : [])) {
    const g = it.segAt[p.i]; if (g && (p.ok ? [g.kana, ...g.alts].includes(p.typed) : g.slips.includes(p.typed))) seen.push([g.kc, { ...p, err: p.ok ? [] : ["sound"] }]); }
  for (const [kc, p] of seen) {
    if (!p.ok && kc.k !== "plain" && ["counter", "number"].includes((p.err || [])[0])) continue;
    const r = p.ok ? "right" : p.near ? "near" : "wrong", w = kc.w && S.list.find(o => o.kind === "word" && o.jp === kc.w), id = kc.w ? w && w.id : kc.o;
    const mine = own && own.id === id + ".s", c = mine ? own : S.cards[Core.cardId(id, "s")]; if (!c) continue;
    const nc = !mine && kc.k !== "plain" && c.state === "review" && Core.isDue(c, t) ? Core.apply(c, S.items[id], r, t, now, S.F).card : mine ? c : JSON.parse(JSON.stringify(c));
    if (!kc.w) Core.noteCase(nc, kc.k, r);
    if (!mine && (kc.w || kc.k !== "plain")) Core.noteRecent(nc, r);
    S.cards[nc.id] = nc; save("cards/" + nc.id, nc);
  }
}
function creditParts(it, parts, t, now) {
  for (const p of parts) {
    const id = it.chunkItem[p.i], w = id && S.items[id], c = w && S.cards[Core.cardId(id, "s")]; if (!c) continue;
    const r = p.ok ? "right" : p.near ? "near" : "wrong";
    const nc = c.state === "review" && Core.isDue(c, t) ? Core.apply(c, w, r, t, now, S.F).card : JSON.parse(JSON.stringify(c));
    Core.noteRecent(nc, r); S.cards[nc.id] = nc; save("cards/" + nc.id, nc);
  }
}
function record(step, outcome, extra) {
  const q = S.quiz, it = stepItem(step), skill = stepSkill(step), t = today(), now = nowIso();
  const res = outcome === "shown" ? "wrong" : Core.resultOf(outcome);
  const before = S.cards[step.card] ? JSON.parse(JSON.stringify(S.cards[step.card])) : null;
  let out, R = before && before.fsrs ? +S.F.R(before, now).toFixed(4) : null;
  if (step.check) {
    out = res === "right" ? { card: Core.place(it, skill, true, t, now, S.F), rated: true, rating: "Easy", move: "placed" } : { card: null, rated: false, rating: null, move: null };
    if (res === "right") for (const sk of Core.skillsOf(it)) if (sk !== skill) { const c2 = Core.place(it, sk, true, t, now, S.F, "Good"); S.cards[c2.id] = c2; save("cards/" + c2.id, c2); }
  } else if (step.place) {
    if (res === "right") out = { card: Core.place(it, skill, true, t, now, S.F), rated: true, rating: "Easy", move: "placed" };
    else { out = { card: before && before.state !== "review" ? Core.apply(before, it, res, t, now, S.F).card : Core.newCard(it, skill, t), rated: false, rating: null, move: null };
      if (!q.steps.some((s, i) => i > q.n && s.t === "teach" && s.item === it.id) && !before) q.steps.splice(q.n + 1, 0, { t: "teach", item: it.id }); }
    if (S.placements.has(it.id)) { S.placements.delete(it.id); S.db.doc("placements/" + it.id).delete().catch(() => { }); }
  } else if (step.drill && before && step.q.rung > before.rung) out = { card: JSON.parse(JSON.stringify(before)), rated: false, rating: null, move: null };
  else out = Core.apply(before || Core.newCard(it, skill, t), it, ownRes(it, extra.parts, res), t, now, S.F, step.q, extra.norm);
  const card = out.card;
  // every first attempt at a step counts toward strength, rated or not; a retry after a miss doesn't
  if (card && !step.retry) Core.noteRecent(card, ownRes(it, extra.parts, res));
  // each word in a phrase is credited on its own: a due word counts as reviewed, and every word's strength notes the result
  if (!step.retry && it.chunkItem) creditParts(it, extra.parts || (step.q.blank != null ? [{ i: step.q.blank, ok: res === "right", near: res === "near" }] : []), t, now);
  if (!step.retry) creditCases(it, step, extra, res, t, now, card);
  // each particle in a typed phrase also counts toward that grammar point's strength, right or wrong on its own (§4 Parts)
  if (extra.parts && it.chunks && !step.retry) for (const p of extra.parts) {
    const g = Core.isParticle(it.chunks[p.i]) && grammarOf(it.chunks[p.i]), gc = g && S.cards[Core.cardId(g.id, "s")];
    if (gc) { Core.noteRecent(gc, p.ok ? "right" : p.near ? "near" : "wrong"); save("cards/" + gc.id, gc); }
  }
  if (card) {
    if (extra.other && res !== "right") card.conf = { ...(card.conf || {}), [extra.other]: ((card.conf || {})[extra.other] || 0) + 1 };
    S.cards[card.id] = card; save("cards/" + card.id, card);
  }
  const ans = { step: q.n, t: now, card: step.card, skill, rung: step.q.rung, format: step.q.format, options: step.q.options || null, pick: extra.pick, typed: extra.typed,
    norm: extra.norm, outcome, err: extra.err || [], ...(extra.parts ? { wrongParts: extra.parts.filter(p => !p.ok).map(p => ({ i: p.i, typed: p.typed, err: p.err })) } : {}), other: extra.other || null, reason: extra.reason || null, ms: Date.now() - (step.shownAt || Date.now()),
    first: out.rated, rating: out.rating, move: out.move, before: snapshot(before), after: snapshot(card), R, place: !!step.place, quiet: S.quiet, ...(it.inst ? { inst: { jp: it.jp, ans: it.ans } } : {}) };
  q.doc.answers.push(ans); save("sessions/" + q.id, q.doc);
  step.res = { outcome, res, ...extra, before, ansIndex: q.doc.answers.length - 1, inserted: [] };
  // requeue misses and near misses; keep new items until right twice
  const ins = (at, st) => { at = Math.min(q.steps.length, at); q.steps.splice(at, 0, st); step.res.inserted.push(st); };
  if (res !== "right" && !step.check) ins(q.n + Core.int(q.r, 3, 6), { t: "ask", card: step.card, item: it.id, retry: true, ...(step.inst ? { inst: step.inst } : {}) });
  if (q.intro.has(it.id)) {
    if (res === "right") q.rights[it.id] = (q.rights[it.id] || 0) + 1;
    const queued = q.steps.some((s, i) => i > q.n && s.t === "ask" && stepItem(s).id === it.id);
    // ask again with the sibling skill, or the same one when the item has only one (patterns, numbers)
    const sks = Core.skillsOf(S.items[it.id]), other = sks.find(x => x !== skill) || skill;
    if ((q.rights[it.id] || 0) < 2 && !queued) ins(q.n + Core.int(q.r, 4, 7), { t: "ask", card: Core.cardId(it.id, other), item: it.id, intro: true });
  }
}
function undo() {
  const q = S.quiz, s = q.steps[q.n], r = s.res; if (!r) return;
  if (r.before) { S.cards[r.before.id] = r.before; save("cards/" + r.before.id, r.before); }
  else if (s.check || s.place) for (const sk of Core.skillsOf(stepItem(s))) { const id = Core.cardId(stepItem(s).id, sk); if (S.cards[id]) { delete S.cards[id]; S.db.doc("cards/" + id).delete().catch(() => { }); } }
  q.doc.answers.splice(r.ansIndex, 1); save("sessions/" + q.id, q.doc);
  for (const st of r.inserted) { const i = q.steps.indexOf(st); if (i > q.n) q.steps.splice(i, 1); }
  if (r.res === "right" && q.intro.has(stepItem(s).id)) q.rights[stepItem(s).id]--;
  delete s.res; s.shownAt = Date.now();
}

/* ---------- quiz screens ---------- */
const segs = q => q.steps.map((s, i) => `<i class="${s.res ? (s.res.res === "right" ? "good" : s.res.res === "near" ? "near" : "miss") : i < q.n ? "seen" : i === q.n ? "on" : ""}"></i>`).join("");
const label = (it, skill, fmt) => {
  const k = Core.isKanaKind(it.kind), nm = SINGULAR[it.kind];
  if (skill === "h") return "What did you hear?";
  if (it.gen === "sound") return fmt === "choose" ? "How is this said?" : "Type how it's said, in kana";
  if (it.kind === "grammar") return skill === "r" ? `What does ${it.jp} mark here?` : fmt === "choose" ? "Which particle goes in the gap?" : "Type the particle";
  if (isKanji(it)) return fmt === "free" ? "Type the reading" : "How do you read this?";
  if (k) return skill === "r" ? (fmt === "free" ? "Type the sound in letters" : "What sound is this?") : `Which ${nm} is this sound?`;
  if (skill === "r") return "What does this mean?";
  return fmt === "choose" ? "How do you say this?" : fmt === "cued" ? (it.kind === "phrase" ? "Fill the gap" : "Finish the word") : "Say it in Japanese";
};
function promptHtml(it, skill, q, done) {
  const k = Core.isKanaKind(it.kind);
  if (skill === "h") return `<button class="play" data-a="hear" data-v="${esc(it.id)}" aria-label="Play the sound">${I.snd}<span hidden>Hear it</span></button>`;
  if (isKanji(it)) return face(it.jp) + (done ? `<p class="rd" lang="ja">${esc(reading(it))}</p>` : "");
  if (it.kind === "grammar" && it.chunks) return `<div class="big">${esc(it.en)}</div>${sentence(it, skill === "r" || done ? "mark" : "gap")}`;
  if (skill === "r") return face(it.jp) + (reading(it) ? `<p class="rd" lang="ja">${esc(reading(it))}</p>` : "");
  if (k) return `<div class="big m">${esc(it.romaji[0])}</div>`;
  if (it.gen === "sound") return `${face(it.jp)}<p class="mute">${esc(it.en)}</p>`;
  let h = `<div class="big">${esc(it.en)}</div>`;
  if (q.format === "cued") {
    if (q.blank != null) h += `<p class="frame" lang="ja">${it.chunks.map((c, i) => i !== q.blank ? esc(c) : done ? `<b style="color:var(--h)">${esc(c)}</b>` : '<span class="gap" aria-label="blank"></span>').join("")}</p>`;
    else h += `<div class="cue" lang="ja" aria-label="Starts with ${esc(q.cue)}, ${q.boxes + 1} kana"><span class="given">${esc(q.cue)}</span>${"<span></span>".repeat(q.boxes)}</div>`;
  }
  return h;
}
const optLabel = (o, skill) => {
  if (typeof o === "string") return `<span lang="ja">${esc(o)}</span>`;
  const t = Core.optionText(o, skill);
  if (skill === "s" && !Core.isKanaKind(o.kind) && Core.hasKanji(t)) return `<span><span lang="ja">${esc(t)}</span><small lang="ja">${esc(Core.stripEnd(o.readings[0]))}</small></span>`;
  return `<span ${skill === "s" || isKanji(o) ? 'lang="ja"' : ""}>${esc(t)}</span>`;
};
/* A wrong phrase, part by part (learning.md §4 Parts): the sentence with the wrong parts marked, then one line per wrong
   part saying what was typed and why it is wrong. Rules appear only for the part they are about. */
function partsView(it, parts) {
  if (it.segs) return numbersView(it, parts);
  const bad = parts.filter(p => !p.ok), n = it.chunks.length;
  const why = p => {
    const e = p.err[0], ch = it.chunks[p.i], en = it.chunkEn ? it.chunkEn[p.i] : "";
    if (e === "script") return Core.isKana(ch) && /[ァ-ヺ]/.test(ch) ? "Written in katakana." : "Written in hiragana here.";
    if (p.i === n - 1 && it.ask) return it.hint;
    if (e === "grammar") { const g = grammarOf(ch), o = grammarOf(p.other); return g ? `${ch} marks ${g.en}${o ? `; ${o.jp} marks ${o.en}` : ""}.` : `${ch}, not ${p.other}.`; }
    if (e === "missing") return en ? `Missing: ${en}.` : "Missing.";
    if (p.near) return p.err.map(x => RULE[x] || x).join(" · ");
    return en ? `Means ${en}.` : "";
  };
  return `<p class="frame sm" lang="ja">${it.chunks.map((c, i) => { const p = parts[i]; return p.ok ? esc(c) : `<b class="${p.near ? "pnear" : "pbad"}">${esc(c)}</b>`; }).join("")}</p>
    <ul class="pwhy">${bad.map(p => `<li><b lang="ja" class="${p.near ? "pnear" : "pbad"}">${esc(it.chunks[p.i])}</b> ${p.typed ? `<span class="mute">not</span> <span lang="ja">${esc(p.typed)}</span>` : ""} <span class="w mute" lang="ja">${esc(why(p))}</span></li>`).join("")}</ul>`;
}
/* Why a piece of a number changes sound, or that it doesn't (learning.md §2, Numbers). */
function soundWhy(g) {
  const k = g.kc.k, b = { 1: "いち", 6: "ろく", 8: "はち", 10: "じゅう" };
  if (g.kc.w || k === "4") return "A one-off: learn it as it is.";
  if (g.ctr && b[k]) return `${k}, ${esc(b[k])}, squeezes to a small っ${g.kc.o === "nr1" ? ", and h turns to p" : ""}. 1, 6, 8 and 10 all do this.`;
  if (k === "3") return g.ctr === "分" ? "After さん, 分 turns to ぷん. 本 and 杯 turn to b." : "After さん, h turns to b.";
  if (k === "4分") return "分 turns to ぷん after さん and よん.";
  if (k === "300") return "After さん, ひゃく turns to びゃく, like さんぼん."; if (k === "3000") return "After さん, せん turns to ぜん.";
  if (k === "600" || k === "800") return "6 and 8 squeeze to a small っ, and ひゃく turns to ぴゃく, like ろっぽん and はっぽん."; if (k === "8000") return "8 squeezes to a small っ: はっせん.";
  if (k === "10000") return "10,000 does take いち, unlike 100 and 1,000.";
  return g.ctr === "人" || !g.ctr ? "No sound change here." : `No change here: only 1, 6, 8, 10${g.kc.o === "nr1" ? " and 3" : ""} change${g.ctr === "分" ? ", and 4 for 分" : ""}.`;
}
/* はちほん is heard, so it is right; the usual はっぽん is pointed out. */
function softNote(it, r) {
  const g = r.res === "right" && it.segs && it.segs.find(x => (x.soft || []).some(k => String(r.norm || "").endsWith(k))); if (!g) return "";
  return `<p class="sm tip" lang="ja">${esc(g.soft[0])} is heard too, but ${esc(g.kana)} is usual.</p>`;
}
/* A wrong number, piece by piece: the reading with the wrong pieces marked, and why for each. */
function numbersView(it, parts) {
  const UNIT = { 本: "bottles and long things", 杯: "glasses and bowls", 分: "minutes", 個: "small items", 階: "floors", 回: "times", 人: "people", 枚: "flat things", つ: "things in general" };
  const why = (p, g) => p.err[0] === "counter" ? `${p.typed} counts ${UNIT[p.other]} (${p.other}); this is ${g.ctr}, for ${UNIT[g.ctr]}.` : p.err[0] === "number" ? `That is ${p.other}${g.ctr}.`
    : p.err[0] === "sound" ? soundWhy(g) : p.err[0] === "missing" ? "Missing." : p.near ? p.err.map(x => RULE[x] || x).join(" · ") : "";
  const cls = p => p.near ? "pnear" : "pbad";
  return `<p class="frame sm" lang="ja">${parts.map(p => p.ok ? esc(p.part) : `<b class="${cls(p)}">${esc(p.part)}</b>`).join("")}</p>
    <ul class="pwhy">${parts.filter(p => !p.ok).map(p => `<li><b lang="ja" class="${cls(p)}">${esc(p.part)}</b> ${p.typed ? `<span class="mute">not</span> <span lang="ja">${esc(p.typed)}</span>` : ""} <span class="w mute" lang="ja">${why(p, it.segs[p.i])}</span></li>`).join("")}</ul>`;
}
/* A rule's whole table on one screen: what changes stands out in the kind colour, underlined once Mark has had it right the last
   time it came up. */
function soundTable(it) {
  const card = S.cards[it.id + ".s"], cases = (card && card.cases) || (card ? {} : seedCases(it.id)), got = k => { const m = cases[k] || []; return m[m.length - 1] === 1; };
  const cell = (kana, k) => k === "plain" ? `<td>${esc(kana)}</td>` : `<td class="alt${got(k) ? " got" : ""}">${esc(kana)}${got(k) ? "<span hidden> (right last time)</span>" : ""}</td>`;
  const last = segs => segs[segs.length - 1];
  const [heads, rows] = it.id === "g01"
    ? [["10", "100", "1,000"], [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [n, [10, 100, 1000].map(u => { const g = Core.numSegs(n * u)[0]; return cell(g.kana, g.kc.k); })])]
    : [Core.COUNTERS[it.id], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => [n, Core.COUNTERS[it.id].map(c => { const g = last(Core.countSegs(c, n)); return cell(g.kana, g.kc.k); })])];
  return `<table class="snd"><thead><tr><th></th>${heads.map(h => `<th lang="ja">${it.id === "g01" ? "×" : ""}${h}</th>`).join("")}</tr></thead><tbody lang="ja">${rows.map(([n, c]) => `<tr><th>${n}</th>${c.join("")}</tr>`).join("")}</tbody></table>`;
}
const isRule = it => it.gen === "sound" || it.gen === "number";
/* A grammar point explained (learning.md §2, Grammar): the particle, what it marks, the rule, how to tell it from the particle
   it is most confused with, and examples from phrases Mark has been taught, the particle marked. */
function grammarCard(g) {
  const ex = Core.grammarUses(g, knownPhrases()).slice(0, 3);
  const exs = (ex.length ? ex : Core.grammarUses(g, S.list.filter(p => p.kind === "phrase")).slice(0, 3))
    .map(p => { const at = p.chunks.findIndex((c, i) => c === g.jp && i < p.chunks.length - 1); return `<div><dt lang="ja">${p.chunks.map((c, i) => i === at ? `<b style="color:var(--h)">${esc(c)}</b>` : esc(c)).join("")}</dt><dd>${esc(p.en)}</dd></div>`; }).join("");
  return `${face(g.jp)}<p class="mute">said “${esc(g.romaji[0])}”</p><p style="font-size:20px;font-weight:600">Marks ${esc(g.en)}</p>
    <p class="tip sm" lang="ja">${esc(g.hint)}</p><dl class="parts">${exs}</dl><p class="tip sm mute" lang="ja">${esc(g.contrast)}</p>`;
}
/* A grammar question's sentence: the particle shown as a gap, or marked in the grammar colour. */
const sentence = (it, how) => `<p class="frame" lang="ja">${it.chunks.map((c, i) => i !== it.blankAt ? esc(c) : how === "gap" ? '<span class="gap" aria-label="blank"></span>' : `<b style="color:var(--h)">${esc(c)}</b>`).join("")}</p>`;
const grammarOf = jp => S.list.find(o => o.kind === "grammar" && o.jp === jp);
function answerLine(it) {
  if (it.gen === "sound" && it.segs) return `<p style="font-size:22px;font-weight:600" lang="ja">${it.segs.map((g, i) => i === it.segs.length - 1 && g.kc.k !== "plain" ? `<b style="color:var(--h)">${esc(g.kana)}</b>` : esc(g.kana)).join("")}</p><p>${esc(it.romaji[0])}</p><p class="sm mute tip" lang="ja">${soundWhy(it.segs[it.segs.length - 1])}</p>`;
  if (it.kind === "grammar") return `<p class="sm" lang="ja"><b style="color:var(--h)">${esc(it.jp)}</b> (${esc(it.romaji[0])}) marks ${esc(it.role || it.en)}.</p><p class="sm mute tip" lang="ja">${esc(it.contrast)}</p>`;
  if (isKanji(it)) return `<p style="font-size:20px;font-weight:600"><span lang="ja">${esc(it.jp)}</span> is read <span lang="ja">${esc(it.readings.join("・"))}</span></p><p>${esc(it.en)}</p>`;
  if (Core.isKanaKind(it.kind)) return `<p style="font-size:20px;font-weight:600"><span lang="ja">${esc(it.jp)}</span> is “${esc(it.romaji[0])}”</p>`;
  if (it.pos === "number") return `<p style="font-size:20px;font-weight:600" lang="ja">${esc(it.readings[0])}</p><p>${esc(it.romaji[0])} · ${esc(it.en)}</p>`;
  return `<p style="font-size:20px;font-weight:600" lang="ja">${esc(it.forms[0])}</p>${reading(it) ? `<p class="mute" lang="ja">${esc(reading(it))}</p>` : ""}<p>${esc(it.romaji[0])} · ${esc(it.en)}</p>`;
}
function whatItIs(o) { if (o.kind === "grammar") return `<span lang="ja">${esc(o.jp)}</span> marks ${esc(o.en)}.`; if (isKanji(o)) return `<span lang="ja">${esc(o.readings[0])}</span> is the reading of <span lang="ja">${esc(o.jp)}</span> (${esc(o.en)}).`; return Core.isKanaKind(o.kind) ? `<span lang="ja">${esc(o.jp)}</span> is “${esc(o.romaji[0])}”.` : `<span lang="ja">${esc(Core.stripEnd(o.forms[0]))}</span> means “${esc(Core.stripEnd(o.en))}”.`; }
function align(a, b) {
  a = [...a]; b = [...b]; const n = a.length, m = b.length, d = [];
  for (let i = 0; i <= n; i++) d[i] = [i]; for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const cols = []; let i = n, j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) { cols.unshift([a[i - 1], b[j - 1]]); i--; j--; }
    else if (i > 0 && d[i][j] === d[i - 1][j] + 1) { cols.unshift([a[i - 1], ""]); i--; } else { cols.unshift(["", b[j - 1]]); j--; }
  }
  return cols;
}
function diffTiles(you, right) {
  if (C2len(you) > 24 || C2len(right) > 24) return "";
  const cols = align(you, right), cell = (v, x) => `<span class="${v ? (x ? "x" : "") : "gap"}">${esc(v || " ")}</span>`;
  return `<div class="tiles2" lang="ja" aria-hidden="true"><div class="tl"><em>You</em>${cols.map(([a, b]) => cell(a, a !== b)).join("")}</div><div class="tl"><em>Answer</em>${cols.map(([a, b]) => cell(b, a !== b)).join("")}</div></div>`;
}
const C2len = s => [...String(s || "")].length;
function quizView() {
  const q = S.quiz;
  const top = `<div class="qtop"><button class="ib" data-a="pause" aria-label="Pause and leave">${I.x}</button><div class="segs" role="img" aria-label="Step ${Math.min(q.n + 1, q.steps.length)} of ${q.steps.length}">${segs(q)}</div>${S.voice ? quietBtn() : ""}</div><p class="saveln" role="status"></p>`;
  if (q.done) return top + endView();
  const s = q.steps[q.n], it = stepItem(s);
  if (s.t === "teach" && it.kind === "grammar") {
    const base = S.items[it.id];
    return top + `<div class="qmid grammar"><div class="stage"><h1 tabindex="-1">New grammar point</h1>${grammarCard(base)}</div></div><div class="slot"><button class="btn" data-a="taught">Got it</button></div>`;
  }
  if (s.t === "teach" && isRule(it)) {
    const base = S.items[it.id];
    return top + `<div class="qmid word"><div class="stage"><h1 tabindex="-1">New pattern</h1><p style="font-size:22px;font-weight:600">${esc(base.en)}</p><p class="tip sm rule" lang="ja">${esc(base.hint)}</p>${soundTable(base)}</div></div><div class="slot"><button class="btn" data-a="taught">Got it</button></div>`;
  }
  if (s.t === "teach") {
    const k = Core.isKanaKind(it.kind), mate = it.alike && S.list.find(o => o.alike === it.alike && o.id !== it.id && cardsOf(o.id).length);
    return top + `<div class="qmid ${it.kind}"><div class="stage"><h1 tabindex="-1">New ${SINGULAR[it.kind]}</h1>${face(display(it))}
      ${k ? `<p style="font-size:26px;font-weight:600">${esc(it.romaji[0])}</p>` : `${reading(it) ? `<p class="rd" lang="ja">${esc(reading(it))}</p>` : ""}<p style="font-size:22px;font-weight:600">${esc(meaning(it))}</p>${isKanji(it) ? (() => { const ex = S.list.filter(o => (o.kind === "word" || o.kind === "phrase") && cardsOf(o.id).length && o.forms[0].includes(it.jp)).slice(0, 3); return ex.length ? `<p class="sm mute" lang="ja">${ex.map(o => esc(o.jp) + " (" + esc(o.readings[0]) + ")").join(" · ")}</p>` : ""; })() : `<p class="mute">${esc(it.romaji[0])}</p>`}`}
      ${parts(it)}
      ${it.hint ? `<p class="tip sm">${esc(it.hint)}</p>` : ""}${mate ? `<p class="tip sm mute" lang="ja">Not ${esc(mate.jp)}: ${esc(it.alikeNote || "")}</p>` : ""}
      ${hearBtn(it)}<p class="sm mute">${audioOk() ? "Say it aloud." : "Read it to yourself."}</p></div></div><div class="slot"><button class="btn" data-a="taught">Got it</button></div>`;
  }
  if (s.t === "contrast") {
    const [a, b] = s.items.map(id => S.items[id]);
    return top + `<div class="qmid ${a.kind}"><div class="stage"><h1 tabindex="-1">Tell these apart</h1><div class="duo2">${[a, b].map(x => `<div><div class="big" lang="ja">${esc(x.jp)}</div><p>${esc(x.romaji[0])}</p></div>`).join("")}</div><p class="tip" lang="ja">${esc(a.alikeNote || b.alikeNote || "")}</p></div></div><div class="slot"><button class="btn" data-a="next">Got it</button></div>`;
  }
  const skill = stepSkill(s), qq = s.q, done = !!s.res;
  if (!s.shownAt) s.shownAt = Date.now();
  // typed feedback must fit above the keyboard: drop the prompt (the answer line repeats it), keep a filled cloze frame
  const fb = done && qq.format !== "choose", frame = fb && qq.blank != null ? `<p class="frame" lang="ja">${it.chunks.map((c, i) => i === qq.blank ? `<b style="color:var(--h)">${esc(c)}</b>` : esc(c)).join("")}</p>${it.chunkEn ? `<p class="sm mute gloss"><b lang="ja">${esc(it.chunks[qq.blank])}</b>${it.chunkKana[qq.blank] !== it.chunks[qq.blank] ? ` <span lang="ja">(${esc(it.chunkKana[qq.blank])})</span>` : ""}: ${esc(it.chunkEn[qq.blank])}</p>` : ""}` : "";
  let typing = false, stage = `<h1 tabindex="-1">${esc(label(it, skill, qq.format))}</h1>${fb ? frame : promptHtml(it, skill, qq, done)}`, body = "", slot = "";
  if (qq.format === "choose") {
    const kanaOpts = Core.isKanaKind(it.kind);
    let tip = "";
    if (done) {
      const p = s.res.pick && s.res.pick !== it.id ? S.items[s.res.pick] : null;
      tip = answerLine(it) + (p ? `<p class="mute tip">${it.alike && p.alike === it.alike && it.alikeNote ? `<span lang="ja">${esc(it.alikeNote)}</span>` : whatItIs(p)}</p>` : "") + hearBtn(it);
    }
    stage += `<div role="status">${tip}</div>`;
    body = `<div class="opts ${kanaOpts ? "two" : ""}">${qq.options.map((id, i) => { const o = id[0] === "~" ? id.slice(1) : it.segs && id === it.id ? it.readings[0] : S.items[id], c = done ? (id === it.id ? "good" : id === s.res.pick ? "miss" : "") : "";
      return `<button class="opt ${c}" data-a="pick" data-v="${esc(id)}" ${done ? "disabled" : ""} aria-keyshortcuts="${i + 1}">${optLabel(o, skill)}${c ? (c === "good" ? I.ok : I.x) + `<span hidden>${c === "good" ? "right" : "your pick"}</span>` : ""}</button>`; }).join("")}</div>`;
    slot = !done ? `<button class="btn alt" data-a="pick" data-v="">Show me</button>`
      : s.res.pick && s.res.pick !== it.id ? `<div class="pair"><button class="btn alt" data-a="undo">Undo tap</button><button class="btn" data-a="next">Continue</button></div>` : `<button class="btn" data-a="next">Continue</button>`;
  } else {
    const romaji = Core.isKanaKind(it.kind);
    if (done) {
      const r = s.res, v = r.res === "right" ? ["good", "Right"] : r.res === "near" ? ["near", "Nearly"] : ["miss", r.outcome === "shown" ? "The answer" : "Not quite"];
      const t = Core.targets(it, qq), right = romaji ? it.romaji[0] : (r.expect || t.readings[0]);
      const typedKana = r.norm && !romaji && Core.isKana(r.norm);
      stage += `<div role="status"><p class="verdict ${v[0]}">${v[1]}</p>
        ${r.res !== "right" && r.parts ? partsView(it, r.parts) : r.res !== "right" && r.typed && typedKana ? diffTiles(r.norm, right) : ""}
        ${r.res === "near" && !r.parts && r.err && r.err.length ? `<p class="sm" style="color:var(--near)">${r.err.map(e => esc(RULE[e] || e)).join(" · ")}</p>` : ""}
        ${r.reason ? `<p class="sm mute tip">${esc(r.reason)}</p>` : ""}
        ${r.other ? `<p class="mute tip">${whatItIs(S.items[r.other])}</p>` : ""}
        ${softNote(it, r)}${r.res !== "right" && r.parts ? `${reading(it) && !it.segs ? `<p class="mute" lang="ja">${esc(reading(it))}</p>` : ""}<p>${esc(it.romaji[0])} · ${esc(it.en)}</p>` : answerLine(it)}${hearBtn(it)}</div>`;
    }
    /* one field for asking and feedback, so the keyboard stays up (design.md, Typing) */
    const val = done ? (s.res.typed || "") : (s.draft || "");
    const under = done ? `<p class="hint"></p>${s.res.typed ? `<button class="linkish" data-a="report" ${s.res.reported ? "disabled" : ""}>${s.res.reported ? "Reported" : "Report grading"}</button>` : ""}`
      : `<p class="hint" role="status">${s.hint ? esc(s.hint) : ""}</p><button class="linkish" data-a="showme">Show me</button>`;
    body = `<div class="under">${under}</div><form class="field" data-f="check" novalidate><input id="ans" ${romaji ? 'lang="en" placeholder="Type the sound in letters"' : 'lang="ja" placeholder="Type in Japanese"'} value="${esc(val)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="${done ? "next" : "done"}" aria-label="Your answer"><button class="btn" type="submit" ${done || val.trim() ? "" : "disabled"}>${done ? "Continue" : "Check"}</button></form>`;
    typing = true;
  }
  return top + `<div class="qmid ${it.kind} ${typing ? "typing" : ""} ${typing && done ? "done" : ""}"><div class="stage">${stage}</div>${body}</div>${slot ? `<div class="slot">${slot}</div>` : ""}`;
}
function endView() {
  const q = S.quiz, firsts = new Map();
  // each row is the question as it was asked: a pattern, number or grammar question keeps its own sentence
  for (const s of q.steps) if (s.t === "ask" && s.res && !s.retry && !firsts.has(s.card)) firsts.set(s.card, s);
  const l = [...firsts].map(([id, s]) => ({ c: id, it: stepItem(s), r: s.res })), ok = l.filter(x => x.r.res === "right").length;
  const missed = l.filter(x => x.r.res !== "right");
  const rows = [...missed, ...l.filter(x => x.r.res === "right")].map(x => {
    const col = x.r.res === "right" ? "ok" : q.checkRun ? "mute" : x.r.res === "near" ? "near" : "bad", txt = x.r.res === "right" ? (q.checkRun ? "Known" : "Right") : q.checkRun ? "To learn" : x.r.res === "near" ? "Nearly" : "Missed";
    return `<button class="row res ${x.it.kind}" data-a="item" data-v="${esc(x.it.id)}"><span><b lang="ja">${esc(x.it.jp)}</b><span class="mute sm">${esc(Core.SKILL_NAME[stepSkill({ card: x.c })])} · ${esc(subline(x.it))}${x.r.err && x.r.err.length ? " · " + x.r.err.map(e => esc(RULE[e] || e)).join(", ") : ""}</span></span><span class="chg" style="color:var(--${col})">${x.r.res === "right" ? I.ok : q.checkRun || x.r.res === "near" ? I.near : I.x}${txt}</span></button>`;
  }).join("");
  const taughtN = q.steps.filter(s => s.t === "teach").length;
  const placedN = q.checkRun ? ok : 0;
  const more = preview().steps.length;
  return `<div class="scroll"><div class="stage" style="min-height:190px"><h1 tabindex="-1" style="color:var(--mute)">${esc(q.name)} finished</h1><div class="score">${ok} of ${l.length}</div><p class="mute">${q.checkRun ? "already known. The rest are taught in your sessions." : `right first time${taughtN ? `, ${taughtN} new learned` : ""}. ${missed.length ? "Missed ones come back sooner." : ""}`}</p></div>${rows}</div>
  <div class="slot">${more ? `<button class="btn" data-a="start">Next session</button>` : ""}${missed.length && !q.checkRun ? `<div class="pair" style="margin-top:8px"><button class="btn alt" data-a="again">Retry ${missed.length} missed</button><button class="btn alt" data-a="finish">Done</button></div>` : `<button class="btn alt" data-a="finish">Done</button>`}</div>`;
}

/* ---------- answering ---------- */
async function check(raw) {
  const q = S.quiz, s = q.steps[q.n], it = stepItem(s);
  if (s.res) return;
  let g = Core.grade(it, S.cards[s.card] || {}, s.q, raw, { list: S.list });
  if (g.outcome === "empty") return;
  if (g.outcome === "keyboard") { s.hint = "Switch to the Japanese keyboard, then type it again."; s.draft = raw; repaintQuiz("#ans"); return; }
  if (g.outcome === "kana") { s.hint = "Type it in kana, so the sound shows."; s.draft = raw; repaintQuiz("#ans"); return; }
  if (g.outcome === "digits") { s.hint = "Type the reading in kana, not digits."; s.draft = raw; repaintQuiz("#ans"); return; }
  s.hint = "";
  if (g.outcome === "unlisted") g = { ...g, outcome: "near", err: ["unlisted"] };
  record(s, g.outcome, { typed: raw, norm: g.norm, err: g.err, other: g.other, expect: g.expect, parts: g.parts });
  if (s.check && s.res.res === "right") { repaintQuiz(); setTimeout(() => { if (S.quiz === q && q.steps[q.n] === s) toNext(); }, 650); return; }
  repaintQuiz();
}
function repaintQuiz(focusSel) {
  paint(); paintSave();
  const el = focusSel && $(focusSel); if (el) el.focus({ preventScroll: true });
  const s = S.quiz && !S.quiz.done && S.quiz.steps[S.quiz.n];
  const inp = $("#ans"); if (inp && !focusSel) inp.focus({ preventScroll: true });
  if (s && !s.res && !s.played && s.t === "ask" && (stepSkill(s) === "h" || (stepSkill(s) === "s" && Core.isKanaKind(stepItem(s).kind)))) { s.played = true; speak(sayText(stepItem(s))); }
  if (s && s.t === "teach" && !s.played) { s.played = true; speak(sayText(stepItem(s))); }
}

/* ---------- routing (hash, so Back works) ---------- */
let shown = "", opener = null, depth = 0;
const go = h => { depth++; location.hash = h; }, swap = h => location.replace("#" + h);
const back = f => { if (!depth) return swap(f); const was = location.hash; depth--; history.back(); setTimeout(() => { if (location.hash === was) swap(f); }, 300); };
const kindOf = n => Object.keys(KIND).find(k => KIND[k][2] === n);
const baseHash = () => S.base === "look" ? KIND[S.tab][2] : S.base;
const keepScroll = {};
function paint(top) {
  const key = S.base + (S.base === "look" ? S.tab : ""), sc = $("#view .scroll"); if (sc && shown) keepScroll[shown] = sc.scrollTop;
  let html;
  // a screen that fails to draw still shows the bottom bar and a way out, never a half-drawn page
  try { html = S.base === "quiz" && S.quiz ? quizView() : S.base === "look" ? lookView() : learnView(); }
  catch (e) { console.error(e); html = `<div class="scroll"><div class="none"><p>This screen didn't load (${esc(e && e.message || e)}).</p><button class="btn" data-a="reloadapp" style="margin-top:12px">Reload the app</button></div></div>${nav(S.base === "look" ? "lookup" : "learn")}`; }
  // leaving the typing screen: close the keyboard before the field goes, so it can't linger over the next screen
  if (document.activeElement && document.activeElement.id === "ans" && !html.includes('id="ans"')) document.activeElement.blur();
  if (!patchTyping(html)) $("#view").innerHTML = html;
  const n = $("#view .scroll"); if (n) n.scrollTop = top ? 0 : (keepScroll[key] || 0); shown = key;
  fitLayout();
}
/* Swap everything around a focused answer field without detaching it, so the phone keyboard never drops. */
function patchTyping(html) {
  const keep = $("#ans"), view = $("#view");
  if (!keep || document.activeElement !== keep) return false;
  const t = document.createElement("div"); t.innerHTML = html;
  const nIn = t.querySelector("#ans"); if (!nIn) return false;
  const oForm = keep.parentElement, oMid = oForm.parentElement, nForm = nIn.parentElement, nMid = nForm.parentElement;
  if (oMid.parentElement !== view || nMid.parentElement !== t) return false;
  const splice = (oldP, newP, oldKeep, newKeep) => {
    for (const a of [...newP.attributes]) oldP.setAttribute(a.name, a.value);
    for (const n of [...oldP.childNodes]) if (n !== oldKeep) n.remove();
    const kids = [...newP.childNodes], k = kids.indexOf(newKeep);
    for (const n of kids.slice(0, k)) oldP.insertBefore(n, oldKeep);
    for (const n of kids.slice(k + 1)) oldP.appendChild(n);
  };
  splice(view, t, oMid, nMid); splice(oMid, nMid, oForm, nForm); splice(oForm, nForm, keep, nIn);
  for (const a of ["lang", "placeholder", "enterkeyhint"]) keep.setAttribute(a, nIn.getAttribute(a));
  keep.value = nIn.getAttribute("value") || "";
  return true;
}
function route() {
  const h = location.hash.slice(1), i = h.indexOf("-"), a = i < 0 ? h : h.slice(0, i), b = i < 0 ? "" : h.slice(i + 1);
  let sheet = "";
  const over = $("#over"), had = over.dataset.k || "";
  if (a === "item" && S.items[b]) { if (!shown && S.base === "learn") { S.base = "look"; S.tab = S.items[b].kind; } sheet = "item"; }
  else if (a === "setup" && kindOf(b) && S.status === "ready") { S.base = "learn"; sheet = "setup"; if (!S.set || S.set.k !== kindOf(b)) S.set = { k: kindOf(b), cover: 0, dir: "r", len: 10 }; }
  else if (a === "quiz" && S.quiz) S.base = "quiz";
  else if (kindOf(a)) { S.base = "look"; S.tab = kindOf(a); }
  else S.base = "learn";
  if (a !== "item") S.full = false;
  paint(); paintSave();
  const kk = sheet === "item" ? S.items[b].kind : sheet ? kindOf(b) : "";
  over.dataset.k = sheet;
  over.innerHTML = !sheet ? "" : `<div class="veil" data-a="close"><section class="sheet ${kk} ${had ? "" : "in"}" role="dialog" aria-modal="true" aria-label="${sheet === "item" ? "Details" : "Quiz options"}" tabindex="-1">${sheet === "item" ? itemSheet(S.items[b]) : setupSheet(kk)}</section></div>${S.full ? `<div class="full phrase" role="dialog" aria-modal="true" aria-label="Full screen phrase"><button class="ib" data-a="unfull" aria-label="Close full screen">${I.x}</button><div><p class="big" lang="ja">${esc(S.items[b].jp)}</p><p class="mute">${esc(S.items[b].romaji[0])}<br>${esc(S.items[b].en)}</p></div></div>` : ""}`;
  $("#view").inert = !!sheet;
  if (sheet && !had) $(".sheet").focus({ preventScroll: true });
  if (!sheet && had && opener) { const o = $$("#view [data-v]").find(x => x.dataset.v === opener); if (o) o.focus({ preventScroll: true }); opener = null; }
  if (S.base === "quiz" && !sheet) repaintQuiz();
}
function redraw(sel) { const y = $(".sheet") && $(".sheet").scrollTop; route(); if ($(".sheet") && y) $(".sheet").scrollTop = y; if (sel) { const e = $(sel); if (e) e.focus({ preventScroll: true }); } }
const curItem = () => S.items[location.hash.slice(location.hash.indexOf("-") + 1)];
const toNext = () => { const q = S.quiz; q.n++; advanceSkips(); paint(true); repaintQuiz(); const h = $("#view h1"); if (h && !$("#ans")) h.focus({ preventScroll: true }); };

const A = {
  nav(v) { if (v === "lookup" && S.base === "look") { S.find = ""; paint(true); return; } if (v === "learn" && S.base === "learn") { const s = $(".scroll"); if (s) s.scrollTop = 0; return; } go(v === "learn" ? "learn" : KIND[S.tab][2]); },
  tab(v) { S.find = ""; S.tab = v; if (location.hash === "#" + KIND[v][2]) paint(); else swap(KIND[v][2]); },
  clear() { S.find = ""; paint(true); $("#find").focus(); },
  retry() { boot(); },
  reloadapp() { location.reload(); },
  item(v) { opener = v; go("item-" + v); }, swap(v) { swap("item-" + v); },
  step(v) { const it = curItem(), l = ofKind(it.kind), n = l[l.indexOf(it) + +v]; if (n) { opener = n.id; swap("item-" + n.id); setTimeout(() => { const b = $(`[data-a=step][data-v="${v}"]`); if (b) b.focus(); }, 30); } },
  close() { back(baseHash()); },
  place() { const it = curItem(); S.placements.add(it.id); save("placements/" + it.id, { item: it.id, at: nowIso() }); redraw("[data-a=unplace]"); },
  unplace() { const it = curItem(); S.placements.delete(it.id); S.db.doc("placements/" + it.id).delete().catch(() => { }); redraw("[data-a=place]"); },
  full() { S.full = true; redraw(".full .ib"); }, unfull() { S.full = false; redraw("[data-a=full]"); },
  quiet() {
    S.quiet = !S.quiet; lsSet("lj.quiet", S.quiet ? "1" : "0"); try { speechSynthesis.cancel(); } catch { }
    if (S.base === "quiz" && S.quiz && !S.quiz.done) { const s = S.quiz.steps[S.quiz.n]; if (s.t === "ask" && !s.res && stepSkill(s) === "h" && S.quiet) { toNext(); $(".quiet") && $(".quiet").focus(); return; } }
    redraw(".quiet");
  },
  setup(v) { opener = v; S.set = null; go("setup-" + KIND[v][2]); },
  cover(v) { S.set.cover = +v; redraw(`[data-a=cover][data-v="${v}"]`); }, dir(v) { S.set.dir = v; redraw(`[data-a=dir][data-v="${v}"]`); }, len(v) { S.set.len = +v; redraw(`[data-a=len][data-v="${v}"]`); },
  begin() { if (S.quiz && !S.quiz.done) finishRun(); const k = S.set.k, pool = practiceCards(k), n = Math.min(S.set.len, pool.length), t = today(), seed = Core.hash(t + "#p" + (S.sessionsToday + 1));
    const cards = S.set.cover === 0 ? pool.slice(0, n) : pool; newRun("practice", KIND[k][0] + " quiz", Core.practice(cards, seed, n)); opener = null; advanceSkips(); swap("quiz"); },
  start() { if (S.quiz && !S.quiz.done) finishRun(); startSession(); },
  mode(v) { S.mode = v; lsSet("lj.mode", v); redraw(`[data-a=mode][data-v="${v}"]`); },
  check(v) { if (S.quiz && !S.quiz.done) finishRun(); const run = newRun("check", KIND[v][0] + " check", Core.check(S.list, S.cards, v, Core.hash(today() + "#check" + S.sessionsToday))); run.checkRun = true; openQuiz(); },
  resume() { go("quiz"); }, drop() { finishRun(); S.quiz = null; paint(true); }, pause() { back("learn"); },
  taught() { teachItem(stepItem(S.quiz.steps[S.quiz.n])); toNext(); },
  next() { toNext(); },
  pick(v) { const q = S.quiz, s = q.steps[q.n], it = stepItem(s); if (s.res) return;
    const outcome = v === "" ? "shown" : v === it.id ? "exact" : "wrong";
    record(s, outcome, { pick: v || null, other: v && v !== it.id && v[0] !== "~" ? v : null }); repaintQuiz("[data-a=next]"); },
  showme() { const s = S.quiz.steps[S.quiz.n]; if (s.res) return; record(s, "shown", { typed: null }); repaintQuiz(); },
  undo() { undo(); repaintQuiz(".opt:not([disabled])"); },
  report() { const q = S.quiz, s = q.steps[q.n]; s.res.reported = true; const a = q.doc.answers[s.res.ansIndex]; if (a) { a.report = true; save("sessions/" + q.id, q.doc); } repaintQuiz(); },
  again() { const q = S.quiz, missed = []; for (const s of q.steps) if (s.t === "ask" && s.res && !s.retry && s.res.res !== "right" && !missed.some(m => m.card === s.card)) missed.push(s);
    // retry the same questions that were missed, the same number or sentence included
    newRun("practice", "Retry", missed.map(s => ({ t: "ask", card: s.card, ...(s.inst ? { inst: s.inst } : {}) }))); advanceSkips(); paint(true); repaintQuiz(); },
  finish() { finishRun(); S.quiz = null; back("learn"); },
  syncSetup() { S.syncForm = {}; paintSync(); $("#tok").focus(); }, syncCancel() { S.syncForm = null; paintSync(); const b = $("[data-a=syncSetup]"); if (b) b.focus(); },
  syncNow() { SY.push(); }, syncOff() { SY.disconnect(); }, useRemote() { chooseSync(true); }, keepLocal() { chooseSync(false); },
  hear(v, b) { const s = S.quiz && !S.quiz.done && S.quiz.steps[S.quiz.n], it = s && s.inst && s.inst.id === v ? s.inst : S.items[v];
    speak(sayText(it), b && b.classList.contains("hear") ? b : null); }
};
$("#root").addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (!b || b.disabled || (b.classList.contains("veil") && e.target !== b)) return; A[b.dataset.a](b.dataset.v, b); });
$("#root").addEventListener("submit", e => { e.preventDefault(); if (e.target.dataset.f === "token") return connectSync(); if (e.target.dataset.f !== "check") return;
  const s = S.quiz && S.quiz.steps[S.quiz.n]; if (s && s.res) { if (!(s.check && s.res.res === "right")) toNext(); return; }
  const i = $("#ans"); if (i && i.value.trim()) check(i.value); });
/* taps on buttons beside the answer field must not take focus from it, or the keyboard closes */
$("#root").addEventListener("mousedown", e => { if (e.target.closest(".typing button") && document.activeElement && document.activeElement.id === "ans") e.preventDefault(); });
$("#root").addEventListener("input", e => {
  if (e.target.id === "tok") { S.syncForm.tok = e.target.value.trim(); S.syncForm.err = ""; const b = $("#syncst .field .btn"); if (b) b.disabled = !S.syncForm.tok; return; }
  if (e.target.id === "ans") { const s = S.quiz.steps[S.quiz.n]; if (s.res) return; s.draft = e.target.value; if (s.hint && !Core.hasLatin(e.target.value)) { s.hint = ""; $(".hint").textContent = ""; } const b = $(".field .btn"); if (b) b.disabled = !e.target.value.trim(); return; }
  if (e.target.id !== "find") return;
  S.find = e.target.value; $("#res").innerHTML = results(); $("#res").scrollTop = 0; $("[data-a=clear]").hidden = !S.find;
  $$(".tabs button").forEach(b => { !S.find && b.dataset.v === S.tab ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current"); });
});
addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.id === "find") return e.target.blur();
  if (e.key === "Enter" && e.target.id === "ans" && e.isComposing) { e.preventDefault(); return; }
  if (e.key === "Escape") { if (S.full) A.unfull(); else if ($(".sheet")) A.close(); else if (S.find) A.clear(); }
  if (S.base === "quiz" && !$(".sheet") && e.target.tagName !== "INPUT" && /^[1-4]$/.test(e.key)) { const o = $$(".opt:not([disabled])")[e.key - 1]; if (o) o.click(); }
});
addEventListener("hashchange", route);
/* a new version, once cached, takes over: reload into it, but never in the middle of a quiz */
let update = false;
const applyUpdate = () => { if (update && !(S.quiz && !S.quiz.done) && !pending()) location.reload(); };
if ("serviceWorker" in navigator && navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", () => { update = true; applyUpdate(); });
addEventListener("hashchange", applyUpdate);
/* keep the answer field above the on-screen keyboard where the browser reports it */
/* Keyboard and layout (design.md, Layout). The frame is pinned to the screen's edges. While the keyboard covers part of the
   screen it shrinks to the space above it. The keyboard is measured afresh on every screen change, keyboard, focus and
   visibility event, and every second while the app is visible, so a missed "keyboard closed" event can't leave it wrong.
   Leaving the typing screen closes the keyboard. */
let fitLayout = () => { };
{ const vv = window.visualViewport, root = document.documentElement;
  // the page itself never scrolls, only lists do; the keyboard can scroll it while focusing a field, so put it back
  const unshift = () => { if (scrollY || root.scrollTop) scrollTo(0, 0); for (const id of ["root", "view"]) { const el = document.getElementById(id); if (el && el.scrollTop) el.scrollTop = 0; } };
  fitLayout = () => {
    // a typed answer field that is no longer on screen must not keep the keyboard up
    const a = document.activeElement; if (a && a.tagName === "INPUT" && !a.isConnected) a.blur();
    const kb = !!vv && innerHeight - vv.height > 80;
    root.classList.toggle("kb", kb);
    if (kb) { root.style.setProperty("--app-h", Math.round(vv.height) + "px"); root.style.setProperty("--kb-top", Math.round(vv.height) + "px"); scrollTo(0, 0); }
    else { root.style.removeProperty("--app-h"); root.style.removeProperty("--kb-top"); unshift(); }
  };
  const later = () => { fitLayout(); setTimeout(fitLayout, 350); };
  addEventListener("scroll", () => { if (!root.classList.contains("kb")) unshift(); }, { passive: true });
  for (const id of ["root", "view"]) { const el = document.getElementById(id); if (el) el.addEventListener("scroll", () => { if (!root.classList.contains("kb")) unshift(); }, { passive: true }); }
  addEventListener("focusin", later); addEventListener("focusout", later); addEventListener("resize", later); addEventListener("hashchange", later);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) later(); });
  if (vv) { vv.addEventListener("resize", fitLayout); vv.addEventListener("scroll", fitLayout); }
  setInterval(() => { if (!document.hidden) fitLayout(); }, 1000); }
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__lj = { S, Core };
boot();
}
