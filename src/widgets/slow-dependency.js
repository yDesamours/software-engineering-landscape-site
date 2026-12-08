// 36.3a/36.3b — one storefront pod, a dependency that goes down or slow, and the protections that keep checkout alive.
// Illustrative fluid model of the article's numbers: 140 product pages/s call recommendations; checkout 6/s; 500 in-flight cap per pod.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["slow-dependency"] = (root, { esc }) => {
  const CAP = 500, DT = 0.05, WINDOW = 30;
  const FLOWS = [
    { id: "page", rate: 140, own: 0.01, recs: true, label: "product pages" },
    { id: "checkout", rate: 6, own: 0.3, recs: false, label: "checkout" },
    { id: "other", rate: 54, own: 0.05, recs: false, label: "other" },
  ];
  const DEP = { healthy: 0.04, down: 0.001, slow: Infinity };
  const o = { dep: "healthy", timeout: "none", bulkhead: false, breaker: false };
  const TIMEOUTS = { none: Infinity, "3s": 3, "200ms": 0.2 };
  let m;
  function reset() { m = { t: 0, groups: [], hist: [], br: { state: "closed", until: 0, opens: 0, calls: [], trial: 0 }, recent: [] }; }
  reset();

  root.innerHTML = `
    <div class="ps-controls">
      <div class="ps-field"><span>Recommendations is…</span><div class="seg" role="radiogroup" aria-label="Recommendations state">${["healthy", "down", "slow"].map((d) => `<button role="radio" data-dep="${d}">${d === "slow" ? "slow (never answers)" : d}</button>`).join("")}</div></div>
      <div class="ps-field"><span>Timeout on the call</span><div class="seg" role="radiogroup" aria-label="Timeout">${Object.keys(TIMEOUTS).map((k) => `<button role="radio" data-to="${k}">${k}</button>`).join("")}</div></div>
    </div>
    <div class="ps-actions" role="group" aria-label="Protections">
      <button class="ob-btn tog" data-t="bulkhead" aria-pressed="false">Bulkhead: 20 calls max</button>
      <button class="ob-btn tog" data-t="breaker" aria-pressed="false">Circuit breaker (36.3b)</button>
      <button class="ob-btn" data-act="reset">Reset</button>
    </div>
    <div class="sd-gauge" aria-label="Requests in flight on the pod"><div class="sd-fill"><i class="sd-pg"></i><i class="sd-co"></i><i class="sd-ot"></i></div><span class="sd-cap">shedding at 500</span></div>
    <p class="sd-gl"><span><i class="sd-pg"></i>product pages waiting on recommendations</span><span><i class="sd-co"></i>checkout</span><span><i class="sd-ot"></i>other</span><b id="sdInflight"></b></p>
    <div class="st-grid">
      <div class="st-chart"><svg role="img" aria-label="In-flight requests and checkout success over the last 30 seconds"></svg></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>Checkout succeeding</span><b id="sdCheckout"></b></div>
        <div class="ps-kpi"><span>Product pages with the carousel</span><b id="sdCarousel"></b></div>
        <div class="ps-kpi"><span>Breaker</span><b id="sdBreaker"></b></div>
      </div>
    </div>
    <p class="ps-diag" id="sdDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative model of one pod from the article: 140 product pages a second call recommendations, checkout runs 6 a second and never calls it, and the pod sheds new requests past 500 in flight.</p>`;
  const $ = (q) => root.querySelector(q), svg = $("svg");

  function recsInFlight() { return m.groups.filter((g) => g.recs).reduce((s, g) => s + g.n, 0); }
  function step() {
    // time passes for everyone in flight; a dependency that answers again releases anyone parked on it
    if (o.dep !== "slow") for (const g of m.groups) if (g.recs && !isFinite(g.left)) g.left = DEP[o.dep];
    for (const g of m.groups) g.left -= DT;
    m.groups = m.groups.filter((g) => g.left > 1e-9);
    const inflight = m.groups.reduce((s, g) => s + g.n, 0);
    const room = Math.max(0, CAP - inflight);
    const out = { checkoutOk: 0, checkoutShed: 0, pageCarousel: 0, pageTotal: 0 };
    const br = m.br, to = TIMEOUTS[o.timeout], lat = DEP[o.dep];
    if (o.breaker && br.state === "open" && m.t >= br.until) { br.state = "half"; br.trial = 0; }
    const totalWant = FLOWS.reduce((s, x) => s + x.rate * DT, 0), room0 = room;
    for (const f of FLOWS) {
      const want = f.rate * DT, admit = Math.min(want, (room0 * want) / totalWant);
      if (f.id === "checkout") { out.checkoutOk += admit; out.checkoutShed += want - admit; }
      if (!admit) continue;
      if (!f.recs) { m.groups.push({ n: admit, left: f.own, recs: false, f: f.id }); continue; }
      out.pageTotal += admit;
      // the call to recommendations
      let toCall = admit, skipped = 0;
      if (o.breaker && br.state === "open") { skipped = toCall; toCall = 0; }
      if (o.breaker && br.state === "half") { const allow = Math.max(0, 5 - br.trial); skipped = Math.max(0, toCall - allow); toCall -= skipped; br.trial += toCall; }
      if (o.bulkhead) { const free = Math.max(0, 20 - recsInFlight()); const over = Math.max(0, toCall - free); skipped += over; toCall -= over; }
      if (skipped) m.groups.push({ n: skipped, left: f.own, recs: false, f: "page" });
      if (toCall) {
        const wait = Math.min(lat, to), fails = !(isFinite(lat) && lat <= to) || o.dep === "down";
        m.groups.push({ n: toCall, left: (isFinite(wait) ? wait : Infinity) + f.own, recs: true, f: "page", ok: !fails });
        if (!fails) out.pageCarousel += toCall;
        br.calls.push([m.t + (isFinite(wait) ? wait : 1e9), toCall, fails]);
      }
    }
    // breaker: judge outcomes that completed in the last 2 s
    if (o.breaker) {
      const done = br.calls.filter((c) => c[0] <= m.t && c[0] > m.t - 2);
      const n = done.reduce((s, c) => s + c[1], 0), bad = done.reduce((s, c) => s + (c[2] ? c[1] : 0), 0);
      const pending = br.calls.filter((c) => c[0] > m.t).reduce((s, c) => s + c[1], 0);
      const slowEvidence = o.dep === "slow" && pending > 20 && !isFinite(to);
      if (br.state === "closed" && ((n >= 20 && bad / n >= 0.5) || slowEvidence)) { br.state = "open"; br.opens++; br.until = m.t + Math.min(40, 5 * 2 ** (br.opens - 1)); }
      if (br.state === "half" && br.trial >= 5) {
        const trialDone = done.filter((c) => c[0] > m.t - 0.5);
        if (trialDone.length && trialDone.every((c) => !c[2]) && o.dep === "healthy") { br.state = "closed"; br.opens = 0; br.calls = []; }
        else if (trialDone.some((c) => c[2]) || o.dep !== "healthy") { br.state = "open"; br.opens++; br.until = m.t + Math.min(40, 5 * 2 ** (br.opens - 1)); }
      }
      br.calls = br.calls.filter((c) => c[0] > m.t - 3);
    }
    m.recent.push(out); if (m.recent.length > 40) m.recent.shift();
    const by = (id) => m.groups.filter((g) => g.f === id && (id !== "page" || g.recs)).reduce((s, g) => s + g.n, 0);
    m.hist.push([m.t, by("page"), by("checkout"), m.groups.reduce((s, g) => s + g.n, 0)]);
    while (m.hist.length && m.hist[0][0] < m.t - WINDOW) m.hist.shift();
    m.t += DT;
  }
  function draw() {
    const total = m.groups.reduce((s, g) => s + g.n, 0);
    const waiting = m.groups.filter((g) => g.recs).reduce((s, g) => s + g.n, 0);
    const co = m.groups.filter((g) => g.f === "checkout").reduce((s, g) => s + g.n, 0);
    const pct = (v) => `${Math.min(100, (v / CAP) * 100).toFixed(2)}%`;
    const fill = root.querySelectorAll(".sd-fill i");
    fill[0].style.width = pct(waiting); fill[1].style.width = pct(co); fill[2].style.width = pct(Math.max(0, total - waiting - co));
    $("#sdInflight").textContent = `${Math.round(total)} / ${CAP} in flight`;
    const sum = (k) => m.recent.reduce((s, x) => s + x[k], 0);
    const cOk = sum("checkoutOk"), cShed = sum("checkoutShed"), pT = sum("pageTotal"), pC = sum("pageCarousel");
    const cp = cOk + cShed ? (100 * cOk) / (cOk + cShed) : 100;
    $("#sdCheckout").textContent = `${Math.round(cp)}%`; $("#sdCheckout").className = cp < 95 ? "bad" : "";
    $("#sdCarousel").textContent = pT ? `${Math.round((100 * pC) / pT)}%` : "–";
    $("#sdBreaker").textContent = !o.breaker ? "off" : { closed: "closed: calls go through", open: `open: calls skipped (${Math.max(0, Math.ceil(m.br.until - m.t))} s)`, half: "half-open: 5 trial calls" }[m.br.state];
    let d;
    if (o.dep === "healthy") d = "Healthy: about 6 product pages are waiting on recommendations at any moment (140 a second × 40 ms).";
    else if (o.dep === "down") d = "Down is cheap: every call fails in a millisecond and hands the slot straight back. Pages render without the carousel; checkout doesn't notice.";
    else if (cp < 95) d = o.timeout === "3s" ? "A 3-second timeout still lets 140 × 3 = 420 pages sit on recommendations: the pod is nearly full, and any extra traffic tips checkout into shedding." : "Slow is worse than down: every product page parks on a call that never returns, the pod fills in a few seconds, and the shedder rejects checkout too, though checkout never calls recommendations.";
    else if (o.bulkhead) d = "The bulkhead caps recommendations at 20 slots: pages beyond that render without the carousel at once, and 480 slots stay free for everything else.";
    else if (o.breaker && m.br.state !== "closed") d = "The breaker has seen enough slow or failed calls: it skips recommendations for a while, then lets a few trial calls through to see if it has recovered.";
    else d = "Checkout is holding. Watch how many slots recommendations is occupying.";
    $("#sdDiag").textContent = d;
    root.querySelectorAll("[data-dep]").forEach((b) => b.setAttribute("aria-checked", b.dataset.dep === o.dep));
    root.querySelectorAll("[data-to]").forEach((b) => b.setAttribute("aria-checked", b.dataset.to === o.timeout));
    root.querySelectorAll(".tog").forEach((b) => b.setAttribute("aria-pressed", o[b.dataset.t]));
    // chart
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    const pad = { l: 34, r: 8, t: 22, b: 18 }, cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const x = (t) => pad.l + ((t - (m.t - WINDOW)) / WINDOW) * cw, y = (v) => pad.t + ch - (Math.min(v, CAP) / CAP) * ch;
    const area = (k) => m.hist.length ? `M${x(m.hist[0][0])},${y(0)}` + m.hist.map((h) => `L${x(h[0]).toFixed(1)},${y(h[k]).toFixed(1)}`).join("") + `L${x(m.hist[m.hist.length - 1][0])},${y(0)}Z` : "";
    svg.innerHTML = `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(CAP)}" y2="${y(CAP)}" class="pool"/><text x="${W - pad.r}" y="${y(CAP) + 12}" text-anchor="end" class="lbl">500: shedding</text>
      <path d="${area(3)}" class="tot"/><path d="${area(1)}" class="recs"/>
      <text x="${pad.l}" y="${pad.t - 8}" class="lbl">in flight · red: waiting on recommendations</text>
      <text x="${pad.l - 5}" y="${pad.t + ch}" text-anchor="end" class="lbl">0</text><text x="${pad.l}" y="${H - 3}" class="lbl">−30 s</text><text x="${W - pad.r}" y="${H - 3}" text-anchor="end" class="lbl">now</text>`;
  }
  let timer = null, last = 0;
  function loop() { const now = performance.now(); let n = Math.min(20, Math.round((now - last) / 1000 / DT)); last = now; while (n-- > 0) step(); draw(); }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.dep) o.dep = b.dataset.dep;
    else if (b.dataset.to) o.timeout = b.dataset.to;
    else if (b.dataset.t) o[b.dataset.t] = !o[b.dataset.t];
    else if (b.dataset.act === "reset") { reset(); o.dep = "healthy"; }
    draw();
  });
  const sdObserver = new IntersectionObserver((en) => {
    if (en[0].isIntersecting && !timer) { last = performance.now(); timer = setInterval(loop, 100); }
    else if (!en[0].isIntersecting && timer) { clearInterval(timer); timer = null; }
  });
  sdObserver.observe(root);
  const sdResize = new ResizeObserver(draw); sdResize.observe(svg);
  draw();
  return () => { sdObserver.disconnect(); sdResize.disconnect(); clearInterval(timer); };
};
