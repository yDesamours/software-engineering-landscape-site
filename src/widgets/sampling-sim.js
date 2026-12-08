// 19.3a — an hour of traces with 400 failed customs calls: what each sampling policy keeps.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["sampling-sim"] = (root, { esc }) => {
  const TOTAL = 200000, ERR = 400, SLOW = 0.01, BASE = 0.05, ESCALATED = 137;
  const h = (i, salt) => { let x = (Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca77)) >>> 0; x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16; return (x >>> 0) / 4294967296; };
  const POLICIES = [
    { id: "head", label: "Head sampling 5%", note: "Decided once at the root span, before anyone knows how the request will end: errors are kept at the same 5% as everything else." },
    { id: "split", label: "Two services sample separately", note: "tracking and customs-gw each keep 5% on their own. A trace is complete only when both happened to keep it." },
    { id: "tail", label: "Tail sampling", note: "Buffer each trace until it completes, then keep every error, every request over 2 s, and 5% of the rest." },
    { id: "both", label: "Tail, behind a 10% head sampler", note: "A head sampler upstream drops 90% before the tail sampler ever sees it: whatever it dropped, no policy can keep." },
  ];
  let sel = 0;
  // for the 400 errors, and for the traffic as a whole
  function keepError(i, p) {
    if (p === "head") return h(i, 1) < BASE ? "kept" : "dropped";
    if (p === "split") { const a = h(i, 1) < BASE, b = h(i, 2) < BASE; return a && b ? "kept" : a || b ? "partial" : "dropped"; }
    if (p === "tail") return "kept";
    return h(i, 3) < 0.1 ? "kept" : "dropped";
  }
  function stats(p) {
    const errs = Array.from({ length: ERR }, (_, i) => keepError(i, p));
    const kept = errs.filter((x) => x === "kept").length, partial = errs.filter((x) => x === "partial").length;
    const ok = TOTAL - ERR, slow = ok * SLOW;
    let stored, storedErr;
    if (p === "head") { stored = TOTAL * BASE; storedErr = kept; }
    else if (p === "split") { stored = TOTAL * BASE * BASE; storedErr = kept; }
    else if (p === "tail") { stored = ERR + slow + (ok - slow) * BASE; storedErr = ERR; }
    else { stored = (ERR + slow) * 0.1 + (ok - slow) * 0.1 * BASE; storedErr = kept; }
    const naiveRate = storedErr / stored;                     // error rate computed from kept traces, without reweighting
    return { errs, kept, partial, stored, naiveRate, escalated: errs[ESCALATED] };
  }
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Sampling policy">${POLICIES.map((p, i) => `<button role="tab" data-p="${i}"><span>${i + 1}</span>${esc(p.label)}</button>`).join("")}</div>
    <p class="rl-note"></p>
    <div class="hp-grid">
      <div><div class="sm-dots" role="img" aria-label="The 400 failed shipments of the worst hour"></div><p class="hp-cap">The 400 failed shipments in the worst hour. Filled: trace kept. Ring: the customer who escalated.</p></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>Failed shipments with a complete trace</span><b id="smKept"></b></div>
        <div class="ps-kpi"><span>The escalated customer's trace</span><b id="smEsc"></b></div>
        <div class="ps-kpi"><span>Traces stored this hour</span><b id="smStored"></b></div>
        <div class="ps-kpi"><span>Error rate, counted from stored traces</span><b id="smRate"></b></div>
      </div>
    </div>
    <p class="ps-diag" id="smDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative hour from the article: 200,000 requests, 0.2% failing at the customs API (400 shipments), about 1% slower than 2 s. The true error rate is 0.20%.</p>`;
  const $ = (q) => root.querySelector(q), dots = $(".sm-dots");
  dots.innerHTML = Array.from({ length: ERR }, (_, i) => `<i${i === ESCALATED ? ' class="esc"' : ""}></i>`).join("");
  const cells = [...dots.querySelectorAll("i")];
  function draw() {
    const p = POLICIES[sel].id, s = stats(p);
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === sel); b.tabIndex = i === sel ? 0 : -1; });
    $(".rl-note").textContent = POLICIES[sel].note;
    cells.forEach((c, i) => { c.dataset.s = s.errs[i]; });
    $("#smKept").innerHTML = `${s.kept} of 400${s.partial ? `<small>${s.partial} more are fragments from one service</small>` : ""}`;
    $("#smKept").className = s.kept === ERR ? "good" : "bad";
    $("#smEsc").textContent = s.escalated === "kept" ? "kept" : s.escalated === "partial" ? "half a trace" : "dropped";
    $("#smEsc").className = s.escalated === "kept" ? "good" : "bad";
    $("#smStored").innerHTML = `${Math.round(s.stored).toLocaleString("en")}<small>${((100 * s.stored) / TOTAL).toFixed(s.stored / TOTAL < 0.01 ? 2 : 1)}% of all traces</small>`;
    $("#smRate").innerHTML = `${(100 * s.naiveRate).toFixed(2)}%${Math.abs(s.naiveRate - 0.002) > 0.0005 ? "<small>biased: reweight, or take rates from metrics</small>" : ""}`;
    $("#smRate").className = Math.abs(s.naiveRate - 0.002) > 0.0005 ? "bad" : "";
    $("#smDiag").textContent = {
      head: `${s.kept} of the 400 failures were kept, and the escalated customer's wasn't among them. Head sampling is cheap and consistent, and blind to how the request ends.`,
      split: "Independent decisions multiply: 5% × 5% leaves a complete trace for 1 request in 400. Propagate the decision from the root instead.",
      tail: "Every failure is kept for about 6% of the storage. The cost moves elsewhere: every span must reach the gateway, a buffer holds each trace for the wait, and rates computed from the kept set are skewed.",
      both: "The head sampler dropped nine traces in ten before the tail sampler could look at them. Once a tail sampler exists, the head sampler usually becomes \"keep everything\".",
    }[p];
  }
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { sel = +b.dataset.p; draw(); } });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    sel = (sel + (e.key === "ArrowRight" ? 1 : POLICIES.length - 1)) % POLICIES.length; draw(); root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  draw();
};
