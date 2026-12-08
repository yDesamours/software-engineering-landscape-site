// 10.2a — a dependency goes down; what each retry policy sends it, before, during and after.
// Illustrative model: 5 jobs a second plus a batch of 200 arriving as the carrier goes down; the carrier handles 60 a second; up to 5 attempts per job.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["retry-storm"] = (root, { esc }) => {
  const DT = 0.1, SPAN = 150, BASE = 5, CAP = 60, MAX_ATT = 6, START = 20, BATCH = 200, BATCH_S = 1;
  const POLICIES = [
    { id: "none", label: "No retry", note: "A failed job is simply failed: the batch of 200, and every job during the outage, is lost." },
    { id: "immediate", label: "Retry at once", note: "Six attempts as fast as the worker can loop: the load arrives when the carrier has the least capacity, and the job gives up within a second." },
    { id: "fixed", label: "Every 30 s", note: "The attempts span the outage, but jobs that failed together wake up together: a herd every 30 seconds." },
    { id: "exp", label: "Exponential", note: "2, 4, 8, 16, 32 s: about a minute of outage is covered with five retries, but jobs that failed together still retry together." },
    { id: "jitter", label: "Exponential + jitter", note: "Each delay is a random point between zero and the exponential value, so the cohort spreads out." },
    { id: "budget", label: "Jitter + retry budget", note: "Retries may not exceed 10% of normal traffic. Over budget, a job isn't sent: it waits another backoff interval. The carrier is protected; the backlog takes longer to clear." },
  ];
  const delay = (p, att) => ({ immediate: 0.2, fixed: 30, exp: Math.min(60, 2 * 2 ** (att - 1)) }[p] ?? Math.min(60, 2 * 2 ** (att - 1)));
  let pol = 4, outage = 20;

  function simulate(p) {
    const N = Math.round(SPAN / DT), pending = Array.from({ length: N + 1 }, () => new Float64Array(MAX_ATT + 2));
    const sent1 = new Float64Array(SPAN), sentR = new Float64Array(SPAN), capS = new Float64Array(SPAN);
    let lost = 0, retries = 0, done = 0, lastBusy = 0, budgetLeft = 0, peakDown = 0, peakUp = 0, accDown = 0, accUp = 0, curSec = 0;
    const schedule = (tick, att, n, d, jitter) => {
      if (!jitter || d <= DT) { const k = Math.min(N, tick + Math.max(1, Math.round(d / DT))); pending[k][att] += n; return; }
      const span = Math.max(1, Math.round(d / DT));
      for (let j = 1; j <= span; j++) pending[Math.min(N, tick + j)][att] += n / span;
    };
    for (let i = 0; i < N; i++) {
      const t = i * DT, down = t >= START && t < START + outage;
      const cap = (down ? 0 : CAP) * DT;
      pending[i][1] += BASE * DT + (t >= START && t < START + BATCH_S ? (BATCH / BATCH_S) * DT : 0);
      // retry budget refills at 10% of normal traffic
      budgetLeft = Math.min(BASE * 0.1 * 5, budgetLeft + BASE * 0.1 * DT);
      let first = pending[i][1], rest = 0;
      for (let a = 2; a <= MAX_ATT; a++) rest += pending[i][a];
      let allowedR = rest, deferred = 0;
      if (p === "budget" && rest > budgetLeft) { allowedR = budgetLeft; deferred = rest - budgetLeft; }
      if (p === "budget") budgetLeft -= allowedR;
      const total = first + allowedR, ok = Math.min(total, cap), failFrac = total > 0 ? 1 - ok / total : 0;
      const s = Math.floor(t);
      sent1[s] += first; sentR[s] += allowedR; capS[s] += cap; retries += allowedR; done += ok;
      if (s !== curSec) { curSec = s; accDown = 0; accUp = 0; }
      if (down) { accDown += total; peakDown = Math.max(peakDown, accDown); } else if (t >= START) { accUp += total; peakUp = Math.max(peakUp, accUp); }
      if (allowedR > 0.02) lastBusy = t;
      for (let a = 1; a <= MAX_ATT; a++) {
        let n = pending[i][a]; if (!n) continue;
        let attempted = n;
        if (a > 1 && deferred > 0) { const share = (n / rest) * deferred; attempted = n - share; schedule(i, a, share, delay(p, a - 1), true); }
        const failed = attempted * failFrac;
        if (!failed) continue;
        if (p === "none" || a === MAX_ATT) { lost += failed; continue; }
        schedule(i, a + 1, failed, delay(p, a), p === "jitter" || p === "budget");
      }
    }
    return { sent1, sentR, capS, lost, retries, lastBusy, peakDown, peakUp };
  }

  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Retry policy">${POLICIES.map((p, i) => `<button role="tab" data-p="${i}"><span>${i + 1}</span>${esc(p.label)}</button>`).join("")}</div>
    <p class="rl-note"></p>
    <label class="ps-field ps-rate" style="max-width:360px;margin-bottom:10px"><span>Outage length <output id="rsOut"></output></span><input type="range" min="10" max="60" step="5" aria-label="Outage length in seconds"></label>
    <div class="st-grid">
      <div class="st-chart"><svg role="img" aria-label="Requests per second sent to the carrier, first attempts and retries"></svg></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>Sent to the carrier while it's down</span><b id="rsDown"></b></div>
        <div class="ps-kpi"><span>Peak just after it recovers</span><b id="rsUp"></b></div>
        <div class="ps-kpi"><span>Jobs given up (dead-lettered)</span><b id="rsLost"></b></div>
        <div class="ps-kpi"><span>Last retry sent at</span><b id="rsEnd"></b></div>
      </div>
    </div>
    <p class="ps-note">Illustrative model: 5 label jobs a second, plus a batch of 200 that arrives in the first second of the outage. The carrier handles 60 requests a second when healthy and none during the outage; requests beyond its capacity fail. Up to 6 attempts per job (5 retries).</p>`;
  const $ = (q) => root.querySelector(q), svg = $("svg"), range = $(".ps-rate input");
  range.value = outage;
  let r;
  function run() {
    r = simulate(POLICIES[pol].id);
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === pol); b.tabIndex = i === pol ? 0 : -1; });
    $(".rl-note").textContent = POLICIES[pol].note;
    $("#rsOut").textContent = `${outage} s`;
    $("#rsDown").textContent = `up to ${Math.round(r.peakDown)}/s`;
    $("#rsUp").innerHTML = `${Math.round(r.peakUp)}/s<small>${r.peakUp > CAP ? `${(r.peakUp / CAP).toFixed(1)}× its capacity` : "within its capacity"}</small>`;
    $("#rsEnd").textContent = r.lastBusy ? `${Math.round(r.lastBusy)} s` : "no retries";
    $("#rsLost").textContent = Math.round(r.lost).toLocaleString("en");
    draw();
  }
  function draw() {
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H || !r) return;
    const pad = { l: 36, r: 8, t: 22, b: 20 }, cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const tot = r.sent1.map((x, i) => x + r.sentR[i]);
    const max = Math.max(CAP * 1.3, ...tot) * 1.08, bw = cw / SPAN, y = (v) => pad.t + ch - (v / max) * ch;
    let out = `<rect x="${pad.l + START * bw}" y="${pad.t}" width="${outage * bw}" height="${ch}" class="down"/><text x="${pad.l + START * bw + 4}" y="${pad.t + 12}" class="lbl">carrier down</text>`;
    for (let s = 0; s < SPAN; s++) {
      const x = (pad.l + s * bw).toFixed(1), w = Math.max(1, bw - 0.5).toFixed(1);
      const h1 = (r.sent1[s] / max) * ch, h2 = (r.sentR[s] / max) * ch;
      if (h1) out += `<rect x="${x}" y="${(pad.t + ch - h1).toFixed(1)}" width="${w}" height="${h1.toFixed(1)}" class="first"/>`;
      if (h2) out += `<rect x="${x}" y="${(pad.t + ch - h1 - h2).toFixed(1)}" width="${w}" height="${h2.toFixed(1)}" class="err"/>`;
    }
    out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(CAP)}" y2="${y(CAP)}" class="pool"/><text x="${W - pad.r}" y="${y(CAP) - 4}" text-anchor="end" class="lbl">healthy capacity ${CAP}/s</text>
      <text x="${pad.l - 5}" y="${pad.t + 4}" text-anchor="end" class="lbl">${Math.round(max)}</text><text x="${pad.l - 5}" y="${pad.t + ch}" text-anchor="end" class="lbl">0</text>
      <text x="${pad.l}" y="${pad.t - 8}" class="lbl">requests/s to the carrier · grey: first attempts · red: retries</text>
      <text x="${pad.l}" y="${H - 4}" class="lbl">0 s</text><text x="${W - pad.r}" y="${H - 4}" text-anchor="end" class="lbl">${SPAN} s</text>`;
    svg.innerHTML = out;
  }
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { pol = +b.dataset.p; run(); } });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    pol = (pol + (e.key === "ArrowRight" ? 1 : POLICIES.length - 1)) % POLICIES.length; run(); root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  range.addEventListener("input", () => { outage = +range.value; run(); });
  const rsResize = new ResizeObserver(draw); rsResize.observe(svg);
  run();
  return () => rsResize.disconnect();
};
