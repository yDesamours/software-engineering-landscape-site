// 23.1b — six instances, cheap menu reads and occasional 6-second exports, and four ways to choose a backend.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["lb-sim"] = (root, { esc }) => {
  const N = 6, CORES = 2, TICK = 0.01, RATE = 900, READ = 0.01, EXPORT = 6, EXPORTS_PER_MIN = 12;
  const ALGOS = [
    { id: "rr", label: "Round robin" },
    { id: "random", label: "Random" },
    { id: "least", label: "Least outstanding" },
    { id: "p2c", label: "Power of two choices" },
  ];
  const o = { algo: 0, broken: false, stale: false, penalize: false };
  let m;
  const rand = (() => { let a = 42; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();   // mulberry32
  function reset() {
    m = { t: 0, rr: 0, inst: Array.from({ length: N }, () => ({ q: [], run: [], sent: 0, errs: 0, ewmaErr: 0 })), lat: [], errors: 0, total: 0, snap: new Array(N).fill(0), credit: 0 };
  }
  reset();
  const outstanding = (i) => m.inst[i].q.length + m.inst[i].run.length;
  const score = (i, view) => view[i] + (o.penalize ? m.inst[i].ewmaErr * 40 : 0);
  function pick() {
    const view = o.stale ? m.snap : m.inst.map((_, i) => outstanding(i));
    switch (ALGOS[o.algo].id) {
      case "rr": return m.rr++ % N;
      case "random": return Math.floor(rand() * N);
      case "least": { let best = 0; for (let i = 1; i < N; i++) if (score(i, view) < score(best, view)) best = i; return best; }
      default: { const a = Math.floor(rand() * N); let b = Math.floor(rand() * (N - 1)); if (b >= a) b++; return score(a, view) <= score(b, view) ? a : b; }
    }
  }
  function tick() {
    if (o.stale && Math.round(m.t / TICK) % 10 === 0) m.snap = m.inst.map((_, i) => outstanding(i));
    m.credit += RATE * TICK;
    while (m.credit >= 1) {
      m.credit -= 1;
      const isExport = rand() < EXPORTS_PER_MIN / 60 / RATE;
      const i = pick(), inst = m.inst[i];
      inst.sent++; m.total++;
      if (o.broken && i === 3) { inst.errs++; m.errors++; inst.ewmaErr = inst.ewmaErr * 0.98 + 0.02; continue; }   // fails in 2 ms
      inst.ewmaErr *= 0.98;
      inst.q.push({ work: isExport ? EXPORT : READ, start: m.t, exp: isExport });
    }
    for (const inst of m.inst) {
      while (inst.run.length < CORES && inst.q.length) inst.run.push(inst.q.shift());
      for (const j of inst.run) j.work -= TICK;
      inst.cores = inst.run.map((j) => (j.exp ? "exp" : "read"));
      inst.run = inst.run.filter((j) => { if (j.work > 1e-9) return true; if (!j.exp) m.lat.push(m.t + TICK - j.start); return false; });
    }
    if (m.lat.length > 9000) m.lat.splice(0, m.lat.length - 9000);
    m.t += TICK;
  }
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Balancing algorithm">${ALGOS.map((a, i) => `<button role="tab" data-a="${i}"><span>${i + 1}</span>${esc(a.label)}</button>`).join("")}</div>
    <div class="ps-actions" role="group" aria-label="Conditions">
      <button class="ob-btn tog" data-t="broken" aria-pressed="false">Instance 4 fails fast (2 ms errors)</button>
      <button class="ob-btn tog" data-t="penalize" aria-pressed="false">Count errors as load</button>
      <button class="ob-btn tog" data-t="stale" aria-pressed="false">Counts 100 ms stale</button>
      <button class="ob-btn" data-act="reset">Reset</button>
    </div>
    <div class="lb-rows"></div>
    <div class="lb-kpis">
      <div class="ps-kpi"><span>Menu reads, median</span><b id="lbP50"></b></div>
      <div class="ps-kpi"><span>Menu reads, p99</span><b id="lbP99"></b></div>
      <div class="ps-kpi"><span>Requests failed</span><b id="lbErr"></b></div>
    </div>
    <p class="ps-diag" id="lbDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative model: 900 requests a second, almost all 10 ms menu reads, plus about 12 CSV exports a minute that hold a core for 6 seconds. Six instances with two cores each. Latency is measured over the last ten seconds.</p>`;
  const $ = (q) => root.querySelector(q), rows = $(".lb-rows");
  rows.innerHTML = Array.from({ length: N }, (_, i) => `<div class="lb-row"><span class="lb-n">inst ${i + 1}</span><span class="lb-cores"><i></i><i></i></span><span class="lb-q"><i></i></span><span class="lb-share"></span></div>`).join("");
  function draw() {
    const shares = m.inst.map((x) => x.sent), tot = shares.reduce((s, x) => s + x, 0) || 1;
    rows.querySelectorAll(".lb-row").forEach((r, i) => {
      const inst = m.inst[i], cores = r.querySelectorAll(".lb-cores i");
      cores.forEach((c, k) => { c.className = (inst.cores || [])[k] || ""; });
      const ql = inst.q.length;
      r.querySelector(".lb-q i").style.width = `${Math.min(100, (ql / 300) * 100)}%`;
      r.querySelector(".lb-q").dataset.n = `${ql} queued`;
      r.querySelector(".lb-share").textContent = `${Math.round((100 * shares[i]) / tot)}% of requests`;
      r.classList.toggle("broken", o.broken && i === 3);
    });
    const recent = m.lat.slice(-9000).sort((a, b) => a - b);
    const q = (p) => (recent.length ? recent[Math.min(recent.length - 1, Math.floor(p * recent.length))] : 0);
    const fmt = (s) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`);
    $("#lbP50").textContent = fmt(q(0.5)); $("#lbP99").textContent = fmt(q(0.99));
    $("#lbP99").className = q(0.99) > 0.5 ? "bad" : "";
    $("#lbErr").textContent = `${m.total ? ((100 * m.errors) / m.total).toFixed(1) : 0}%`;
    $("#lbErr").className = m.errors ? "bad" : "";
    const a = ALGOS[o.algo].id, brokenShare = o.broken ? shares[3] / tot : 0;
    let d;
    if (o.broken && !o.penalize && (a === "least" || a === "p2c") && brokenShare > 0.25) d = `Black hole: instance 4 answers every request in 2 ms with an error, so it always looks the least busy, and it now gets ${Math.round(brokenShare * 100)}% of the traffic. Count errors as load.`;
    else if (o.broken && (a === "rr" || a === "random")) d = "Round robin and random keep sending instance 4 its sixth: one request in six fails until a health check or passive ejection removes it.";
    else if (o.stale && a === "least") d = "Stale counts: every balancer sees the same least-loaded instance for 100 ms and sends it everything. Herding. Power of two choices tolerates stale counts because random pairs spread the picks.";
    else if (a === "rr" || a === "random") d = "Equal requests, unequal work: each instance needs about 1.5 cores for its sixth of the reads. One that is running an export has lost a core, but keeps receiving its sixth, and the reads queue. Watch the p99.";
    else d = "Load-aware: an instance busy with exports has more requests open, so it gets fewer new ones, without knowing what an export is.";
    $("#lbDiag").textContent = d;
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === o.algo); b.tabIndex = i === o.algo ? 0 : -1; });
    root.querySelectorAll(".tog").forEach((b) => b.setAttribute("aria-pressed", o[b.dataset.t]));
  }
  let timer = null, last = 0;
  function loop() { const now = performance.now(); let n = Math.min(30, Math.round((now - last) / 1000 / TICK)); last = now; while (n-- > 0) tick(); draw(); }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.a) { o.algo = +b.dataset.a; reset(); }
    else if (b.dataset.t) { o[b.dataset.t] = !o[b.dataset.t]; m.errors = 0; m.total = 0; m.inst.forEach((x) => { x.sent = 0; }); }
    else if (b.dataset.act === "reset") reset();
    draw();
  });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    o.algo = (o.algo + (e.key === "ArrowRight" ? 1 : ALGOS.length - 1)) % ALGOS.length; reset(); draw(); root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  const lbObserver = new IntersectionObserver((en) => {
    if (en[0].isIntersecting && !timer) { last = performance.now(); timer = setInterval(loop, 100); }
    else if (!en[0].isIntersecting && timer) { clearInterval(timer); timer = null; }
  });
  lbObserver.observe(root);
  draw();
  return () => { lbObserver.disconnect(); clearInterval(timer); };
};
