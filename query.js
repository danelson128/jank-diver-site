/* Advanced card search: Scryfall-style queries, plus grade, list and cube searches.
   query.js has no page code, so tools and tests can load it in Node.

   JDGQuery.parse(text) -> { test(rec) -> bool, order, dir, warnings }
   A rec is { name, info (from cards.json), gi (grade index, S+ = 0 ... F− = 17), jail (bool),
              lists: [titles of the lists that graded the card], cubes: [cube keys], date }. */
(function (root) {
  "use strict";

  const TIERS = ["S", "A", "B", "C", "D", "F"];
  const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/’/g, "'").trim().toLowerCase();
  const squash = (s) => norm(s).replace(/[^a-z0-9]/g, "");

  const COLOR_NAMES = {
    white: "w", blue: "u", black: "b", red: "r", green: "g", colorless: "c", multicolor: "m", multi: "m",
    azorius: "wu", dimir: "ub", rakdos: "br", gruul: "rg", selesnya: "gw",
    orzhov: "wb", izzet: "ur", golgari: "bg", boros: "rw", simic: "gu",
    bant: "gwu", esper: "wub", grixis: "ubr", jund: "brg", naya: "rgw",
    abzan: "wbg", jeskai: "urw", sultai: "bgu", mardu: "rwb", temur: "gur",
  };
  // Scryfall's order: common < uncommon < rare < special < mythic.
  const RARITY = { c: 0, common: 0, u: 1, uncommon: 1, r: 2, rare: 2, s: 3, special: 3, bonus: 3, m: 4, mythic: 4 };
  // A card's "prints" (from fetch_cards.py) are game + rarity codes, such as "pc" (paper common) or "ar" (Arena rare).
  const GAMES = { paper: "p", arena: "a", mtga: "a", mtgo: "m", online: "m" };
  const KEYS = {
    name: "name", n: "name",
    o: "oracle", oracle: "oracle", fo: "oracle", text: "oracle",
    t: "type", type: "type",
    c: "color", color: "color", colors: "color",
    id: "identity", identity: "identity", ci: "identity",
    mv: "mv", cmc: "mv", manavalue: "mv",
    pow: "pow", power: "pow", tou: "tou", toughness: "tou", loy: "loy", loyalty: "loy",
    r: "rarity", rarity: "rarity",
    game: "game", in: "game",
    s: "set", e: "set", set: "set", edition: "set",
    kw: "keyword", keyword: "keyword",
    m: "mana", mana: "mana",
    is: "is", not: "not",
    g: "grade", grade: "grade",
    list: "list", from: "list",
    cube: "cube",
    order: "order", sort: "order", dir: "dir", direction: "dir",
  };
  const OPS = ["!=", "<=", ">=", ":", "=", "<", ">"];

  /* ---------- Tokens ---------- */

  function tokenize(q) {
    q = q.replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/≠/g, "!=").replace(/[“”]/g, '"');
    const out = [];
    let i = 0;
    const readValue = () => {
      if (q[i] === '"') {
        const end = q.indexOf('"', i + 1);
        const v = q.slice(i + 1, end < 0 ? q.length : end);
        i = end < 0 ? q.length : end + 1;
        return { v, quoted: true };
      }
      if (q[i] === "/") {
        let j = i + 1;
        while (j < q.length && q[j] !== "/") j += q[j] === "\\" ? 2 : 1;
        const v = q.slice(i + 1, j);
        i = Math.min(q.length, j + 1);
        return { v, regex: true };
      }
      const m = /^[^\s()]*/.exec(q.slice(i))[0];
      i += m.length;
      return { v: m };
    };
    while (i < q.length) {
      const ch = q[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === "(" || ch === ")") { out.push({ k: ch }); i++; continue; }
      if (ch === "-" && q[i + 1] && !/\s/.test(q[i + 1])) { out.push({ k: "not" }); i++; continue; }
      if (ch === "!") { i++; out.push({ k: "term", key: "exact", op: ":", ...readValue() }); continue; }
      if (ch === '"') { out.push({ k: "term", key: "name", op: ":", ...readValue() }); continue; }
      const km = /^([a-z]+)(!=|<=|>=|:|=|<|>)/i.exec(q.slice(i));
      if (km) {
        const save = i;
        i += km[0].length;
        const val = readValue();
        if (val.v === "" && !val.quoted && !KEYS[km[1].toLowerCase()]) {
          i = save; // "Circle of Protection: Red" is a name, not a key.
        } else {
          out.push({ k: "term", key: km[1].toLowerCase(), op: km[2], ...val });
          continue;
        }
      }
      const w = /^[^\s()]+/.exec(q.slice(i))[0];
      i += w.length;
      if (/^or$/i.test(w)) out.push({ k: "or" });
      else if (!/^and$/i.test(w)) out.push({ k: "term", key: "name", op: ":", v: w });
    }
    return out;
  }

  /* ---------- Tree ---------- */

  function parseTokens(tokens) {
    let p = 0;
    const peek = () => tokens[p];
    function orExpr() {
      const parts = [andExpr()];
      while (peek()?.k === "or") { p++; parts.push(andExpr()); }
      return parts.length === 1 ? parts[0] : { or: parts };
    }
    function andExpr() {
      const parts = [];
      while (peek() && peek().k !== "or" && peek().k !== ")") parts.push(unary());
      return { and: parts };
    }
    function unary() {
      const t = tokens[p++];
      if (t.k === "not") return { not: peek() ? unary() : { and: [] } };
      if (t.k === "(") { const e = orExpr(); if (peek()?.k === ")") p++; return e; }
      return t;
    }
    const tree = orExpr();
    while (p < tokens.length) { p++; } // stray ")": ignore
    return tree;
  }

  /* ---------- Values ---------- */

  const cmp = (op, a, b) => ({ ":": a === b, "=": a === b, "!=": a !== b, "<": a < b, ">": a > b, "<=": a <= b, ">=": a >= b }[op]);

  function colorSet(v) {
    const s = norm(v);
    const letters = COLOR_NAMES[s] ?? s;
    if (!/^[wubrgcm]+$/.test(letters)) return null;
    return letters;
  }

  function setCompare(op, card, want) {
    const A = new Set(card), B = new Set(want);
    const sub = [...A].every((x) => B.has(x)), sup = [...B].every((x) => A.has(x));
    switch (op) {
      case "=": return sub && sup;
      case "!=": return !(sub && sup);
      case ">=": return sup;
      case "<=": return sub;
      case ">": return sup && A.size > B.size;
      case "<": return sub && A.size < B.size;
    }
    return false;
  }

  function statNum(x) {
    if (x == null || x === "") return null;
    const n = parseFloat(String(x).replace(/[^0-9.\-]/g, ""));
    return Number.isNaN(n) ? 0 : n; // Scryfall counts * as 0.
  }

  function symbols(cost) {
    const out = {};
    for (const m of String(cost || "").toUpperCase().matchAll(/\{([^}]+)\}/g)) out[m[1]] = (out[m[1]] || 0) + 1;
    return out;
  }
  function wantSymbols(v) {
    const s = String(v).toUpperCase();
    if (s.includes("{")) return symbols(s);
    const out = {};
    for (const m of s.matchAll(/\d+|[A-Z]/g)) out[m[0]] = (out[m[0]] || 0) + 1;
    return out;
  }

  // Grade value -> [best, worst] grade index. "A" is the whole tier, "A+" one grade.
  function gradeRange(v) {
    const m = /^([sabcdf])([+\-−]?)$/i.exec(String(v).trim());
    if (!m) return null;
    const t = TIERS.indexOf(m[1].toUpperCase()) * 3;
    if (!m[2]) return [t, t + 2];
    const i = t + (m[2] === "+" ? 0 : 2);
    return [i, i];
  }

  const PERMANENT = /\b(artifact|creature|enchantment|land|planeswalker|battle)\b/i;
  const IS = {
    dfc: (i) => ["transform", "modal_dfc", "meld", "reversible_card"].includes(i.layout),
    mdfc: (i) => i.layout === "modal_dfc",
    transform: (i) => i.layout === "transform",
    split: (i) => i.layout === "split",
    adventure: (i) => i.layout === "adventure",
    flip: (i) => i.layout === "flip",
    meld: (i) => i.layout === "meld",
    permanent: (i) => PERMANENT.test(i.type_line || ""),
    spell: (i) => !/\bland\b/i.test(i.type_line || ""),
    vanilla: (i) => /creature/i.test(i.type_line || "") && !i.oracle_text,
    hybrid: (i) => /\{[WUBRG2C]\/[WUBRG]\}/.test(i.mana_cost || ""),
    phyrexian: (i) => /\/P\}/.test(i.mana_cost || "") || /\{[WUBRG]\/P\}/.test(i.oracle_text || ""),
    multicolor: (i) => (i.colors || []).length > 1,
    colorless: (i) => !(i.colors || []).length,
  };
  // Keys about our grade, not the card: they read the record, not cards.json.
  const IS_REC = { jail: (r) => !!r.jail, jailed: (r) => !!r.jail };

  /* ---------- Terms ---------- */

  function compileTerm(t, warn, opts) {
    const key = t.key === "exact" ? "exact" : KEYS[t.key];
    const raw = t.v, v = norm(t.v), op = t.op;
    const yes = () => true;
    if (!key) { warn(`Unknown search key “${t.key}”. We ignored “${t.key}${op}${raw}”.`); return yes; }
    const onlyColon = () => { if (op !== ":" && op !== "=") warn(`“${t.key}” takes “:” only.`); };
    const nameOf = (r) => norm(r.name);
    switch (key) {
      case "name": return (r) => nameOf(r).includes(v) || squash(r.name).includes(squash(v)) && squash(v).length > 0;
      case "exact": return (r) => nameOf(r) === v || norm(r.name.split(" // ")[0]) === v;
      case "oracle": {
        onlyColon();
        if (t.regex) {
          const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          try { new RegExp(raw, "i"); } catch { warn(`“${raw}” is not a valid pattern.`); return yes; }
          return (r) => new RegExp(raw.replace(/~/g, esc(r.name.split(" // ")[0])), "i").test(r.info?.oracle_text || "");
        }
        return (r) => {
          const text = norm(r.info?.oracle_text);
          const name = norm(r.name.split(" // ")[0]);
          return text.includes(v.replace(/~|cardname/g, name));
        };
      }
      case "type": onlyColon(); return (r) => norm(r.info?.type_line).includes(v);
      case "keyword": onlyColon(); return (r) => (r.info?.keywords || []).some((k) => norm(k) === v);
      case "color": case "identity": {
        const field = key === "color" ? "colors" : "color_identity";
        if (/^\d+$/.test(v)) return (r) => cmp(op === ":" ? "=" : op, (r.info?.[field] || []).length, Number(v));
        const want = colorSet(v);
        if (want == null) { warn(`“${raw}” is not a color. Use letters such as wu, or a name such as azorius.`); return yes; }
        if (want.includes("m")) return (r) => (r.info?.[field] || []).length > 1;
        const set = want.replace("c", "").split("").filter(Boolean).map((x) => x.toUpperCase());
        // c: means "has at least these colors"; id: means "fits in this identity".
        const o = op === ":" ? (key === "color" ? ">=" : "<=") : op;
        if (!set.length) return (r) => cmp(o === "!=" ? "!=" : "=", (r.info?.[field] || []).length, 0);
        return (r) => setCompare(o, r.info?.[field] || [], set);
      }
      case "mv": {
        if (v === "even" || v === "odd") return (r) => r.info && (r.info.cmc % 2 === 0) === (v === "even");
        if (Number.isNaN(Number(v)) || v === "") { warn(`“${raw}” is not a number.`); return yes; }
        return (r) => r.info && cmp(op, r.info.cmc, Number(v));
      }
      case "pow": case "tou": case "loy": {
        const field = { pow: "power", tou: "toughness", loy: "loyalty" }[key];
        const other = { pow: "power", power: "power", tou: "toughness", toughness: "toughness", loy: "loyalty", loyalty: "loyalty", mv: "cmc", cmc: "cmc" }[v];
        if (!other && (Number.isNaN(Number(v)) || v === "")) { warn(`“${raw}” is not a number.`); return yes; }
        return (r) => {
          const a = statNum(r.info?.[field]);
          const b = other ? (other === "cmc" ? r.info?.cmc : statNum(r.info?.[other])) : Number(v);
          return a != null && b != null && cmp(op, a, b);
        };
      }
      case "rarity": {
        // Alone, r: looks at paper printings. With game:, it looks at that game's printings.
        const f = rarityTest(t, warn);
        return f ? (r) => printsOf(r).some((x) => x[0] === "p" && f(x)) : yes;
      }
      case "game": {
        const g = gameCode(t, warn);
        if (!g) return yes;
        return op === "!=" ? (r) => !printsOf(r).some((x) => x[0] === g) : (r) => printsOf(r).some((x) => x[0] === g);
      }
      case "set": onlyColon(); return (r) => norm(r.info?.set) === v || norm(r.info?.set_name) === v;
      case "mana": {
        const want = wantSymbols(raw);
        return (r) => {
          const have = symbols(r.info?.mana_cost);
          const ge = Object.entries(want).every(([s, n]) => (have[s] || 0) >= n);
          const le = Object.entries(have).every(([s, n]) => (want[s] || 0) >= n);
          return { ":": ge, ">=": ge, "=": ge && le, "!=": !(ge && le), "<=": le, ">": ge && !le, "<": le && !ge }[op];
        };
      }
      case "is": case "not": {
        if (IS_REC[v]) return key === "is" ? IS_REC[v] : (r) => !IS_REC[v](r);
        const f = IS[v];
        if (!f) { warn(`We do not support “${t.key}:${raw}”. Try jail, ${Object.keys(IS).join(", ")}.`); return yes; }
        return key === "is" ? (r) => !!r.info && f(r.info) : (r) => !r.info || !f(r.info);
      }
      case "grade": {
        const range = gradeRange(raw);
        if (!range) { warn(`“${raw}” is not a grade. Use a letter such as A, or a grade such as B+.`); return yes; }
        const [lo, hi] = range;
        return (r) => ({
          ":": r.gi >= lo && r.gi <= hi, "=": r.gi >= lo && r.gi <= hi, "!=": r.gi < lo || r.gi > hi,
          ">": r.gi < lo, ">=": r.gi <= hi, "<": r.gi > hi, "<=": r.gi >= lo,
        }[op]);
      }
      case "list": onlyColon(); return (r) => r.lists.some((l) => norm(l).includes(v));
      case "cube": onlyColon(); return (r) => r.cubes.some((c) => c.includes(squash(v)));
      case "order": opts.order = v; return yes;
      case "dir": opts.dir = v; return yes;
    }
    return yes;
  }

  function printsOf(r) {
    if (r.info?.prints) return r.info.prints;
    const c = { common: "c", uncommon: "u", rare: "r", special: "s", mythic: "m" }[r.info?.rarity];
    return c ? ["p" + c] : []; // No printing data yet: use the printing shown on the site.
  }
  function rarityTest(t, warn) {
    const v = norm(t.v);
    if (!(v in RARITY)) { warn(`“${t.v}” is not a rarity. Use common, uncommon, rare or mythic.`); return null; }
    return (x) => cmp(t.op, RARITY[x[1]], RARITY[v]);
  }
  function gameCode(t, warn) {
    const g = GAMES[norm(t.v)];
    if (!g) warn(`“${t.v}” is not a game. Use paper, arena or mtgo.`);
    return g || null;
  }

  // Like Scryfall, game: and r: in the same group must match the same printing:
  // "game:arena r<=u" means "has an Arena printing at uncommon or lower".
  function compileAnd(parts, warn, opts) {
    const isKey = (n, k) => n.k === "term" && KEYS[n.key] === k && n.op !== "!=";
    const games = parts.filter((n) => isKey(n, "game"));
    const rars = parts.filter((n) => isKey(n, "rarity"));
    if (!games.length || !rars.length) return parts.map((n) => compile(n, warn, opts));
    const gs = games.map((n) => gameCode(n, warn)).filter(Boolean);
    const fs = rars.map((n) => rarityTest(n, warn)).filter(Boolean);
    const both = (r) => gs.every((g) => printsOf(r).some((x) => x[0] === g && fs.every((f) => f(x))));
    return [both, ...parts.filter((n) => !games.includes(n) && !rars.includes(n)).map((n) => compile(n, warn, opts))];
  }

  function compile(node, warn, opts) {
    if (node.or) { const fs = node.or.map((n) => compile(n, warn, opts)); return (r) => fs.some((f) => f(r)); }
    if (node.and) { const fs = compileAnd(node.and, warn, opts); return (r) => fs.every((f) => f(r)); }
    if (node.not) { const f = compile(node.not, warn, opts); return (r) => !f(r); }
    return compileTerm(node, warn, opts);
  }

  function parse(q) {
    const warnings = [];
    const opts = { order: "", dir: "" };
    const test = compile(parseTokens(tokenize(q)), (w) => warnings.includes(w) || warnings.push(w), opts);
    return { test, order: opts.order, dir: opts.dir, warnings };
  }

  // True when the text uses search syntax, not just a card name.
  function isAdvanced(q) {
    return /(^|[\s(])-?[a-z]+(!=|<=|>=|=|<|>|:|≥|≤|≠)\S/i.test(q) || /(^|\s)!/.test(q) || /[()]/.test(q) || /\sor\s/i.test(q);
  }

  const api = { parse, isAdvanced, norm, squash, gradeRange };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JDGQuery = api;
})(typeof self !== "undefined" ? self : this);
