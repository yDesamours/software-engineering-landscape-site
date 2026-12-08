{
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const routeOf = (id) => id.replace(".", "-");
const pad = (n) => String(n).padStart(2, "0");

// ---------- per-viewer storage (optional convenience) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem("sel." + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sel." + k, JSON.stringify(v)); } catch {} },
};
let read = new Set(store.get("read", []));
const saveRead = () => { store.set("read", [...read]); updatePill(); };

// ---------- data ----------
let cat, order = [], byId = new Map(), modById = new Map(), phaseOfMod = new Map(), plannedById = new Map();
const dataCache = new Map();
function loadData(name) {
  if (!dataCache.has(name)) dataCache.set(name, new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = `data/${name}.js`;
    s.onload = () => (window.SEL_DATA?.[name] ? res(window.SEL_DATA[name]) : rej(new Error(name)));
    s.onerror = () => { dataCache.delete(name); rej(new Error(name)); };
    document.head.append(s);
  }));
  return dataCache.get(name);
}
const loadModule = (n) => loadData(`m${pad(n)}`);

// ---------- sidebar ----------
const side = $("#side"), sideInner = $("#sideInner"), scrim = $("#scrim"), menuBtn = $("#menuBtn");
let openMods = new Set(store.get("open", []));
function renderSide(curMod, curId) {
  if (curMod) openMods.add(curMod);
  sideInner.innerHTML = cat.phases.map((p) => `
    <section class="ph" style="--pc:var(--p${p.n})">
      <h3 class="ph-h"><i></i>Phase ${p.n} · ${esc(p.title)}</h3>
      <ul class="tree">${p.modules.map((m) => {
        const done = m.articles.filter((a) => read.has(a.id)).length, total = m.articles.length;
        const open = openMods.has(m.n);
        return `<li class="mod${m.n === curMod ? " current" : ""}">
          <button data-mod="${m.n}" aria-expanded="${open}"><span class="n">${m.n}</span><span class="t">${esc(m.title)}</span><span class="c${done && done === total ? " done" : ""}">${done ? done + "/" : ""}${total}</span></button>
          ${open ? `<ul class="arts">${[...m.articles.map((a) => `<li><a href="#${routeOf(a.id)}" class="${a.id === curId ? "on " : ""}${read.has(a.id) ? "read" : ""}"${a.id === curId ? ' aria-current="page"' : ""}><span class="id">${a.id}</span><span>${esc(a.title)}</span></a></li>`),
            ...m.planned.map((a) => `<li><a href="#${routeOf(a.id)}" class="planned"><span class="id">${a.id}</span><span>${esc(a.title)}</span></a></li>`)].join("")}
            <li><a href="#module-${m.n}"><span class="id">→</span><span>Module overview</span></a></li></ul>` : ""}
        </li>`;
      }).join("")}</ul>
    </section>`).join("");
  const on = $(".arts a.on", sideInner);
  if (on) on.scrollIntoView({ block: "nearest" });
}
sideInner.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-mod]");
  if (b) {
    const n = +b.dataset.mod;
    openMods.has(n) ? openMods.delete(n) : openMods.add(n);
    store.set("open", [...openMods]);
    const r = parseRoute();
    renderSide(r.mod ?? null, r.id ?? null);
    $(`button[data-mod="${n}"]`, sideInner)?.focus();
  } else if (e.target.closest("a")) closeDrawer();
});
function openDrawer() { side.classList.add("open"); scrim.hidden = false; menuBtn.setAttribute("aria-expanded", "true"); }
function closeDrawer() { side.classList.remove("open"); scrim.hidden = true; menuBtn.setAttribute("aria-expanded", "false"); }
menuBtn.addEventListener("click", () => side.classList.contains("open") ? closeDrawer() : openDrawer());
scrim.addEventListener("click", closeDrawer);

function updatePill() {
  $("#progressPill").textContent = cat ? `${read.size} / ${cat.totals.articles} read` : "";
}

// ---------- routing ----------
function parseRoute() {
  const h = decodeURIComponent(location.hash.slice(1));
  let m;
  if (!h) return { view: "home" };
  if ((m = h.match(/^module-(\d+)$/))) return { view: "module", mod: +m[1] };
  if ((m = h.match(/^(\d+)-(\d[a-z]?)$/))) {
    const id = `${m[1]}.${m[2]}`;
    if (byId.has(id)) return { view: "article", id, mod: byId.get(id).mod };
    if (plannedById.has(id)) return { view: "planned", id, mod: +m[1] };
  }
  return { view: "missing" };
}
const main = $("#main");
async function route() {
  const r = parseRoute();
  tocTrack = null;
  window.SEL_WIDGETS?.cleanup();
  setReadbar(0);
  renderSide(r.mod ?? null, r.id ?? null);
  if (r.view === "home") renderHome();
  else if (r.view === "module") renderModule(r.mod);
  else if (r.view === "article") await renderArticle(r.id);
  else if (r.view === "planned") renderPlanned(r.id);
  else main.innerHTML = `<div class="page"><h1>Not on the map</h1><p class="lede">This address doesn't match an article or a module. <a href="#">Back to the map</a>.</p></div>`;
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
}

// ---------- home ----------
const SKELETON = [
  ["The Problem", "A concrete situation that goes wrong"], ["What It Is", "The name and a plain definition"],
  ["Recognizing the Problem", "Signals to spot it in your system"], ["How It Works", "The mechanism, before code"],
  ["When It's Appropriate", "Scenarios where it pays"], ["When It's Overkill", "Adopting it too early"],
  ["Trade-offs", "What it costs once you have it"], ["Alternatives", "Other routes to the same goal"],
  ["How to Achieve It", "An incremental adoption path"], ["Implementation", "One language, minimal code"],
  ["Further Reading", "Real sources to go deeper"],
];
function renderHome() {
  document.title = "Software Engineering Landscape";
  const hours = Math.round(cat.totals.words / 230 / 60);
  const last = store.get("last", null);
  const lastA = last && byId.get(last);
  main.innerHTML = `<div class="page">
    <div class="hero">
      <div>
        <h1>${esc(cat.title)}</h1>
        <p class="lede">${esc(cat.tagline)} Each article starts from a situation that goes wrong, names the technique, and weighs what it costs.</p>
      </div>
      <div>
        <div class="stats">
          <div><b>${cat.totals.articles}</b><span>articles</span></div>
          <div><b>${cat.phases.reduce((s, p) => s + p.modules.length, 0)}</b><span>modules</span></div>
          <div><b>${cat.phases.length}</b><span>phases</span></div>
          <div><b>${hours} h</b><span>of reading</span></div>
        </div>
      </div>
    </div>
    <button class="finder" data-open-search>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      Describe what's going wrong in your system, or search a technique
    </button>
    ${lastA ? `<p class="continue">Continue where you left off: <a href="#${routeOf(last)}">${last} · ${esc(lastA.title)}</a></p>` : ""}
    <div class="section-h" style="margin-top:clamp(32px,5vw,56px)"><h2>The map</h2><p>Seven regions, from foundations to finishing. Bars fill as you mark articles read.</p></div>
    <div class="atlas">${cat.phases.map((p) => {
      const arts = p.modules.flatMap((m) => m.articles);
      return `<section class="region" style="--pc:var(--p${p.n})">
        <div class="region-h"><small>Phase ${p.n}</small><strong>${esc(p.title)}</strong><span>${p.modules.length} modules · ${arts.length} articles</span></div>
        <div class="plots">${p.modules.map((m) => {
          const done = m.articles.filter((a) => read.has(a.id)).length, total = m.articles.length;
          const mins = m.articles.reduce((s, a) => s + a.minutes, 0);
          return `<a class="plot" href="#module-${m.n}"><span class="n">Module ${m.n}</span><span class="t">${esc(m.title)}</span>
            <span class="meter" aria-hidden="true"><i style="width:${total ? (100 * done / total).toFixed(1) : 0}%"></i></span>
            <span class="m"><span>${done ? `${done}/${total} read` : `${total} article${total === 1 ? "" : "s"}`}${m.quiz || m.articles.some((a) => a.widgets) ? ` · <em class="live">interactive</em>` : ""}</span><span>${Math.round(mins / 6) / 10} h</span></span></a>`;
        }).join("")}</div></section>`;
    }).join("")}</div>
    <section class="skeleton">
      <div class="section-h"><h2>How every article is built</h2><p>The same eleven sections, so you can jump straight to the part you need.</p></div>
      <ol class="steps">${SKELETON.map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join("")}</ol>
    </section>
  </div>`;
}

// ---------- module ----------
function renderModule(n) {
  const m = modById.get(n);
  if (!m) { main.innerHTML = `<div class="page"><h1>No module ${n}</h1></div>`; return; }
  const p = phaseOfMod.get(n);
  const mins = m.articles.reduce((s, a) => s + a.minutes, 0);
  document.title = `Module ${n}: ${m.title}`;
  main.innerHTML = `<div class="page" style="--pc:var(--p${p.n})">
    <p class="crumbs"><a href="#">Map</a><span>/</span><span>Phase ${p.n} · ${esc(p.title)}</span></p>
    <header class="mod-head"><h1>${esc(m.title)}</h1>
      <div class="meta"><span class="chip id">Module ${n}</span><span class="chip">${m.articles.length} articles</span><span class="chip">${Math.round(mins / 6) / 10} h reading</span></div></header>
    <div class="cards">${m.articles.map((a) => `<a class="card${read.has(a.id) ? " read" : ""}" href="#${routeOf(a.id)}">
        <span class="id">${a.id}</span><h3>${esc(a.title)}</h3><p>${esc(a.summary)}</p>
        ${a.signals.length ? `<ul class="sig"><small>You may have this problem if</small>${a.signals.slice(0, 2).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
        <span class="foot"><span class="chip">${a.minutes} min</span>${a.lang ? `<span class="chip">${esc(a.lang)}</span>` : ""}${a.widgets ? `<span class="chip live">interactive</span>` : ""}${read.has(a.id) ? `<span class="chip">read</span>` : ""}</span></a>`).join("")}
      ${m.planned.map((a) => `<a class="card planned" href="#${routeOf(a.id)}"><span class="id">${a.id}</span><h3>${esc(a.title)}</h3><p>Not written yet. Other articles already point here.</p></a>`).join("")}
    </div>
    ${m.quiz ? `<section class="quiz-wrap" aria-labelledby="qzh"><div class="section-h"><h2 id="qzh">Which article solves it?</h2><p>${m.quiz} situations from real systems. Pick the article that deals with each one.</p></div><div class="quiz" data-quiz="${n}"><p class="loading">Loading the exercise…</p></div></section>` : ""}
    ${pnModules(n)}
  </div>`;
  if (m.quiz) window.SEL_WIDGETS?.mount(main, widgetCtx());
}
function pnModules(n) {
  const mods = cat.phases.flatMap((p) => p.modules);
  const i = mods.findIndex((m) => m.n === n);
  const prev = mods[i - 1], next = mods[i + 1];
  return `<nav class="pn" aria-label="Other modules" style="max-width:900px">${prev ? `<a href="#module-${prev.n}"><small>← Module ${prev.n}</small>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a class="next" href="#module-${next.n}"><small>Module ${next.n} →</small>${esc(next.title)}</a>` : ""}</nav>`;
}

// ---------- article ----------
async function renderArticle(id) {
  const a = byId.get(id), m = modById.get(a.mod), p = phaseOfMod.get(a.mod);
  document.title = `${id} ${a.title}`;
  main.innerHTML = `<div class="page"><p class="loading big">Opening ${id}…</p></div>`;
  let data;
  try { data = (await loadModule(a.mod))[id]; } catch (e) {
    main.innerHTML = `<div class="page"><h1>${esc(a.title)}</h1><p class="notice">The article couldn't be loaded. Check your connection and reload the page.</p></div>`; return;
  }
  if (parseRoute().id !== id) return; // navigated away while loading
  store.set("last", id);
  const i = order.indexOf(id), prev = byId.get(order[i - 1]), next = byId.get(order[i + 1]);
  main.innerHTML = `<div class="page" style="--pc:var(--p${p.n})">
    <div class="art"><article class="art-main">
      <p class="crumbs"><a href="#">Map</a><span>/</span><span>Phase ${p.n}</span><span>/</span><a href="#module-${a.mod}">Module ${a.mod} · ${esc(m.title)}</a></p>
      <header class="art-head"><h1>${esc(a.title)}</h1>
        <div class="meta"><span class="chip id">${id}</span><span class="chip">${a.minutes} min read</span>${a.lang ? `<span class="chip">Code in ${esc(a.lang)}</span>` : ""}</div></header>
      ${data.toc.length > 3 ? `<nav class="outline-strip" aria-label="Sections">${data.toc.map((t) => `<button data-go="${t.id}"${t.kind ? ` data-kind="${t.kind}"` : ""}>${esc(t.text)}</button>`).join("")}</nav>` : ""}
      <div class="prose" id="prose">${data.html}</div>
      <div class="art-foot"><button class="btn${read.has(id) ? " on" : ""}" id="readBtn" aria-pressed="${read.has(id)}">${read.has(id) ? "✓ Read" : "Mark as read"}</button><a href="#module-${a.mod}">${m.quiz ? `Test yourself: Module ${a.mod} exercise` : `All of Module ${a.mod}`}</a></div>
      <nav class="pn" aria-label="Previous and next article">${prev ? `<a href="#${routeOf(prev.id)}"><small>← ${prev.id}</small>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a class="next" href="#${routeOf(next.id)}"><small>${next.id} →</small>${esc(next.title)}</a>` : ""}</nav>
    </article>
    <aside class="toc" aria-label="On this page"><h4>On this page</h4>${data.toc.map((t) => `<a href="#${routeOf(id)}" data-go="${t.id}">${esc(t.text)}</a>`).join("")}</aside></div>
  </div>`;
  enhanceCode($("#prose"));
  if ($("#prose .widget")) window.SEL_WIDGETS?.mount($("#prose"), widgetCtx());
  $("#readBtn").addEventListener("click", (e) => {
    read.has(id) ? read.delete(id) : read.add(id);
    saveRead();
    const on = read.has(id);
    e.currentTarget.classList.toggle("on", on); e.currentTarget.setAttribute("aria-pressed", on);
    e.currentTarget.textContent = on ? "✓ Read" : "Mark as read";
    renderSide(a.mod, id);
  });
  // outline links scroll within the page; the hash stays the article's route
  main.querySelectorAll("[data-go]").forEach((el) => el.addEventListener("click", (e) => {
    e.preventDefault();
    document.getElementById(el.dataset.go)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  tocTrack = { links: [...main.querySelectorAll(".toc a")], heads: [...main.querySelectorAll(".prose h2[id]")] };
  onScroll();
}
let tocTrack = null;
const widgetCtx = () => ({ esc, routeOf, store, loadData, titleOf: (id) => byId.get(id)?.title || id });
function renderPlanned(id) {
  const pl = plannedById.get(id), m = modById.get(+id.split(".")[0]);
  document.title = `${id} (not written yet)`;
  main.innerHTML = `<div class="page"><p class="crumbs"><a href="#">Map</a><span>/</span><a href="#module-${m.n}">Module ${m.n} · ${esc(m.title)}</a></p>
    <h1>${esc(pl.title)}</h1><div class="meta" style="margin-bottom:20px"><span class="chip id">${id}</span><span class="chip">not written yet</span></div>
    <p class="notice">This article is on the map and other articles already link to it, but it hasn't been written yet.</p></div>`;
}
function enhanceCode(root) {
  root.querySelectorAll("pre.code").forEach((pre) => {
    const box = document.createElement("div"); box.className = "codebox";
    pre.replaceWith(box); box.append(pre);
    const bar = document.createElement("div"); bar.className = "bar";
    if (pre.dataset.lang) { const l = document.createElement("span"); l.className = "lang"; l.textContent = pre.dataset.lang; bar.append(l); }
    const b = document.createElement("button"); b.className = "copy"; b.type = "button"; b.textContent = "Copy";
    b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(pre.innerText); b.textContent = "Copied"; } catch { b.textContent = "Select and copy"; }
      setTimeout(() => (b.textContent = "Copy"), 1600);
    });
    bar.append(b); box.append(bar);
  });
}

// ---------- reading bar ----------
function setReadbar(f) { $("#readbar").style.width = `${(f * 100).toFixed(2)}%`; }
function onScroll() {
  const pr = $("#prose");
  if (!pr) return setReadbar(0);
  const r = pr.getBoundingClientRect();
  setReadbar(Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight * .6))));
  if (tocTrack?.heads.length) {
    let cur = tocTrack.heads[0].id;
    for (const h of tocTrack.heads) { if (h.getBoundingClientRect().top < innerHeight * .3) cur = h.id; else break; }
    tocTrack.links.forEach((l) => l.classList.toggle("on", l.dataset.go === cur));
  }
}
addEventListener("scroll", onScroll, { passive: true });

// ---------- search ----------
const palette = $("#palette"), q = $("#q"), results = $("#results");
let ms = null, msLoading = null, sel = 0, hits = [], STOP = new Set();
function ensureSearch() {
  if (ms || msLoading) return msLoading;
  msLoading = loadData("search").then(({ options, stop, index }) => {
    STOP = new Set(stop);
    ms = MiniSearch.loadJS(index, { ...options, processTerm: (t) => (STOP.has(t.toLowerCase()) ? null : t.toLowerCase()) });
  });
  return msLoading;
}
function openSearch(initial = "") {
  palette.hidden = false; q.value = initial; q.focus(); doSearch();
  ensureSearch()?.then(doSearch);
}
function closeSearch() { palette.hidden = true; }
const SEARCH_OPTS = { prefix: (t) => t.length > 2, fuzzy: (t) => (t.length > 4 ? 0.15 : false), combineWith: "AND",
  boost: { title: 3, idText: 4, signals: 1.6, summary: 1.2, headings: 1, moduleTitle: .8, problem: .7 } };
function doSearch() {
  const text = q.value.trim();
  if (!text) { hits = order.filter((id) => !read.has(id)).slice(0, 0); results.innerHTML = `<li class="empty">Type a symptom (“duplicate emails after retries”), a technique (“outbox”) or an article number (“37.2a”).</li>`; return; }
  if (!ms) { results.innerHTML = `<li class="empty">Loading the index…</li>`; return; }
  const exact = text.match(/^(\d{1,2})[.\s-](\d[a-z]?)$/i);
  let found = ms.search(text, SEARCH_OPTS);
  if (!found.length) found = ms.search(text, { ...SEARCH_OPTS, combineWith: "OR" });
  hits = found.slice(0, 30).map((h) => h.id);
  if (exact) { const id = `${exact[1]}.${exact[2].toLowerCase()}`; if (byId.has(id)) hits = [id, ...hits.filter((x) => x !== id)]; }
  sel = 0;
  const terms = text.toLowerCase().split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t)).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const mark = (s) => { let o = esc(s); if (terms.length) o = o.replace(new RegExp(`(${terms.join("|")})`, "gi"), "<mark>$1</mark>"); return o; };
  results.innerHTML = hits.length ? hits.map((id, i) => {
    const a = byId.get(id);
    const sig = a.signals.find((s) => terms.some((t) => new RegExp(t, "i").test(s)));
    return `<li role="option" aria-selected="${i === sel}"><a href="#${routeOf(id)}"><span class="id">${id}</span><b>${mark(a.title)}</b><span>${mark(sig ? "Signal: " + sig : a.summary)}</span></a></li>`;
  }).join("") : `<li class="empty">Nothing matches “${esc(text)}”. Try fewer or simpler words.</li>`;
}
function moveSel(d) {
  const items = [...results.querySelectorAll("li[role=option]")];
  if (!items.length) return;
  sel = (sel + d + items.length) % items.length;
  items.forEach((li, i) => li.setAttribute("aria-selected", i === sel));
  items[sel].scrollIntoView({ block: "nearest" });
}
q.addEventListener("input", doSearch);
q.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); moveSel(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); moveSel(-1); }
  else if (e.key === "Enter") { const a = results.querySelectorAll("li[role=option] a")[sel]; if (a) { location.hash = a.getAttribute("href"); closeSearch(); } }
});
results.addEventListener("click", (e) => { if (e.target.closest("a")) closeSearch(); });
palette.addEventListener("click", (e) => { if (e.target === palette) closeSearch(); });
$("#closeSearch").addEventListener("click", closeSearch);
$("#searchBtn").addEventListener("click", () => openSearch());
document.addEventListener("click", (e) => { if (e.target.closest("[data-open-search]")) openSearch(); });
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette.hidden ? openSearch() : closeSearch(); }
  else if (e.key === "/" && palette.hidden && !/input|textarea/i.test(document.activeElement?.tagName)) { e.preventDefault(); openSearch(); }
  else if (e.key === "Escape") { if (!palette.hidden) closeSearch(); else closeDrawer(); }
});

// ---------- boot ----------
loadData("catalog").then((c) => {
  cat = c;
  for (const p of cat.phases) for (const m of p.modules) {
    modById.set(m.n, m); phaseOfMod.set(m.n, p);
    for (const a of m.articles) { byId.set(a.id, { ...a, mod: m.n }); order.push(a.id); }
    for (const a of m.planned) plannedById.set(a.id, a);
  }
  updatePill();
  addEventListener("hashchange", route);
  route();
}).catch(() => { main.innerHTML = `<div class="page"><p class="notice">The map couldn't be loaded. Reload the page to try again.</p></div>`; });
}
