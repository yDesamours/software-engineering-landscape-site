// 13.2b — one hot key expires: what the database sees, with and without single-flight and serve-stale.
// An illustrative fluid model, not a benchmark: 40 app instances, a pool of 200 connections, a 300 ms query that slows as the queue grows.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["stampede-sim"] = (root, { esc }) => {
  const INSTANCES = 40, POOL = 200, BASE_Q = 0.3, TIMEOUT = 2, SPEED = 6, DT = 0.05, WINDOW = 60;
  const o = { rate: 30000, ttl: 30, single: false, stale: false };
  let m;
  function reset() {
    m = { t: 0, freshUntil: o.ttl, present: true, flights: 0, active: 0, queued: 0, waiting: [], refreshing: false,
      hist: [], errors: 0, peak: 0, filling: false, fillProg: 0 };
  }
  reset();

  root.innerHTML = `
    <div class="ps-controls">
      <label class="ps-field ps-rate"><span>Requests for the hot key <output id="stRate"></output></span><input id="stR" type="range" min="2000" max="30000" step="1000"></label>
      <label class="ps-field ps-rate"><span>TTL <output id="stTtl"></output></span><input id="stT" type="range" min="10" max="60" step="5"></label>
    </div>
    <div class="ps-actions" role="group" aria-label="Protections">
      <button class="ob-btn tog" data-t="single" aria-pressed="false">Single-flight per instance</button>
      <button class="ob-btn tog" data-t="stale" aria-pressed="false">Serve stale while revalidating</button>
      <button class="ob-btn" data-act="expire">Expire it now</button>
    </div>
    <div class="st-grid">
      <div class="st-chart"><svg role="img" aria-label="Database queries and failed requests over the last 60 seconds"></svg></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>Queries at the database, peak</span><b id="stPeak"></b></div>
        <div class="ps-kpi"><span>Requests failed (timed out)</span><b id="stErr"></b></div>
        <div class="ps-kpi"><span>Cache</span><b id="stCache"></b></div>
      </div>
    </div>
    <p class="ps-diag" id="stDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative model: 40 app instances, a pool of 200 connections, a 300 ms query that slows as its queue grows, requests that give up after 2 s. Time runs ${SPEED}× faster than real time.</p>`;
  const $ = (q) => root.querySelector(q);
  $("#stR").value = o.rate; $("#stT").value = o.ttl;
  const svg = $("svg");

  function step() {
    const arrivals = o.rate * DT;
    const fresh = m.t < m.freshUntil;
    let newQueries = 0;
    if (fresh) { /* all hits */ }
    else if (o.stale && m.present) {
      if (!m.refreshing) { m.refreshing = true; newQueries = 1; }
    } else {
      m.waiting.push([m.t, arrivals]);
      if (o.single) { newQueries = Math.max(0, INSTANCES - m.flights); m.flights += newQueries; }
      else newQueries = arrivals;
    }
    m.queued += newQueries;
    // database: up to POOL run at once; the rest wait; query time grows with the queue (capped near 4 s)
    const qtime = BASE_Q * Math.min(14, 1 + m.queued / 1500);
    m.active = Math.min(POOL, m.queued);
    let done = Math.min(m.queued, (m.active / qtime) * DT);
    m.queued -= done;
    if (!o.single) {
      // without single-flight, each waiting request waits for its own query: completions serve them in order
      while (done > 0 && m.waiting.length) { const w = m.waiting[0], used = Math.min(done, w[1]); w[1] -= used; done -= used; if (w[1] <= 1e-9) m.waiting.shift(); }
    }
    // the first query for this expiry finishes after one (slowing) query time, and fills the cache
    if (!fresh && !m.filling) { m.filling = true; m.fillProg = 0; }
    if (m.filling) {
      m.fillProg += DT / qtime;
      if (m.fillProg >= 1) {
        m.filling = false; m.freshUntil = m.t + o.ttl; m.present = true; m.refreshing = false; m.flights = 0;
        if (o.single || o.stale) m.waiting = [];   // they were waiting on the shared fill
      }
    }
    // waiting requests past the timeout fail, and their queries are cancelled
    let failed = 0;
    m.waiting = m.waiting.filter(([t0, c]) => (m.t - t0 > TIMEOUT ? ((failed += c), false) : true));
    m.errors += failed;
    if (!o.single) m.queued = Math.max(0, m.queued - failed);
    m.peak = Math.max(m.peak, m.queued);
    m.hist.push([m.t, m.queued, failed / DT]);
    while (m.hist.length && m.hist[0][0] < m.t - WINDOW) m.hist.shift();
    m.t += DT;
  }
  function fmt(n) { return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n).toLocaleString("en"); }
  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    const pad = { l: 44, r: 8, t: 24, b: 22 }, cw = W - pad.l - pad.r, ch = H - pad.t - pad.b, split = ch * .68;
    const maxQ = Math.max(250, ...m.hist.map((h) => h[1])), maxE = Math.max(1000, ...m.hist.map((h) => h[2]));
    const x = (t) => pad.l + ((t - (m.t - WINDOW)) / WINDOW) * cw;
    const yq = (v) => pad.t + split - (v / maxQ) * split;
    const line = m.hist.map((h, i) => `${i ? "L" : "M"}${x(h[0]).toFixed(1)},${yq(h[1]).toFixed(1)}`).join("");
    const bars = m.hist.filter((h) => h[2] > 0).map((h) => { const bh = Math.max(1.5, (h[2] / maxE) * (ch - split - 12)); return `<rect x="${x(h[0]).toFixed(1)}" y="${(pad.t + ch - bh).toFixed(1)}" width="${Math.max(1.5, cw / (WINDOW / DT)).toFixed(1)}" height="${bh.toFixed(1)}" class="err"/>`; }).join("");
    const poolY = yq(POOL);
    svg.innerHTML = `
      <line x1="${pad.l}" x2="${W - pad.r}" y1="${poolY}" y2="${poolY}" class="pool"/><text x="${W - pad.r}" y="${poolY - 4}" text-anchor="end" class="lbl">pool: 200 connections</text>
      <text x="${pad.l - 6}" y="${pad.t + 4}" text-anchor="end" class="lbl">${fmt(maxQ)}</text><text x="${pad.l - 6}" y="${pad.t + split}" text-anchor="end" class="lbl">0</text>
      <text x="${pad.l}" y="${pad.t - 10}" class="lbl">queries waiting or running at the database</text>
      <path d="${line}" class="q"/>
      <line x1="${pad.l}" x2="${W - pad.r}" y1="${pad.t + split + 10}" y2="${pad.t + split + 10}" class="axis"/>
      <text x="${pad.l}" y="${pad.t + split + 22}" class="lbl">failed requests</text>${bars}
      <text x="${pad.l}" y="${H - 4}" class="lbl">−60 s</text><text x="${W - pad.r}" y="${H - 4}" text-anchor="end" class="lbl">now</text>`;
    $("#stPeak").textContent = fmt(m.peak);
    $("#stErr").textContent = fmt(m.errors);
    const fresh = m.t < m.freshUntil;
    $("#stCache").textContent = fresh ? `fresh, ${Math.ceil(m.freshUntil - m.t)} s left` : o.stale ? "stale, refreshing" : "missing: filling";
    let d;
    if (o.stale) d = "Serve-stale: readers never wait for a fill, so there's no herd. The database sees one refresh per expiry, whatever the traffic.";
    else if (o.single) d = `Single-flight: concurrent misses share one query per instance, so ${INSTANCES} queries reach the database instead of thousands. Requests still wait for the fill.`;
    else if (m.peak > POOL) d = `Every request that misses runs the same query. At ${fmt(o.rate)} requests/s, the 300 ms fill lets thousands of misses through; the pool saturates, the query slows down, and waiting requests time out.`;
    else d = "Waiting for the first expiry…";
    $("#stDiag").textContent = d;
    $("#stRate").textContent = `${fmt(o.rate)} /s`; $("#stTtl").textContent = `${o.ttl} s`;
    root.querySelectorAll(".tog").forEach((b) => b.setAttribute("aria-pressed", o[b.dataset.t]));
  }
  let timer = null, last = 0;
  function loop() {
    const now = performance.now(); let steps = Math.min(40, Math.round(((now - last) / 1000) * SPEED / DT)); last = now;
    while (steps-- > 0) step();
    draw();
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.t) { o[b.dataset.t] = !o[b.dataset.t]; m.peak = 0; m.errors = 0; }
    if (b.dataset.act === "expire") { m.freshUntil = m.t; m.peak = 0; m.errors = 0; }
    draw();
  });
  $("#stR").addEventListener("input", (e) => { o.rate = +e.target.value; m.peak = 0; m.errors = 0; draw(); });
  $("#stT").addEventListener("input", (e) => { o.ttl = +e.target.value; draw(); });
  const stObserver = new IntersectionObserver((en) => {
    if (en[0].isIntersecting && !timer) { last = performance.now(); timer = setInterval(loop, 100); }
    else if (!en[0].isIntersecting && timer) { clearInterval(timer); timer = null; }
  });
  stObserver.observe(root);
  const stResize = new ResizeObserver(draw); stResize.observe(svg);
  draw();
  return () => { stObserver.disconnect(); stResize.disconnect(); clearInterval(timer); };
};
