(self.LJ_V = self.LJ_V || {})["run.js"] = "2ee72fea6f4f";
/* Running a session: which question each step shows, and what an answer does to the cards. No screens and no storage here, so
   tests can put a simulated learner through months of it (app/test/learner.test.js). ui.js draws it; core.js holds the rules.
   S is the shared state (items, list, cards, placements, quiz, F); env supplies today(), now(), audio(), save(path, data),
   del(path) and the app version. */
(function (G) {
"use strict";
const Core = G.Core || require("./core.js");
const make = (S, env) => {
const cardsOf = id => Core.skillsOf(S.items[id]).map(s => S.cards[Core.cardId(id, s)]).filter(Boolean);
const strengthOf = id => Core.strength(cardsOf(id));
const taught = () => new Set(Object.values(S.cards).map(c => c.item));
const grammarOf = jp => S.list.find(o => o.kind === "grammar" && o.jp === jp);
/* The steps of the next session in a mode (learning.md §7). */
function preview(mode, seed) {
  const now = env.now(), t = env.today();
  if (mode === "recall") return { steps: Core.drill(S.cards, S.items, seed, 20, t), fresh: [], place: [], reviews: 0, due: 0, drill: true };
  return Core.plan({ list: S.list, items: S.items, cards: S.cards, today: t, now, seed, cfg: S.cfg, audio: env.audio(), placements: [...S.placements], R: c => S.F.R(c, now), mode });
}
function newRun(mode, name, steps, extra = {}) {
  const t = env.today(), n = ++S.sessionsToday, id = t + "-" + n, seed = Core.hash(t + "#" + n);
  const run = { id, mode, name, seed, r: Core.rng(seed ^ 0x9e3779b9), steps, n: 0, rights: {}, intro: new Set(extra.fresh || []), done: false, day: t,
    doc: { id, day: t, started: env.now(), ended: null, seed, mode, appVersion: env.app, contentHash: S.contentHash, configVersion: S.cfg.version || 0,
      voice: !!S.voice, quiet: S.quiet, plan: steps.map(s => s.t === "ask" ? s.card : s.t + ":" + (s.item || s.items.join("+"))), answers: [] } };
  S.quiz = run; env.save("sessions/" + id, run.doc);
  return run;
}
/* Recent results for one piece of a number (learning.md §2, Numbers): a fact's word, or a case of a rule's card. */
const caseMem = kc => { if (kc.w) { const w = S.list.find(o => o.kind === "word" && o.jp === kc.w), c = w && S.cards[Core.cardId(w.id, "s")]; return c && (c.recent || []); }
  const c = S.cards[Core.cardId(kc.o, "s")]; return c && ((c.cases || {})[kc.k] || []); };
/* Answers to words a rule has absorbed (三本, 六百) start its cases off, so nothing already shown has to be shown again. */
const seedCases = id => { const m = {}; for (const w of S.list) if (w.partOf === id && w.was) { const c = S.cards[Core.cardId(w.id, "s")]; if (c && c.recent && c.recent.length) m[w.was] = [...(m[w.was] || []), ...c.recent].slice(-5); } return m; };
const frameNouns = f => { const all = (f.nouns || []).map(n => ({ ...S.items[n.id], counters: n.counters })).filter(n => n.id);
  const taught = all.filter(n => cardsOf(n.id).length); return (taught.length ? taught : all).sort((a, b) => strengthOf(a.id) - strengthOf(b.id)); };
/* Has Mark been taught this? A word a rule has absorbed counts as known: the rule builds it. */
const hasItem = id => cardsOf(id).length > 0 || !!(S.items[id] && S.items[id].retired);
/* Sentences he can read: every part taught, but for the point in question (learning.md §2, Known parts). */
const knownPhrases = except => Core.readable(S.list.filter(p => p.kind === "phrase"), hasItem, S.items, except);
const knownWords = () => S.list.filter(w => w.kind === "word" && !w.retired && cardsOf(w.id).length);
const stepItem = s => {
  if (s.inst) return s.inst;
  const it = S.items[s.item || (S.cards[s.card] && S.cards[s.card].item) || (s.card ? s.card.slice(0, s.card.lastIndexOf(".")) : "")];
  // a generated number item gets this step's own number, fixed by the session seed and the step's place (learning.md §2, Numbers)
  const seed = () => Core.hash((S.quiz ? S.quiz.id : "") + ":" + (S.quiz ? S.quiz.steps.indexOf(s) : 0) + ":" + (s.card || s.item));
  if (it && it.gen && S.quiz) s.inst = Core.instance(it, seed(), caseMem);
  // a pattern fills its slots from taught words, weakest first (learning.md §2, Patterns)
  if (it && it.frame && S.quiz) s.inst = Core.frameInstance(it, seed(), frameNouns(it), jp => S.list.find(o => o.kind === "word" && o.jp === jp));
  // a grammar question uses a sentence Mark has been taught (learning.md §2, Grammar)
  if (it && it.form && S.quiz) s.inst = Core.formInstance(it, seed(), knownWords(), caseMem);
  else if (it && it.kind === "grammar" && S.quiz) s.inst = Core.grammarInstance(it, seed(), knownPhrases(it.id));
  return s.inst || it;
};
const stepSkill = s => s.card ? s.card.slice(s.card.lastIndexOf(".") + 1) : null;
/* Build each question once, when first shown; skip what can't be asked now. */
function prepare(step) {
  if (step.t !== "ask" || step.q !== undefined) return;
  const it = stepItem(step), skill = stepSkill(step);
  // a grammar question with no sentence or word he knows to build it from waits
  if (!it || (skill === "h" && !env.audio()) || (it.kind === "grammar" && !it.inst)) { step.q = null; return; }
  const card = S.cards[step.card] || Core.newCard(it, skill, env.today());
  step.q = Core.question(card, it, { list: S.list, taught: taught(), cards: S.cards }, S.quiz.r, { top: !!(step.place || step.check) });
  // the last word on readiness: a question he has not been prepared for is never shown, and the session log says why
  const bad = step.q ? Core.audit(step, step.q, it, S.cards[step.card], S.items, hasItem) : [];
  if (bad.length) { (S.quiz.doc.refused = S.quiz.doc.refused || []).push({ card: step.card, why: bad }); step.q = null; }
}
function advanceSkips() {
  const q = S.quiz; if (!q) return;
  while (q.n < q.steps.length) {
    const s = q.steps[q.n];
    if (s.t === "ask" && !s.res) { if (stepSkill(s) === "h" && !env.audio()) { s.q = undefined; s.skipped = true; q.n++; continue; } prepare(s); if (!s.q) { s.skipped = true; q.n++; continue; } s.skipped = false; }
    if (s.t === "teach" && !stepItem(s)) { q.n++; continue; }
    break;
  }
  if (q.n >= q.steps.length) finishRun();
}
function finishRun() {
  const q = S.quiz; if (!q || q.done) return;
  q.done = true; q.doc.ended = env.now(); env.save("sessions/" + q.id, q.doc);
}
function teachItem(it) {
  const t = env.today();
  for (const s of Core.skillsOf(it)) { const id = Core.cardId(it.id, s); if (!S.cards[id]) { S.cards[id] = Core.newCard(it, s, t); if (it.gen && s === "s") S.cards[id].cases = seedCases(it.id); env.save("cards/" + id, S.cards[id]); } }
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
  else if (it.segs && step.card.endsWith(".s") && (step.q.format === "choose" || extra.typed === null)) seen.push([it.segs[it.segs.length - 1].kc, { ok: res === "right", err: ["sound"] }]);
  else if (it.segAt) for (const p of extra.parts || (step.q.blank != null ? [{ i: step.q.blank, ok: res === "right", typed: extra.norm, err: [] }] : [])) {
    const g = it.segAt[p.i]; if (g && (p.ok ? [g.kana, ...g.alts].includes(p.typed) : g.slips.includes(p.typed))) seen.push([g.kc, { ...p, err: p.ok ? [] : ["sound"] }]); }
  for (const [kc, p] of seen) {
    if (!p.ok && kc.k !== "plain" && ["counter", "number"].includes((p.err || [])[0])) continue;
    const r = p.ok ? "right" : p.near ? "near" : "wrong", w = kc.w && S.list.find(o => o.kind === "word" && o.jp === kc.w), id = kc.w ? w && w.id : kc.o;
    const mine = own && own.id === id + ".s", c = mine ? own : S.cards[Core.cardId(id, "s")]; if (!c) continue;
    const nc = !mine && kc.k !== "plain" && c.state === "review" && Core.isDue(c, t) ? Core.apply(c, S.items[id], r, t, now, S.F).card : mine ? c : JSON.parse(JSON.stringify(c));
    if (!kc.w) Core.noteCase(nc, kc.k, r);
    if (!mine && (kc.w || kc.k !== "plain")) Core.noteRecent(nc, r);
    S.cards[nc.id] = nc; env.save("cards/" + nc.id, nc);
  }
}
function creditParts(it, parts, t, now) {
  for (const p of parts) {
    const id = it.chunkItem[p.i], w = id && S.items[id], c = w && S.cards[Core.cardId(id, "s")]; if (!c) continue;
    const r = p.ok ? "right" : p.near ? "near" : "wrong";
    const nc = c.state === "review" && Core.isDue(c, t) ? Core.apply(c, w, r, t, now, S.F).card : JSON.parse(JSON.stringify(c));
    Core.noteRecent(nc, r); S.cards[nc.id] = nc; env.save("cards/" + nc.id, nc);
  }
}
function record(step, outcome, extra) {
  const q = S.quiz, it = stepItem(step), skill = stepSkill(step), t = env.today(), now = env.now();
  const res = outcome === "shown" ? "wrong" : Core.resultOf(outcome);
  const before = S.cards[step.card] ? JSON.parse(JSON.stringify(S.cards[step.card])) : null;
  let out, R = before && before.fsrs ? +S.F.R(before, now).toFixed(4) : null;
  if (step.check) {
    out = res === "right" ? { card: Core.place(it, skill, true, t, now, S.F), rated: true, rating: "Easy", move: "placed" } : { card: null, rated: false, rating: null, move: null };
    if (res === "right") for (const sk of Core.skillsOf(it)) if (sk !== skill) { const c2 = Core.place(it, sk, true, t, now, S.F, "Good"); S.cards[c2.id] = c2; env.save("cards/" + c2.id, c2); }
  } else if (step.place) {
    if (res === "right") out = { card: Core.place(it, skill, true, t, now, S.F), rated: true, rating: "Easy", move: "placed" };
    else { out = { card: before && before.state !== "review" ? Core.apply(before, it, res, t, now, S.F).card : Core.newCard(it, skill, t), rated: false, rating: null, move: null };
      if (!q.steps.some((s, i) => i > q.n && s.t === "teach" && s.item === it.id) && !before) q.steps.splice(q.n + 1, 0, { t: "teach", item: it.id }); }
    if (S.placements.has(it.id)) { S.placements.delete(it.id); env.del("placements/" + it.id); }
  } else out = Core.apply(before || Core.newCard(it, skill, t), it, ownRes(it, extra.parts, res), t, now, S.F, step.q, extra.norm);
  const card = out.card;
  // every first attempt at a step counts toward strength, rated or not; a retry after a miss doesn't
  if (card && !step.retry) Core.noteRecent(card, ownRes(it, extra.parts, res));
  // each word in a phrase is credited on its own: a due word counts as reviewed, and every word's strength notes the result
  if (!step.retry && it.chunkItem) creditParts(it, extra.parts || (step.q.blank != null ? [{ i: step.q.blank, ok: res === "right", near: res === "near" }] : []), t, now);
  if (!step.retry) creditCases(it, step, extra, res, t, now, card);
  // each particle in a typed phrase also counts toward that grammar point's strength, right or wrong on its own (§4 Parts)
  if (extra.parts && it.chunks && !step.retry) for (const p of extra.parts) {
    const g = Core.isParticle(it.chunks[p.i]) && grammarOf(it.chunks[p.i]), gc = g && S.cards[Core.cardId(g.id, "s")];
    if (gc) { Core.noteRecent(gc, p.ok ? "right" : p.near ? "near" : "wrong"); env.save("cards/" + gc.id, gc); }
  }
  if (card) {
    if (extra.other && res !== "right") card.conf = { ...(card.conf || {}), [extra.other]: ((card.conf || {})[extra.other] || 0) + 1 };
    S.cards[card.id] = card; env.save("cards/" + card.id, card);
  }
  const ans = { step: q.n, t: now, card: step.card, skill, rung: step.q.rung, format: step.q.format, options: step.q.options || null, pick: extra.pick, typed: extra.typed,
    norm: extra.norm, outcome, err: extra.err || [], ...(extra.parts ? { wrongParts: extra.parts.filter(p => !p.ok).map(p => ({ i: p.i, typed: p.typed, err: p.err })) } : {}), other: extra.other || null, reason: extra.reason || null, ms: Date.now() - (step.shownAt || Date.now()),
    first: out.rated, rating: out.rating, move: out.move, before: snapshot(before), after: snapshot(card), R, place: !!step.place, quiet: S.quiet, peek: !!step.peek, ...(it.inst ? { inst: { jp: it.jp, ans: it.ans } } : {}) };
  q.doc.answers.push(ans); env.save("sessions/" + q.id, q.doc);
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
  if (r.before) { S.cards[r.before.id] = r.before; env.save("cards/" + r.before.id, r.before); }
  else if (s.check || s.place) for (const sk of Core.skillsOf(stepItem(s))) { const id = Core.cardId(stepItem(s).id, sk); if (S.cards[id]) { delete S.cards[id]; env.del("cards/" + id); } }
  q.doc.answers.splice(r.ansIndex, 1); env.save("sessions/" + q.id, q.doc);
  for (const st of r.inserted) { const i = q.steps.indexOf(st); if (i > q.n) q.steps.splice(i, 1); }
  if (r.res === "right" && q.intro.has(stepItem(s).id)) q.rights[stepItem(s).id]--;
  delete s.res; s.shownAt = Date.now();
}

/* Move on from an answered step. */
function advance() { S.quiz.n++; advanceSkips(); }
return { cardsOf, strengthOf, taught, grammarOf, preview, newRun, caseMem, seedCases, frameNouns, hasItem, knownPhrases, knownWords, stepItem, stepSkill, prepare, advanceSkips, advance, finishRun, teachItem, record, undo };
};
G.Run = { make };
if (typeof module !== "undefined") module.exports = G.Run;
})(typeof globalThis !== "undefined" ? globalThis : this);
