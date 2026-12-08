// A reusable sequence-diagram stepper, driven by data in content/widgets/<id>.json.
// Lanes are actors (reader, writer, database, cache); each step adds one message or note and updates a few state boxes.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["seq-stepper"] = (root, { esc, data }) => {
  const SC = data.scenarios;
  let s = 0, k = 0;
  root.innerHTML = `
    ${SC.length > 1 ? `<div class="ob-tabs" role="tablist" aria-label="Scenarios">${SC.map((c, i) => `<button role="tab" data-s="${i}"><span>${i + 1}</span>${esc(c.tab)}</button>`).join("")}</div>` : ""}
    <div class="sq-wrap"><div class="sq-diagram"></div><div class="sq-state" aria-live="polite"></div></div>
    <div class="ob-story"><div class="ob-text"></div>
      <div class="ob-nav"><button class="ob-btn" data-d="-1" aria-label="Previous step">← Back</button><ol class="ob-dots" aria-label="Steps"></ol><button class="ob-btn primary" data-d="1" aria-label="Next step">Next →</button></div></div>`;
  const dia = root.querySelector(".sq-diagram"), state = root.querySelector(".sq-state"), text = root.querySelector(".ob-text"), dots = root.querySelector(".ob-dots");

  function draw() {
    const c = SC[s], st = c.steps[k], lanes = c.lanes, n = lanes.length;
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === s); b.tabIndex = i === s ? 0 : -1; });
    const col = (id) => lanes.indexOf(id) + 1;
    let rows = "";
    c.steps.slice(0, k + 1).forEach((step, r) => {
      const m = step.msg; if (!m) return;
      const cls = `${r === k ? "now" : ""} ${m.kind || ""}`;
      const lifelines = lanes.map((_, i) => `<i style="grid-column:${i + 1}"></i>`).join("");
      let mark;
      if (m.from === m.to) mark = `<span class="sq-note ${cls}" style="grid-column:${col(m.from)}">${esc(m.label)}</span>`;
      else {
        const a = col(m.from), b = col(m.to), lo = Math.min(a, b), hi = Math.max(a, b);
        mark = `<span class="sq-msg ${cls} ${a < b ? "right" : "left"}" style="grid-column:${lo}/${hi + 1};--span:${hi - lo + 1}"><em>${esc(m.label)}</em></span>`;
      }
      rows += `<div class="sq-row" style="--n:${n}">${lifelines}${mark}</div>`;
    });
    dia.innerHTML = `<div class="sq-head" style="--n:${n}">${lanes.map((l) => `<b>${esc(data.lanes[l] || l)}</b>`).join("")}</div>${rows || `<p class="none">Press Next to start.</p>`}`;
    const prev = k > 0 ? c.steps[k - 1].state || {} : {};
    state.innerHTML = Object.entries(st.state || {}).map(([key, v]) =>
      `<div class="sq-box${prev[key] !== v && k > 0 ? " changed" : ""}${/stale|wrong|lost/i.test(v) ? " bad" : /fresh|correct|once/i.test(v) ? " good" : ""}"><span>${esc(data.state[key] || key)}</span><b>${esc(v)}</b></div>`).join("");
    text.innerHTML = `<p class="ob-step">${esc(c.tab)} · step ${k + 1} of ${c.steps.length}</p><h4>${esc(st.t)}</h4><p>${esc(st.x)}</p>${st.verdict ? `<p class="ob-verdict ${st.verdict[0]}">${esc(st.verdict[1])}</p>` : ""}`;
    dots.innerHTML = c.steps.map((_, i) => `<li><button data-k="${i}" aria-label="Step ${i + 1}"${i === k ? ' aria-current="step"' : ""}></button></li>`).join("");
    root.querySelector('[data-d="-1"]').disabled = s === 0 && k === 0;
    const last = s === SC.length - 1 && k === c.steps.length - 1;
    root.querySelector('[data-d="1"]').textContent = last ? "Start over ↺" : k === c.steps.length - 1 ? `Next: ${SC[s + 1].tab} →` : "Next →";
    dia.scrollTop = dia.scrollHeight;
  }
  function go(d) {
    if (d > 0) { if (k < SC[s].steps.length - 1) k++; else if (s < SC.length - 1) { s++; k = 0; } else { s = 0; k = 0; } }
    else if (k > 0) k--; else if (s > 0) { s--; k = SC[s].steps.length - 1; }
    draw();
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.s) { s = +b.dataset.s; k = 0; draw(); }
    else if (b.dataset.k) { k = +b.dataset.k; draw(); }
    else if (b.dataset.d) go(+b.dataset.d);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    if (e.target.closest(".ob-tabs")) { s = (s + (e.key === "ArrowRight" ? 1 : SC.length - 1)) % SC.length; k = 0; draw(); root.querySelector('.ob-tabs [aria-selected="true"]')?.focus(); }
    else { e.preventDefault(); go(e.key === "ArrowRight" ? 1 : -1); }
  });
  draw();
};
