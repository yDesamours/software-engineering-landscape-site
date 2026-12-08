// 38.2a — add or remove a node and see which keys move, under four placement schemes.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["hash-placement"] = (root, { esc }) => {
  const KEYS = 400, SLOTS = 256, VNODES = 64, MIN = 2, MAX = 16;
  const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; return h >>> 0; };
  const keys = Array.from({ length: KEYS }, (_, i) => `channel-${i * 7919 + 13}`);
  const kh = keys.map((k) => fnv(k));
  const kh64 = keys.map((k) => (BigInt(fnv(k + ":a")) << 32n) | BigInt(fnv(k + ":b")));
  const MASK = (1n << 64n) - 1n;
  function jump(key, n) {
    let b = -1n, j = 0n, k = key;
    while (j < BigInt(n)) { b = j; k = (k * 2862933555777941757n + 1n) & MASK; j = BigInt(Math.floor(Number(b + 1n) * (2 ** 31 / (Number(k >> 33n) + 1)))); }
    return Number(b);
  }
  const ringFor = (n, v) => {
    const pts = [];
    for (let node = 0; node < n; node++) for (let i = 0; i < v; i++) pts.push([fnv(`node-${node + 1}#${i}`), node]);
    return pts.sort((a, b) => a[0] - b[0]);
  };
  const onRing = (pts, h) => { let lo = 0, hi = pts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (pts[m][0] < h) lo = m + 1; else hi = m; } return pts[lo % pts.length][1]; };
  // fixed slots: a slot table changed as little as possible when nodes come and go
  let slotTable = Array.from({ length: SLOTS }, (_, s) => s % 8);
  function resizeSlots(table, from, to) {
    const t = table.slice(), count = () => { const c = new Array(to).fill(0); t.forEach((n) => { if (n < to) c[n]++; }); return c; };
    if (to < from) { const c = count(); t.forEach((n, s) => { if (n >= to) { const m = c.indexOf(Math.min(...c)); t[s] = m; c[m]++; } }); }
    else {
      const c = count(), target = Math.floor(SLOTS / to);
      for (let nn = from; nn < to; nn++) for (let s = 0; s < SLOTS && c[nn] < target; s++) {
        const owner = t[s]; if (owner < from && c[owner] > target) { t[s] = nn; c[owner]--; c[nn]++; }
      }
    }
    return t;
  }
  const SCHEMES = [
    { id: "mod", label: "hash % N", place: (i, n) => kh[i] % n },
    { id: "ring", label: "Consistent ring", place: (i, n, st) => onRing(st.ring, kh[i]) },
    { id: "jump", label: "Jump hash", place: (i, n) => jump(kh64[i], n) },
    { id: "slots", label: `${SLOTS} fixed slots`, place: (i, n, st) => st.slots[kh[i] % SLOTS] },
  ];
  const colors = ["#0d7680", "#990f3d", "#b5772a", "#3d5a80", "#7a4a8c", "#c0502b", "#4f5d57", "#2f7f5f", "#d08bb0", "#6aa0c8", "#a1952f", "#5b3a29", "#8fb39b", "#e07a52", "#45306b", "#9aa3a7"];
  let n = 8, sel = 0, vnodes = true, last = null, owners = {}, prevOwners = {};
  const ctx = () => ({ ring: ringFor(n, vnodes ? VNODES : 1), slots: slotTable });
  function compute() { const c = ctx(); for (const s of SCHEMES) owners[s.id] = keys.map((_, i) => s.place(i, n, c)); }
  compute();

  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Placement scheme">${SCHEMES.map((s, i) => `<button role="tab" data-s="${i}"><span>${i + 1}</span>${esc(s.label)}</button>`).join("")}</div>
    <div class="ps-actions">
      <button class="ob-btn primary" data-n="1">Add a node</button><button class="ob-btn" data-n="-1">Remove a node</button>
      <button class="ob-btn tog" data-v aria-pressed="true">Virtual nodes on the ring</button>
      <span class="hp-count"></span>
    </div>
    <div class="hp-grid">
      <div><div class="hp-keys" role="img" aria-label="400 keys coloured by the node that holds them"></div><p class="hp-cap">400 keys, coloured by node. Outlined: moved by the last change.</p></div>
      <div class="ps-read"><div class="hp-moved"></div><div class="hp-shares"></div></div>
    </div>
    <p class="ps-diag" aria-live="polite"></p>`;
  const $ = (q) => root.querySelector(q);
  $(".hp-keys").innerHTML = keys.map(() => "<i></i>").join("");
  const cells = [...root.querySelectorAll(".hp-keys i")];

  function draw() {
    const s = SCHEMES[sel], own = owners[s.id], prev = prevOwners[s.id];
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === sel); b.tabIndex = i === sel ? 0 : -1; });
    $("[data-v]").setAttribute("aria-pressed", vnodes); $("[data-v]").hidden = s.id !== "ring";
    $(".hp-count").textContent = `${n} nodes`;
    $('[data-n="1"]').disabled = n >= MAX; $('[data-n="-1"]').disabled = n <= MIN;
    cells.forEach((c, i) => { c.style.background = colors[own[i] % colors.length]; c.classList.toggle("mv", !!prev && prev[i] !== own[i]); });
    const counts = new Array(n).fill(0); own.forEach((o) => counts[o]++);
    const ideal = KEYS / n, worst = Math.max(...counts);
    $(".hp-shares").innerHTML = `<p class="hp-h">Keys per node (ideal ${Math.round(ideal)})</p>` + counts.map((c, i) => `<div class="hp-bar"><span>${i + 1}</span><b><i style="width:${Math.min(100, (c / (ideal * 2.2)) * 100).toFixed(1)}%;background:${colors[i % colors.length]}"></i></b><em>${c}</em></div>`).join("");
    $(".hp-moved").innerHTML = last ? `<p class="hp-h">${esc(last)}: keys moved</p>${SCHEMES.map((x) => { const p = prevOwners[x.id], m = p ? owners[x.id].filter((o, i) => o !== p[i]).length : 0; return `<div class="hp-mv${x.id === s.id ? " on" : ""}"><span>${esc(x.label)}</span><b>${Math.round((100 * m) / KEYS)}%</b></div>`; }).join("")}` : `<p class="hp-h">Add or remove a node to see how many keys move.</p>`;
    const p = prev ? own.filter((o, i) => o !== prev[i]).length / KEYS : null;
    let d;
    if (s.id === "mod") d = p == null ? "Every key's node depends on N, so changing N moves almost every key: the cold cache after adding a ninth node." : `${Math.round(p * 100)}% of keys moved. With % N, a key stays put only by coincidence.`;
    else if (s.id === "ring") d = vnodes ? "Each node owns many small arcs of the ring, so shares stay even, and a change moves only the keys the new node takes over (or the removed node gave up)." : `One position per node: arcs are uneven, so the largest node holds ${worst} keys against an ideal of ${Math.round(ideal)}. Virtual nodes fix this.`;
    else if (s.id === "jump") d = "No state but the node count, very even shares, and minimal movement. The catch: nodes are numbered 0..N−1, so only the last one can be removed.";
    else d = `Keys hash to one of ${SLOTS} slots, and a small table maps slots to nodes. A change moves whole slots, only as many as needed: the pattern Redis Cluster uses, with 16,384 slots.`;
    $(".ps-diag").textContent = d;
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.s) { sel = +b.dataset.s; draw(); return; }
    if (b.hasAttribute("data-v")) { prevOwners = { ...owners }; vnodes = !vnodes; compute(); last = vnodes ? "Virtual nodes turned on" : "Virtual nodes turned off"; draw(); return; }
    if (b.dataset.n) {
      const to = n + +b.dataset.n; if (to < MIN || to > MAX) return;
      prevOwners = { ...owners }; slotTable = resizeSlots(slotTable, n, to);
      last = to > n ? `Node ${to} added` : `Node ${n} removed`; n = to; compute(); draw();
    }
  });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    sel = (sel + (e.key === "ArrowRight" ? 1 : SCHEMES.length - 1)) % SCHEMES.length; draw(); root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  draw();
};
