/* Jank Diver Gaming site. No build step: plain JS, hash routing, static JSON data. */
(() => {
  "use strict";

  const TIERS = ["S", "A", "B", "C", "D", "F"];
  const MODS = [1, 0, -1];
  const MOD_SIGN = { 1: "+", 0: "", "-1": "−" };
  const app = document.getElementById("app");
  const state = { site: {}, lists: [], cards: {}, videos: [], pages: {}, index: new Map() };

  /* ---------- Helpers ---------- */

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/’/g, "'").trim().toLowerCase();
  const slugOf = (file) => file.replace(/\.json$/i, "");
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  // Shown grades are +, plain or −. A ★ (2) shows as + and a ⊘ (−2) shows as −;
  // they still sort first or last inside their grade (see rawMod in bestFirst).
  const rawMod = (c) => Number(c.mod) || 0;
  const modOf = (c) => Math.max(-1, Math.min(1, rawMod(c)));
  const gradeLabel = (c) => c.tier + MOD_SIGN[modOf(c)];
  // Position on the full grade scale, S+ = 0 ... D− = 14. Lower is better.
  const gradeIndex = (c) => Math.max(0, TIERS.indexOf(c.tier)) * MODS.length + MODS.indexOf(modOf(c));
  // Green for the best grades, red for the worst.
  const gradeColor = (i) => `hsl(${Math.round(140 * (1 - Math.min(i, 14) / 14))} 72% 50%)`;
  const tierColor = (t) => gradeColor(TIERS.indexOf(t) * MODS.length + 1);
  const cardGradeColor = (c) => gradeColor(gradeIndex(c));

  function youtubeId(v) {
    if (!v) return "";
    const m = String(v).match(/(?:youtu\.be\/|v=|embed\/|shorts\/|live\/)([\w-]{11})/);
    return m ? m[1] : /^[\w-]{11}$/.test(v) ? v : "";
  }
  const ytWatch = (id, t) => `https://www.youtube.com/watch?v=${id}${t != null ? `&t=${t}s` : ""}`;
  const fmtTime = (t) => {
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  };
  // Seconds into the review video where a card is discussed, or null.
  const cardTime = (list, card) => list.times?.[norm(card.name)] ?? null;
  // "▶ 12:34" link to that moment in the video. Empty if there is no time or no video.
  const tsLink = (list, card, label = "") => {
    const t = cardTime(list, card);
    return t == null || !list.youtube ? "" :
      `<a class="ts" href="${ytWatch(list.youtube, t)}" target="_blank" rel="noopener" data-v="${list.youtube}" data-t="${t}" title="Play ${esc(card.name)} in the review">▶ ${label}${fmtTime(t)}</a>`;
  };
  const ytThumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

  // Dates are "YYYY-MM-DD" or ISO strings. An approximate date shows only the month.
  const fmtDate = (d, approx = false) => {
    if (!d) return "";
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T12:00:00") : new Date(d);
    return approx
      ? "~" + dt.toLocaleDateString(undefined, { year: "numeric", month: "short" })
      : dt.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  };

  const cardInfo = (name) => state.cards[norm(name)] || null;
  // The card's own page (/cards/<slug>/), or "" when the pages have not been built.
  const cardPageUrl = (name) => (state.pages?.[norm(name)] ? `/cards/${state.pages[norm(name)]}/` : "");
  const imgSrc = (name, size = "normal") => { const i = cardInfo(name)?.image; return i?.[size] || i?.normal || ""; };
  const imgHTML = (name, size = "normal") => {
    const src = imgSrc(name, size);
    return src ? `<img src="${esc(src)}" alt="${esc(name)}" loading="lazy">` : `<span>${esc(name)}</span>`;
  };
  // Jail: a flag on a grade. We suggest you do not run the card in your cube, whatever its power.
  const JAIL_NOTE = "In jail: we suggest you do not run this card in your cube, whatever its power.";
  const JAIL_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4v16M9.7 4v16M14.3 4v16M19 4v16" stroke="currentColor" stroke-width="2"/><path d="M3 3.5h18M3 20.5h18" stroke="currentColor" stroke-width="2.4"/></svg>`;
  const jailTag = (c) => (c?.jail ? `<span class="jtag" title="${JAIL_NOTE}">${JAIL_ICON}Jail</span>` : "");
  const jailBars = (c) => (c?.jail ? `<span class="jailbars" aria-hidden="true"></span>` : "");
  const jailText = (c) => (c?.jail ? " (in jail)" : "");
  // Lowest rarity in each game, such as "Paper: common · Arena: rare · MTGO: common".
  const RAR_NAME = { c: "common", u: "uncommon", r: "rare", s: "special", m: "mythic" };
  const availHTML = (info) => {
    const pr = info?.prints;
    if (!pr) return "";
    const parts = [["p", "Paper"], ["a", "Arena"], ["m", "MTGO"]].map(([g, label]) => {
      const low = "cursm".split("").find((r) => pr.includes(g + r));
      return low ? `${label}: <b>${RAR_NAME[low]}</b>` : `${label}: <span class="no">not available</span>`;
    });
    return `<div class="avail" title="Lowest rarity it has been printed at">${parts.join(" · ")}</div>`;
  };
  const gpill = (c) => `<span class="gpill" style="background:${cardGradeColor(c)}">${esc(gradeLabel(c))}</span>${jailTag(c)}`;

  function distHTML(list) {
    const counts = TIERS.map((t) => list.cards.filter((c) => c.tier === t).length);
    return `<div class="dist" aria-hidden="true">${TIERS.map((t, i) =>
      counts[i] ? `<span style="width:${(counts[i] / list.cards.length) * 100}%;background:${tierColor(t)}" title="${t}: ${counts[i]}"></span>` : ""
    ).join("")}</div>`;
  }

  /* ---------- Data ---------- */

  async function getJSON(url) {
    const r = await fetch(url, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  }

  async function load() {
    const [site, manifest, cards, videos, pages] = await Promise.all([
      getJSON("data/site.json"),
      getJSON("data/tierlists.json"),
      getJSON("data/cards.json").catch(() => ({})),
      getJSON("data/videos.json").catch(() => []),
      getJSON("data/card-pages.json").catch(() => ({})),
    ]);
    state.site = site;
    // Affiliate law (FTC) and the shops' affiliate terms need a disclosure once a code is set.
    if (Object.values(site.shops || {}).some((v) => v?.affiliate)) {
      document.querySelector(".site-footer p")?.insertAdjacentText("beforeend", " Shop links are affiliate links: we may earn a commission at no cost to you.");
    }
    state.cards = cards;
    state.pages = pages;
    state.videos = videos.map((v) => ({ ...v, youtube: youtubeId(v.id || v.youtube) }));
    const videoById = new Map(state.videos.map((v) => [v.youtube, v]));

    const lists = await Promise.all(manifest.map(async (m) => {
      const data = await getJSON(`data/tierlists/${m.file}`);
      const seen = new Set();
      const cardsIn = data.cards.filter((c) => {
        if (!TIERS.includes(c.tier)) return false; // Skip cards with no grade.
        const k = norm(c.name);
        if (seen.has(k)) return false; // Remove repeat entries.
        seen.add(k);
        return true;
      });
      const yt = youtubeId(m.youtube);
      const video = videoById.get(yt);
      // Optional data/timestamps/<slug>.json: { "Card Name": seconds }.
      const rawTimes = m.timestamps ? await getJSON(`data/timestamps/${slugOf(m.file)}.json`).catch(() => ({})) : {};
      const times = Object.fromEntries(Object.entries(rawTimes).map(([k, v]) => [norm(k), Math.max(0, Math.round(Number(v)))]));
      return {
        slug: slugOf(m.file),
        title: data.title,
        date: m.date || video?.date || data.exported,
        dateApprox: !m.date && !!video?.date_approx,
        youtube: yt,
        times,
        videoTitle: video?.title || "",
        description: m.description || "",
        cards: cardsIn,
      };
    }));
    state.lists = lists.sort((a, b) => new Date(b.date) - new Date(a.date));

    // Our cubes, for "cube:" searches. Each card gets the keys of the cubes it is in.
    const cubeMeta = await getJSON("data/cubes.json").catch(() => []);
    state.cubes = (await Promise.all(cubeMeta.map((m) => getJSON(`data/cubes/${m.slug}.json`).then((d) => ({ ...d, slug: m.slug })).catch(() => null)))).filter(Boolean);

    for (const list of state.lists) {
      for (const c of list.cards) {
        const k = norm(c.name);
        if (!state.index.has(k)) state.index.set(k, { name: c.name, entries: [] });
        state.index.get(k).entries.push({ list, card: c });
      }
    }
  }

  // All videos, linked to their tier lists. Tier lists with no video yet show as "coming soon".
  function allVideos() {
    const listByVideo = new Map(state.lists.filter((l) => l.youtube).map((l) => [l.youtube, l]));
    const vids = state.videos.map((v, i) => ({
      title: v.title, date: v.date, approx: !!v.date_approx, youtube: v.youtube,
      tierlist: listByVideo.get(v.youtube)?.slug || "", kind: v.kind || "Video", i,
    }));
    const known = new Set(vids.map((v) => v.youtube));
    const pending = state.lists.filter((l) => !l.youtube || !known.has(l.youtube)).map((l) => ({
      title: l.title, date: l.date, approx: false, youtube: l.youtube, tierlist: l.slug, kind: "Tier List", i: -1,
    }));
    return [...pending, ...vids].sort((a, b) => new Date(b.date) - new Date(a.date) || a.i - b.i);
  }

  /* ---------- Search ---------- */

  function search(q) {
    const nq = norm(q);
    if (!nq) return [];
    const out = [];
    for (const [k, v] of state.index) {
      let score = -1;
      if (k === nq) score = 0;
      else if (k.startsWith(nq)) score = 1;
      else if (k.split(/[\s,'/-]+/).some((w) => w.startsWith(nq))) score = 2;
      else if (k.includes(nq)) score = 3;
      if (score >= 0) out.push({ ...v, score });
    }
    return out.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
  }

  /* ---------- Shared pieces ---------- */

  function videoTile(v) {
    const list = state.lists.find((l) => l.slug === v.tierlist);
    const href = v.youtube ? ytWatch(v.youtube) : list ? `#/tierlist/${list.slug}` : "#/videos";
    const ext = v.youtube ? ' target="_blank" rel="noopener"' : "";
    const thumb = v.youtube
      ? `<img src="${ytThumb(v.youtube)}" alt="" loading="lazy">`
      : `<div class="soon"><div>${esc(v.title)}<small>Video coming soon</small></div></div>`;
    return `<a class="video" href="${href}"${ext}>
      <div class="thumb">${thumb}</div>
      <div class="meta">
        <span class="kind"><b>${esc(v.kind)}</b> · ${fmtDate(v.date, v.approx)}</span>
        <span class="title">${esc(v.title)}</span>
      </div>
    </a>`;
  }

  function linkButtons(cls) {
    return Object.entries(state.site.links || {}).filter(([, url]) => url)
      .map(([k, url]) => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener">${esc(k)}</a>`).join("");
  }

  // Best grade first. Inside a grade: an optional "rank" (position on a hand-made tier
  // image, lower is better), then the order the cards were reviewed in.
  const bestFirst = (cards) => [...cards].sort((a, b) =>
    gradeIndex(a) - gradeIndex(b) || rawMod(b) - rawMod(a) || (a.rank ?? 0) - (b.rank ?? 0) || a.order - b.order);

  /* ---------- Home ---------- */

  function viewHome() {
    const s = state.site;
    const latest = state.lists[0];
    const miniRows = latest ? TIERS.filter((t) => latest.cards.some((c) => c.tier === t)).map((t) => `
      <div class="mini-row">
        <span class="t" style="border-color:${tierColor(t)}">${t}</span>
        <div class="strip">${bestFirst(latest.cards.filter((c) => c.tier === t)).map((c) =>
          `<button data-card="${esc(c.name)}" title="${esc(c.name)} — ${esc(gradeLabel(c))}${jailText(c)}"${c.jail ? ' class="jailed"' : ""}>${imgHTML(c.name, "small")}${jailBars(c)}</button>`).join("")}</div>
      </div>`).join("") : "";

    app.innerHTML = `
      <div class="dash">
        <div class="dash-col">
          <section class="panel about">
            <div class="panel-head"><h2>About the channel</h2></div>
            <div class="panel-body">
              <p>${esc(s.tagline)} We grade every card for <strong>Peasant Cube</strong>, one color and slot at a time.</p>
              <ul class="bullets">
                <li>Weekly tier lists</li><li>Set reviews</li>
                <li>The Jank Tank podcast</li><li>Cube drafts</li>
              </ul>
              <p>Join the Discord to talk cube, draft with us and argue about our grades.</p>
              ${s.links?.Discord ? `<a class="btn-cta" href="${esc(s.links.Discord)}" target="_blank" rel="noopener">Join the Discord</a>` : ""}
              <div class="btn-row">${linkButtons("btn-tile")}</div>
            </div>
          </section>
          ${latest ? `<section class="panel">
            <div class="panel-head"><div><h2>Latest tier list</h2><span class="label" style="margin:4px 0 0;color:var(--accent)">${esc(latest.title)}</span></div></div>
            <div class="mini-tiers">${miniRows}</div>
            <div class="panel-foot"><a class="more" href="#/tierlist/${latest.slug}">Full tier list</a></div>
          </section>` : ""}
        </div>

        <div class="dash-col center">
          <section class="panel">
            <div class="panel-head"><h2>Latest content</h2><a class="more" href="#/videos">View all videos</a></div>
            <div class="panel-body"><div class="video-grid">${allVideos().slice(0, 6).map(videoTile).join("")}</div></div>
          </section>
        </div>

        <div class="dash-col">
          <section class="panel">
            <div class="panel-head"><h2>Quick Card Search</h2><span class="label" style="margin:0">${state.index.size} cards</span></div>
            <div class="panel-body">
              <form id="home-search" role="search">
                <input type="search" name="q" id="home-q" placeholder="Find a card…" aria-label="Search cards" autocomplete="off">
              </form>
              <a class="adv-link" href="#/search?adv=1">Advanced search ›</a>
              <div class="quick-results" id="quick"></div>
            </div>
          </section>
          <section class="panel">
            <div class="panel-head"><h2>Tier lists</h2><a class="more" href="#/tierlists">All</a></div>
            <ul class="list-index">${state.lists.map((l) => `<li><a href="#/tierlist/${l.slug}">
              <span class="name">${esc(l.title)}</span><span class="info">${l.cards.length} cards</span>
              <span class="info" style="grid-column:1/-1">${fmtDate(l.date, l.dateApprox)}${l.youtube ? " · ▶ video" : " · video soon"}</span>
              <span style="grid-column:1/-1">${distHTML(l)}</span></a></li>`).join("")}</ul>
          </section>
        </div>
      </div>`;

    const q = document.getElementById("home-q");
    const quick = document.getElementById("quick");
    q.addEventListener("input", debounce(() => {
      if (JDGQuery.isAdvanced(q.value)) {
        quick.innerHTML = `<a href="#/search?q=${encodeURIComponent(q.value)}"><span class="more">Press Enter to run this advanced search</span></a>`;
        return;
      }
      const r = search(q.value);
      quick.innerHTML = !q.value.trim() ? "" : !r.length ? `<p>Not tier listed yet.</p>`
        : r.slice(0, 8).map((x) => {
          const e = x.entries[0];
          return `<button type="button" data-card="${esc(x.name)}" data-preview><span>${esc(x.name)}</span>${gpill(e.card)}</button>`;
        }).join("") + (r.length > 8 ? `<a href="#/search?q=${encodeURIComponent(q.value)}"><span class="more">All ${r.length} results</span></a>` : "");
    }, 120));
    document.getElementById("home-search").addEventListener("submit", (e) => {
      e.preventDefault();
      location.hash = `#/search?q=${encodeURIComponent(q.value)}`;
    });
  }

  /* ---------- Videos ---------- */

  function viewVideos(params) {
    const vids = allVideos();
    const counts = vids.reduce((m, v) => m.set(v.kind, (m.get(v.kind) || 0) + 1), new Map());
    const kinds = ["All", ...counts.keys()];
    const kind = kinds.includes(params.get("kind")) ? params.get("kind") : "All";
    const order = params.get("sort") === "oldest" ? "oldest" : "newest";
    const qs = (o) => {
      const p = new URLSearchParams();
      if (o.kind && o.kind !== "All") p.set("kind", o.kind);
      if (o.sort === "oldest") p.set("sort", "oldest");
      const s = p.toString();
      return `#/videos${s ? "?" + s : ""}`;
    };

    app.innerHTML = `
      <div class="library">
        <aside class="lib-side">
          <h2>Library</h2>
          <nav>${kinds.map((k) => `<a class="${k === kind ? "active" : ""}" href="${qs({ kind: k, sort: order })}">${esc(k)} <span>${k === "All" ? vids.length : counts.get(k)}</span></a>`).join("")}</nav>
          <div class="links">${linkButtons("btn-tile")}</div>
        </aside>
        <div class="lib-main">
          <div class="lib-bar">
            <input type="search" id="video-filter" placeholder="Search videos…" aria-label="Search videos">
            <div class="seg">
              <a href="${qs({ kind, sort: "newest" })}" aria-pressed="${order === "newest"}">Newest</a>
              <a href="${qs({ kind, sort: "oldest" })}" aria-pressed="${order === "oldest"}">Oldest</a>
            </div>
          </div>
          <div class="video-grid" id="video-grid"></div>
        </div>
      </div>`;
    const grid = document.getElementById("video-grid");
    const input = document.getElementById("video-filter");
    const draw = () => {
      const f = norm(input.value);
      let shown = vids.filter((v) => (kind === "All" || v.kind === kind) && norm(v.title).includes(f));
      if (order === "oldest") shown = shown.reverse();
      grid.innerHTML = shown.length ? shown.map(videoTile).join("") : `<p class="empty">No videos match.</p>`;
    };
    input.addEventListener("input", draw);
    draw();
  }

  /* ---------- Tier list index ---------- */

  function viewTierlists() {
    app.innerHTML = `
      <div class="page-head"><div><h1>Tier lists</h1><p>${state.lists.length} lists · ${state.index.size} cards graded for Peasant Cube.</p></div>
        <a class="btn-outline" href="/top-cards/">S &amp; A Tier Cards</a></div>
      <div class="list-grid">${state.lists.map((l) => `
        <a class="list-card" href="#/tierlist/${l.slug}">
          <div class="fan">${bestFirst(l.cards).slice(0, 5).map((c) => imgSrc(c.name) ? `<img src="${esc(imgSrc(c.name))}" alt="" loading="lazy">` : "").join("")}</div>
          ${distHTML(l)}
          <div class="body">
            <h2>${esc(l.title)}</h2>
            <span class="info">${l.cards.length} cards · ${fmtDate(l.date, l.dateApprox)} · ${l.youtube ? "▶ video" : "video coming soon"}</span>
          </div>
        </a>`).join("")}</div>`;
  }

  /* ---------- Tier list page ---------- */

  function viewTierlist(slug, params) {
    const list = state.lists.find((l) => l.slug === slug);
    if (!list) return viewNotFound();
    const focus = norm(params.get("card") || "");
    const mode = ["cards", "names", "order"].includes(params.get("view")) ? params.get("view") : "cards";
    const base = `#/tierlist/${slug}`;
    const rarities = ["common", "uncommon", "rare", "mythic"].filter((r) => list.cards.some((c) => c.rarity === r));

    // One row per tier (S, A, B …). Inside a tier, + cards come first, then plain, then −.
    const rowsHTML = TIERS.filter((t) => t !== "F" || list.cards.some((c) => c.tier === "F")).map((t) => {
      const cs = bestFirst(list.cards.filter((c) => c.tier === t));
      return `<div class="grade-row">
        <div class="grade-label" style="border-color:${tierColor(t)}">${t}</div>
        ${!cs.length ? `<div class="chips"><span class="empty" style="padding:8px 4px">No cards</span></div>`
          : mode === "cards"
          ? `<div class="art-chips">${cs.map((c) => `<div class="art-card${norm(c.name) === focus ? " highlight" : ""}${c.jail ? " jailed" : ""}" data-card="${esc(c.name)}" data-rarity="${esc(c.rarity)}">
              <button class="img" title="${esc(c.name)} — ${esc(gradeLabel(c))}${jailText(c)}" aria-label="${esc(c.name)}, ${esc(gradeLabel(c))}${jailText(c)}">${imgHTML(c.name)}${jailBars(c)}</button>
              <span class="g" style="background:${cardGradeColor(c)}">${esc(gradeLabel(c))}</span>${tsLink(list, c)}</div>`).join("")}</div>`
          : `<div class="chips">${cs.map((c) => `<button class="chip${norm(c.name) === focus ? " highlight" : ""}" data-card="${esc(c.name)}" data-rarity="${esc(c.rarity)}" data-preview><span class="chip-name">${esc(c.name)}</span><span class="chip-g">${c.jail ? `<span class="chip-j" title="${JAIL_NOTE}">${JAIL_ICON}</span>` : ""}${esc(MOD_SIGN[modOf(c)])}</span></button>`).join("")}</div>`}
      </div>`;
    }).join("");

    const anyTimes = list.cards.some((c) => cardTime(list, c) != null);
    const orderHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>#</th><th></th><th>Card</th><th>Grade</th>${anyTimes ? "<th>Video</th>" : ""}<th class="hide-sm">Rarity</th></tr></thead>
      <tbody>${[...list.cards].sort((a, b) => a.order - b.order).map((c, i) => `
        <tr class="${norm(c.name) === focus ? "highlight" : ""}" data-row="${esc(norm(c.name))}" data-rarity="${esc(c.rarity)}">
          <td class="num">${i + 1}</td>
          <td class="thumbcell"><button class="thumbbtn" data-card="${esc(c.name)}" aria-label="Show ${esc(c.name)}">${imgHTML(c.name, "small")}</button></td>
          <td><button class="link" data-card="${esc(c.name)}">${esc(c.name)}</button></td>
          <td>${gpill(c)}</td>
          ${anyTimes ? `<td>${tsLink(list, c)}</td>` : ""}
          <td class="hide-sm rarity">${esc(c.rarity || "")}</td>
        </tr>`).join("")}</tbody></table></div>`;

    app.innerHTML = `
      <div class="toolbar">
        <div class="list-picker">
          <label class="label" for="list-picker">Tier list</label>
          <select id="list-picker">${state.lists.map((l) => `<option value="${l.slug}"${l.slug === slug ? " selected" : ""}>${esc(l.title)}</option>`).join("")}</select>
        </div>
        <div>
          <span class="label">View</span>
          <div class="seg">
            <a href="${base}" aria-pressed="${mode === "cards"}">Cards</a>
            <a href="${base}?view=names" aria-pressed="${mode === "names"}">Names</a>
            <a href="${base}?view=order" aria-pressed="${mode === "order"}">Episode order</a>
          </div>
        </div>
        ${rarities.length > 1 ? `<div>
          <span class="label">Rarity</span>
          <div class="seg" id="rarity-filter">${rarities.map((r) => `<button type="button" data-r="${r}" aria-pressed="true" title="Show ${r}s">${r[0].toUpperCase()}</button>`).join("")}</div>
        </div>` : ""}
        <div class="grow">
          <label class="label" for="in-list">Search this list</label>
          <input type="search" id="in-list" placeholder="Card name…" autocomplete="off">
        </div>
        <div class="right">
          <span class="label">${list.cards.length} cards</span>
          <span class="mono muted" style="font-size:.75rem">${fmtDate(list.date, list.dateApprox)}</span>
        </div>
      </div>
      <div class="watch-bar">
        ${list.youtube
          ? `<a class="yt" href="${ytWatch(list.youtube)}" target="_blank" rel="noopener">▶ Watch</a>
             <span>${esc(list.videoTitle || list.title)}</span>
             <button class="btn-outline" style="margin-left:auto;font-size:.95rem;padding:4px 12px" id="embed-toggle">${P.list === list ? "Close player" : "Play here"}</button>`
          : `<span class="muted">Video coming soon.</span>`}
        ${list.description ? `<span class="muted">${esc(list.description)}</span>` : ""}
      </div>
      <div id="embed-slot" class="embed-slot${P.list === list ? " open" : ""}">${P.list === list ? `<div class="embed-space"></div>` : ""}</div>
      ${list.cards.some((c) => c.jail) ? `<p class="jail-note">${JAIL_ICON}<span>Cards behind bars are in jail: we suggest you do not run them in your cube, whatever their power.</span></p>` : ""}
      ${mode === "order" ? orderHTML : `<div class="board">${rowsHTML}</div>`}
      <div class="legend" style="margin-top:10px">${rarities.map((r) => `<span style="--c:var(--r-${r})">${r}</span>`).join("")}</div>`;

    document.getElementById("list-picker").addEventListener("change", (e) => {
      location.hash = `#/tierlist/${e.target.value}${mode === "cards" ? "" : `?view=${mode}`}`;
    });
    state.current = list;
    const toggle = document.getElementById("embed-toggle");
    if (toggle) toggle.addEventListener("click", () => (P.list === list ? closePlayer() : playAt(list, null)));
    if (P.list === list) attachPlayer();

    // Dim cards that do not match the in-list search or the rarity filter.
    const input = document.getElementById("in-list");
    const off = new Set();
    const applyFilter = () => {
      const f = norm(input.value);
      app.querySelectorAll(".chip, .art-card, tr[data-row]").forEach((el) => {
        const name = el.dataset.row || norm(el.dataset.card);
        el.classList.toggle("dim", Boolean(f && !name.includes(f)) || off.has(el.dataset.rarity));
      });
    };
    input.addEventListener("input", applyFilter);
    const rf = document.getElementById("rarity-filter");
    if (rf) rf.addEventListener("click", (e) => {
      const b = e.target.closest("[data-r]");
      if (!b) return;
      const on = b.getAttribute("aria-pressed") === "true";
      b.setAttribute("aria-pressed", String(!on));
      if (on) off.add(b.dataset.r); else off.delete(b.dataset.r);
      applyFilter();
    });

    const el = app.querySelector(".highlight");
    if (el) el.scrollIntoView({ block: "center" });
  }


  /* ---------- Advanced search ---------- */

  const ADV_PAGE = 240;
  let advRecs = null;
  function advancedRecords() {
    if (advRecs) return advRecs;
    const cubeOf = new Map();
    for (const cube of state.cubes || []) {
      const keys = [JDGQuery.squash(cube.slug), JDGQuery.squash(cube.cubecobra), JDGQuery.squash(cube.name)];
      for (const c of cube.cards) {
        for (const k of new Set([norm(c.name), norm(c.name.split(" // ")[0])])) {
          if (!cubeOf.has(k)) cubeOf.set(k, []);
          cubeOf.get(k).push(...keys);
        }
      }
    }
    advRecs = [...state.index].map(([k, e]) => {
      const { list, card } = e.entries[0];
      return {
        name: e.name, info: state.cards[k] || null, gi: gradeIndex(card), jail: !!card.jail, card, list,
        lists: e.entries.map((x) => x.list.title),
        cubes: cubeOf.get(k) || cubeOf.get(norm(e.name.split(" // ")[0])) || [],
      };
    });
    return advRecs;
  }

  const ORDERS = {
    grade: (a, b) => a.gi - b.gi || rawMod(b.card) - rawMod(a.card),
    name: () => 0,
    mv: (a, b) => (a.info?.cmc ?? 99) - (b.info?.cmc ?? 99),
    date: (a, b) => new Date(b.list.date) - new Date(a.list.date),
    color: (a, b) => colorRank(a) - colorRank(b),
  };
  const colorRank = (r) => {
    const c = r.info?.colors || [];
    return c.length === 0 ? 6 : c.length > 1 ? 5 : "WUBRG".indexOf(c[0]);
  };

  function advancedResults(q) {
    const p = JDGQuery.parse(q);
    const order = ORDERS[p.order] ? p.order : "grade";
    if (p.order && !ORDERS[p.order]) p.warnings.push(`We cannot sort by “${p.order}”. Use order:grade, name, mv, date or color.`);
    const byName = (a, b) => a.name.localeCompare(b.name);
    let out = advancedRecords().filter(p.test).sort((a, b) => ORDERS[order](a, b) || byName(a, b));
    if (p.dir === "desc" || p.dir === "asc") {
      const natural = order === "date" ? "desc" : "asc";
      if (p.dir !== natural) out = out.reverse();
    }
    return { results: out, warnings: p.warnings, order };
  }

  function advancedHTML(q, limit = ADV_PAGE) {
    const { results, warnings, order } = advancedResults(q);
    const sortedBy = { grade: "best grade first", name: "sorted by name", mv: "sorted by mana value", date: "most recently graded first", color: "sorted by color" }[order];
    const warn = warnings.length ? `<div class="adv-warn">${warnings.map((w) => `<p>${esc(w)}</p>`).join("")}</div>` : "";
    if (!results.length) return `${warn}<p class="empty">No graded cards match.</p>`;
    const shown = results.slice(0, limit);
    return `${warn}<p class="label">${results.length} card${results.length === 1 ? "" : "s"} found · ${sortedBy}</p>
      <div class="art-chips adv-results">${shown.map((r) => `<div class="art-card${r.card.jail ? " jailed" : ""}" data-card="${esc(r.name)}">
        <button class="img" title="${esc(r.name)} — ${esc(gradeLabel(r.card))}${jailText(r.card)} in ${esc(r.list.title)}" aria-label="${esc(r.name)}, ${esc(gradeLabel(r.card))}${jailText(r.card)}">${imgHTML(r.name)}${jailBars(r.card)}</button>
        <span class="g" style="background:${cardGradeColor(r.card)}">${esc(gradeLabel(r.card))}</span>
        <span class="src">${esc(r.list.title)}</span></div>`).join("")}</div>
      ${results.length > shown.length ? `<p class="more-wrap"><button type="button" class="btn-outline" id="adv-more">Show all ${results.length} cards</button></p>` : ""}`;
  }

  const SYNTAX = [
    ["g:a  g>=b+  g<c", "Most recent grade. A letter alone is the whole tier."],
    ["t:creature  t:\"equipment\"", "Type line"],
    ["o:\"draw a card\"  o:/~ deals \\d damage/", "Rules text. ~ is the card's name. Use /…/ for a pattern."],
    ["c:r  c=wu  c:m  c:c  c:azorius", "Colors. c: means at least these colors."],
    ["id:wu  id:esper", "Color identity. id: means it fits inside these colors."],
    ["mv<=2  mv:even", "Mana value"],
    ["pow>=3  tou<=1  pow>tou", "Power and toughness"],
    ["m:rr  m:{2}{W}", "Mana cost symbols"],
    ["kw:flying", "Keyword"],
    ["r:common  r<=u", "Rarity. Alone, it checks paper printings."],
    ["game:arena  -game:paper", "Printed on Arena, paper or MTGO"],
    ["game:arena r<=u", "With game:, r: checks that game's printings: here, common or uncommon on Arena"],
    ["s:mh3", "Set code of the printing on the site"],
    ["is:jail  -is:jail", "Cards in jail: we suggest you do not run them in your cube"],
    ["is:mdfc  is:dfc  is:adventure  is:vanilla", "Card layout and more"],
    ["list:guild  list:\"blue 2\"", "A tier list that graded the card"],
    ["cube:jdgp  cube:allstars", "Cards in one of our cubes"],
    ["order:mv  order:name  order:date  dir:desc", "Sort order. The default is grade."],
    ["-t:creature  (c:r or c:g)  !\"Fire Covenant\"", "- means not. Use or and ( ) to group. ! is an exact name."],
  ];
  const EXAMPLES = ["g>=a t:creature mv<=2", "c:u g:s", "o:\"draw a card\" -t:creature g>=a", "cube:jdgp g<=c", "id:rakdos g>=b order:mv"];

  function syntaxHelpHTML(open = false) {
    return `<details class="syntax-help"${open ? " open" : ""}>
      <summary>Advanced search</summary>
      <p>Search like on Scryfall. Put terms side by side to need all of them. Every search uses the most recent grade we gave each card. Try:
        ${EXAMPLES.map((x) => `<a class="mono" href="#/search?q=${encodeURIComponent(x)}">${esc(x)}</a>`).join(" ")}</p>
      <table class="table syntax">${SYNTAX.map(([a, b]) => `<tr><td class="mono">${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table>
    </details>`;
  }

  /* ---------- Search page ---------- */

  function appearancesHTML(entries) {
    return entries.map(({ list, card }) => `
      <div class="app">
        ${gpill(card)}
        <a href="#/tierlist/${list.slug}?card=${encodeURIComponent(card.name)}">${esc(list.title)}</a>
        <span class="date">${fmtDate(list.date, list.dateApprox)}</span>
        ${!list.youtube ? `<span class="date">video coming soon</span>`
          : cardTime(list, card) != null ? `<a class="watch" href="${ytWatch(list.youtube, cardTime(list, card))}" target="_blank" rel="noopener" data-v="${list.youtube}" data-t="${cardTime(list, card)}">▶ Watch review at ${fmtTime(cardTime(list, card))}</a>`
          : `<a class="watch" href="${ytWatch(list.youtube)}" target="_blank" rel="noopener">▶ Watch review</a>`}
      </div>`).join("");
  }

  function searchResultsHTML(q) {
    if (!q.trim()) return `<p class="empty">Type a card name to see its grade, its tier list and the video where we reviewed it.</p>`;
    if (JDGQuery.isAdvanced(q)) return advancedHTML(q);
    const results = search(q);
    if (!results.length) return `<p class="empty">We have not tier listed “${esc(q)}” yet.</p>`;
    return `<p class="label">${results.length} card${results.length === 1 ? "" : "s"} found</p>
      <div class="results">${results.slice(0, 60).map((r) => {
        const info = cardInfo(r.name);
        return `<article class="result">
          <button class="thumbbtn" data-card="${esc(r.name)}" aria-label="Show ${esc(r.name)}">${imgHTML(r.name, "small")}</button>
          <div><h3><button type="button" class="name-btn" data-card="${esc(r.name)}" data-preview>${esc(r.name)}</button></h3>${info ? `<div class="type">${esc(info.type_line)}</div>` : ""}<div class="apps">${appearancesHTML(r.entries)}</div>${cardPageUrl(r.name) ? `<a class="more page-link" href="${cardPageUrl(r.name)}">Card page</a>` : ""}</div>
        </article>`;
      }).join("")}</div>`;
  }

  function viewSearch(params) {
    const q = params.get("q") || "";
    app.innerHTML = `
      <div class="page-head"><div><h1>Card search</h1><p>Search ${state.index.size} cards from ${state.lists.length} tier lists.</p></div></div>
      <div class="search-big"><input type="search" id="search-input" value="${esc(q)}" placeholder="Card name, or a search such as g>=a t:creature" aria-label="Search cards" autocomplete="off" spellcheck="false"></div>
      ${syntaxHelpHTML(params.get("adv") === "1")}
      <div id="search-results">${searchResultsHTML(q)}</div>`;
    const results = document.getElementById("search-results");
    results.addEventListener("click", (e) => {
      if (e.target.id === "adv-more") results.innerHTML = advancedHTML(input.value, Infinity);
    });
    const input = document.getElementById("search-input");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.addEventListener("input", debounce(() => {
      history.replaceState(null, "", `#/search${input.value ? `?q=${encodeURIComponent(input.value)}` : ""}`);
      document.getElementById("search-results").innerHTML = searchResultsHTML(input.value);
    }, 120));
  }

  function viewNotFound() {
    app.innerHTML = `<div class="page-head"><div><h1>Page not found</h1><p><a href="#/">Go to the home page</a></p></div></div>`;
  }

  /* ---------- Card modal ---------- */

  const modal = document.getElementById("card-modal");
  const modalBody = document.getElementById("modal-body");
  const preview = document.getElementById("hover-preview");
  const hidePreview = () => { preview.hidden = true; };

  function openCard(name) {
    const entry = state.index.get(norm(name));
    if (!entry) return;
    hidePreview();
    const info = cardInfo(name);
    modalBody.innerHTML = `
      <div>
        <div class="big${entry.entries[0].card.jail ? " jailed" : ""}">${imgHTML(name, "large")}${jailBars(entry.entries[0].card)}</div>
        ${info?.back_image ? `<button class="btn-outline" id="flip" style="margin-top:10px;width:100%;justify-content:center">Flip card</button>` : ""}
      </div>
      <div>
        <h2 id="modal-title">${esc(entry.name)}</h2>
        ${info ? `<div class="type">${esc(info.type_line)}</div>` : ""}
        ${availHTML(info)}
        ${entry.entries[0].card.jail ? `<p class="jail-note">${JAIL_ICON}<span>${JAIL_NOTE}</span></p>` : ""}
        <span class="label">Our grades</span>
        <div class="apps">${appearancesHTML(entry.entries)}</div>
        ${cardPageUrl(entry.name) ? `<p class="page-link"><a class="more" href="${cardPageUrl(entry.name)}">Card page</a></p>` : ""}
        ${window.JDGBuy.html(state.site.shops, entry.name, info)}
      </div>`;
    modalBody.dataset.open = entry.name;
    window.JDGBuy.wire(modalBody, {
      shops: state.site.shops, name: entry.name, info,
      img: modalBody.querySelector(".big img"), flip: document.getElementById("flip"),
      // Stop if the visitor closed this popup or opened another card meanwhile.
      alive: () => !modal.hidden && modalBody.dataset.open === entry.name,
    });

    modal.hidden = false;
    modal.querySelector(".modal-close").focus();
  }
  const closeCard = () => { modal.hidden = true; };
  modal.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeCard(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.hidden) closeCard(); });
  app.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const c = e.target.closest("[data-card]");
    if (c) openCard(c.dataset.card);
  });
  modalBody.addEventListener("click", (e) => { if (e.target.closest("a")) closeCard(); });

  /* ---------- Hover preview (mouse only) ---------- */

  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    app.addEventListener("mouseover", (e) => {
      const el = e.target.closest("[data-preview]");
      if (!el) return;
      const src = imgSrc(el.dataset.card);
      if (!src) return;
      preview.src = src;
      preview.hidden = false;
    });
    app.addEventListener("mousemove", (e) => {
      if (preview.hidden) return;
      const w = 240, h = 335, pad = 18;
      let x = e.clientX + pad;
      if (x + w > innerWidth - 8) x = e.clientX - w - pad;
      const y = Math.max(8, Math.min(e.clientY - h / 2, innerHeight - h - 8));
      preview.style.left = x + "px";
      preview.style.top = y + "px";
    });
    app.addEventListener("mouseout", (e) => {
      if (e.target.closest("[data-preview]") && !e.relatedTarget?.closest?.("[data-preview]")) hidePreview();
    });
  }

  /* ---------- Video player on the tier list page ---------- */
  // One YouTube player for the open tier list. It sits over the placeholder under the
  // watch bar (#embed-slot .embed-space). When that placeholder scrolls out of view, the
  // player docks: bottom right on desktop, full width at the bottom on phones. It lives
  // outside #app, so switching between the Cards, Names and Episode order views keeps it
  // playing. Timestamp links seek it instead of opening YouTube (a normal click only;
  // Ctrl/Cmd-click and middle-click still open YouTube).

  const P = { list: null, yt: null, ready: false, pending: null, docked: false, io: null };
  const playerEl = document.createElement("div");
  playerEl.className = "player";
  playerEl.hidden = true;
  playerEl.innerHTML = `
    <div class="player-bar">
      <span class="player-title"></span>
      <a class="player-yt" target="_blank" rel="noopener" title="Open on YouTube">YouTube</a>
      <button type="button" class="player-close" aria-label="Close player" title="Close player">✕</button>
    </div>
    <div class="player-frame"></div>`;
  document.body.appendChild(playerEl);
  const frame = playerEl.querySelector(".player-frame");
  playerEl.querySelector(".player-close").addEventListener("click", () => closePlayer());
  // Keep the YouTube link at the current moment of the video.
  playerEl.querySelector(".player-yt").addEventListener("click", (e) => {
    const t = P.ready && P.yt?.getCurrentTime ? Math.floor(P.yt.getCurrentTime()) : null;
    e.currentTarget.href = ytWatch(P.list.youtube, t);
  });

  // The YouTube IFrame API, loaded the first time the player opens. null if it fails.
  let ytApi = null;
  const loadYT = () => ytApi || (ytApi = new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
    setTimeout(() => resolve(window.YT?.Player ? window.YT : null), 8000);
  }));

  // Without the API: a plain embed. Seeking reloads it at the new time.
  const plainEmbed = (t) => {
    frame.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${P.list.youtube}?autoplay=1&playsinline=1&rel=0${t ? `&start=${t}` : ""}" title="${esc(P.list.title)} video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  };

  function playAt(list, t) {
    if (P.list === list) {
      if (t == null) return;
      if (P.yt && P.ready) { P.yt.seekTo(t, true); P.yt.playVideo(); }
      else if (P.yt) P.pending = t;
      else plainEmbed(t);
      return;
    }
    closePlayer();
    P.list = list;
    playerEl.querySelector(".player-title").textContent = list.title;
    playerEl.querySelector(".player-yt").href = ytWatch(list.youtube);
    frame.innerHTML = `<div class="player-target"></div>`;
    const slot = document.getElementById("embed-slot");
    if (slot) { slot.classList.add("open"); slot.innerHTML = `<div class="embed-space"></div>`; }
    const toggle = document.getElementById("embed-toggle");
    if (toggle) toggle.textContent = "Close player";
    playerEl.hidden = false;
    attachPlayer();
    loadYT().then((YT) => {
      if (P.list !== list) return;
      if (!YT) return plainEmbed(t);
      P.yt = new YT.Player(frame.querySelector(".player-target"), {
        host: "https://www.youtube-nocookie.com",
        videoId: list.youtube,
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, start: t || 0 },
        events: {
          onReady: (e) => {
            P.ready = true;
            e.target.playVideo();
            if (P.pending != null) { e.target.seekTo(P.pending, true); P.pending = null; }
          },
        },
      });
    });
  }

  function closePlayer() {
    P.io?.disconnect();
    try { P.yt?.destroy(); } catch (_) { /* already gone */ }
    Object.assign(P, { list: null, yt: null, ready: false, pending: null, io: null });
    frame.innerHTML = "";
    playerEl.hidden = true;
    setDocked(false);
    const slot = document.getElementById("embed-slot");
    if (slot) { slot.classList.remove("open"); slot.innerHTML = ""; }
    const toggle = document.getElementById("embed-toggle");
    if (toggle) toggle.textContent = "Play here";
  }

  function setDocked(on) {
    P.docked = on;
    playerEl.classList.toggle("docked", on);
    document.body.classList.toggle("player-docked", on);
    placePlayer();
  }

  // Put the player over the placeholder, or let the docked CSS place it.
  function placePlayer() {
    const space = document.querySelector("#embed-slot .embed-space");
    if (!P.list || P.docked || !space) { playerEl.style.cssText = ""; return; }
    const r = space.getBoundingClientRect();
    playerEl.style.cssText = `top:${r.top + scrollY}px;left:${r.left + scrollX}px;width:${r.width}px`;
  }

  // Watch the placeholder: dock the player while it is hidden under the header or off screen.
  function attachPlayer() {
    P.io?.disconnect();
    const space = document.querySelector("#embed-slot .embed-space");
    if (!space) return;
    const header = document.querySelector(".site-header")?.offsetHeight || 0;
    P.io = new IntersectionObserver(([en]) => setDocked(!en.isIntersecting), { rootMargin: `-${header}px 0px 0px 0px` });
    P.io.observe(space);
    placePlayer();
  }
  new ResizeObserver(() => placePlayer()).observe(app);
  window.addEventListener("resize", placePlayer);

  // A plain click on a timestamp for the video of this page plays it here.
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-t][data-v]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const list = state.current;
    if (!list || a.dataset.v !== list.youtube) return;
    e.preventDefault();
    closeCard();
    playAt(list, Number(a.dataset.t));
  });

  /* ---------- Router ---------- */

  const brandSub = document.getElementById("brand-sub");
  function render() {
    closeCard();
    hidePreview();
    const [path, qs] = (location.hash.slice(1) || "/").split("?");
    const params = new URLSearchParams(qs || "");
    const parts = path.split("/").filter(Boolean);
    state.current = null;
    if (P.list && !(parts[0] === "tierlist" && decodeURIComponent(parts[1] || "") === P.list.slug)) closePlayer();
    const section = parts[0] === "tierlist" ? "tierlists" : parts[0];
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === section));
    const titles = { videos: "Videos", tierlists: "Tier Lists", search: "Card Search" };
    brandSub.textContent = titles[section] || "Home";
    switch (parts[0]) {
      case undefined: viewHome(); break;
      case "videos": viewVideos(params); break;
      case "tierlists": viewTierlists(); break;
      case "tierlist": viewTierlist(decodeURIComponent(parts[1] || ""), params); break;
      case "search": viewSearch(params); break;
      default: viewNotFound();
    }
    const list = parts[0] === "tierlist" && state.lists.find((l) => l.slug === parts[1]);
    document.title = `${list ? list.title : titles[section] || "Peasant Cube tier lists"} · Jank Diver Gaming`;
    if (!params.get("card")) window.scrollTo(0, 0);
  }

  window.addEventListener("hashchange", render);
  load().then(render).catch((err) => {
    console.error(err);
    app.innerHTML = `<div class="page-head"><div><h1>Could not load data</h1><p class="mono">${esc(err.message)}</p>
      <p>Open the site through a web server (for example <code>python3 -m http.server</code>), not as a local file.</p></div></div>`;
  });
})();
