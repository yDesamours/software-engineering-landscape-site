// 5.2b — one tenant's six-second reports hold the shared connection pool; which control actually helps.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["noisy-neighbor"] = (root) => {
  const POOL = 20, HOLD = 0.008, RATE = 1200, REPORT = 6, WANT = 18, DT = 0.01;
  const o = { sync: true, timeout: false, rate: false, bulkhead: false, cap: false };
  let q = 0, held = 0, lat = HOLD, t = 0;
  // Contoso's sync loop keeps up to 18 reports in flight; what the controls let it hold
  function contoso() {
    if (!o.sync) return { held: 0, hold: REPORT, done: 0, failed: 0 };
    const hold = o.timeout ? 2 : REPORT;                       // statement_timeout 2 s: the query is cancelled, the loop retries
    let n = WANT;
    if (o.cap) n = Math.min(n, 4);                               // in-flight cap per tenant
    if (o.rate) n = Math.min(n, (100 / 60) * hold);              // 100 requests a minute: concurrency = rate × latency
    if (o.bulkhead) n = Math.min(n, 4);                          // reports run in the bulk pool of 4
    const perMin = (n / hold) * 60;
    return { held: n, hold, done: o.timeout ? 0 : perMin, failed: o.timeout ? perMin : 0 };
  }
  root.innerHTML = `
    <div class="ps-actions" role="group" aria-label="Contoso and the controls">
      <button class="ob-btn tog" data-t="sync" aria-pressed="true">Contoso's sync loop running</button>
    </div>
    <div class="ps-actions" role="group" aria-label="Controls">
      <button class="ob-btn tog" data-t="timeout" aria-pressed="false">statement_timeout 2 s</button>
      <button class="ob-btn tog" data-t="rate" aria-pressed="false">Rate limit 100/min per tenant</button>
      <button class="ob-btn tog" data-t="bulkhead" aria-pressed="false">Bulkhead: 16 interactive + 4 bulk</button>
      <button class="ob-btn tog" data-t="cap" aria-pressed="false">Max 4 in flight per tenant</button>
    </div>
    <div class="nn-pool" aria-label="The 20 database connections"></div>
    <p class="sd-gl"><span><i class="nn-c"></i>held by Contoso's reports</span><span><i class="nn-o"></i>everyone else (8 ms each)</span><span><i class="nn-f"></i>free</span><b id="nnQ"></b></p>
    <div class="lb-kpis">
      <div class="ps-kpi"><span>Latency for everyone else</span><b id="nnLat"></b></div>
      <div class="ps-kpi"><span>Contoso's connections</span><b id="nnHeld"></b></div>
      <div class="ps-kpi"><span>Contoso's reports</span><b id="nnRep"></b></div>
    </div>
    <p class="ps-diag" id="nnDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative model of the article's Tuesday: a pool of 20 connections, 1,200 ordinary requests a second holding one for 8 ms, and Contoso's sync loop keeping up to 18 six-second reports in flight.</p>`;
  const $ = (s) => root.querySelector(s), pool = $(".nn-pool");
  pool.innerHTML = Array.from({ length: POOL }, () => "<i></i>").join("");
  function step() {
    const c = contoso();
    held += (c.held - held) * 0.05;                              // reports come and go over a few seconds
    const forOthers = o.bulkhead ? 16 : Math.max(0, POOL - held);
    const capacity = forOthers / HOLD;                            // requests a second the others can get through
    q = Math.max(0, q + (RATE - capacity) * DT);
    q = Math.min(q, RATE * 4);                                   // past about 4 s, callers give up
    lat = HOLD + q / Math.max(1, capacity);
    t += DT;
  }
  function draw() {
    const c = contoso(), heldR = Math.round(held), forOthers = o.bulkhead ? 16 : POOL - heldR;
    const othersUse = Math.min(forOthers, Math.ceil(RATE * HOLD) + (q > 1 ? forOthers : 0));
    pool.querySelectorAll("i").forEach((el, i) => {
      let cls = "";
      if (o.bulkhead) cls = i >= 16 ? (i - 16 < heldR ? "nn-c" : "") : i < Math.min(16, othersUse) ? "nn-o" : "";
      else cls = i < heldR ? "nn-c" : i < heldR + Math.min(forOthers, othersUse) ? "nn-o" : "";
      el.className = cls + (o.bulkhead && i === 16 ? " wall" : "");
    });
    $("#nnQ").textContent = q > 1 ? `${Math.round(q).toLocaleString("en")} requests waiting` : "no queue";
    $("#nnLat").textContent = lat < 1 ? `${Math.round(lat * 1000)} ms` : `${lat.toFixed(1)} s`;
    $("#nnLat").className = lat > 0.5 ? "bad" : lat < 0.05 ? "good" : "";
    $("#nnHeld").innerHTML = `${c.held.toFixed(c.held % 1 ? 1 : 0)} of ${o.bulkhead ? "4 bulk" : POOL}`;
    $("#nnRep").innerHTML = !o.sync ? "none running" : o.timeout ? `${Math.round(c.failed)}/min<small>all cancelled at 2 s, then retried</small>` : `${Math.round(c.done)}/min<small>completed</small>`;
    root.querySelectorAll(".tog").forEach((b) => b.setAttribute("aria-pressed", o[b.dataset.t]));
    let d;
    if (!o.sync) d = "Without the sync loop: about 10 connections busy on average, and nobody waits.";
    else if (o.bulkhead || o.cap) d = o.bulkhead && !o.cap ? "The bulkhead confines reports to their own 4 connections: they compete with each other, and the interactive pool never notices." : "Capping in-flight requests per tenant holds the product of rate and latency fixed: when Contoso's requests get slower, fewer of them are admitted. Tuesday becomes a slow morning for one customer.";
    else if (o.rate) d = `A rate limit fixes the rate and lets concurrency grow with latency: 100 a minute × ${o.timeout ? 2 : 6} s still holds ${c.held.toFixed(1)} connections. And the same uniform limit is what your largest customer hits on Friday.`;
    else if (o.timeout) d = "The timeout bounds how long each report holds a connection, not how many: the loop retries at once, so 18 connections stay held, now for work that never completes.";
    else d = "18 of 20 connections are held by six-second reports. Everyone else shares 2: capacity drops from 2,500 to 250 requests a second, and every dashboard that graphs CPU still says the system is fine.";
    $("#nnDiag").textContent = d;
  }
  let timer = null, last = 0;
  function loop() { const now = performance.now(); let n = Math.min(40, Math.round((now - last) / 1000 / DT)); last = now; while (n-- > 0) step(); draw(); }
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) { o[b.dataset.t] = !o[b.dataset.t]; draw(); } });
  const nnObserver = new IntersectionObserver((en) => {
    if (en[0].isIntersecting && !timer) { last = performance.now(); timer = setInterval(loop, 100); }
    else if (!en[0].isIntersecting && timer) { clearInterval(timer); timer = null; }
  });
  nnObserver.observe(root);
  draw();
  return () => { nnObserver.disconnect(); clearInterval(timer); };
};
