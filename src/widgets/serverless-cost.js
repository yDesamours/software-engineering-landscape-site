// 41.1a — what a workload costs as functions, against an always-on alternative, with the article's prices.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["serverless-cost"] = (root, { esc }) => {
  const PER_M_REQ = 0.2, GBS = 0.0000166667, APIGW_PER_M = 1.0, FREE_REQ = 1e6, FREE_GBS = 400000;
  const PRESETS = [
    { label: "Receipt OCR", req: 0.9e6, mem: 2, ms: 3000, gw: false, box: 260, note: "900,000 receipts a month, 2 GB, 3 s each: bursty work the article runs as functions." },
    { label: "Web API", req: 250e6, mem: 1, ms: 120, gw: true, box: 260, note: "150 requests a second by day and 40 at night, 1 GB, 120 ms, behind an HTTP API. Its containers cost about $260 a month." },
    { label: "Webhook receiver", req: 3e6, mem: 0.5, ms: 200, gw: true, box: 70, note: "A few million webhooks a month, small and quick: the kind of endpoint that sits idle most of the day." },
  ];
  const o = { ...PRESETS[1], arm: false, free: false };
  const fmt$ = (v) => (v >= 1000 ? `$${Math.round(v).toLocaleString("en")}` : v >= 10 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`);
  const fmtN = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : `${Math.round(v)}`);
  function cost(req) {
    const gbs = req * (o.ms / 1000) * o.mem;
    const r = Math.max(0, req - (o.free ? FREE_REQ : 0)) * PER_M_REQ / 1e6;
    const c = Math.max(0, gbs - (o.free ? FREE_GBS : 0)) * GBS * (o.arm ? 0.8 : 1);
    const g = o.gw ? (req * APIGW_PER_M) / 1e6 : 0;
    return { r, c, g, total: r + c + g, gbs };
  }
  // the slider is logarithmic: 10^4 … 10^9 requests a month
  const toReq = (v) => 10 ** (+v), fromReq = (r) => Math.log10(r);
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Example workloads">${PRESETS.map((p, i) => `<button role="tab" data-p="${i}"><span>${i + 1}</span>${esc(p.label)}</button>`).join("")}</div>
    <p class="rl-note"></p>
    <div class="ps-controls">
      <label class="ps-field ps-rate"><span>Requests a month <output id="scReq"></output></span><input id="scR" type="range" min="4" max="9" step="0.05"></label>
      <label class="ps-field ps-rate"><span>Duration <output id="scMs"></output></span><input id="scD" type="range" min="10" max="5000" step="10"></label>
      <div class="ps-field"><span>Memory</span><div class="seg" role="radiogroup" aria-label="Memory">${[0.5, 1, 2, 4].map((g) => `<button role="radio" data-mem="${g}">${g} GB</button>`).join("")}</div></div>
      <label class="ps-field ps-rate"><span>Always-on alternative <output id="scBox"></output></span><input id="scB" type="range" min="20" max="2000" step="10"></label>
    </div>
    <div class="ps-actions" role="group" aria-label="Options">
      <button class="ob-btn tog" data-t="gw" aria-pressed="false">Behind an HTTP API gateway</button>
      <button class="ob-btn tog" data-t="arm" aria-pressed="false">arm64 (about 20% cheaper compute)</button>
      <button class="ob-btn tog" data-t="free" aria-pressed="false">Include the free tier</button>
    </div>
    <div class="st-grid">
      <div class="st-chart"><svg role="img" aria-label="Monthly cost against monthly requests, functions against always-on"></svg></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>As functions, per month</span><b id="scFn"></b></div>
        <div class="sc-break" id="scParts"></div>
        <div class="ps-kpi"><span>Break-even traffic</span><b id="scBe"></b></div>
      </div>
    </div>
    <p class="ps-diag" id="scDiag" aria-live="polite"></p>
    <p class="ps-note">Prices from the article: $0.20 per million requests, about $0.0000167 per GB-second on x86 (us-east-1), HTTP APIs about $1.00 per million. Not included: logs, NAT gateways, data transfer and INIT time, which 41.4b covers.</p>`;
  const $ = (q) => root.querySelector(q), svg = $("svg");
  function breakEven() {
    let lo = 1e3, hi = 1e11;
    if (cost(hi).total < o.box) return null;
    for (let i = 0; i < 60; i++) { const mid = Math.sqrt(lo * hi); if (cost(mid).total < o.box) lo = mid; else hi = mid; }
    return hi;
  }
  function draw() {
    const c = cost(o.req), be = breakEven();
    $("#scR").value = fromReq(o.req); $("#scD").value = o.ms; $("#scB").value = o.box;
    $("#scReq").textContent = `${fmtN(o.req)} (${(o.req / 2.63e6).toFixed(o.req < 2.63e7 ? 1 : 0)}/s average)`;
    $("#scMs").textContent = `${o.ms} ms`; $("#scBox").textContent = `${fmt$(o.box)}/month`;
    root.querySelectorAll("[data-mem]").forEach((b) => b.setAttribute("aria-checked", +b.dataset.mem === o.mem));
    root.querySelectorAll(".tog").forEach((b) => b.setAttribute("aria-pressed", o[b.dataset.t]));
    $("#scFn").textContent = fmt$(c.total); $("#scFn").className = c.total > o.box ? "bad" : "good";
    $("#scParts").innerHTML = [["compute", c.c, `${fmtN(c.gbs)} GB-s`], ["requests", c.r, ""], ["API gateway", c.g, ""]].filter((x) => x[1] > 0.004 || x[0] === "compute")
      .map(([k, v, extra]) => `<div><span>${k}${extra ? ` · ${extra}` : ""}</span><b>${fmt$(v)}</b></div>`).join("");
    $("#scBe").innerHTML = be ? `${fmtN(be)} a month<small>about ${(be / 2.63e6).toFixed(be < 2.63e7 ? 1 : 0)} requests a second</small>` : "never cheaper";
    const ratio = c.total / o.box;
    $("#scDiag").textContent = ratio < 0.5 ? `Functions cost ${fmt$(c.total)} against ${fmt$(o.box)} always-on: the always-on alternative would sit mostly idle.`
      : ratio < 1 ? "Functions are still cheaper, but not by much: calculate again before traffic grows, and count logs and gateways."
      : `Functions cost ${ratio.toFixed(1)}× the always-on alternative. At steady load, paying per request is paying for elasticity you aren't using.`;
    // chart: cost against traffic, both lines
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    const pad = { l: 46, r: 10, t: 22, b: 22 }, cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
    const x0 = 4, x1 = 9, xs = (lr) => pad.l + ((lr - x0) / (x1 - x0)) * cw;
    const maxC = Math.max(o.box * 3, c.total * 1.3), ys = (v) => pad.t + ch - (Math.min(v, maxC) / maxC) * ch;
    let path = "";
    for (let k = 0; k <= 100; k++) { const lr = x0 + ((x1 - x0) * k) / 100; path += `${k ? "L" : "M"}${xs(lr).toFixed(1)},${ys(cost(10 ** lr).total).toFixed(1)}`; }
    const ticks = [4, 5, 6, 7, 8, 9].map((t) => `<text x="${xs(t)}" y="${H - 5}" text-anchor="${t === 4 ? "start" : t === 9 ? "end" : "middle"}" class="lbl">${fmtN(10 ** t)}</text>`).join("");
    svg.innerHTML = `<line x1="${pad.l}" x2="${W - pad.r}" y1="${ys(o.box)}" y2="${ys(o.box)}" class="box"/><text x="${pad.l + 4}" y="${ys(o.box) - 5}" class="lbl">always-on ${fmt$(o.box)}</text>
      <path d="${path}" class="fn"/>
      ${be && be < 1e9 ? `<line x1="${xs(Math.log10(be))}" x2="${xs(Math.log10(be))}" y1="${pad.t}" y2="${pad.t + ch}" class="axis"/><text x="${xs(Math.log10(be)) + 4}" y="${pad.t + 10}" class="lbl">break-even</text>` : ""}
      <circle cx="${xs(fromReq(o.req))}" cy="${ys(c.total)}" r="5" class="dot"/>
      <text x="${pad.l}" y="${pad.t - 8}" class="lbl">monthly cost · red: functions · dashed: always-on</text>
      <text x="${pad.l - 5}" y="${pad.t + 4}" text-anchor="end" class="lbl">${fmt$(maxC)}</text><text x="${pad.l - 5}" y="${pad.t + ch}" text-anchor="end" class="lbl">$0</text>${ticks}`;
  }
  function preset(i) { Object.assign(o, PRESETS[i]); root.querySelectorAll(".ob-tabs button").forEach((b, k) => { b.setAttribute("aria-selected", k === i); b.tabIndex = k === i ? 0 : -1; }); $(".rl-note").textContent = PRESETS[i].note; draw(); }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.p) preset(+b.dataset.p);
    else if (b.dataset.mem) { o.mem = +b.dataset.mem; draw(); }
    else if (b.dataset.t) { o[b.dataset.t] = !o[b.dataset.t]; draw(); }
  });
  $("#scR").addEventListener("input", (e) => { o.req = toReq(e.target.value); draw(); });
  $("#scD").addEventListener("input", (e) => { o.ms = +e.target.value; draw(); });
  $("#scB").addEventListener("input", (e) => { o.box = +e.target.value; draw(); });
  const scResize = new ResizeObserver(draw); scResize.observe(svg);
  preset(1);
  return () => scResize.disconnect();
};
