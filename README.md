# Software Engineering Landscape — site

A static reading site for the collection: 284 articles in 44 modules and 7 phases.

## Layout

- `content/module-NN/<id>-<slug>.md`: the articles, unchanged from the original repository except for the fixes listed below.
- `map.json`: phases, module titles and planned (not yet written) articles. Module and phase titles follow the project's `structure.md`.
- `src/`: the app shell (`index.html`, `app.js`, `app.css`, `pages.css`).
- `scripts/build.mjs`: turns the Markdown into `dist/`.
- `scripts/import.mjs`: the one-off import from the old repository layout.

## Build

```
npm install
npm run build
```

`dist/` is a static site. Open `dist/index.html` directly, or serve the folder (Vercel, GitHub Pages, any static host). Data files are loaded as scripts, so the site also works from disk without a server.

The build:

- renders each article and splits it by its `##` sections (The Problem … Further Reading);
- turns references such as `37.2a`, `(22.3)` or `Module 19` into links, and marks references to articles that don't exist;
- builds a search index over titles, summaries, "Recognizing the Problem" signals, sub-headings and the opening of The Problem.

## Interactive pieces

- `widgets.json` places a widget in an article without touching its Markdown: `"at": "end-of-section"` with a section kind (`problem`, `how`, …), or `"at": "before-heading"` with a heading id.
- `src/widgets/<name>.js` holds each widget; a widget can take a data file with `"data": "<id>"` (from `content/widgets/<id>.json`); `src/widgets/index.js` loads them only on pages that use them.
- `content/quizzes/module-NN.json` holds a module's "Which article solves it?" exercise, shown on the module page. The build checks that every option is a real article.

- `seq-stepper` is reusable: a sequence diagram (actors, messages, state boxes) whose content lives in `content/widgets/<id>.json`. Use it for races and protocols without writing code.

Current pieces:

| Article | Widget |
|---|---|
| 4.1b | `seq-stepper` + `oauth-code-flow.json` (code flow, login CSRF without state, intercepted code with PKCE) |
| 5.2b | `noisy-neighbor` |
| 6.5a | `seq-stepper` + `isolation-anomalies.json` (lost update, arithmetic in SQL, write skew, Serializable with retry) |
| 10.2a | `retry-storm` |
| 13.2a | `seq-stepper` + `cache-stale-fill.json` (stale fill, set on write, versioned fix) |
| 13.2b | `stampede-sim` |
| 17.1c | `seq-stepper` + `webhook-security.json` (forged order, signatures and replay, egress control) |
| 18.1 | `ratelimit-lab` |
| 19.3a | `sampling-sim` |
| 20.3 | `seq-stepper` + `csrf.json` (forged transfer, SameSite and its gaps, CSRF token) |
| 23.1b | `lb-sim` |
| 24.1a | `recovery-sim` |
| 30.2b | `rollout-sim` |
| 33.1a | `seq-stepper` + `api-changes.json` (an addition that breaks, expand then contract, a sunset that holds) |
| 36.3a | `slow-dependency` |
| 42.1a | `seq-stepper` + `offline-sync.json` (sequence cursor that skips, per-tenant counter, retry applied once, per-field merge) |
| 37.2a | `outbox-stepper` |
| 37.2b | `partition-sim` |
| 38.2a | `hash-placement` |
| 41.1a | `serverless-cost` |

Exercises: every module, 1 to 44.

Simulators label themselves as illustrative models. Their parameters come from each article's scenario, and their outcomes were checked against the article's claims (for example `hash % N` moving about 89% of keys from 8 to 9 nodes).

## Fixes made during the import (7 Dec 2026)

- Modules 10 and 11: the two folders held the same ten files; one copy of each, in its own module.
- 21.5: kept `flaky-tests-and-the-suite-in-ci` (cited by 25.1b and 25.1c); dropped `tests-in-ci-and-flaky-tests`.
- 22.1a: kept `where-the-cpu-goes` (22.1b cites its garbage-collector figure); dropped `cpu-profiling` and `where-the-time-goes`.
- Module 3: the 3.1–3.4 articles were in `module 2`; the five old course-format files in `module 3` were dropped.
- `4.1-sessions-and-tokens` renamed `4.1a`, as other articles cite it.
- 25.3b moved from `module 26` to module 25.

Written after the import: 23.6 (cells and following the bottleneck), 39.7b (guardrails), 39.7c (tracing, caching, budgets). Cited but not on the map: 22.2b, 29.4a.
