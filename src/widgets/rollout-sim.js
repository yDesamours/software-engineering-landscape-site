// 30.2b — the tax bug, released four ways: how much traffic it reaches, and how long it takes to undo.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["rollout-sim"] = (root, { esc }) => {
  const RPS = 2000, BUG = 0.02, SPAN = 60;           // minutes shown; the bug touches 2% of orders
  const STRATS = [
    { id: "rolling", label: "Rolling update", note: "Pods are replaced a few at a time: 100% in four minutes. Customers notice the wrong totals after 25 minutes, and the rollback is another 12-minute rollout." },
    { id: "bluegreen", label: "Blue-green", note: "Everyone switches at once, and switching back takes seconds: fast to undo, not small. The bug still waits for a customer to notice it." },
    { id: "canary-errors", label: "Canary, judged on errors", note: "1% → 10% → 50% → 100%, ten minutes per step, judged on error rate and latency. The tax bug produces neither, so every step passes." },
    { id: "canary-biz", label: "Canary, judged on order totals", note: "The same steps, but the judge also compares a business metric: order totals per region against the stable version, in the same minutes." },
  ];
  let sel = 0, good = false;
  // exposure over time (minutes), detection and rollback for each strategy
  function plan(id) {
    const pts = []; let detect = null, undone = null, full = null;
    const NOTICE = 25, ROLLBACK = 12;
    if (id === "rolling") {
      pts.push([0, 0], [4, 1]); full = 4;
      if (!good) { detect = 4 + NOTICE; pts.push([detect, 1], [detect + ROLLBACK, 0]); undone = detect + ROLLBACK; }
    } else if (id === "bluegreen") {
      pts.push([0, 0], [0.05, 1]); full = 0.05;
      if (!good) { detect = NOTICE; pts.push([detect, 1], [detect + 0.1, 0]); undone = detect + 0.1; }
    } else {
      const steps = [[0, 0.01], [10, 0.1], [20, 0.5], [30, 1]];
      if (good || id === "canary-errors") {
        for (const [t, w] of steps) { pts.push([t, pts.length ? pts[pts.length - 1][1] : 0], [t, w]); }
        full = 30;
        if (!good) { detect = 30 + NOTICE; pts.push([detect, 1], [detect + 0.1, 0]); undone = detect + 0.1; }
      } else {
        // at 1% of 2,000 req/s the canary sees 12,000 requests in ten minutes: enough to see totals 2% off
        pts.push([0, 0], [0, 0.01]); detect = 10; pts.push([detect, 0.01], [detect + 0.05, 0]); undone = detect + 0.05;   // judged at the end of the first step
      }
    }
    if (pts[pts.length - 1][0] < SPAN) pts.push([SPAN, pts[pts.length - 1][1]]);
    // area under exposure × bug rate = wrong orders
    let exposureMin = 0;
    for (let i = 1; i < pts.length; i++) exposureMin += (pts[i][0] - pts[i - 1][0]) * (pts[i][1] + pts[i - 1][1]) / 2;
    const wrong = good ? 0 : exposureMin * 60 * RPS * BUG * (undone ? 1 : 1);
    return { pts, detect, undone, full, wrong, exposureMin };
  }
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Deployment strategy">${STRATS.map((s, i) => `<button role="tab" data-s="${i}"><span>${i + 1}</span>${esc(s.label)}</button>`).join("")}</div>
    <p class="rl-note"></p>
    <div class="ps-actions"><div class="seg" role="radiogroup" aria-label="The release" style="min-width:300px"><button role="radio" data-g="0">Release has the tax bug</button><button role="radio" data-g="1">Release is fine</button></div></div>
    <div class="st-grid">
      <div class="st-chart"><svg role="img" aria-label="Share of traffic on the new version over the first hour"></svg></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>Requests with a wrong total</span><b id="roWrong"></b></div>
        <div class="ps-kpi"><span>Detected after</span><b id="roDet"></b></div>
        <div class="ps-kpi"><span>Everyone on the new version after</span><b id="roFull"></b></div>
      </div>
    </div>
    <p class="ps-diag" id="roDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative timeline from the article's numbers: 2,000 requests a second at peak, a bug that gives a wrong total for 1 request in 50, customers noticing after 25 minutes, a 12-minute rolling rollback.</p>`;
  const $ = (q) => root.querySelector(q), svg = $("svg");
  let p;
  function run() {
    p = plan(STRATS[sel].id);
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === sel); b.tabIndex = i === sel ? 0 : -1; });
    root.querySelectorAll("[data-g]").forEach((b) => b.setAttribute("aria-checked", (+b.dataset.g === 1) === good));
    $(".rl-note").textContent = STRATS[sel].note;
    $("#roWrong").textContent = good ? "none" : Math.round(p.wrong).toLocaleString("en");
    $("#roWrong").className = good ? "good" : p.wrong > 100000 ? "bad" : "";
    $("#roDet").innerHTML = good ? "nothing to detect" : `${Math.round(p.detect)} min<small>${STRATS[sel].id === "canary-biz" ? "by the canary judge" : "by customers"}</small>`;
    $("#roFull").innerHTML = p.full != null ? `${p.full < 1 ? "seconds" : `${p.full} min`}` : "never<small>aborted at 1%</small>";
    const id = STRATS[sel].id;
    $("#roDiag").textContent = good
      ? (id.startsWith("canary") ? "The price of a canary: a good release takes 30 minutes to reach everyone instead of four. That's the trade for a bad one touching only 1%." : "A good release reaches everyone quickly. The risk is only visible on the days the release is bad.")
      : id === "canary-biz" ? "The judge compares order totals between canary and stable in the same minutes and aborts at 1%: the stable version never stopped serving, so the abort is instant."
      : id === "canary-errors" ? "A canary nobody judges on the right metric is a slow rollout: the bug is up, fast and wrong, so every step passes."
      : id === "bluegreen" ? "Same exposure as a rolling update; only the undo is faster." : "Everyone is exposed within minutes, judged by customers, and undone as slowly as it was done.";
    draw();
  }
  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H || !p) return;
    const pad = { l: 40, r: 10, t: 22, b: 22 }, cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const x = (t) => pad.l + (t / SPAN) * cw, y = (w) => pad.t + ch - w * ch;
    const line = p.pts.map((q, i) => `${i ? "L" : "M"}${x(q[0]).toFixed(1)},${y(q[1]).toFixed(1)}`).join("");
    const area = `${line}L${x(SPAN)},${y(0)}L${x(0)},${y(0)}Z`;
    const ticks = [0, 10, 20, 30, 40, 50, 60].map((t) => `<text x="${x(t)}" y="${H - 5}" text-anchor="${t === 0 ? "start" : t === 60 ? "end" : "middle"}" class="lbl">${t === 60 ? "60 min" : t}</text>`).join("");
    svg.innerHTML = `<path d="${area}" class="${good ? "okarea" : "bugarea"}"/><path d="${line}" class="expo"/>
      ${!good && p.detect != null ? `<line x1="${x(p.detect)}" x2="${x(p.detect)}" y1="${pad.t}" y2="${pad.t + ch}" class="axis"/><text x="${x(p.detect) + 4}" y="${pad.t + 12}" class="lbl">detected</text>` : ""}
      <text x="${pad.l}" y="${pad.t - 8}" class="lbl">share on the new version${good ? "" : " · red: exposed to the bug"}</text>
      <text x="${pad.l - 5}" y="${y(1) + 4}" text-anchor="end" class="lbl">100%</text><text x="${pad.l - 5}" y="${y(0)}" text-anchor="end" class="lbl">0</text>${ticks}`;
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.s) { sel = +b.dataset.s; run(); }
    else if (b.dataset.g) { good = b.dataset.g === "1"; run(); }
  });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    sel = (sel + (e.key === "ArrowRight" ? 1 : STRATS.length - 1)) % STRATS.length; run(); root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  const roResize = new ResizeObserver(draw); roResize.observe(svg);
  run();
  return () => roResize.disconnect();
};
