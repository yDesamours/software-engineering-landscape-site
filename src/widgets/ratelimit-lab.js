// 18.1 — the same "100 requests per minute", enforced five ways, against the same traffic.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["ratelimit-lab"] = (root, { esc }) => {
  const L = 100, W = 60, SPAN = 120, R = L / W;
  // deterministic pseudo-random, so a pattern looks the same every time
  const rnd = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const spread = (n, a, b) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n);
  const PATTERNS = [
    { id: "flash", label: "Flash sale", note: "80 checkout quotes in two seconds, then silence. Well under 100 a minute on average.", times: () => spread(80, 20, 22), view: [18, 26] },
    { id: "boundary", label: "Boundary burst", note: "100 requests just before the minute changes, 100 just after: 200 in 0.4 seconds.", times: () => [...spread(100, 59.8, 60), ...spread(100, 60, 60.2)], view: [59.5, 60.5] },
    { id: "runaway", label: "Runaway script", note: "A retry loop with no delay: 5 requests a second, every second, three times the limit.", times: () => spread(600, 0, 120) },
    { id: "normal", label: "Ordinary integration", note: "About one request a second with small clusters: what most keys look like.", times: () => {
      const r = rnd(7), out = []; let t = 0;
      while (t < SPAN) { t += -Math.log(1 - r()) * 1.05; if (r() < 0.08) out.push(...spread(6, t, t + 0.5)); else out.push(t); }
      return out.filter((x) => x < SPAN).sort((a, b) => a - b);
    } },
  ];
  const ALGOS = [
    { id: "fixed", label: "Fixed window", sub: "counter resets at each minute", run: (ts) => { const c = {}; return ts.map((t) => { const w = Math.floor(t / W); c[w] = (c[w] || 0) + 1; return c[w] <= L; }); } },
    { id: "log", label: "Sliding window log", sub: "≤ 100 in any trailing 60 s", run: (ts) => { const ok = []; return ts.map((t) => { while (ok.length && ok[0] <= t - W) ok.shift(); if (ok.length < L) { ok.push(t); return true; } return false; }); } },
    { id: "counter", label: "Sliding window counter", sub: "previous minute weighted by overlap", run: (ts) => { const c = {}; return ts.map((t) => { const w = Math.floor(t / W), f = t / W - w; const est = (c[w - 1] || 0) * (1 - f) + (c[w] || 0); if (est + 1 <= L) { c[w] = (c[w] || 0) + 1; return true; } return false; }); } },
    { id: "bucket", label: "Token bucket", sub: "B = 100, refill 100/min", run: (ts) => bucket(ts, 100) },
    { id: "spacing", label: "Token bucket, B = 1", sub: "one request every 0.6 s", run: (ts) => bucket(ts, 1) },
  ];
  function bucket(ts, B) {
    let tokens = B, last = 0;
    return ts.map((t) => { tokens = Math.min(B, tokens + (t - last) * R); last = t; if (tokens >= 1 - 1e-9) { tokens -= 1; return true; } return false; });
  }
  function maxIn60(ts, ok) {
    const adm = ts.filter((_, i) => ok[i]); let best = 0, j = 0;
    for (let i = 0; i < adm.length; i++) { while (adm[i] - adm[j] >= W) j++; best = Math.max(best, i - j + 1); }
    return best;
  }
  let pat = 0;
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Traffic pattern">${PATTERNS.map((p, i) => `<button role="tab" data-p="${i}"><span>${i + 1}</span>${esc(p.label)}</button>`).join("")}</div>
    <p class="rl-note"></p>
    <div class="rl-rows"></div>
    <p class="rl-legend"></p>`;
  const rowsEl = root.querySelector(".rl-rows");
  function draw() {
    const p = PATTERNS[pat], ts = p.times();
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === pat); b.tabIndex = i === pat ? 0 : -1; });
    root.querySelector(".rl-note").textContent = p.note;
    const [v0, v1] = p.view || [0, SPAN];
    root.querySelector(".rl-legend").innerHTML = `<i class="a"></i>admitted <i class="r"></i>rejected · showing t = ${v0} s to ${v1} s${v0 < W && v1 > W ? "; the dashed line is the minute boundary" : ""} · “peak 60 s” is the most admitted in any 60-second span`;
    rowsEl.innerHTML = ALGOS.map((a) => {
      const ok = a.run(ts), adm = ok.filter(Boolean).length, rej = ok.length - adm, peak = maxIn60(ts, ok);
      return `<div class="rl-row" data-a="${a.id}"><div class="rl-h"><b>${esc(a.label)}</b><small>${esc(a.sub)}</small></div>
        <div class="rl-chart"><svg aria-hidden="true"></svg></div>
        <div class="rl-n"><span class="a">${adm} admitted</span><span class="r">${rej} rejected</span><span class="pk${peak > L ? " over" : ""}">peak 60 s: ${peak}</span></div></div>`;
    }).join("");
    rowsEl.querySelectorAll(".rl-row").forEach((row, i) => { row._ts = ts; row._ok = ALGOS[i].run(ts); row._view = p.view || [0, SPAN]; });
    paint();
  }
  function paint() {
    rowsEl.querySelectorAll(".rl-row").forEach((row) => {
      const svg = row.querySelector("svg"), Wd = svg.clientWidth, H = svg.clientHeight; if (!Wd) return;
      const [v0, v1] = row._view, N = 120, bs = (v1 - v0) / N;
      const a = new Array(N).fill(0), r = new Array(N).fill(0);
      row._ts.forEach((t, i) => { if (t < v0 || t >= v1) return; const s = Math.min(N - 1, Math.floor((t - v0) / bs)); (row._ok[i] ? a : r)[s]++; });
      const max = Math.max(3, ...a.map((x, i) => x + r[i]));
      const bw = Wd / N, sc = (H - 4) / max;
      const bx = ((W - v0) / (v1 - v0)) * Wd;
      let out = v0 < W && v1 > W ? `<line x1="${bx.toFixed(1)}" x2="${bx.toFixed(1)}" y1="0" y2="${H}" class="b"/>` : "";
      for (let s = 0; s < N; s++) {
        const ha = a[s] * sc, hr = r[s] * sc, x = (s * bw).toFixed(1), w = Math.max(1, bw - 0.6).toFixed(1);
        if (ha) out += `<rect x="${x}" y="${(H - ha).toFixed(1)}" width="${w}" height="${ha.toFixed(1)}" class="a"/>`;
        if (hr) out += `<rect x="${x}" y="${(H - ha - hr).toFixed(1)}" width="${w}" height="${hr.toFixed(1)}" class="r"/>`;
      }
      svg.innerHTML = out;
    });
  }
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { pat = +b.dataset.p; draw(); } });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    pat = (pat + (e.key === "ArrowRight" ? 1 : PATTERNS.length - 1)) % PATTERNS.length; draw();
    root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  const rlResize = new ResizeObserver(paint); rlResize.observe(rowsEl);
  draw();
  return () => rlResize.disconnect();
};
