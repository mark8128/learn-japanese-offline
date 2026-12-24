(self.LJ_V = self.LJ_V || {})["sched.js"] = "2ee72fea6f4f";
/* Scheduler: FSRS-6 via ts-fsrs, no learning steps, fuzz seeded from card id and review count (§6). */
(function (G) {
  "use strict";
  G.makeScheduler = (FSRS, Core, cfg) => {
    const P = FSRS.generatorParameters({ request_retention: cfg.retention, maximum_interval: cfg.maxInterval, enable_fuzz: false,
      enable_short_term: false, learning_steps: [], relearning_steps: [], ...(cfg.weights ? { w: cfg.weights } : {}) });
    const S = FSRS.fsrs(P);
    const wake = c => c ? { ...c, due: new Date(c.due), last_review: c.last_review ? new Date(c.last_review) : undefined } : c;
    const flat = c => ({ due: new Date(c.due).toISOString(), stability: c.stability, difficulty: c.difficulty, elapsed_days: c.elapsed_days,
      scheduled_days: c.scheduled_days, reps: c.reps, lapses: c.lapses, state: c.state, last_review: c.last_review ? new Date(c.last_review).toISOString() : null });
    const FUZZ = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]];
    const fuzz = (ivl, seed) => {
      if (ivl < 2.5) return Math.max(1, Math.round(ivl));
      let delta = 1; for (const [a, b, f] of FUZZ) delta += f * Math.max(Math.min(ivl, b) - a, 0);
      const r = Core.rng(seed)();
      return Math.min(cfg.maxInterval, Math.max(2, Math.round(ivl - delta + r * (2 * delta))));
    };
    return {
      empty: now => flat(FSRS.createEmptyCard(new Date(now))),
      next(card, now, rating, id) {
        const out = S.next(wake(card), new Date(now), FSRS.Rating[rating]).card;
        const ivl = fuzz(out.scheduled_days, Core.hash(id + ":" + out.reps));
        const due = new Date(now); due.setDate(due.getDate() + ivl);
        return flat({ ...out, scheduled_days: ivl, due });
      },
      R: (card, now) => card && card.fsrs ? S.get_retrievability(wake(card.fsrs), new Date(now), false) : 0
    };
  };
  if (typeof module !== "undefined") module.exports = G.makeScheduler;
})(typeof globalThis !== "undefined" ? globalThis : this);
