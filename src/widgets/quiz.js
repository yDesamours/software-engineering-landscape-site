// "Which article solves it?" — situations from real systems, answered by picking the article.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {}).quiz = (root, { esc, data, titleOf, routeOf, store }) => {
  const key = `quiz-${data.module}`;
  let i = 0, score = 0, answered = null;
  const order = (item) => {
    // stable shuffle per situation, so the answer isn't always in the same place
    const sc = (o) => { let h = 2166136261; for (const c of item.situation + "|" + o) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; return h; };
    return [...item.options].sort((a, b) => sc(a) - sc(b));
  };
  function draw() {
    if (i >= data.items.length) {
      const best = Math.max(score, store.get(key, 0)); store.set(key, best);
      root.innerHTML = `<div class="qz-end"><p class="qz-score"><b>${score}</b> / ${data.items.length}</p>
        <p>${score === data.items.length ? "Every situation matched to its article." : "Open the articles you missed: the “Recognizing the Problem” section of each one lists the signals."}</p>
        <button class="ob-btn primary" data-again>Try again</button></div>`;
      return;
    }
    const it = data.items[i];
    root.innerHTML = `
      <p class="qz-meta"><span>Situation ${i + 1} of ${data.items.length}</span><span>${score} correct</span></p>
      <p class="qz-sit">${esc(it.situation)}</p>
      <div class="qz-opts" role="group" aria-label="Pick the article">${order(it).map((o) => {
        const cls = answered == null ? "" : o === it.answer ? "right" : o === answered ? "wrong" : "dim";
        return `<button class="qz-opt ${cls}" data-o="${o}"${answered != null ? " disabled" : ""}><span>${o}</span>${esc(titleOf(o))}</button>`;
      }).join("")}</div>
      ${answered == null ? "" : `<div class="qz-why ${answered === it.answer ? "ok" : "no"}" tabindex="-1">
        <p><b>${answered === it.answer ? "Right." : `Not quite: it's ${it.answer}.`}</b> ${esc(it.why)}</p>
        ${answered !== it.answer && it.trap && it.trap.option === answered ? `<p class="qz-trap">Why not ${esc(answered)}? ${esc(it.trap.text)}</p>` : ""}
        <p class="qz-links"><a href="#${routeOf(it.answer)}">Read ${it.answer} →</a><button class="ob-btn primary" data-next>${i + 1 < data.items.length ? "Next situation" : "See your score"}</button></p>
      </div>`}`;
    if (answered != null) root.querySelector(".qz-why").focus({ preventScroll: true });
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.o && answered == null) { answered = b.dataset.o; if (answered === data.items[i].answer) score++; draw(); }
    else if (b.hasAttribute("data-next")) { i++; answered = null; draw(); root.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    else if (b.hasAttribute("data-again")) { i = 0; score = 0; answered = null; draw(); }
  });
  draw();
};
