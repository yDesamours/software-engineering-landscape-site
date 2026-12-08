// 24.1a — the clinic's bad DELETE at 15:40: how much is lost and when the system is back, for each backup setup.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["recovery-sim"] = (root, { esc }) => {
  const PER_DAY = 40000, INCIDENT = 15 * 60 + 40, DUMP_AT = 2 * 60;
  const KINDS = [
    { id: "dump", label: "Nightly pg_dump", note: "A logical dump at 02:00: portable, and slow to load, because every row is re-inserted and every index rebuilt." },
    { id: "snap", label: "Nightly snapshot", note: "A physical copy of the data files at 02:00: fast to restore, no reindex, same database version only." },
    { id: "pitr", label: "Base backup + WAL archive", note: "A base backup plus every write-ahead log segment since, copied off as it's produced: replay to 15:39:58, two seconds before the DELETE." },
  ];
  const o = { kind: 0, monitored: false, decided: false, local: false, drilled: false };
  function plan() {
    const k = KINDS[o.kind].id;
    // how old is the last good copy?
    let lostMin, lostLabel;
    if (!o.monitored && k !== "pitr") { lostMin = 11 * 1440 + (INCIDENT - DUMP_AT); lostLabel = "11 days: the job has failed silently since the 7th"; }
    else if (k === "pitr") { lostMin = 0.43; lostLabel = "seconds: replay stops just before the DELETE"; }
    else { lostMin = INCIDENT - DUMP_AT; lostLabel = "13 h 40 min since the 02:00 copy"; }
    if (!o.monitored && k === "pitr") { lostMin = 11 * 1440 + (INCIDENT - DUMP_AT); lostLabel = "11 days: archiving broke on the 7th and nobody was told"; }
    const lost = Math.round((lostMin / 1440) * PER_DAY);
    const seg = [
      ["detect", 4], ["decide", o.decided ? 5 : 25], ["provision", 10], ["transfer", o.local ? 4 : 18],
      ["load", k === "dump" ? 130 : k === "snap" ? 15 : 15], ["reindex", k === "dump" ? 210 : 0],
      ["replay WAL", k === "pitr" ? 35 : 0], ["verify", 20], ["cut over", 5],
    ].filter((s) => s[1] > 0);
    if (!o.drilled) seg.splice(3, 0, ["find the runbook", 30]);
    const total = seg.reduce((a, s) => a + s[1], 0);
    return { lost, lostLabel, seg, total };
  }
  const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Backup setup">${KINDS.map((k, i) => `<button role="tab" data-k="${i}"><span>${i + 1}</span>${esc(k.label)}</button>`).join("")}</div>
    <p class="rl-note"></p>
    <div class="ps-actions" role="group" aria-label="Practices">
      <button class="ob-btn tog" data-t="monitored" aria-pressed="false">Alert when a backup fails</button>
      <button class="ob-btn tog" data-t="decided" aria-pressed="false">Who decides a restore is agreed</button>
      <button class="ob-btn tog" data-t="local" aria-pressed="false">Local copy as well as remote</button>
      <button class="ob-btn tog" data-t="drilled" aria-pressed="false">Restore drilled every quarter</button>
    </div>
    <div class="lb-kpis">
      <div class="ps-kpi"><span>Appointments lost</span><b id="rcLost"></b></div>
      <div class="ps-kpi"><span>Clinics back online at</span><b id="rcBack"></b></div>
      <div class="ps-kpi"><span>Recovery time</span><b id="rcRto"></b></div>
    </div>
    <div class="rc-bar" aria-label="Where the recovery time goes"></div>
    <p class="ps-diag" id="rcDiag" aria-live="polite"></p>
    <p class="ps-note">Illustrative timeline from the article: a 90 GB Postgres database, about 40,000 appointments a day, a bad DELETE at 15:40. Step durations follow the article's six-hour breakdown; the WAL replay time is an estimate, since it depends on write volume.</p>`;
  const $ = (q) => root.querySelector(q);
  function draw() {
    const p = plan();
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === o.kind); b.tabIndex = i === o.kind ? 0 : -1; });
    root.querySelectorAll(".tog").forEach((b) => b.setAttribute("aria-pressed", o[b.dataset.t]));
    $(".rl-note").textContent = KINDS[o.kind].note;
    $("#rcLost").innerHTML = `${p.lost.toLocaleString("en")}<small>${esc(p.lostLabel)}</small>`;
    $("#rcLost").className = p.lost > 1000 ? "bad" : "good";
    $("#rcBack").textContent = `${hhmm(INCIDENT + p.total)}${INCIDENT + p.total >= 1440 ? " (next day)" : ""}`;
    $("#rcRto").textContent = dur(p.total); $("#rcRto").className = p.total > 120 ? "bad" : "good";
    $(".rc-bar").innerHTML = p.seg.map(([n, m]) => `<span class="rc-s rc-${n.split(" ")[0]}" style="flex:${m}" title="${esc(n)}: ${dur(m)}"><b>${esc(n)}</b><em>${dur(m)}</em></span>`).join("");
    const k = KINDS[o.kind].id;
    $("#rcDiag").textContent = !o.monitored ? "The job existed and the format was valid, but nobody was told it had been failing for eleven days. A backup nobody checks is a hope, not a copy."
      : k === "dump" ? "Reindexing dominates a logical restore: past a few tens of gigabytes, that alone is the argument for physical backups."
      : k === "snap" ? "Fast to restore, and still 13 hours and 40 minutes of appointments gone: the copy is only as recent as last night."
      : !o.decided || !o.drilled ? "Point-in-time recovery shrinks the loss to seconds. What's left of the recovery time is mostly people: deciding, and finding out how." : "Seconds of data lost and well under two hours down: point-in-time recovery, a decision owner agreed in advance, and a restore that has been practised.";
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.k) o.kind = +b.dataset.k; else if (b.dataset.t) o[b.dataset.t] = !o[b.dataset.t];
    draw();
  });
  root.addEventListener("keydown", (e) => {
    if (!e.target.closest(".ob-tabs") || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    o.kind = (o.kind + (e.key === "ArrowRight" ? 1 : KINDS.length - 1)) % KINDS.length; draw(); root.querySelector('.ob-tabs [aria-selected="true"]').focus();
  });
  draw();
};
