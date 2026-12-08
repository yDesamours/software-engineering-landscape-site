// Builds the static site into dist/: app shell + JSON data (catalog, one file per module, search index).
// Usage: node scripts/build.mjs
import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import hljs from "highlight.js";
import MiniSearch from "minisearch";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CONTENT = path.join(ROOT, "content");
const DIST = path.join(ROOT, "dist");
const map = JSON.parse(fs.readFileSync(path.join(ROOT, "map.json"), "utf8"));

// ---------- helpers ----------
const routeOf = (id) => id.replace(".", "-");
const slugify = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const stripMd = (s) => s.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/[_*]([^_*]+)[_*]/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").trim();
const LANG_NAMES = { ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", go: "Go", java: "Java",
  kotlin: "Kotlin", python: "Python", sql: "SQL", graphql: "GraphQL" };
const KINDS = [
  ["problem", /^The Problem/i], ["what", /^What It Is/i], ["recognize", /^Recogni[sz]ing/i],
  ["how", /^How It Works/i], ["when", /^When It's Appropriate|^When It Is Appropriate/i],
  ["overkill", /^When It's Unnecessary|^When It Is Unnecessary/i], ["tradeoffs", /^Trade-?offs/i],
  ["alternatives", /^Alternatives/i], ["achieve", /^How to Achieve/i],
  ["implementation", /^Implementation/i], ["reading", /^Further Reading/i],
];
const kindOf = (t) => (KINDS.find(([, re]) => re.test(t)) || [null])[0];

// ---------- markdown ----------
const md = new MarkdownIt({
  html: false, linkify: true, typographer: false,
  highlight(code, lang) {
    const l = (lang || "").toLowerCase();
    if (l && hljs.getLanguage(l)) {
      try { return `<pre class="code" data-lang="${l}"><code class="hljs">${hljs.highlight(code, { language: l, ignoreIllegals: true }).value}</code></pre>`; } catch {}
    }
    const cls = l ? "code" : "code plain";
    return `<pre class="${cls}"${l ? ` data-lang="${md.utils.escapeHtml(l)}"` : ""}><code>${md.utils.escapeHtml(code)}</code></pre>`;
  },
}).use(footnote);
md.renderer.rules.table_open = () => '<div class="table-wrap"><table>';
md.renderer.rules.table_close = () => "</table></div>";
const defaultLink = md.renderer.rules.link_open || ((t, i, o, e, s) => s.renderToken(t, i, o));
md.renderer.rules.link_open = (tokens, idx, opts, env, self) => {
  const href = tokens[idx].attrGet("href") || "";
  if (/^https?:/.test(href)) { tokens[idx].attrSet("target", "_blank"); tokens[idx].attrSet("rel", "noopener"); }
  return defaultLink(tokens, idx, opts, env, self);
};

// ---------- load articles ----------
const ID_RE = /^(\d+)\.(\d+)([a-z]?)-(.+)\.md$/;
const articles = [];
for (const dir of fs.readdirSync(CONTENT).sort()) {
  for (const file of fs.readdirSync(path.join(CONTENT, dir)).sort()) {
    const m = file.match(ID_RE);
    if (!m) continue;
    const raw = fs.readFileSync(path.join(CONTENT, dir, file), "utf8");
    articles.push({ id: `${m[1]}.${m[2]}${m[3]}`, module: +m[1], section: +m[2], letter: m[3], slug: m[4], raw });
  }
}
const ids = new Set(articles.map((a) => a.id));
const sectionFirst = new Map(); // "21.5" -> "21.5" or "22.1" -> "22.1a"
for (const a of [...articles].sort((x, y) => x.id.localeCompare(y.id, "en", { numeric: true }))) {
  const sec = `${a.module}.${a.section}`;
  if (!sectionFirst.has(sec)) sectionFirst.set(sec, a.id);
}
const planned = new Map(map.planned.map((p) => [p.id, p]));
const moduleNums = new Set(map.phases.flatMap((p) => p.modules.map((m) => m.n)));

// ---------- cross-references ----------
const VERSIONISH = new Set(("tls ssl http https oauth wcag version versions v python node node.js java go golang postgres postgresql " +
  "mysql redis kafka spring boot ios android es ecmascript unicode cvss json yaml openapi swagger graphql grpc gradle maven kubernetes " +
  "docker pci dss saml scim oidc jwt rfc rails django ruby php rust swift kotlin scala typescript react angular vue next.js terraform " +
  "helm istio envoy linux macos windows chrome firefox safari aria ipv lambda aurora mongodb elasticsearch opensearch lucene vault " +
  "consul section sections § specification spec clause clauses article chapter chapters page pages step steps level levels table figure owasp asvs nist iso hipaa gdpr soc " +
  "jdk jvm .net net c# vite webpack npm pnpm yarn bun deno hibernate jpa servlet ecma tc39 apache nginx haproxy http/").split(" ").filter(Boolean));
const UNIT_AFTER = /^\s?(?:%|x\b|×|ms\b|s\b|sec|seconds?|minutes?|hours?|days?|weeks?|months?|years?|gb|mb|kb|tb|k\b|m\b|million|billion|times|percent|°|req|rps|qps|cents?|usd|eur|\$)/i;

function linkRefs(text) {
  return text.replace(/(\bModules?\s+)?(?<![\w.$/#-])(\d{1,2})(?:\.(\d)([a-d])?)?(?![\w%]|\.\d)/g, (all, modWord, a, b, c, offset, whole) => {
    const mod = +a;
    if (!moduleNums.has(mod)) return all;
    const prefix = modWord || "";
    const label = all.slice(prefix.length);
    // "Module 37" with no section
    if (b === undefined) {
      return modWord ? `${prefix}<a class="xref" href="#module-${mod}">${label}</a>` : all;
    }
    const before = whole.slice(Math.max(0, offset - 24), offset);
    const after = whole.slice(offset + all.length, offset + all.length + 12);
    const prevWord = (before.match(/([\w.#/§-]+)\s*$/) || [, ""])[1].toLowerCase();
    if (!modWord && !c) {
      if (VERSIONISH.has(prevWord) || UNIT_AFTER.test(after) || /[\d.]$/.test(before)) return all;
    }
    const ref = `${a}.${b}${c || ""}`;
    let target = null;
    if (ids.has(ref)) target = ref;
    else if (!c && sectionFirst.has(ref)) target = sectionFirst.get(ref);
    if (target) return `${prefix}<a class="xref" href="#${routeOf(target)}">${label}</a>`;
    if (planned.has(ref)) return `${prefix}<a class="xref planned" href="#${routeOf(ref)}" title="Not written yet">${label}</a>`;
    if (c) return `${prefix}<span class="xref missing" title="This article doesn't exist yet">${label}</span>`;
    return all;
  });
}

// Apply linkRefs to text nodes outside <a>, <code>, <pre>, and headings.
function linkHtml(html) {
  let depth = 0; // inside a/code/pre/h1-6
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith("<")) {
      const m = part.match(/^<(\/?)(a|code|pre|h[1-6])\b/i);
      if (m) depth += m[1] ? -1 : 1;
      return part;
    }
    return depth > 0 || !part ? part : linkRefs(part);
  }).join("");
}

// ---------- render ----------
const stats = { xref: 0, missing: new Map() };
function render(a) {
  let body = a.raw.replace(/\r\n/g, "\n");
  const h1 = body.match(/^#\s+(.+)$/m);
  a.title = h1 ? stripMd(h1[1]) : a.slug;
  if (h1) body = body.replace(h1[0], "");
  body = body.replace(/^\s*_Module[^\n]*_\s*$/m, ""); // subtitle line, rebuilt by the app
  // sections
  const parts = body.split(/^## /m);
  a.toc = [];
  const sec = {};
  for (const p of parts.slice(1)) {
    const title = p.split("\n")[0].trim();
    sec[kindOf(title) || title] = p.slice(title.length);
  }
  const firstPara = (s) => (s || "").split(/\n\s*\n/).map((x) => x.trim()).find((x) => x && !/^[-*|>#`]/.test(x)) || "";
  const paras = (s) => (s || "").split(/\n\s*\n/).map((x) => x.trim()).filter((x) => x && !/^[-*|>#`]/.test(x));
  const good = (s) => paras(s).find((x) => !/:$/.test(x) && x.length > 60);
  a.summary = stripMd(good(sec.what) || firstPara(sec.what) || firstPara(sec.problem)).replace(/\s+/g, " ");
  a.problemText = stripMd(paras(sec.problem).join(" ")).replace(/\s+/g, " ").slice(0, 1500);
  if (a.summary.length > 280) a.summary = a.summary.slice(0, 277).replace(/\s+\S*$/, "") + "…";
  a.signals = (sec.recognize || "").split("\n").filter((l) => /^\s*[-*]\s+/.test(l))
    .map((l) => stripMd(l.replace(/^\s*[-*]\s+/, "")));
  const langs = {};
  for (const m of (sec.implementation || "").matchAll(/^```(\w+)/gm)) {
    const n = LANG_NAMES[m[1]]; if (n) langs[n] = (langs[n] || 0) + 1;
  }
  a.lang = Object.entries(langs).sort((x, y) => y[1] - x[1])[0]?.[0] || null;
  a.words = body.split(/\s+/).filter(Boolean).length;
  a.minutes = Math.max(1, Math.round(a.words / 230));

  let html = md.render(body);
  // heading ids + toc
  const used = new Set();
  html = html.replace(/<h([23])>(.*?)<\/h\1>/g, (all, lvl, inner) => {
    let id = slugify(inner) || "section"; while (used.has(id)) id += "-x"; used.add(id);
    const text = inner.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    const kind = lvl === "2" ? kindOf(text) : null;
    if (lvl === "2") a.toc.push({ id, text, kind });
    return `<h${lvl} id="${id}"${kind ? ` data-kind="${kind}"` : ""}>${inner}</h${lvl}>`;
  });
  // wrap each h2 section so the app can style/collapse by kind
  html = html.replace(/<h2 id="([^"]+)"( data-kind="([^"]+)")?/g, (all, id, k, kind) =>
    `</section><section class="sec"${kind ? ` data-kind="${kind}"` : ""}>${all}`).replace(/^<\/section>/, "") + "</section>";
  if (!html.startsWith("<section")) html = `<section class="sec intro">` + html;
  html = linkHtml(html);
  for (const m of html.matchAll(/class="xref missing"[^>]*>([^<]+)</g)) {
    stats.missing.set(m[1], (stats.missing.get(m[1]) || new Set()).add(a.id));
  }
  stats.xref += (html.match(/class="xref"/g) || []).length;
  a.html = html;
}
articles.forEach(render);

// ---------- widgets (interactive pieces placed by widgets.json; the Markdown stays untouched) ----------
const widgets = JSON.parse(fs.readFileSync(path.join(ROOT, "widgets.json"), "utf8"));
const widgetData = new Map();
for (const w of widgets) {
  const a = articles.find((x) => x.id === w.article);
  if (!a) throw new Error(`widget ${w.widget}: no article ${w.article}`);
  if (w.data) {
    const f = path.join(CONTENT, "widgets", `${w.data}.json`);
    if (!fs.existsSync(f)) throw new Error(`widget ${w.widget}: missing ${f}`);
    widgetData.set(w.data, JSON.parse(fs.readFileSync(f, "utf8")));
  }
  const ph = `<figure class="widget" data-widget="${w.widget}"${w.data ? ` data-data="${w.data}"` : ""}><figcaption>${md.utils.escapeHtml(w.caption || "")}</figcaption><div class="widget-body"><p class="loading">Loading the interactive diagram…</p></div></figure>`;
  let i = -1;
  if (w.at === "end-of-section") {
    const start = a.html.indexOf(`<section class="sec" data-kind="${w.section}">`);
    if (start >= 0) i = a.html.indexOf("</section>", start);
  } else if (w.at === "before-heading") {
    i = a.html.indexOf(`<h3 id="${w.heading}"`);
    if (i < 0) i = a.html.indexOf(`<h2 id="${w.heading}"`);
  }
  if (i < 0) throw new Error(`widget ${w.widget}: anchor not found in ${w.article}`);
  a.html = a.html.slice(0, i) + ph + a.html.slice(i);
  a.widgets = (a.widgets || 0) + 1;
}

// ---------- quizzes ("recognize the problem" exercises, one file per module) ----------
const QUIZ_DIR = path.join(CONTENT, "quizzes");
const quizzes = new Map();
if (fs.existsSync(QUIZ_DIR)) for (const f of fs.readdirSync(QUIZ_DIR)) {
  const m = f.match(/^module-(\d+)\.json$/); if (!m) continue;
  const q = JSON.parse(fs.readFileSync(path.join(QUIZ_DIR, f), "utf8"));
  for (const item of q.items) for (const o of item.options) if (!ids.has(o)) throw new Error(`quiz ${f}: unknown article ${o}`);
  quizzes.set(+m[1], q);
}

// ---------- write ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, "data"), { recursive: true });
fs.mkdirSync(path.join(DIST, "vendor"), { recursive: true });

// Data files are small scripts (window.SEL_DATA[name] = ...) so the site works from file:// as well as from a server.
function writeData(name, obj) {
  fs.writeFileSync(path.join(DIST, "data", `${name}.js`), `(window.SEL_DATA=window.SEL_DATA||{})[${JSON.stringify(name)}]=${JSON.stringify(obj).replace(/<\/(script)/gi, "<\\/$1")};\n`);
}
const byModule = new Map();
for (const a of articles) (byModule.get(a.module) || byModule.set(a.module, []).get(a.module)).push(a);
const sortIds = (x, y) => x.id.localeCompare(y.id, "en", { numeric: true });

const catalog = {
  title: map.title, tagline: map.tagline,
  totals: { articles: articles.length, words: articles.reduce((s, a) => s + a.words, 0) },
  phases: map.phases.map((p) => ({
    n: p.n, title: p.title,
    modules: p.modules.map((m) => {
      const list = (byModule.get(m.n) || []).sort(sortIds);
      writeData(`m${String(m.n).padStart(2, "0")}`, Object.fromEntries(list.map((a) => [a.id, { html: a.html, toc: a.toc }])));
      return {
        n: m.n, title: m.title,
        articles: list.map((a) => ({ id: a.id, title: a.title, minutes: a.minutes, lang: a.lang, summary: a.summary, signals: a.signals.slice(0, 3), ...(a.widgets ? { widgets: a.widgets } : {}) })),
        ...(quizzes.has(m.n) ? { quiz: quizzes.get(m.n).items.length } : {}),
        planned: map.planned.filter((x) => +x.id.split(".")[0] === m.n),
      };
    }),
  })),
};
writeData("catalog", catalog);
for (const [n, q] of quizzes) writeData(`quiz-m${String(n).padStart(2, "0")}`, q);
for (const [id, d] of widgetData) writeData(`widget-${id}`, d);

const STOP = new Set("a an and are as at be but by can do does for from has have how i if in into is it its my of on or our so than that the their them then there these they this to was we what when where which who why will with you your not no".split(" "));
const SEARCH_OPTS = { fields: ["title", "idText", "signals", "summary", "headings", "moduleTitle", "problem"], storeFields: [], idField: "id" };
const ms = new MiniSearch({ ...SEARCH_OPTS, processTerm: (t) => (STOP.has(t.toLowerCase()) ? null : t.toLowerCase()) });
const modTitle = new Map(map.phases.flatMap((p) => p.modules.map((m) => [m.n, m.title])));
ms.addAll(articles.map((a) => ({
  id: a.id, title: a.title, idText: `${a.id} ${a.id.replace(".", " ")}`, signals: a.signals.join(" \n "),
  summary: a.summary, headings: (a.html.match(/<h3[^>]*>(.*?)<\/h3>/g) || []).map((h) => h.replace(/<[^>]+>/g, "")).join(" \n "),
  moduleTitle: modTitle.get(a.module), problem: a.problemText,
})));
writeData("search", { options: SEARCH_OPTS, stop: [...STOP], index: ms.toJSON() });
fs.copyFileSync(path.join(ROOT, "node_modules/minisearch/dist/umd/index.js"), path.join(DIST, "vendor", "minisearch.js"));
for (const f of fs.readdirSync(path.join(ROOT, "src"))) {
  const from = path.join(ROOT, "src", f);
  if (fs.statSync(from).isDirectory()) fs.cpSync(from, path.join(DIST, f), { recursive: true });
  else fs.copyFileSync(from, path.join(DIST, f));
}

console.log(`${articles.length} articles, ${stats.xref} cross-links`);
console.log("missing lettered refs:", [...stats.missing].map(([k, v]) => `${k} (${[...v].join(", ")})`).join("; ") || "none");
const sizes = fs.readdirSync(path.join(DIST, "data")).map((f) => fs.statSync(path.join(DIST, "data", f)).size);
console.log(`data: ${(sizes.reduce((s, x) => s + x, 0) / 1e6).toFixed(1)} MB in ${sizes.length} files, largest ${(Math.max(...sizes) / 1e3).toFixed(0)} KB`);
const noKind = articles.filter((a) => a.toc.some((t) => !t.kind)).map((a) => `${a.id}: ${a.toc.filter((t) => !t.kind).map((t) => t.text).join(" | ")}`);
if (noKind.length) console.log("non-standard h2:\n  " + noKind.slice(0, 15).join("\n  "));
