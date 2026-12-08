// 37.2b — a consumer group reading a partitioned topic: idle pods, rebalances, a poisoned partition, lag per partition in time.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["partition-sim"] = (root, { esc }) => {
  const PER_POD = 400;          // events per second one consumer can handle
  const REBALANCE_S = 3;        // seconds a moved partition (or the whole group) stops during a rebalance
  const st = {
    parts: 12, pods: 6, rate: 2000, protocol: "eager", poison: false,
    backlog: new Array(48).fill(0), paused: new Array(48).fill(0), owner: [], podIds: [], nextPod: 1, note: "",
  };
  const PODS_MAX = 48;
  const colors = ["#0d7680", "#990f3d", "#b5772a", "#3d5a80", "#7a4a8c", "#c0502b", "#4f5d57", "#2f7f5f"];
  const podColor = (id) => colors[(id - 1) % colors.length];

  function assign(reason) {
    // Sticky assignment: partitions stay with their pod when the balance allows, the rest go to the least-loaded pods.
    const old = st.owner.slice();
    const pods = st.podIds, n = pods.length, floor = Math.floor(st.parts / Math.max(1, n));
    let extra = st.parts % Math.max(1, n);
    const load = Object.fromEntries(pods.map((id) => [id, 0]));
    st.owner = new Array(st.parts).fill(null);
    for (let p = 0; p < st.parts; p++) if (old[p] in load && load[old[p]] < floor) { st.owner[p] = old[p]; load[old[p]]++; }
    for (let p = 0; p < st.parts; p++) if (st.owner[p] == null && old[p] in load && load[old[p]] === floor && extra > 0) { st.owner[p] = old[p]; load[old[p]]++; extra--; }
    for (let p = 0; p < st.parts; p++) if (st.owner[p] == null && n) {
      const id = pods.reduce((a, b) => (load[b] < load[a] ? b : a));
      st.owner[p] = id; load[id]++;
    }
    if (!reason) return;
    let moved = 0;
    for (let p = 0; p < st.parts; p++) {
      const changed = old[p] !== st.owner[p];
      if (changed) moved++;
      if (st.protocol === "eager" || changed) st.paused[p] = REBALANCE_S;
    }
    st.note = `${reason}: rebalance. ${st.protocol === "eager" ? `The whole group stopped for ${REBALANCE_S} s` : `${moved} partition${moved === 1 ? "" : "s"} moved and paused; the rest kept going`}. Moved partitions re-read from their last committed offset.`;
  }
  function setPods(n, reason) {
    n = Math.max(1, Math.min(PODS_MAX, n));
    while (st.podIds.length < n) st.podIds.push(st.nextPod++);
    while (st.podIds.length > n) st.podIds.pop();
    assign(reason);
  }
  setPods(st.pods);

  root.innerHTML = `
    <div class="ps-controls">
      <div class="ps-field"><span>Partitions</span><div class="seg" role="radiogroup" aria-label="Partitions">${[6, 12, 24].map((n) => `<button role="radio" data-parts="${n}">${n}</button>`).join("")}</div></div>
      <div class="ps-field"><span>Consumer pods</span><div class="stepper"><button data-pods="-1" aria-label="Remove a pod">−</button><output id="psPods"></output><button data-pods="1" aria-label="Add a pod">+</button></div></div>
      <label class="ps-field ps-rate"><span>Incoming events <output id="psRate"></output></span><input type="range" min="500" max="9000" step="250" aria-label="Incoming events per second"></label>
      <div class="ps-field"><span>Rebalance protocol</span><div class="seg" role="radiogroup" aria-label="Rebalance protocol"><button role="radio" data-proto="eager">Stop the world</button><button role="radio" data-proto="incremental">Incremental</button></div></div>
    </div>
    <div class="ps-actions">
      <button class="ob-btn" data-act="crash">Crash a pod</button>
      <button class="ob-btn" data-act="poison"></button>
      <button class="ob-btn" data-act="reset">Reset lag</button>
    </div>
    <div class="ps-pods" aria-label="Pods and their partitions"></div>
    <div class="ps-grid">
      <div class="ps-parts" aria-label="Lag per partition"></div>
      <div class="ps-read">
        <div class="ps-kpi"><span>Worst partition lag</span><b id="psWorst"></b></div>
        <div class="ps-kpi"><span>Average lag</span><b id="psAvg"></b></div>
        <div class="ps-kpi"><span>Group capacity</span><b id="psCap"></b></div>
        <p class="ps-diag" id="psDiag" aria-live="polite"></p>
      </div>
    </div>
    <p class="ps-note" id="psNote" aria-live="polite"></p>`;
  const $ = (q) => root.querySelector(q);
  const range = $(".ps-rate input");
  range.value = st.rate;

  function fmtLag(s) { return s < 1 ? "<1 s" : s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`; }
  function lagSeconds(p) { return st.backlog[p] / Math.max(1, st.rate / st.parts); }

  function drawStatic() {
    root.querySelectorAll("[data-parts]").forEach((b) => b.setAttribute("aria-checked", +b.dataset.parts === st.parts));
    root.querySelectorAll("[data-proto]").forEach((b) => b.setAttribute("aria-checked", b.dataset.proto === st.protocol));
    $("#psPods").textContent = st.podIds.length;
    $("#psRate").textContent = `${(+st.rate).toLocaleString("en")} /s`;
    $('[data-act="poison"]').textContent = st.poison ? "Dead-letter the bad event" : "Send a bad event to p7";
    $('[data-act="poison"]').classList.toggle("warn", st.poison);
    const load = {};
    st.owner.forEach((o) => { if (o != null) load[o] = (load[o] || 0) + 1; });
    $(".ps-pods").innerHTML = st.podIds.map((id) => `<span class="ps-pod${load[id] ? "" : " idle"}" style="--c:${podColor(id)}">pod ${id}<small>${load[id] ? `${load[id]} partition${load[id] > 1 ? "s" : ""}` : "idle"}</small></span>`).join("");
    $(".ps-parts").innerHTML = Array.from({ length: st.parts }, (_, p) => `<div class="ps-row" data-p="${p}"><span class="ps-pl">p${p}</span><span class="ps-owner"></span><span class="ps-bar"><i></i></span><span class="ps-lag"></span></div>`).join("");
    $("#psCap").textContent = `${(Math.min(st.podIds.length, st.parts) * PER_POD).toLocaleString("en")} /s`;
  }

  let last = performance.now(), visible = true, timer = null;
  function tick() {
    const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now;
    const inPer = st.rate / st.parts;
    const parts = {};
    st.owner.forEach((o, p) => { if (o != null && st.paused[p] <= 0) (parts[o] = parts[o] || []).push(p); });
    for (let p = 0; p < st.parts; p++) {
      st.backlog[p] += inPer * dt;
      if (st.paused[p] > 0) st.paused[p] -= dt;
    }
    for (const [o, ps] of Object.entries(parts)) {
      const active = ps.filter((p) => !(st.poison && p === 7));
      const share = active.length ? (PER_POD * dt) / active.length : 0;
      for (const p of active) st.backlog[p] = Math.max(0, st.backlog[p] - share);
    }
    drawDynamic();
  }
  function drawDynamic() {
    let worst = 0, sum = 0, worstP = 0;
    const rows = root.querySelectorAll(".ps-row");
    for (let p = 0; p < st.parts; p++) {
      const l = lagSeconds(p); sum += l; if (l > worst) { worst = l; worstP = p; }
      const r = rows[p]; if (!r) continue;
      const o = st.owner[p];
      r.querySelector(".ps-owner").textContent = st.paused[p] > 0 ? "rebalancing" : o != null ? `pod ${o}` : "no consumer";
      r.querySelector(".ps-owner").style.setProperty("--c", o != null ? podColor(o) : "transparent");
      r.classList.toggle("paused", st.paused[p] > 0);
      r.classList.toggle("stuck", st.poison && p === 7);
      const w = Math.min(100, (l / 120) * 100);
      r.querySelector(".ps-bar i").style.width = `${w}%`;
      r.querySelector(".ps-bar i").className = l > 60 ? "hi" : l > 15 ? "mid" : "";
      r.querySelector(".ps-lag").textContent = fmtLag(l);
    }
    const avg = sum / st.parts;
    $("#psWorst").textContent = `${fmtLag(worst)}${worst > 1 ? ` (p${worstP})` : ""}`;
    $("#psAvg").textContent = fmtLag(avg);
    const cap = Math.min(st.podIds.length, st.parts) * PER_POD;
    let d;
    if (st.poison) d = "One partition rising, the others flat: p7 is stuck on an event its handler can't process. Adding pods won't help. Notice how little the average moves compared with the worst partition.";
    else if (st.podIds.length > st.parts && st.rate > cap) d = `${st.podIds.length - st.parts} pods are idle: a group can't use more consumers than there are partitions. The partition count is the ceiling.`;
    else if (st.rate <= cap && st.podIds.length < st.parts && st.parts % st.podIds.length && worst > 5) d = "Some partitions rising, others flat: the pods don't divide the partitions evenly, so pods with an extra partition fall behind first. Pick a pod count that divides the partition count, or add pods.";
    else if (st.rate > cap) d = `All partitions rising together: the group handles ${cap.toLocaleString("en")} events/s and ${(+st.rate).toLocaleString("en")} arrive. Add pods, up to the partition count.`;
    else if (st.paused.some((x, p) => p < st.parts && x > 0)) d = "Lag jumps while partitions are reassigned. Repeated rebalances give a sawtooth pattern, and repeated work.";
    else if (worst > 5) d = "Capacity is enough: the backlog is draining.";
    else d = st.podIds.length > st.parts ? `${st.podIds.length - st.parts} pods are idle, with no partition to read.` : "Healthy: every partition keeps up.";
    $("#psDiag").textContent = d;
    $("#psNote").textContent = st.note;
  }

  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.parts) {
      const n = +b.dataset.parts; if (n === st.parts) return;
      st.parts = n; assign("Partition count changed");
      st.note = `Partition count is now ${n}. Keys are hashed over the new count, so most keys move to a different partition: for a while, a key's new events can be read before its old ones. ` + st.note;
      drawStatic();
    } else if (b.dataset.pods) { setPods(st.podIds.length + +b.dataset.pods, +b.dataset.pods > 0 ? "A pod joined" : "A pod left"); drawStatic(); }
    else if (b.dataset.proto) { st.protocol = b.dataset.proto; drawStatic(); }
    else if (b.dataset.act === "crash") {
      if (st.podIds.length > 1) { st.podIds.splice(Math.floor(Math.random() * st.podIds.length), 1); assign("A pod crashed"); drawStatic(); }
    } else if (b.dataset.act === "poison") {
      if (st.poison) { st.poison = false; st.note = "The bad event went to the dead-letter topic with its error, partition and offset. p7 moves again and drains its backlog. In production, also park its key so that parcel's later events wait for it."; }
      else { st.poison = true; st.note = "A malformed event reached p7. The handler throws, retries the same event, and never gets past it."; }
      drawStatic();
    } else if (b.dataset.act === "reset") { st.backlog.fill(0); st.note = ""; drawStatic(); }
    drawDynamic();
  });
  range.addEventListener("input", () => { st.rate = +range.value; drawStatic(); drawDynamic(); });

  const psObserver = new IntersectionObserver((en) => {
    visible = en[0].isIntersecting;
    if (visible && !timer) { last = performance.now(); timer = setInterval(tick, 100); }
    else if (!visible && timer) { clearInterval(timer); timer = null; }
  });
  psObserver.observe(root);
  drawStatic(); drawDynamic();
  return () => { psObserver.disconnect(); clearInterval(timer); };
};
