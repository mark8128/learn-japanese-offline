(self.LJ_V = self.LJ_V || {})["core.js"] = "2ee72fea6f4f";
/* Teaching engine: pure functions implementing docs/learning.md.
   No DOM, no clock reads, no Math.random: every function takes its inputs explicitly. */
(function (G) {
  "use strict";
  const C = {};

  /* ---------- randomness: one seeded generator (§7 Determinism) ---------- */
  C.hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  C.rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
  C.shuffle = (arr, r) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  C.int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  /* Shuffle, then reorder so neighbours never share a pattern key (kana row or vowel column) where avoidable. */
  C.unpattern = (arr, r, keys) => {
    const pool = C.shuffle(arr, r), out = [];
    const clash = (a, b) => a && b && keys.some(k => { const x = k(a), y = k(b); return x != null && x === y; });
    while (pool.length) {
      const last = out[out.length - 1], i = pool.findIndex(x => !clash(last, x));
      out.push(pool.splice(i < 0 ? 0 : i, 1)[0]);
    }
    return out;
  };

  /* ---------- dates: local calendar days ---------- */
  const pad = n => String(n).padStart(2, "0");
  C.day = d => { d = new Date(d); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  C.addDays = (day, n) => { const [y, m, d] = day.split("-").map(Number); return C.day(new Date(y, m - 1, d + n)); };

  /* ---------- text ---------- */
  const KANJI = /[㐀-䶿一-鿿豈-﫿々〆]/;
  C.hasKanji = s => KANJI.test(s);
  C.hasLatin = s => /[A-Za-z]/.test(s);
  C.toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  C.isKana = s => /^[ぁ-ゖァ-ヺー]+$/.test(s);
  C.norm = s => String(s || "").normalize("NFKC").replace(/\s+/g, "")
    .replace(/([ぁ-ヺ])[-‐‑‒–—―−~〜]/g, "$1ー")
    .replace(/[。、．，,.!！?？「」『』・〜~()（）"'“”‘’…]/g, "");
  C.normRomaji = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^a-z]/g, "");
  C.len = s => [...s].length;
  C.stripEnd = s => String(s).replace(/[。.!?？！]+$/u, "");
  C.script = s => { s = C.norm(s); return C.hasKanji(s) ? "kanji" : /^[゠-ヿー]+$/.test(s) ? "kata" : "hira"; };
  C.isKanaKind = k => k === "hira" || k === "kata";

  /* ---------- cards and the ladder (§2, §3) ---------- */
  C.SKILLS = { hira: ["s", "r"], kata: ["s", "r"], kanji: ["r"], word: ["s", "r", "h"], phrase: ["s", "r", "h"], grammar: ["s", "r"] };
  C.SKILL_NAME = { r: "Read", s: "Say", h: "Hear" };
  /* An item's skills: by kind, except numbers (§2 Numbers). Japan writes numbers in digits, so numbers are practised for saying
     and hearing only: number patterns have Say, number words Say and Hear, and numeral kanji are not taught. */
  C.skillsOf = item => item.retired || item.numeral ? [] : item.gen || item.frame ? ["s"] : item.pos === "number" ? ["s", "h"] : C.SKILLS[item.kind];
  C.inUse = (card, items) => !!items[card.item] && C.skillsOf(items[card.item]).includes(card.skill);
  C.ladder = (item, skill) => {
    if (item.gen === "sound") return ["choose", "free"];
    if (item.gen || item.frame) return ["cued", "free"];
    if (item.kind === "grammar") return skill === "s" ? ["choose", "free"] : ["choose"];
    if (skill === "h") return ["choose"];
    if (C.isKanaKind(item.kind) || item.kind === "kanji") return skill === "r" ? ["choose", "free"] : ["choose"];
    if (skill === "r") return ["choose"];
    if (item.kind === "word" && C.len(item.readings[0]) < 3) return ["choose", "free"];
    return ["choose", "cued", "free"];
  };
  /* Kana to romaji (Hepburn, macrons for long o and u). */
  const BASE = { あ: "a", い: "i", う: "u", え: "e", お: "o", か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko", さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
    た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to", な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no", は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
    ま: "ma", み: "mi", む: "mu", め: "me", も: "mo", や: "ya", ゆ: "yu", よ: "yo", ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro", わ: "wa", を: "o", ん: "n",
    が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go", ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo", だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
    ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo", ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po", ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o", ゔ: "vu" };
  C.romaji = function romaji(kana) {
    const h = C.toHira(kana), out = [];
    for (let i = 0; i < h.length; i++) {
      const c = h[i], n = h[i + 1];
      if (c === "っ") { const nx = romaji(h.slice(i + 1, i + 2)); out.push(nx.startsWith("ch") ? "t" : nx[0] || ""); continue; }
      if (c === "ー") { const last = out[out.length - 1] || ""; out.push(last.slice(-1)); continue; }
      if ("ゃゅょ".includes(n) && BASE[c]) {
        const v = { ゃ: "a", ゅ: "u", ょ: "o" }[n], b = BASE[c];
        out.push(/^(shi|chi|ji)$/.test(b) ? b.slice(0, -1) + v : b.slice(0, -1) + "y" + v); i++; continue;
      }
      if ("ぁぃぅぇぉ".includes(n) && BASE[c]) { out.push(BASE[c].slice(0, -1) + BASE[n]); i++; continue; }
      if (c === "ん" && n && /^[aiueoy]/.test(BASE[n] || "")) { out.push("n'"); continue; }
      out.push(BASE[c] || c);
    }
    return out.join("").replace(/ou/g, "ō").replace(/oo/g, "ō").replace(/uu/g, "ū");
  };
  /* ---------- numbers (§2 Numbers): readings, kanji and generated questions ---------- */
  const U = ["", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"], UK = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  const HUN = ["", "ひゃく", "にひゃく", "さんびゃく", "よんひゃく", "ごひゃく", "ろっぴゃく", "ななひゃく", "はっぴゃく", "きゅうひゃく"];
  const THO = ["", "せん", "にせん", "さんぜん", "よんせん", "ごせん", "ろくせん", "ななせん", "はっせん", "きゅうせん"];
  const below = n => THO[Math.floor(n / 1000)] + HUN[Math.floor(n / 100) % 10] + (Math.floor(n / 10) % 10 ? U[Math.floor(n / 10) % 10].replace("いち", "") + "じゅう" : "") + U[n % 10];
  C.numKana = n => n >= 10000 ? below(Math.floor(n / 10000)) + "まん" + below(n % 10000) : below(n);
  /* Romaji for kana in parts, spaced like the phrase romaji (particles を as o, は as wa), first letter capitalised. */
  C.romajiParts = (parts, cap) => { const r = parts.map((k, i) => k === "を" ? "o" : k === "は" && i > 0 ? "wa" : C.romaji(k)).join(" "); return cap ? r.charAt(0).toUpperCase() + r.slice(1) : r; };
  const belowK = n => [[1000, "千"], [100, "百"], [10, "十"]].reduce((a, [v, k]) => { const d = Math.floor(n / v) % 10; return a + (d ? (d === 1 ? "" : UK[d]) + k : ""); }, "") + UK[n % 10];
  C.numKanji = n => n >= 10000 ? (Math.floor(n / 10000) === 1 ? "一" : belowK(Math.floor(n / 10000))) + "万" + belowK(n % 10000) : belowK(n);
  const comma = n => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
  C.hourKana = h => ({ 4: "よじ", 7: "しちじ", 9: "くじ" })[h] || C.numKana(h) + "じ";
  const TSU = ["", "ひとつ", "ふたつ", "みっつ", "よっつ", "いつつ", "むっつ", "ななつ", "やっつ", "ここのつ", "とお"];
  const NIN = { 1: "ひとり", 2: "ふたり", 4: "よにん" };
  // a price-like amount: 2 to 5 digits, usually two significant digits then zeros, sometimes ending in 80 or 98
  const price = r => { const d = C.int(r, 2, 5), n = (C.int(r, 1, 9) * 10 + C.int(r, 0, 9)) * Math.pow(10, d - 2);
    return d >= 3 && r() < 0.25 ? Math.floor(n / 100) * 100 + [80, 98][C.int(r, 0, 1)] : n; };
  /* ---------- sentence patterns (§2, Patterns) ---------- */
  /* A count: n with a counter (つ, 杯, 本, 個, 枚, 人), written as Japan writes it (2杯) or in kanji (二杯), and its reading. */
  C.count = (ctr, n) => {
    const seg = ctr === "つ" ? null : ctr === "人" ? peopleSeg(n) : CTR[ctr] ? C.countSegs(ctr, n)[0] : regular("g08", n, "まい", "枚")[0];
    return { forms: [n + ctr, C.numKanji(n) + ctr], reading: seg ? seg.kana : TSU[n], n, ctr, seg };
  };
  /* One question from a pattern: the slots filled from the given nouns (taught, weakest first; one of the first four is
     picked) and a fresh count, with one slot as the cloze target. Any counter the noun takes is right for the count. */
  C.frameInstance = (f, seed, nouns, wordFor) => {
    const r = C.rng(seed), out = { ...f, inst: true };
    if (f.frame === "order") {
      // the answer always uses the thing's usual counter when ordering (its first); the others it takes are accepted too
      const pool = nouns.slice(0, 4), noun = pool[C.int(r, 0, pool.length - 1)], ctr = noun.counters[0];
      const c = C.count(ctr, C.int(r, 1, ctr === "つ" ? 5 : 4)), alts = noun.counters.filter(x => x !== ctr).map(x => C.count(x, c.n));
      const nounJp = noun.jp, countWord = wordFor(c.forms[1]);
      Object.assign(out, { chunks: [nounJp, "を", c.forms[0], "ください"], chunkKana: [noun.readings[0], "を", c.reading, "ください"],
        chunkEn: [noun.en.toLowerCase() === "this" ? "this one" : noun.en, "(object marker)", c.n + " (" + ctr + ")", "please (give me)"],
        chunkItem: [noun.id, null, countWord ? countWord.id : null, null], blanks: [0, 2], slots: [0, 2], target: [0, 2][C.int(r, 0, 1)], ask: "both", segAt: { 2: c.seg },
        chunkAlts: { 2: [[c.forms[1], c.reading], ...alts.flatMap(x => x.forms.map(f2 => [f2, x.reading]))] },
        en: (noun.jp === "これ" ? "This one" : noun.en) + " ×" + c.n + ", please." });
    } else if (f.frame === "party") {
      const c = C.count("人", C.int(r, 1, 8)), w = wordFor(c.forms[1]);
      Object.assign(out, { chunks: [c.forms[0], "です"], chunkKana: [c.reading, "です"], chunkEn: [c.n === 1 ? "1 person" : c.n + " people", "is"],
        chunkItem: [w ? w.id : null, null], blanks: [0], slots: [0], target: 0, segAt: { 0: c.seg },
        chunkAlts: { 0: [[c.forms[1], c.reading], ...(c.n === 7 ? c.forms.map(f2 => [f2, "しちにん"]) : [])] },
        en: c.n === 1 ? "Just me (one person)." : "There are " + c.n + " of us." });
    } else throw new Error("unknown pattern " + f.frame);
    out.jp = out.chunks.join(""); out.forms = [out.jp]; out.readings = [out.chunkKana.join("")]; out.romaji = [C.romajiParts(out.chunkKana, true)];
    out.meanings = [out.en.toLowerCase()];
    return out;
  };
  /* A grammar question's sentence (§2 Grammar): one of the given phrases that uses the particle, chosen by the seed, with
     the particle's chunk as the blank. Phrases where another particle would also be right (は or が before あります) are
     skipped, so every question has one answer. Returns null when no phrase uses it. */
  C.grammarUses = (point, phrases) => phrases.filter(p => p.chunks && p.chunks.some((c, i) => c === point.jp && i < p.chunks.length - 1 && !C.particleAlts(p, i).length));
  C.grammarInstance = (point, seed, phrases) => {
    const uses = C.grammarUses(point, phrases); if (!uses.length) return null;
    const p = uses[C.int(C.rng(seed), 0, uses.length - 1)], at = p.chunks.findIndex((c, i) => c === point.jp && i < p.chunks.length - 1);
    return { ...point, inst: true, src: p.id, sentence: p.jp, en: p.en, role: point.en, chunks: p.chunks, chunkKana: p.chunkKana, chunkEn: p.chunkEn, blankAt: at };
  };
  /* Other particles that are also right in a phrase's chunk i: が or は before あります/います (and their questions). */
  C.particleAlts = (p, i) => {
    const c = p.chunks[i], next = p.chunks[i + 1] || "";
    return (c === "は" || c === "が") && /^(あります|ありますか|ありません|います|いますか|いません)/.test(next) ? [c === "は" ? "が" : "は"] : [];
  };
  /* ---------- verb and adjective forms (learning.md §2, Forms) ----------
     A form is built from the dictionary form by rule. `c` is the verb's kind: "る" (drop る), "う" (the last sound moves), or
     "irr" (する, 来る). All functions work on the kanji and the kana spelling alike, since only the kana ending changes. */
  const ROW = { う: "わいえ", く: "かきけ", ぐ: "がぎげ", す: "さしせ", つ: "たちて", ぬ: "なにね", ぶ: "ばびべ", む: "まみめ", る: "らりれ" };
  const TE = { う: "って", つ: "って", る: "って", む: "んで", ぶ: "んで", ぬ: "んで", く: "いて", ぐ: "いで", す: "して" };
  const cut = w => w.slice(0, -1), end = w => w.slice(-1);
  const stem = (w, c, i) => c === "る" ? cut(w) : cut(w) + ROW[end(w)][i];
  // [kanji, kana] of する and 来る by stem: before ます, て, ない, ば
  const irr = (jp, kana, at) => jp === "来る" ? [{ i: "来", te: "来て", a: "来", ba: "来れ" }[at], { i: "き", te: "きて", a: "こ", ba: "くれ" }[at]] : [jp, kana].map(x => x.slice(0, -2) + { i: "し", te: "して", a: "し", ba: "すれ" }[at]);
  const verbBase = (v, at) => {
    const { jp } = v, kana = v.readings[0], c = v.verb;
    if (c === "irr") return irr(jp, kana, at);
    if (at === "te") return [jp, kana].map(x => c === "る" ? cut(x) + "て" : cut(x) + (jp === "行く" ? "って" : TE[end(x)]));
    if (at === "ba") return [jp, kana].map(x => c === "る" ? cut(x) + "れ" : stem(x, c, 2));
    return [jp, kana].map(x => stem(x, c, at === "a" ? 0 : 1));
  };
  /* Every form: what it is built on (at), what is added, its English from the verb's words, and which words take it. */
  const V = w => !!w.verb, ACT = w => !!w.verb && w.act, ADJ = w => w.adj, EQ = w => !!w.eq;
  C.FORMS = {
    desu: { on: EQ, add: "です", goal: w => "It's " + w.eq + "." },
    ka: { on: w => EQ(w) || ACT(w), goal: w => w.eq ? "Is it " + w.eq + "?" : "Will you " + w.v[0] + "?" },
    masu: { on: V, at: "i", add: "ます", goal: w => w.state ? w.v[0] + "s" : "will " + w.v[0] },
    masen: { on: V, at: "i", add: "ません", goal: w => w.state ? "doesn't " + w.v[0] : "won't " + w.v[0] },
    mashita: { on: V, at: "i", add: "ました", goal: w => w.v[1] },
    tai: { on: ACT, at: "i", add: "たい", goal: w => "want to " + w.v[0] },
    mashou: { on: ACT, at: "i", add: "ましょう", goal: w => "let's " + w.v[0] },
    can: { on: w => ACT(w) && w.verb !== "irr", goal: w => "can " + w.v[0] },
    te: { on: ACT, at: "te", add: "", after: "ください", goal: w => "Please " + w.v[0] + "." },
    teiru: { on: w => V(w) && !!w.v[2], at: "te", add: "います", goal: w => "is " + w.v[2] },
    temo: { on: ACT, at: "te", add: "もいいですか", goal: w => "May I " + w.v[0] + "?" },
    temorau: { on: ACT, at: "te", add: "もらえますか", goal: w => "Could you " + w.v[0] + " for me?" },
    naide: { on: ACT, at: "a", add: "ないで", after: "ください", goal: w => "Please don't " + w.v[0] + "." },
    nakute: { on: ACT, at: "a", add: "なくて", after: "大丈夫です", goal: w => "No need to " + w.v[0] + "." },
    ba: { on: ACT, at: "ba", add: "ば", goal: w => "if I " + w.v[0] },
    ku: { on: ADJ, add: "く", after: "なります", goal: w => "gets " + w.en.toLowerCase() },
    katta: { on: ADJ, add: "かったです", goal: w => "It was " + w.en.toLowerCase() + "." },
  };
  const DROP = w => w.verb === "る" ? `${w.jp} is a る-verb: drop る` : null;
  /* A word in a form: spellings, its rule case (k), why it looks like that, and the mistakes the rule invites (in kana). */
  C.conj = (w, form) => {
    const f = C.FORMS[form], jp = w.jp, kana = w.readings[0], l = end(kana), mk = (p, k, why, slips, alts) => {
      const right = p[1]; return { jp: p[0], kana: right, k, why, alts: alts || [], slips: [...new Set(slips)].filter(x => x !== right && !(alts || []).includes(x)) }; };
    if (form === "desu") return mk([jp + "です", kana + "です"], "です", "です goes after a thing: it's that thing.", [kana + "ますか", kana + "ます", kana + "ですか"]);
    if (form === "ka") { if (w.eq) return mk([jp + "ですか", kana + "ですか"], "ですか", "か at the end makes it a question: です, ですか.", [kana + "です", kana + "ますか", kana + "ません"]);
      const m = C.conj(w, "masu"); return mk([m.jp + "か", m.kana + "か"], "ますか", "か at the end makes it a question: ます, ますか.", [m.kana, kana + "ですか", m.kana + "です"]); }
    if (w.adj) { const a = cut(jp), b = cut(kana); return form === "ku" ? mk([a + "く", b + "く"], "い", `${jp}: い becomes く.`, [kana + "く", b + "に", kana])
      : mk([a + "かったです", b + "かったです"], "い", `${jp}: い becomes かった.`, [kana + "でした", kana + "かったです", b + "くたです"], [b + "かった"]); }
    if (form === "can") { const r = w.verb === "る", p = [jp, kana].map(x => (r ? cut(x) + "られ" : stem(x, "う", 2)) + "ます");
      return mk(p, w.verb, r ? DROP(w) + ", add られます." : `${jp} is an う-verb: ${l} becomes ${ROW[l][2]}, then ます.`,
        r ? [cut(kana) + "ます", kana + "られます", cut(kana) + "りえます"] : [stem(kana, "う", 1) + "ます", stem(kana, "う", 1) + "られます", kana + "られます"], r ? [cut(kana) + "れます"] : []); }
    const p = verbBase(w, f.at).map(x => x + f.add), X = f.add, c = w.verb, irregular = `${jp} is irregular: ${verbBase(w, f.at)[1]}${X ? " + " + X : ""}.`;
    if (f.at === "te") {
      const k = c === "irr" ? "irregular" : c === "る" ? "る" : jp === "行く" ? "行く" : TE[l].replace("いで", "いて"), tail = X ? `, then ${X}` : "";
      const all = c === "る" ? [cut(kana) + "って", cut(kana) + "りて", kana + "て"] : c === "irr" ? [cut(kana) + "って", kana + "て", cut(kana) + "いて"] : [...["って", "んで", "いて", "して"].map(t => cut(kana) + t), stem(kana, "う", 1) + "て"];
      const why = { る: DROP(w) + ", add て", irregular: `${jp} is irregular: ${verbBase(w, "te")[1]}`, 行く: "行く is the one く-verb that takes って", って: `${jp}: う, つ and る become って`, んで: `${jp}: む, ぶ and ぬ become んで`, いて: `${jp}: く becomes いて${l === "ぐ" ? ", and ぐ becomes いで" : ""}`, して: `${jp}: す becomes して` }[k];
      return mk(p, k, why + tail + ".", all.map(x => x + X));
    }
    const i = { i: 1, a: 0, ba: 2 }[f.at], other = { i: [2, 0], a: [1, 2], ba: [1, 0] }[f.at];
    if (c === "irr") return mk(p, "irregular", irregular, [kana + X, cut(kana) + X, cut(kana) + "り" + X]);
    if (c === "る") return mk(p, "る", DROP(w) + `, add ${f.at === "ba" ? "れば" : X}.`, f.at === "ba" ? [cut(kana) + "ば", kana + "ば", cut(kana) + "りば"] : [kana + X, cut(kana) + "り" + X, cut(kana) + "ら" + X]);
    return mk(p, "う", `${jp} is an う-verb: ${l} becomes ${ROW[l][i]}, then ${X}.`, [kana + X, ...other.map(o => stem(kana, "う", o) + X), cut(kana) + X]);
  };
  /* One question on a form (learning.md §2, Forms): a word Mark knows, put into the form. Like a number rule, it draws the
     word whose rule case is shakiest. Returns null when he knows no word that takes the form. */
  C.formInstance = (pt, seed, words, mem) => {
    const f = C.FORMS[pt.form], r = C.rng(seed), fit = words.filter(f.on); if (!fit.length) return null;
    const one = () => { const w = fit[C.int(r, 0, fit.length - 1)]; return { w, x: C.conj(w, pt.form) }; }, all = [one()];
    if (mem && r() >= 0.34) for (let i = 0; i < 12; i++) all.push(one());
    const need = d => C.need({ o: pt.id, k: d.x.k }, mem), { w, x } = all.reduce((a, b) => need(b) > need(a) ? b : a);
    const goal = f.goal(w), means = [...new Set(Object.keys(C.FORMS).filter(k => k !== pt.form && C.FORMS[k].on(w) && k !== "nakute").map(k => C.FORMS[k].goal(w)))].filter(m => m !== goal);
    while (means.length < 3) means.push(["Where is " + (w.eq || "it") + "?", "Not " + (w.eq || w.en.toLowerCase()) + ".", "Only " + (w.eq || w.en.toLowerCase()) + "."][means.length]);
    return { ...pt, inst: true, jp: x.jp, word: { id: w.id, jp: w.jp, kana: w.readings[0], en: w.en }, goal, en: goal, after: f.after || "", why: x.why, means,
      forms: [x.jp, ...(x.alts || []).filter(a => a === x.kana)], readings: [x.kana, ...x.alts, ...(pt.form === "tai" ? [x.kana + "です"] : [])], romaji: [C.romaji(x.kana)],
      segs: [{ kana: x.kana, alts: [...x.alts, ...(pt.form === "tai" ? [x.kana + "です"] : [])], soft: [], slips: x.slips, kc: { o: pt.id, k: x.k } }], avail: [...new Set(fit.map(v => C.conj(v, pt.form).k))] };
  };

  /* ---------- what a phrase needs (learning.md §2, Known parts) ----------
     needs: ids of every word, rule and grammar point a phrase (or a form point) is made of. Nothing appears in a phrase before it
     has been taught. */
  C.taughtIds = cards => new Set(Object.values(cards).map(c => c.item));
  C.missing = (item, has, items, seen = new Set()) => {
    const out = [];
    for (const id of item.needs || []) { const n = items[id]; if (!n || has(id) || seen.has(id)) continue; seen.add(id); out.push(...C.missing(n, has, items, seen), n); }
    return out;
  };
  /* Phrases whose every part is known, or known but for one point (the one being taught). */
  C.readable = (phrases, has, items, except) => phrases.filter(p => p.needs && !p.retired && !p.frame && !C.missing(p, id => id === except || has(id), items).length);
  /* A phrase taught before its parts were waits until they are, unless it is already learned (in Review). */
  C.held = (card, items, has) => items[card.item].kind === "phrase" && card.state !== "review" && C.missing(items[card.item], has, items).length > 0;

  /* ---------- number patterns (learning.md §2, Numbers) ----------
     A number is said in segments, and each segment exercises one piece of knowledge (kc): a special case or the plain rule of
     a pattern item ({ o: item id, k: case }), or a fact with its own word ({ w: word }). Segments are graded one by one, so a
     miss counts only against the piece that was wrong, whichever question it came up in. */
  const STEM = { 1: ["いち", "いっ"], 3: ["さん", "さっ"], 4: ["よん", "よっ"], 6: ["ろく", "ろっ"], 8: ["はち", "はっ"], 10: ["じゅう", "じゅっ"] };
  // counters whose sound changes: plain reading, the first kana's h/p/b or k/g forms, special readings, and the rule they belong to
  const CTR = {
    本: { o: "nr1", base: "ほん", on: ["ほ", "ぽ", "ぼ"], at: { 1: "いっぽん", 3: "さんぼん", 6: "ろっぽん", 8: "はっぽん", 10: "じゅっぽん" }, en: n => n + (n === 1 ? " bottle" : " bottles") },
    杯: { o: "nr1", base: "はい", on: ["は", "ぱ", "ば"], at: { 1: "いっぱい", 3: "さんばい", 6: "ろっぱい", 8: "はっぱい", 10: "じゅっぱい" }, en: n => n + (n === 1 ? " glass" : " glasses") },
    分: { o: "nr1", base: "ふん", on: ["ふ", "ぷ", "ぶ"], at: { 1: "いっぷん", 3: "さんぷん", 4: "よんぷん", 6: "ろっぷん", 8: "はっぷん", 10: "じゅっぷん" }, en: n => n + (n === 1 ? " minute" : " minutes") },
    個: { o: "nr2", base: "こ", on: ["こ", "ご"], at: { 1: "いっこ", 6: "ろっこ", 8: "はっこ", 10: "じゅっこ" }, en: n => n + (n === 1 ? " piece" : " pieces") },
    階: { o: "nr2", base: "かい", on: ["か", "が"], at: { 1: "いっかい", 3: "さんがい", 6: "ろっかい", 8: "はっかい", 10: "じゅっかい" }, alt: { 3: "さんかい" }, en: n => "Floor " + n },
    回: { o: "nr2", base: "かい", on: ["か", "が"], at: { 1: "いっかい", 6: "ろっかい", 8: "はっかい", 10: "じゅっかい" }, en: n => n + (n === 1 ? " time" : " times") },
  };
  C.COUNTERS = { nr1: ["本", "杯", "分"], nr2: ["個", "階", "回"] };
  /* The special cases of each rule; every other number is its plain case. */
  C.CASES = { nr1: ["1", "3", "6", "8", "10", "4分"], nr2: ["1", "6", "8", "10"], g01: ["300", "600", "800", "3000", "8000", "10000"], g02: ["4"] };
  const seven = k => /なな(?!じゅう|ひゃく|せん|まん|つ)/.test(k) ? [k.replace(/なな(?!じゅう|ひゃく|せん|まん|つ)/, "しち")] : [];
  const ju = k => /じゅっ/.test(k) ? [k.replace("じゅっ", "じっ")] : [];
  /* Wrong ways to say 1 to 10 with a sound-changing counter: each stem with each first sound. */
  C.soundSlips = (ctr, n) => {
    const c = CTR[ctr], right = [c.at[n] || U2(n) + c.base, (c.alt || {})[n]], out = [];
    for (const st of [...(STEM[n] || [U2(n)]), ...(STEM[n] ? [] : [U2(n) + "っ"])]) for (const on of c.on) out.push(st + on + c.base.slice(1));
    return out.filter(k => !right.includes(k));
  };
  const U2 = n => n === 10 ? "じゅう" : U[n];
  /* Segments for n with a counter. Over 10, the last digit (or the ten) decides the sound: 14分 is じゅう + よんぷん. */
  C.countSegs = (ctr, n) => {
    const c = CTR[ctr], u = n % 10 || 10, tens = n - u, pre = u === 10 ? (n > 10 ? U[n / 10] : "") : "";
    const key = ctr === "分" && u === 4 ? "4分" : c.at[u] && !(c.alt || {})[u] ? String(u) : "plain";
    const kana = pre + (c.at[u] || U2(u) + c.base), segs = u !== 10 && tens ? [{ kana: (tens === 10 ? "" : U[tens / 10]) + "じゅう", alts: [], soft: [], slips: [], kc: { o: "g01", k: "plain" } }] : [];
    const slips = C.soundSlips(ctr, u).map(k => pre + k);
    // 8 with the plain sound (はちほん) is also heard, so it is right, but it doesn't show the sound change is known
    const soft = u === 8 ? [pre + "はち" + c.base] : [];
    return [...segs, { kana, alts: [...seven(kana), ...ju(kana), ...(c.alt && c.alt[u] ? [pre + c.alt[u]] : [])], soft, slips: slips.filter(k => !soft.includes(k)), kc: { o: c.o, k: key }, n: u, ctr }];
  };
  /* Segments for a plain number: 万, 千, 百, tens and units. */
  C.numSegs = n => {
    const out = [], g = (k, kana, slips, more) => out.push({ kana, alts: [], soft: [], slips: slips || [], kc: { o: "g01", k }, ...more });
    const man = Math.floor(n / 10000), t = Math.floor(n / 1000) % 10, h = Math.floor(n / 100) % 10, d = Math.floor(n / 10) % 10, u = n % 10;
    if (man) g(man === 1 ? "10000" : "plain", below(man) + "まん", man === 1 ? ["まん"] : []);
    if (t) g(t === 3 ? "3000" : t === 8 ? "8000" : "plain", THO[t], t === 1 ? ["いちせん"] : t === 3 ? ["さんせん", "さっせん"] : t === 8 ? ["はちせん", "はちぜん", "はっぜん"] : t === 6 ? ["ろっせん"] : [], t === 1 ? { alts: man ? ["いっせん"] : [], slips: man ? ["いちせん"] : ["いちせん", "いっせん"] } : {});
    if (h) g(h === 3 ? "300" : h === 6 ? "600" : h === 8 ? "800" : "plain", HUN[h], h === 1 ? ["いちひゃく", "いっぴゃく"] : (h === 4 ? [U[h]] : STEM[h] || [U[h]]).flatMap(st => ["ひゃく", "びゃく", "ぴゃく"].map(x => st + x)).filter(k => k !== HUN[h]));
    if (d) g("plain", (d === 1 ? "" : U[d]) + "じゅう", d === 1 ? ["いちじゅう"] : []);
    if (u || !out.length) g("plain", n === 0 ? "ゼロ" : U[u], [], { join: !!d, alts: seven(U[u] || "") });
    return out;
  };
  const hourSeg = h => ({ kana: C.hourKana(h), alts: [], soft: [], slips: { 4: ["よんじ", "しじ"], 7: ["ななじ"], 9: ["きゅうじ"] }[h] || [], kc: { 4: 1, 7: 1, 9: 1 }[h] ? { w: C.numKanji(h) + "時" } : { o: "g03", k: "plain" } });
  const peopleSeg = n => { const kana = NIN[n] || C.numKana(n) + "にん"; return { kana, alts: seven(kana), soft: [], slips: { 1: ["いちにん"], 2: ["ににん"], 4: ["よんにん", "しにん"] }[n] || [], kc: NIN[n] ? { w: C.numKanji(n) + "人" } : { o: "g05", k: "plain" }, n, ctr: "人" }; };
  const regular = (o, n, unit, ctr) => { const ns = C.numSegs(n), l = ns[ns.length - 1]; return [...ns.slice(0, -1), { ...l, kana: l.kana + unit, alts: l.alts.map(a => a + unit), slips: [], kc: { o, k: "plain" }, ...(ctr && n <= 10 ? { n, ctr } : {}) }]; };
  /* One random draw of a pattern: what is written, its English and its segments. */
  const draw = (g, r) => {
    const W = (x, u) => [comma(x) + u, x + u, C.numKanji(x) + u]; let n;
    if (g === "sound") return null;
    if (g === "yen") { n = price(r); const ns = C.numSegs(n), l = ns[ns.length - 1];
      const segs = n % 10 === 4 ? [...ns.slice(0, -1), { ...l, kana: "よえん", alts: [], slips: ["よんえん", "しえん"], kc: { o: "g02", k: "4" } }] : [...ns, { kana: "えん", alts: [], soft: [], slips: [], kc: { o: "g02", k: "plain" } }];
      return { forms: W(n, "円"), en: "¥" + comma(n), segs }; }
    if (g === "number") { n = [C.int(r, 11, 99), C.int(r, 100, 999), C.int(r, 1000, 9999), C.int(r, 10000, 99999)][C.int(r, 0, 3)];
      if (n > 999 && r() < 0.6) n = Math.round(n / 100) * 100; return { forms: W(n, ""), en: comma(n), segs: C.numSegs(n) }; }
    if (g === "minutes") { n = C.int(r, 1, 59); return { forms: W(n, "分"), en: CTR.分.en(n), segs: C.countSegs("分", n) }; }
    if (g === "people") { n = C.int(r, 1, 10); return { forms: W(n, "人"), en: n === 1 ? "1 person" : n + " people", segs: [peopleSeg(n)] }; }
    if (g === "platform") { n = C.int(r, 1, 20); return { forms: W(n, "番線"), en: "Platform " + n, segs: regular("g07", n, "ばんせん") }; }
    if (g === "tickets") { n = C.int(r, 1, 10); return { forms: W(n, "枚"), en: n + (n === 1 ? " ticket" : " tickets") + " (flat things)", segs: regular("g08", n, "まい", "枚") }; }
    if (g === "time") {
      const h = C.int(r, 1, 12), m = [0, 30, C.int(r, 1, 59)][C.int(r, 0, 2)], K = C.numKanji(h);
      return { forms: m === 30 ? [h + "時半", K + "時半", h + "時30分", K + "時三十分"] : m ? [h + "時" + m + "分", K + "時" + C.numKanji(m) + "分"] : [h + "時", K + "時"], en: h + ":" + String(m).padStart(2, "0"),
        segs: [hourSeg(h), ...(m === 30 ? [{ kana: "はん", alts: ["さんじゅっぷん", "さんじっぷん"], soft: [], slips: [], kc: { o: "g03", k: "plain" } }] : m ? C.countSegs("分", m) : [])] };
    }
    throw new Error("unknown generator " + g);
  };
  const drawSound = (item, r) => {
    const ctr = C.COUNTERS[item.id][C.int(r, 0, 2)], cs = Object.keys(CTR[ctr].at).map(Number), plain = [2, 3, 4, 5, 7, 9].filter(x => !cs.includes(x));
    let n = r() < 0.7 ? cs[C.int(r, 0, cs.length - 1)] : plain[C.int(r, 0, plain.length - 1)];
    if (r() < 0.2) n += 10;
    return { forms: [n + ctr, C.numKanji(n) + ctr], en: CTR[ctr].en(n), segs: C.countSegs(ctr, n), ctr, n };
  };
  /* How much a piece needs practice: a special case missed last time, then one never right, then by past accuracy.
     Plain cases need little: regular numbers follow from the rule. mem(kc) gives its recent results, undefined when not tracked. */
  C.need = (kc, mem) => {
    const m = mem && mem(kc); if (!m) return 0.3;
    const last = m[m.length - 1], acc = m.length ? m.reduce((a, b) => a + b, 0) / m.length : 0;
    if (kc.k === "plain") return m.length && last < 1 ? 0.9 : 0.1;
    return !m.length ? 1.5 : last < 1 ? 2 : 1 - acc + 0.4 / m.length;
  };
  /* One question from a number pattern: of a dozen draws, the one whose segments most need practice, or one time in three the
     first draw, so plain numbers keep turning up among the special ones and no pattern shows in the answers. */
  C.instance = (item, seed, mem) => {
    const r = C.rng(seed), one = () => item.gen === "sound" ? drawSound(item, r) : draw(item.gen, r), all = [one()];
    if (mem && r() >= 0.34) for (let i = 0; i < 12; i++) all.push(one());
    const score = d => Math.max(...d.segs.map(x => C.need(x.kc, mem))), d = all.reduce((a, b) => score(b) > score(a) ? b : a);
    const readings = d.segs.reduce((a, g) => a.flatMap(x => [g.kana, ...g.alts, ...(g.soft || [])].map(k => x + k)), [""]);
    const ro = d.segs.reduce((a, g) => a + (a && !g.join ? " " : "") + C.romaji(g.kana), "");
    return { ...item, jp: d.forms[0], forms: [...new Set(d.forms)], readings, romaji: [ro], en: d.en, meanings: [d.en.toLowerCase()], segs: d.segs, ctr: d.ctr, n: d.n, inst: true };
  };
  /* Special cases of a rule a card hasn't had right yet, apart from those this question asks. */
  C.openCases = (item, card, inst) => (item.avail || C.CASES[item.id] || []).filter(k => !(card.cases && (card.cases[k] || []).includes(1)) && !(inst && inst.segs.some(g => g.kc.o === item.id && g.kc.k === k)));
  C.noteCase = (card, k, res) => { card.cases = { ...(card.cases || {}) }; card.cases[k] = [...(card.cases[k] || []), res === "right" ? 1 : res === "near" ? 0.5 : 0].slice(-5); return card; };
  /* What went wrong in one segment: the sound change, another counter, another number, or a near miss. */
  C.segError = (span, g) => {
    if (!span) return { err: ["missing"], near: false };
    if (g.slips.includes(span)) return { err: ["sound"], near: false };
    if (g.ctr) {
      const said = (c, n) => CTR[c] ? C.countSegs(c, n).map(x => x.kana).join("") : c === "人" ? peopleSeg(n).kana : c === "枚" ? C.numKana(n) + "まい" : "";
      for (const c of [...Object.keys(CTR), "人", "枚"]) if (c !== g.ctr && said(c, g.n) === span) return { err: ["counter"], near: false, other: c };
      if (span === TSU[g.n]) return { err: ["counter"], near: false, other: "つ" };
      for (let n = 1; n <= 10; n++) if (n !== g.n && said(g.ctr, n) === span) return { err: ["number"], near: false, other: String(n) };
    }
    const e = C.edits(span, g.kana);
    return e.dist === 1 && C.len(g.kana) >= 3 && !e.ops.includes("script") ? { err: [...new Set(e.ops)], near: true } : { err: ["other"], near: false };
  };
  C.cardId = (itemId, skill) => itemId + "." + skill;
  C.newCard = (item, skill, today) => ({ id: C.cardId(item.id, skill), item: item.id, kind: item.kind, skill, state: "learning",
    rung: 0, since: today, intro: today, last: null, miss: 0, lapseRun: 0, lapses: 0, n: 0, seen: 0, fsrs: null, conf: {}, recent: [], rv: C.RECENT_V });

  C.dueDay = c => c.state === "learning" ? (c.last ? C.addDays(c.last, 1) : C.addDays(c.intro, 1)) : C.day(c.fsrs.due);
  C.isDue = (c, today) => c.state !== "suspended" && c.last !== today && C.dueDay(c) <= today;

  /* Level (§2): 0 New, 1 Learning, 2 Familiar, 3 Known */
  C.LEVELS = ["New", "Learning", "Familiar", "Known"];
  /* Strength (§2 Item level): 0 to 1, how well an item is known now. A card's strength comes from its state (a Learning card by
     its rung, a Review card by its FSRS stability on a log scale, 21 days = full) and is cut by its recent first attempts
     (card.recent: 1 right, 0.5 near, 0 wrong, the last 10, unrated ones included), so misses show even before the schedule
     reacts. An item is as strong as its weakest card. */
  C.RECENT = 10;
  C.RECENT_V = 2; // how card.recent was built; cards with an older value are rebuilt from the logs
  C.cardStrength = c => {
    const base = c.state === "review" && c.fsrs ? 0.3 + 0.7 * Math.min(1, Math.log(1 + c.fsrs.stability) / Math.log(22)) : 0.1 + 0.08 * (c.rung || 0);
    const r = c.recent || [], acc = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 1;
    return base * (0.4 + 0.6 * acc);
  };
  const counted = cards => cards.filter(c => c && c.state !== "suspended" && !(c.skill === "h" && !c.seen));
  C.strength = cards => { const cs = counted(cards); return cs.length ? Math.min(...cs.map(C.cardStrength)) : 0; };
  /* Level label from strength: Learning below 0.4, Known from 0.97 (a 21-day stability with no recent misses). */
  C.level = cards => { if (!counted(cards).length) return 0; const s = C.strength(cards); return s < 0.4 ? 1 : s < 0.97 ? 2 : 3; };
  /* Rebuild card.recent from session logs (for cards from before it existed). In a session a card's answer counts when it is
     the first for that card, or follows a right answer; one right after a miss is the retry, which doesn't. */
  C.recentFrom = sessions => {
    const out = {};
    for (const s of [...sessions].sort((a, b) => (a.started || a.id || "") < (b.started || b.id || "") ? -1 : 1)) {
      const lastRes = {};
      for (const a of s.answers || []) {
        // an attempt above the step the card had reached says nothing about how well it was known
        if (a.before && a.before.state === "learning" && a.rung > a.before.rung && !a.place) continue;
        const res = C.resultOf(a.outcome === "shown" ? "wrong" : a.outcome);
        if (!(a.card in lastRes) || lastRes[a.card] === "right") out[a.card] = [...(out[a.card] || []), res === "right" ? 1 : res === "near" ? 0.5 : 0].slice(-C.RECENT);
        lastRes[a.card] = res;
      }
    }
    return out;
  };
  C.noteRecent = (card, res) => { card.recent = [...(card.recent || []), res === "right" ? 1 : res === "near" ? 0.5 : 0].slice(-C.RECENT); return card; };

  /* Apply a graded first attempt to a card (§3 Moving, §6). res: right | near | wrong.
     F is the scheduler: { empty(nowIso), next(fsrsCard, nowIso, rating, cardId) }. */
  C.apply = (card, item, res, today, now, F, q, norm) => {
    const c = JSON.parse(JSON.stringify(card)), top = C.ladder(item, c.skill).length - 1;
    c.seen = (c.seen || 0) + 1;
    if (c.last === today || c.intro === today) return { card: c, rated: false, rating: null, move: null };
    c.last = today; c.n = (c.n || 0) + 1;
    // a wrong whole-phrase answer: remember which blankable chunks it lacked, so a later cloze drills those (§3 Phrase cloze)
    if (res !== "right" && item.kind === "phrase" && !(q && q.blank != null)) c.weak = C.missedChunks(item, norm);
    let rating = null, move = null;
    if (c.state === "learning") {
      if (res === "right") {
        c.miss = 0;
        if (q && q.blank != null) { c.got = [...new Set([...(c.got || []), q.blank])].sort((a, b) => a - b); if (c.weak) c.weak = c.weak.filter(i => i !== q.blank); }
        if (c.since < today && !(q && q.left > 0)) {
          if (c.rung >= top) { c.fsrs = F.next(c.fsrs || F.empty(now), now, "Good", c.id); c.state = "review"; rating = "Good"; move = "graduate"; }
          else { c.rung++; c.since = today; move = "up"; }
        }
      } else if (res === "wrong") {
        c.miss++;
        if (c.miss >= 2) { if (c.rung > 0) { c.rung--; move = "down"; c.got = C.keptChunks(item, c.weak); } c.miss = 0; c.since = today; }
      }
    } else {
      rating = res === "right" ? "Good" : res === "near" ? "Hard" : "Again";
      c.fsrs = F.next(c.fsrs, now, rating, c.id);
      if (rating === "Again") {
        c.lapses++; c.lapseRun++; c.state = "relearning";
        if (c.lapseRun >= 2) { c.state = "learning"; c.rung = Math.max(0, top - 1); c.since = today; c.lapseRun = 0; c.miss = 0; c.got = C.keptChunks(item, c.weak); move = "down"; }
      } else { c.lapseRun = 0; c.state = "review"; }
    }
    return { card: c, rated: true, rating, move };
  };
  /* Placement (§7): right at the top rung enters Review rated Easy. */
  C.place = (item, skill, right, today, now, F, rating = "Easy") => {
    const c = C.newCard(item, skill, today);
    c.seen = 1; c.last = today; c.n = 1; c.intro = C.addDays(today, -1);
    if (right) { c.fsrs = F.next(F.empty(now), now, rating, c.id); c.state = "review"; c.rung = C.ladder(item, skill).length - 1; }
    return c;
  };

  /* ---------- distractors (§5) ---------- */
  C.optionText = (item, skill) => item.kind === "grammar" ? (skill === "r" ? item.en : item.jp) : C.isKanaKind(item.kind) ? (skill === "r" ? item.romaji[0] : item.jp) : item.kind === "kanji" ? item.readings[0]
    : skill === "s" ? (item.pos === "number" ? item.readings[0] : C.stripEnd(item.forms[0])) : C.stripEnd(item.en);
  C.signature = (item, skill) => {
    if (C.isKanaKind(item.kind)) return [item.kind, item.mark, item.size].join("|");
    if (item.kind === "kanji") return item.kind;
    if (item.kind === "word") return skill === "s" ? [C.script(item.forms[0]), !!item.loan, item.pos].join("|") : [item.pos, item.num || "1"].join("|");
    return skill === "s" ? [item.ending, item.register, item.sentence, item.polarity, C.hasKanji(item.forms[0])].join("|") : [item.sentence, item.polarity].join("|");
  };
  const lower = a => (a || []).map(x => C.norm(String(x).toLowerCase()));
  C.overlap = (a, b) => {
    const inter = (x, y) => x.some(v => y.includes(v));
    if (inter(lower(a.forms), lower(b.forms)) || inter(lower(a.readings).map(C.toHira), lower(b.readings).map(C.toHira))) return true;
    if (C.isKanaKind(a.kind)) return inter(a.romaji || [], b.romaji || []);
    if (inter(lower(a.meanings || [a.en]), lower(b.meanings || [b.en]))) return true;
    return !!(a.syn && a.syn === b.syn);
  };
  const lenTol = a => Math.max(1, Math.floor(0.2 * C.len(a)));
  C.lenOk = (a, d) => Math.abs(C.len(d) - C.len(a)) <= lenTol(a);
  const extremeOk = texts => {
    const L = texts.map(C.len), a = L[0], mx = Math.max(...L), mn = Math.min(...L);
    if (mx === mn) return true;
    const uniq = v => L.filter(x => x === v).length === 1;
    return !((a === mx && uniq(mx)) || (a === mn && uniq(mn)));
  };
  /* Options are drawn under the strictest rule set that can fill a question (§5 rule 10):
     signature and ±20% length, then signature and ±50% length, then any taught item of the same kind.
     Returns { options: [item ids in shown order], tier } or null when fewer than 2 distractors qualify at any tier. */
  const TIERS = [{ sig: true, tol: a => Math.max(1, Math.floor(0.2 * C.len(a))), extreme: true },
    { sig: true, tol: a => Math.max(2, Math.floor(0.5 * C.len(a))), extreme: true }, { sig: false, tol: null, extreme: false }];
  C.choice = (card, item, ctx, r) => {
    // a form: build it (the right form among the mistakes its rule invites) or read it (its meaning among the word's other forms)
    if (item.form) return item.segs ? { options: C.shuffle([item.id, ...C.shuffle(card.skill === "r" ? item.means : item.segs[0].slips, r).slice(0, 3).map(k => "~" + k)], r) } : null;
    // a sound question offers the right reading and ways of getting the sound change wrong; "~" marks an option that is not an item
    if (item.gen === "sound" && item.segs) {
      const g = item.segs[item.segs.length - 1], pre = item.segs.slice(0, -1).map(x => x.kana).join("");
      // one wrong option keeps the number's form and one the counter's, so neither half gives the answer away (§5)
      const pool = C.shuffle(g.slips, r), tail = k => k.slice(-CTR[g.ctr].base.length), head = k => k.slice(0, -CTR[g.ctr].base.length), got = [];
      for (const ok of [k => head(k) === head(g.kana), k => tail(k) === tail(g.kana), () => true]) { const k = pool.find(x => !got.includes(x) && ok(x)); if (k) got.push(k); }
      return { options: C.shuffle([item.id, ...got.map(k => "~" + pre + k)], r) };
    }
    // a grammar question offers the particle and the ones it is confused with (§2 Grammar)
    if (item.kind === "grammar") {
      const ids = [item.id, ...(item.confuse || []).map(jp => (ctx.list.find(o => o.kind === "grammar" && o.jp === jp) || {}).id).filter(Boolean)];
      return ids.length >= 2 ? { options: C.shuffle(ids, r) } : null;
    }
    const skill = card.skill, text = C.optionText(item, skill), sig = C.signature(item, skill), conf = card.conf || {};
    const base = ctx.list.filter(o => o.id !== item.id && !o.gen && !o.frame && !o.retired && o.kind === item.kind && ctx.taught.has(o.id) && !C.overlap(o, item));
    const tier = o => item.alike && o.alike === item.alike ? 0 : conf[o.id] ? 1 : o.topic === item.topic ? 2
      : (C.isKanaKind(item.kind) ? o.row === item.row || o.col === item.col : o.ending === item.ending) ? 3 : 4;
    const ranked = C.shuffle(base, r).sort((a, b) => tier(a) - tier(b));
    for (const [ti, T] of TIERS.entries()) {
      const seen = new Set([text]), uniq = [];
      for (const o of ranked) {
        const t = C.optionText(o, skill);
        if ((T.sig && C.signature(o, skill) !== sig) || (T.tol && Math.abs(C.len(t) - C.len(text)) > T.tol(text)) || seen.has(t)) continue;
        seen.add(t); uniq.push(o);
      }
      if (uniq.length < 2) continue;
      const want = Math.min(3, uniq.length);
      let pick = uniq.slice(0, want);
      const texts = p => [text, ...p.map(o => C.optionText(o, skill))];
      if (T.extreme && !extremeOk(texts(pick))) {
        let fixed = null;
        for (let i = want - 1; i >= 0 && !fixed; i--) for (const o of uniq.slice(want)) {
          const p = [...pick]; p[i] = o; if (extremeOk(texts(p))) { fixed = p; break; }
        }
        if (!fixed && want === 3) { for (let i = 0; i < 3 && !fixed; i++) { const p = pick.filter((_, j) => j !== i); if (extremeOk(texts(p))) fixed = p; } }
        if (!fixed) continue;
        pick = fixed;
      }
      return { options: C.shuffle([item.id, ...pick.map(o => o.id)], r), tier: ti };
    }
    return null;
  };

  /* ---------- typed grading (§4) ---------- */
  const SMALL = "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ", BIG = "あいうえおつやゆよわアイウエオツヤユヨワ";
  const VOWEL = "あいうえおアイウエオー", PART = [["は", "わ"], ["を", "お"], ["へ", "え"]];
  const base = ch => ch.normalize("NFD").replace(/[゙゚]/g, "");
  const kindOfSub = (x, y) => {
    if (PART.some(([a, b]) => (x === a && y === b) || (x === b && y === a))) return "particle";
    if (C.toHira(x) === C.toHira(y)) return "script";
    if (base(x) === base(y)) return "voicing";
    const sx = SMALL.indexOf(x), sy = SMALL.indexOf(y);
    if ((sx >= 0 && BIG[sx] === y) || (sy >= 0 && BIG[sy] === x)) return "small";
    if (x === "ー" || y === "ー") return "long";
    return "other";
  };
  const kindOfIndel = ch => "っッ".includes(ch) ? "gemination" : VOWEL.includes(ch) ? "long" : "んン".includes(ch) ? "n" : "other";
  /* Damerau-Levenshtein with the edit list, for tagging near misses. */
  C.edits = (a, b) => {
    a = [...a]; b = [...b];
    const n = a.length, m = b.length, d = [];
    for (let i = 0; i <= n; i++) { d[i] = [i]; }
    for (let j = 0; j <= m; j++) d[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    const ops = []; let i = n, j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) { i--; j--; continue; }
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] && d[i][j] === d[i - 2][j - 2] + 1) { ops.push("other"); i -= 2; j -= 2; continue; }
      if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + 1) { ops.push(kindOfSub(a[i - 1], b[j - 1])); i--; j--; continue; }
      if (i > 0 && d[i][j] === d[i - 1][j] + 1) { ops.push(kindOfIndel(a[i - 1])); i--; continue; }
      ops.push(kindOfIndel(b[j - 1])); j--;
    }
    return { dist: d[n][m], ops: ops.reverse() };
  };
  /* Targets for a question: the full item, or one phrase chunk on the cued rung. */
  C.targets = (item, q) => {
    if (q.blank == null) return { forms: item.forms, readings: item.readings };
    const alt = (item.chunkAlts && item.chunkAlts[q.blank]) || [];
    return { forms: [item.chunks[q.blank], ...alt.map(a => a[0])], readings: [item.chunkKana[q.blank], ...alt.map(a => a[1])] };
  };
  /* Grade a typed answer. Returns { outcome, err, other, norm, expect }.
     outcome: exact | variant | near | wrong | unlisted | keyboard | empty */
  C.grade = (item, card, q, raw, ctx) => {
    if (q.format === "free" && C.isKanaKind(item.kind)) {
      const a = C.normRomaji(raw);
      if (!a) return { outcome: "empty" };
      if (item.romaji.includes(a)) return { outcome: a === item.romaji[0] ? "exact" : "variant", norm: a, err: [] };
      const other = ctx.list.find(o => o.kind === item.kind && o.romaji.includes(a));
      return { outcome: "wrong", norm: a, err: [], other: other && other.id };
    }
    let a = C.norm(raw);
    if (!a) return { outcome: "empty" };
    if (C.hasLatin(a)) return { outcome: "keyboard", norm: a };
    const t = C.targets(item, q), forms = t.forms.map(C.norm), reads = t.readings.map(C.norm);
    // a number's written form (3,500円) is accepted, since the keyboard converts the reading to it
    // a sound rule is about the reading, so it has to be typed in kana
    if (item.gen === "sound" && !C.isKana(a)) return { outcome: "kana", norm: a };
    if (forms.includes(a)) return { outcome: a === forms[0] ? "exact" : "variant", norm: a, err: [] };
    if (/[0-9]/.test(a)) return { outcome: "digits", norm: a };
    if (q.cue && !C.matchAny(a, forms, reads) && C.matchAny(q.cue + a, forms, reads)) a = q.cue + a;
    const m = C.matchAny(a, forms, reads);
    // a form typed with its kanji is judged by its kana
    if (item.form && !m && item.word && C.hasKanji(a)) { let k = 0; const { jp, kana } = item.word; while (k < jp.length && k < kana.length && jp[jp.length - 1 - k] === kana[kana.length - 1 - k]) k++;
      const root = jp.slice(0, jp.length - k); if (root && a.startsWith(root)) a = kana.slice(0, kana.length - k) + a.slice(root.length); }
    if (item.segs && q.blank == null && C.isKana(a)) {
      const res = C.gradeParts(a, item.segs.map((g, i) => ({ i, form: g.kana, forms: [g.kana], reads: [g.kana, ...g.alts, ...(g.soft || [])], seg: g })));
      const wrong = res.filter(p => !p.ok);
      if (m) return { outcome: a === reads[0] ? "exact" : "variant", norm: a, err: [], parts: wrong.length ? undefined : res };
      return { outcome: wrong.every(p => p.near) && wrong.length < 3 ? "near" : "wrong", norm: a, err: [...new Set(wrong.flatMap(p => p.err))], parts: res, expect: reads[0] };
    }
    if (m) { const ps = C.phraseParts(item, q); // every part of a right phrase is right, and is credited so
      return { outcome: m === 1 && (a === forms[0] || a === reads[0]) ? "exact" : "variant", norm: a, err: [], ...(ps ? { parts: C.gradeParts(a, ps).map(p => ({ ...p, ok: true })) } : {}) }; }
    // a phrase is graded part by part, so feedback names only the parts that were wrong (§4 Parts)
    const parts = C.phraseParts(item, q);
    if (parts) {
      const res = C.gradeParts(a, parts), wrong = res.filter(p => !p.ok);
      if (!wrong.length) return { outcome: "variant", norm: a, err: [], parts: res };
      const near = wrong.every(p => p.near) && wrong.length <= Math.max(1, Math.floor(C.len(reads[0]) / 6));
      return { outcome: near ? "near" : "wrong", norm: a, err: [...new Set(wrong.flatMap(p => p.err))], parts: res, expect: reads[0] };
    }
    if (C.isKana(a) && reads.some(r => C.toHira(r) === C.toHira(a))) return { outcome: "wrong", norm: a, err: ["script"] };
    const other = q.blank == null && ctx.list.find(o => o.id !== item.id && !o.gen && !C.isKanaKind(o.kind)
      && (o.forms.map(C.norm).includes(a) || o.readings.map(C.norm).includes(a)));
    if (other) return { outcome: "wrong", norm: a, err: [], other: other.id };
    if (C.hasKanji(a)) return { outcome: "unlisted", norm: a, err: [] };
    if (C.isKana(a)) {
      let best = null;
      for (const r of reads) {
        if (C.len(r) < 3) continue;
        const e = C.edits(a, r);
        if (e.dist <= 1 && !e.ops.includes("script") && (!best || e.dist < best.dist)) best = { ...e, r };
      }
      if (best) return { outcome: "near", norm: a, err: [...new Set(best.ops)], expect: best.r };
    }
    return { outcome: "wrong", norm: a, err: [] };
  };
  /* Mixed script (§4 Input): an answer matches a written form when each kanji is either typed as itself or replaced by its
     part of the reading, and every kana is typed in the form's own script (katakana stays katakana). Within a word too:
     電しゃ matches 電車/でんしゃ. Returns 1 for the first form, 2 for another, 0 for none. */
  const NOSTART = "ゃゅょぁぃぅぇぉっーんャュョァィゥェォッン";
  C.mixMatch = (a, form, reading) => {
    const A = [...a], Fm = [...form], R = [...reading], memo = new Map();
    const go = (i, j, k) => {
      if (i === Fm.length) return j === R.length && k === A.length;
      const key = i * 4096 + j * 64 + k; if (memo.has(key)) return memo.get(key);
      let ok = false;
      if (KANJI.test(Fm[i])) {
        for (let L = 1; !ok && L <= 4 && j + L <= R.length; L++) {
          if (L && NOSTART.includes(R[j])) break;
          if (A[k] === Fm[i] && go(i + 1, j + L, k + 1)) ok = true;
          else if (A.slice(k, k + L).join("") === R.slice(j, j + L).join("") && go(i + 1, j + L, k + L)) ok = true;
        }
      } else ok = A[k] === Fm[i] && (R[j] === Fm[i] || C.toHira(R[j] || "") === C.toHira(Fm[i])) && go(i + 1, j + 1, k + 1);
      memo.set(key, ok); return ok;
    };
    return go(0, 0, 0);
  };
  /* Furigana (design.md, Furigana): a written form as segments { t } (kana and signs) and { t, r } (kanji with the reading above).
     Kana in the form anchors the reading. A run of kanji is split kanji by kanji when known (kanji -> readings) allows exactly
     one split; otherwise, as for 大人 (おとな), the run carries its reading whole. No segments when the reading doesn't fit. */
  C.furigana = (form, reading, known = {}) => {
    const runs = String(form).match(/[㐀-䶿一-鿿豈-﫿々〆]+|[^㐀-䶿一-鿿豈-﫿々〆]+/g) || [], R = String(reading), same = (x, y) => C.toHira(x) === C.toHira(y);
    const fit = (i, at) => {
      if (i === runs.length) return at === R.length ? [] : null;
      const t = runs[i];
      if (!KANJI.test(t)) { const rest = same(R.slice(at, at + t.length), t) && fit(i + 1, at + t.length); return rest ? [{ t }, ...rest] : null; }
      for (let n = t.length; at + n <= R.length; n++) { const rest = fit(i + 1, at + n); if (rest) return [{ t, r: R.slice(at, at + n) }, ...rest]; }
      return null;
    };
    const split = ({ t, r }) => {
      const ks = [...t], all = [];
      const go = (i, at, out) => { if (i === ks.length) { if (at === r.length) all.push(out); return; }
        for (const x of known[ks[i]] || []) if (r.startsWith(x, at)) go(i + 1, at + x.length, [...out, { t: ks[i], r: x }]); };
      if (ks.length > 1) go(0, 0, []);
      return all.length === 1 ? all[0] : [{ t, r }];
    };
    const segs = fit(0, 0);
    return segs ? segs.flatMap(g => g.r ? split(g) : [g]) : null;
  };
  C.matchAny = (a, forms, reads) => {
    for (const [fi, f] of forms.entries()) if (f === a || reads.some(r => C.mixMatch(a, f, r))) return fi === 0 ? 1 : 2;
    return reads.includes(a) ? (a === reads[0] ? 1 : 2) : 0;
  };
  /* A phrase's parts: its chunks, each with the forms that count as right (the other request ending too, where both work). */
  C.phraseParts = (item, q) => {
    if (item.kind !== "phrase" || !item.chunks || (q && q.blank != null)) return null;
    const n = item.chunks.length;
    return item.chunks.map((c, i) => {
      const alt = (item.chunkAlts && item.chunkAlts[i]) || [];
      const forms = [c, ...C.particleAlts(item, i), ...alt.map(a => a[0])], reads = [item.chunkKana[i], ...C.particleAlts(item, i), ...alt.map(a => a[1])];
      if (i === n - 1 && item.ask === "both") { const o = c === "ください" ? ["お願いします", "おねがいします"] : ["ください", "ください"]; forms.push(o[0]); reads.push(o[1]); }
      return { i, form: c, forms: forms.map(C.norm), reads: reads.map(C.norm) };
    });
  };
  const PARTICLES = ["は", "が", "を", "に", "で", "へ", "の", "と", "も", "から", "まで", "か"];
  C.isParticle = s => PARTICLES.includes(s);
  /* Split a typed phrase across its parts: as many parts right as possible, the rest given the closest leftover text.
     Each part comes back with ok, what was typed for it, and for a wrong part its error types and whether it is a near miss. */
  C.gradeParts = (a, parts) => {
    const A = [...a], n = parts.length, m = A.length, best = [];
    const okAt = (p, s) => C.matchAny(s, p.forms, p.reads) > 0;
    for (let c = n; c >= 0; c--) { best[c] = []; for (let k = m; k >= 0; k--) {
      if (c === n) { best[c][k] = k === m ? { score: 0 } : null; continue; }
      let top = null;
      for (let L = 0; k + L <= m; L++) {
        const nx = best[c + 1][k + L]; if (!nx) continue;
        const span = A.slice(k, k + L).join(""), ok = L > 0 && okAt(parts[c], span);
        const cost = ok ? 0 : C.edits(C.toHira(span), C.toHira(parts[c].reads[0])).dist;
        const score = nx.score + (ok ? 1000 : 0) - cost;
        if (!top || score > top.score) top = { score, L, ok, span };
      }
      best[c][k] = top;
    } }
    const out = []; let k = 0;
    for (let c = 0; c < n; c++) {
      const st = best[c][k], p = parts[c];
      const r = { i: p.i, part: p.form, typed: st.span, ok: st.ok, expect: p.reads[0] };
      if (!st.ok) Object.assign(r, C.partError(st.span, p));
      out.push(r); k += st.L;
    }
    return out;
  };
  /* What is wrong with one part: missing, another particle (a grammar error), the right kana in the wrong script, or a near miss. */
  C.partError = (span, p) => {
    if (p.seg) return C.segError(span, p.seg);
    if (!span) return { err: ["missing"], near: false };
    const exp = p.reads[0];
    if (C.isParticle(p.form) && C.isParticle(span)) return { err: ["grammar"], near: false, other: span };
    if (C.isKana(span) && C.toHira(span) === C.toHira(exp)) return { err: ["script"], near: false };
    const e = C.edits(span, exp);
    if (e.dist === 1 && !e.ops.includes("script") && (C.len(exp) >= 3 || e.ops.includes("particle"))) return { err: [...new Set(e.ops)], near: true };
    return { err: ["other"], near: false };
  };
  C.resultOf = outcome => outcome === "exact" || outcome === "variant" || outcome === "adjudicated" ? "right" : outcome === "near" ? "near" : "wrong";

  /* ---------- questions ---------- */
  /* Build the question for an ask step. Returns null when the card cannot be asked now. */
  C.question = (card, item, ctx, r, opts = {}) => {
    const lad = C.ladder(item, card.skill);
    let rung = opts.top ? lad.length - 1 : Math.min(card.rung, lad.length - 1);
    let format = lad[rung];
    if (format === "choose") {
      const ch = C.choice(card, item, ctx, r) || C.choice(card, item, ctx, C.rng(C.hash(card.id)));
      if (ch) return { format, rung, options: ch.options, ...(item.kind === "grammar" && card.skill === "s" ? { blank: item.blankAt } : {}) };
      return null; // too few taught items to choose among: it waits, never skips ahead to typing
    }
    const q = { format, rung };
    // a rule is learned only once each of its special cases has been right
    if (item.segs && (item.avail || C.CASES[item.id]) && rung === lad.length - 1) q.left = C.openCases(item, card, item).length;
    if (item.kind === "grammar") q.blank = item.blankAt;
    if (format === "cued") {
      if (item.frame) { q.blank = item.target; q.left = 0; }
      else if (item.kind === "phrase") { const need = C.clozeNeed(card, item, ctx); q.blank = need.length ? need[0] : item.blanks[(card.n || 0) % item.blanks.length]; q.left = Math.max(0, need.length - 1); }
      else { const k = [...item.readings[0]]; q.cue = k[0]; q.boxes = k.length - 1; }
    }
    return q;
  };

  /* Phrase blanks still to recall on the Cued rung (§3): not yet recalled on this card, and not a word already in Review.
     Parts with no known word come first, so the cloze tests what is new rather than what the frame gives away. */
  /* Blankable chunks a typed whole-phrase answer lacks; null when there is no typed answer to judge. */
  C.missedChunks = (item, norm) => {
    if (!norm || !item.chunks) return null;
    const parts = C.phraseParts(item, {}); if (!parts) return null;
    const res = C.gradeParts(C.norm(norm), parts);
    return item.blanks.filter(i => !res[i].ok);
  };
  /* After falling back to the Cued rung, chunks the failed answer got right count as recalled, so the cloze drills the misses. */
  C.keptChunks = (item, weak) => weak && weak.length ? item.blanks.filter(i => !weak.includes(i)) : [];
  C.clozeNeed = (card, item, ctx) => {
    const got = card.got || [], ci = item.chunkItem || [], cards = ctx.cards || {}, weak = card.weak || [];
    const known = id => id && ["s", "r"].every(s => (cards[C.cardId(id, s)] || {}).state === "review");
    const taught = id => id && ctx.taught && ctx.taught.has(id);
    return item.blanks.filter(i => !got.includes(i) && !known(ci[i])).map((i, k) => [i, weak.includes(i) ? -1 : taught(ci[i]) ? 1 : 0, k]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
  };
  /* A card can be asked when its own step can be: a typed step always, a Choose step once its choices can be built from
     taught items (§5 rule 3). Number, form and grammar questions build their own choices.
     ctx: { list, taught: Set of taught item ids } */
  C.askable = (card, item, ctx) => C.ladder(item, card.skill)[Math.min(card.rung || 0, C.ladder(item, card.skill).length - 1)] !== "choose" || item.kind === "grammar" || !!item.gen
    || !!C.choice(card, item, ctx, C.rng(C.hash(card.id)));
  /* Readiness (learning.md §3, Readiness): why a question must not be asked, or an empty list. run.js checks every question with
     this just before it is shown, whatever mode planned it. */
  C.audit = (step, q, item, card, items, has) => {
    const why = [], own = items[item.id], open = step.place || step.check;
    if (!own || !C.skillsOf(own).includes(step.card.slice(step.card.lastIndexOf(".") + 1))) why.push("not in use");
    if (!card && !open) why.push("never taught");
    if (card && !open && q.rung > card.rung) why.push("step " + q.rung + " asked, step " + card.rung + " reached");
    if (card && !open && C.held(card, items, has)) why.push("made of untaught parts");
    if (item.src && C.missing(items[item.src], has, items).length) why.push("sentence has untaught parts");
    if (item.word && !has(item.word.id)) why.push("untaught word");
    if (q.format === "choose") {
      const shown = q.options.map(o => o[0] === "~" ? o.slice(1) : item.segs && o === item.id ? (item.form && step.card.endsWith(".r") ? item.goal : item.readings[0]) : C.optionText(items[o], step.card.slice(step.card.lastIndexOf(".") + 1)));
      if (q.options.filter(o => o === item.id).length !== 1) why.push("not exactly one right option");
      if (q.options.length < 2) why.push("nothing to choose between");
      if (new Set(shown).size !== shown.length) why.push("two options look the same");
    }
    return why;
  };

  /* ---------- session plan (§7) ---------- */
  C.DEFAULTS = { retention: 0.9, maxInterval: 365, sessionAnswers: 40, reviewCap: 30, newPerSession: 5, newPerDay: 0, kanaPerSession: 3, kataGate: 0 };
  /* ctx: { list, items, cards, today, now, seed, cfg, audio, placements, R(card) } */
  C.plan = ctx => {
    const r = C.rng(ctx.seed), cfg = { ...C.DEFAULTS, ...(ctx.cfg || {}) }, today = ctx.today;
    const hasT = C.taughtIds(ctx.cards), known = id => hasT.has(id) || fresh.some(f => f.id === id) || !!(ctx.items[id] && ctx.items[id].retired);
    const fresh = [];
    const cards = Object.values(ctx.cards).filter(c => C.inUse(c, ctx.items)), ready = c => !C.held(c, ctx.items, id => hasT.has(id) || ctx.items[id].retired);
    const byItem = {}; for (const c of cards) (byItem[c.item] = byItem[c.item] || []).push(c);
    const qctx = { list: ctx.list, taught: new Set(Object.keys(byItem)) };
    const okSkill = c => (c.skill !== "h" || ctx.audio) && C.askable(c, ctx.items[c.item], qctx);
    const due = cards.filter(c => C.isDue(c, today) && okSkill(c) && ready(c)).sort((a, b) => a.id < b.id ? -1 : 1);
    // one card per item: learning before review, then Say, Read, Hear
    const place = (ctx.placements || []).filter(id => ctx.items[id] && !(byItem[id] && byItem[id].every(c => c.state === "review")));
    const rank = c => (c.state === "review" ? 10 : 0) + "srh".indexOf(c.skill), best = {};
    for (const c of due) if (!place.includes(c.item) && (!best[c.item] || rank(c) < rank(best[c.item]))) best[c.item] = c;
    const one = Object.values(best).sort((a, b) => a.id < b.id ? -1 : 1);
    const g0 = C.shuffle(one.filter(c => c.state !== "review"), r);
    const g1 = one.filter(c => c.state === "review").map(c => [c, ctx.R(c)]).sort((a, b) => b[1] - a[1] || (a[0].id < b[0].id ? -1 : 1)).map(x => x[0]);
    // a third of the places go to whatever has waited longest, so in a backlog nothing is passed over for ever
    const waited = [...one].sort((a, b) => { const x = C.dueDay(a), y = C.dueDay(b); return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1; });
    const picked = [], add = c => { if (c && !picked.includes(c)) picked.push(c); }, main = [...g0, ...g1];
    for (let a = 0, b = 0; picked.length < one.length;) { add(waited[b++]); add(main[a++]); add(main[a++]); }
    // modes (§7): mixed, review (no new items), new (no reviews)
    const mode = ctx.mode || "mixed";
    const dueItems = picked.length, reviews = mode === "new" ? [] : picked.slice(0, mode === "review" ? cfg.sessionAnswers : cfg.reviewCap);
    // new items
    const introToday = new Set(cards.filter(c => c.intro === today).map(c => c.item)).size;
    const dayLeft = cfg.newPerDay > 0 ? cfg.newPerDay - introToday : Infinity;
    let budget = mode === "review" || (mode === "mixed" && dueItems > cfg.sessionAnswers) ? 0 : Math.max(0, Math.min(cfg.newPerSession, dayLeft, cfg.sessionAnswers - reviews.length));
    const learning = new Set(cards.filter(c => c.state === "learning" || c.state === "relearning").map(c => c.item));
    const blocked = new Set();
    for (const id of learning) { const it = ctx.items[id]; if (it.alike) blocked.add("a:" + it.alike); if (it.apart) blocked.add("p:" + it.apart); }
    const chosenText = () => fresh.filter(i => i.kind !== "kanji").map(i => i.forms[0]).join("");
    const taughtText = Object.keys(byItem).filter(id => ctx.items[id] && ctx.items[id].kind !== "kanji" && !C.isKanaKind(ctx.items[id].kind)).map(id => ctx.items[id].forms[0]).join("");
    const take = it => { if (budget <= 0 || !C.skillsOf(it).length || place.includes(it.id) || byItem[it.id] || fresh.includes(it)) return false;
      // at most one number rule and two grammar points a session: each is a rule to take in, not a word
      if (it.kind === "grammar" && fresh.filter(f => f.kind === "grammar").length >= 2) return false;
      // everything it is made of comes first; what fits is taught now, and it waits for the rest
      if (it.needs && !C.missing(it, known, ctx.items).every(take)) return false;
      if (budget <= 0 || byItem[it.id] || fresh.includes(it)) return false;
      if (it.form && !ctx.list.some(w => w.kind === "word" && !w.retired && known(w.id) && C.FORMS[it.form].on(w))) return false;
      if (C.CASES[it.id] && fresh.some(f => C.CASES[f.id])) return false;
      // a pattern waits until at least 2 of its nouns are taught
      if (it.frame === "order" && it.nouns.filter(n => byItem[n.id] || fresh.some(f => f.id === n.id)).length < 2) return false;
      // a particle waits until a phrase uses it whose other parts are all known, so its questions have sentences he can read
      if (it.kind === "grammar" && !it.form && !C.grammarUses(it, C.readable(ctx.list.filter(p => p.kind === "phrase"), known, ctx.items, it.id)).length) return false;
      if ((it.alike && blocked.has("a:" + it.alike)) || (it.apart && blocked.has("p:" + it.apart))) return false;
      fresh.push(it); budget--; if (it.alike) blocked.add("a:" + it.alike); if (it.apart) blocked.add("p:" + it.apart); return true; };
    // items queued with a \`next\` rank come first, in that order; the rest by content order (§7 Introduction order)
    const seq = i => i.next != null ? i.next - 1e6 : i.order;
    const unseen = k => ctx.list.filter(i => i.kind === k && !byItem[i.id]).sort((a, b) => seq(a) - seq(b));
    const hira = ctx.list.filter(i => i.kind === "hira");
    const hiraFamiliar = !cfg.kataGate || (hira.length && hira.filter(i => C.level(byItem[i.id] || []) >= 2).length / hira.length >= cfg.kataGate);
    let kana = 0;
    // first, what phrases taught too early are still owed, so they can come back
    for (const id of [...new Set(Object.values(ctx.cards).filter(c => ctx.items[c.item] && C.inUse(c, ctx.items) && C.held(c, ctx.items, known)).map(c => c.item))].sort()) for (const n of C.missing(ctx.items[id], known, ctx.items)) take(n);
    for (const it of [...unseen("hira"), ...(hiraFamiliar ? unseen("kata") : [])]) { if (kana >= cfg.kanaPerSession || budget <= 0) break; if (take(it)) kana++; }
    for (const it of [...unseen("word"), ...unseen("phrase"), ...unseen("kanji"), ...unseen("grammar")].sort((a, b) => seq(a) - seq(b) || (a.kind < b.kind ? -1 : 1))) { if (budget <= 0) break; take(it); }
    // steps
    const it = c => ctx.items[c.item], kanaKey = f => c => C.isKanaKind(it(c).kind) ? it(c).kind + f(it(c)) : null;
    const queue = C.unpattern(reviews, r, [kanaKey(i => i.row), kanaKey(i => i.col), c => C.isKanaKind(it(c).kind) ? null : it(c).topic]).map(c => ({ t: "ask", card: c.id }));
    const steps = [];
    for (const id of place) for (const s of C.skillsOf(ctx.items[id])) if (s !== "h" || ctx.audio) steps.push({ t: "ask", card: C.cardId(id, s), item: id, place: true });
    const later = [];
    for (let g = 0; g < fresh.length; g += 3) {
      const grp = fresh.slice(g, g + 3);
      for (const it of grp) steps.push({ t: "teach", item: it.id });
      for (let k = C.int(r, 2, 4); k > 0 && queue.length; k--) steps.push(queue.shift());
      for (const it of C.shuffle(grp, r)) {
        const sk = C.skillsOf(it);
        steps.push({ t: "ask", card: C.cardId(it.id, sk[0]), item: it.id, intro: true });
        if (sk.includes("r") && sk[0] !== "r" && C.askable({ id: C.cardId(it.id, "r"), skill: "r" }, it, { list: ctx.list, taught: new Set([...qctx.taught, ...fresh.map(f => f.id)]) })) later.push({ at: steps.length + 10, step: { t: "ask", card: C.cardId(it.id, "r"), item: it.id, intro: true } });
      }
    }
    steps.push(...queue);
    // a rule holds several special cases, so while some are open it is asked twice in a session, a different number each time
    for (const c of reviews) if (C.openCases(it(c), c).length > 1) { const at = steps.findIndex(x => x.card === c.id); steps.splice(Math.min(steps.length, at + 8), 0, { t: "ask", card: c.id, extra: true }); }
    for (const l of later) { const at = Math.min(l.at, steps.length); steps.splice(at, 0, l.step); }
    // contrast steps for look-alike sets with both members in review and in play
    const shown = new Set();
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i]; if (s.t !== "ask" || s.intro || s.place) continue;
      const c = ctx.cards[s.card], it = ctx.items[c.item]; if (!it.alike || shown.has(it.alike)) continue;
      const mates = ctx.list.filter(o => o.alike === it.alike && o.id !== it.id && (byItem[o.id] || []).some(x => x.state === "review"));
      const confused = mates.find(o => (c.conf || {})[o.id]);
      const together = mates.find(o => steps.some(x => x.t === "ask" && ctx.cards[x.card] && ctx.cards[x.card].item === o.id));
      const mate = confused || together;
      if (mate && c.state === "review") { shown.add(it.alike); steps.splice(i, 0, { t: "contrast", items: [it.id, mate.id] }); i++; }
    }
    return { steps, fresh: fresh.map(i => i.id), place, reviews: reviews.length, due: dueItems };
  };
  /* Quick check (§7 Placement): every untaught kana of one script, Read at the top rung, in chart order. */
  C.check = (list, cards, kind, seed = 1) => C.unpattern(list.filter(i => i.kind === kind && !cards[C.cardId(i.id, "r")] && !cards[C.cardId(i.id, "s")]),
    C.rng(seed), [i => i.row, i => i.col]).map(i => ({ t: "ask", card: C.cardId(i.id, "r"), item: i.id, place: true, check: true }));
  /* Recall drill (§7): typing practice for cards that have reached a typed step, weakest first, each at its own step, mixed so
     no pattern shows. A card still at multiple choice isn't ready to be recalled. */
  C.drillable = (cards, items, today) => { const has = C.taughtIds(cards); return Object.values(cards).filter(c => C.inUse(c, items) && c.state !== "suspended" && c.skill !== "h"
    && C.ladder(items[c.item], c.skill)[Math.min(c.rung, C.ladder(items[c.item], c.skill).length - 1)] !== "choose"
    && !(c.state === "learning" && c.since === today) // a step reached today is first asked another day: it has to survive a night
    && !C.held(c, items, id => has.has(id) || items[id].retired)); };
  C.drill = (cards, items, seed, n, today) => {
    // weakest first, but cards already answered today go last and ties are broken by the seed, so the same few cards don't come up every time
    const weak = C.cardStrength, done = c => today && c.last === today ? 1 : 0, h = c => C.hash(seed + ":" + c.id);
    const pool = C.drillable(cards, items, today).sort((a, b) => done(a) - done(b) || weak(a) - weak(b) || h(a) - h(b)).slice(0, n * 2);
    const used = new Set();
    return C.unpattern(pool, C.rng(seed), [c => items[c.item].topic]).filter(c => !used.has(c.item) && used.add(c.item)).slice(0, n)
      .map(c => ({ t: "ask", card: c.id, item: c.item, drill: true }));
  };
  /* Extra practice (Quiz yourself): introduced cards only, at their own rung. */
  C.practice = (cardList, seed, n) => C.shuffle(cardList, C.rng(seed)).slice(0, n).map(c => ({ t: "ask", card: c.id }));

  G.Core = C;
  if (typeof module !== "undefined") module.exports = C;
})(typeof globalThis !== "undefined" ? globalThis : this);
