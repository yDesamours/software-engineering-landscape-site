// 37.2a — the dual write, step by step: three failed fixes, then the outbox with an idempotent consumer.
(window.SEL_WIDGET_DEFS = window.SEL_WIDGET_DEFS || {})["outbox-stepper"] = (root, { esc }) => {
  const O = (st) => [{ id: 1042, st }];
  const SC = [
    {
      tab: "Publish inside the transaction",
      code: ["tx := db.Begin()", "insertOrder(tx, order)", 'producer.Publish("tickets.purchased", event)', "tx.Commit()"],
      steps: [
        { line: 0, t: "A buyer pays for seat 14C", x: "The orders service opens a transaction. Another buyer is racing for the same seat.", orders: [] },
        { line: 1, t: "The order row is written", x: "The row exists, but only inside this transaction. Nobody else can see it yet.", orders: O("uncommitted"), ch: ["db"] },
        { line: 2, t: "The event goes out before the commit", x: "Kafka receives TicketsPurchased. It has no idea a transaction is still open.", orders: O("uncommitted"), kafka: ["evt"], ch: ["kafka"] },
        { line: 2, t: "tickets acts on it", x: "tickets consumes the event within milliseconds and emails a valid QR code.", orders: O("uncommitted"), kafka: ["evt"], tickets: ["QR code emailed for order 1042"], ch: ["tickets"] },
        { line: 3, t: "The commit fails", x: "The other buyer won the race. The database runs SERIALIZABLE, so this transaction fails at commit and the order disappears. The email can't be unsent.",
          svc: ["bad", "commit failed: serialization error"], orders: O("rolled back"), kafka: ["evt"], tickets: ["QR code emailed for order 1042"], ch: ["svc", "db"],
          verdict: ["bad", "Event, but no order: a phantom ticket. At the venue, 37 pairs of people held tickets for the same seat."] },
      ],
    },
    {
      tab: "Publish after the commit",
      code: ["tx := db.Begin()", "insertOrder(tx, order)", "tx.Commit()", 'producer.Publish("tickets.purchased", event)'],
      steps: [
        { line: 1, t: "Same order, new ordering", x: "The team moves the publish after the commit, so an event can only describe a committed order.", orders: O("uncommitted"), ch: ["db"] },
        { line: 2, t: "The order commits", x: "The order is real and the card is charged. The publish is the very next line.", orders: O("committed"), ch: ["db"] },
        { line: 3, t: "A deploy kills the pod", x: "Kubernetes kills the pod after its grace period, between the commit and the publish. A broker failover would do the same: Publish errors, the handler logs it and returns 200.",
          svc: ["bad", "killed by deploy"], orders: O("committed"), ch: ["svc"] },
        { line: 3, t: "Nothing is ever published", x: "No code path will retry this event. The order exists; downstream never hears about it.", svc: ["bad", "killed by deploy"], orders: O("committed"), ch: ["kafka", "tickets"],
          verdict: ["bad", "Order, but no event: paid, no ticket. About 310 orders a month, clustered around deploys and failovers."] },
      ],
    },
    {
      tab: "Retry the publish",
      code: ["tx.Commit()", 'err := producer.Publish("tickets.purchased", event)', "if err != nil { retryFor(time.Minute, publish) }"],
      steps: [
        { line: 0, t: "The order commits", x: "To stop losing events, the team retries failed publishes with backoff for up to a minute.", orders: O("committed"), ch: ["db"] },
        { line: 1, t: "The broker stores the message", x: "Kafka writes the event. Then the acknowledgement is lost on the way back.", svc: ["wait", "waiting for ack…"], orders: O("committed"), kafka: ["evt"], ch: ["kafka", "svc"] },
        { line: 1, t: "The publish times out", x: "From the service's side, a lost ack looks exactly like a failed publish.", svc: ["bad", "timeout: no ack"], orders: O("committed"), kafka: ["evt"], ch: ["svc"] },
        { line: 2, t: "The retry publishes again", x: "As far as Kafka knows, this is a new message. The topic now holds the same purchase twice.", orders: O("committed"), kafka: ["evt", "dup"], ch: ["kafka"] },
        { line: 2, t: "loyalty applies both", x: "loyalty credits the purchase's points once per message, so twice. The retries also live in the pod's memory, so a deploy still loses events.",
          orders: O("committed"), kafka: ["evt", "dup"], points: 200, ch: ["loyalty"],
          verdict: ["bad", "Duplicate: points credited twice, for 1,900 orders in one week."] },
      ],
    },
    {
      tab: "Transactional outbox",
      code: ["tx := db.Begin()", "insertOrder(tx, order)", "insertOutbox(tx, event) // event_id evt-7f3", "tx.Commit()", "// relay, in its own loop:", "rows := unpublished()   // WHERE published_at IS NULL", "publish(row); markPublished(row)"],
      steps: [
        { line: 2, t: "The event becomes a row", x: "The service doesn't publish at all. It writes the event into an outbox table, in the same transaction as the order, with an event id assigned once.",
          orders: O("uncommitted"), outbox: [["evt-7f3", "uncommitted"]], ch: ["db"] },
        { line: 3, t: "One commit, both rows", x: "The commit makes both rows visible at once. Had it failed, both would vanish together: the event exists if and only if the order does.",
          orders: O("committed"), outbox: [["evt-7f3", "unpublished"]], ch: ["db"] },
        { line: 6, t: "The relay publishes", x: "A separate relay picks up committed, unpublished rows and sends them, keyed by order id so each order's events stay in order.",
          relay: "published evt-7f3, waiting to mark it", orders: O("committed"), outbox: [["evt-7f3", "unpublished"]], kafka: ["evt"], ch: ["relay", "kafka"] },
        { line: 6, t: "The relay crashes, then sends it again", x: "The broker acked, but the relay crashed before marking the row. After restart it publishes the row again. Duplicates are guaranteed, and both copies carry the same event id.",
          relay: "restarted, re-sent evt-7f3", orders: O("committed"), outbox: [["evt-7f3", "unpublished"]], kafka: ["evt", "same"], ch: ["relay", "kafka"] },
        { line: 6, t: "loyalty applies the first copy", x: "Each consumer records evt-7f3 in its own inbox table and applies the effect in the same transaction: loyalty credits the points, tickets emails the QR code.",
          relay: "re-sent evt-7f3, row marked published", orders: O("committed"), outbox: [["evt-7f3", "published"]], kafka: ["evt", "same"], points: 100, inbox: ["evt-7f3"], tickets: ["QR code emailed once for order 1042"], ch: ["loyalty", "tickets"] },
        { line: 6, t: "…and skips the second", x: "The second copy finds evt-7f3 already in each inbox, so nothing happens. Delivery was at least once; the effect happened once.",
          relay: "re-sent evt-7f3, row marked published", orders: O("committed"), outbox: [["evt-7f3", "published"]], kafka: ["evt", "same"], points: 100, inbox: ["evt-7f3"], tickets: ["QR code emailed once for order 1042"], skipped: true, ch: ["loyalty"],
          verdict: ["good", "Effectively once: no phantom tickets, no lost events, no double points."] },
      ],
    },
  ];

  let s = 0, k = 0;
  root.innerHTML = `
    <div class="ob-tabs" role="tablist" aria-label="Approaches">${SC.map((c, i) => `<button role="tab" data-s="${i}"><span>${i + 1}</span>${esc(c.tab)}</button>`).join("")}</div>
    <div class="ob-stage" aria-live="polite"></div>
    <div class="ob-story">
      <div class="ob-text"></div>
      <div class="ob-nav">
        <button class="ob-btn" data-d="-1" aria-label="Previous step">← Back</button>
        <ol class="ob-dots" aria-label="Steps"></ol>
        <button class="ob-btn primary" data-d="1" aria-label="Next step">Next →</button>
      </div>
    </div>`;
  const stage = root.querySelector(".ob-stage"), text = root.querySelector(".ob-text"), dots = root.querySelector(".ob-dots");

  function panel(key, title, body, cls = "") {
    return `<section class="ob-p ${cls}" data-p="${key}"><h5>${title}</h5>${body}</section>`;
  }
  function draw() {
    const c = SC[s], st = c.steps[k], ch = new Set(st.ch || []);
    root.querySelectorAll(".ob-tabs button").forEach((b, i) => { b.setAttribute("aria-selected", i === s); b.tabIndex = i === s ? 0 : -1; });
    const isOutbox = !!c.code.find((l) => l.startsWith("insertOutbox"));
    const code = c.code.map((l, i) => `<code class="${i === st.line ? "on" : ""}${l.startsWith("//") ? " cm" : ""}">${esc(l)}</code>`).join("");
    const svc = st.svc ? `<p class="ob-badge ${st.svc[0]}">${esc(st.svc[1])}</p>` : `<p class="ob-badge">running</p>`;
    const row = (cells, stt) => `<tr class="${stt.replace(/\s/g, "-")}">${cells.map((x) => `<td>${esc(x)}</td>`).join("")}<td><span class="ob-st">${esc(stt)}</span></td></tr>`;
    const orders = `<table><caption>orders</caption>${(st.orders || []).map((o) => row([o.id], o.st)).join("") || `<tr><td class="none" colspan="2">no rows</td></tr>`}</table>`;
    const outbox = isOutbox ? `<table><caption>outbox</caption>${(st.outbox || []).map((o) => row([o[0]], o[1])).join("") || `<tr><td class="none" colspan="2">no rows</td></tr>`}</table>` : "";
    const inbox = st.inbox ? `<table class="ob-inbox"><caption>inbox table</caption>${st.inbox.map((e) => row([e], "applied")).join("")}</table>` : "";
    const msgs = (st.kafka || []).map((m, i) => `<li class="ob-msg ${m}"><b>TicketsPurchased</b><span>order 1042${isOutbox ? " · evt-7f3" : ""}</span>${m === "dup" ? `<em>new message, same purchase</em>` : m === "same" ? `<em>duplicate, same event id</em>` : ""}</li>`).join("");
    const tickets = (st.tickets || []).map((t) => `<li>${esc(t)}</li>`).join("");
    stage.innerHTML = `
      ${panel("svc", "orders service", `<div class="ob-code">${code}</div>${svc}`, ch.has("svc") ? "changed" : "")}
      ${panel("db", "orders database (Postgres)", orders + outbox, ch.has("db") ? "changed" : "")}
      ${panel("kafka", `Kafka · tickets.purchased${isOutbox ? `<small>relay: ${esc(st.relay || "idle")}</small>` : ""}`, msgs ? `<ol class="ob-msgs">${msgs}</ol>` : `<p class="none">no messages</p>`, ch.has("kafka") || ch.has("relay") ? "changed" : "")}
      ${panel("cons", "consumers", `
        <div class="ob-c ${ch.has("tickets") ? "changed" : ""}"><b>tickets</b>${tickets ? `<ul>${tickets}</ul>` : `<p class="none">nothing yet</p>`}</div>
        <div class="ob-c ${ch.has("loyalty") ? "changed" : ""}"><b>loyalty</b><p class="ob-points ${st.points > 100 ? "bad" : st.points ? "good" : ""}">${st.points ? `+${st.points} points` : `<span class="none">nothing yet</span>`}${st.skipped ? `<small>second copy skipped</small>` : ""}</p>${inbox}</div>`)}`;
    text.innerHTML = `<p class="ob-step">${esc(c.tab)} · step ${k + 1} of ${c.steps.length}</p><h4>${esc(st.t)}</h4><p>${esc(st.x)}</p>${st.verdict ? `<p class="ob-verdict ${st.verdict[0]}">${esc(st.verdict[1])}</p>` : ""}`;
    dots.innerHTML = c.steps.map((_, i) => `<li><button data-k="${i}" aria-label="Step ${i + 1}"${i === k ? ' aria-current="step"' : ""}></button></li>`).join("");
    root.querySelector('[data-d="-1"]').disabled = s === 0 && k === 0;
    const last = s === SC.length - 1 && k === c.steps.length - 1;
    const next = root.querySelector('[data-d="1"]');
    next.textContent = last ? "Start over ↺" : k === c.steps.length - 1 ? `Next: ${SC[s + 1].tab} →` : "Next →";
  }
  function go(d) {
    if (d > 0) {
      if (k < SC[s].steps.length - 1) k++;
      else if (s < SC.length - 1) { s++; k = 0; }
      else { s = 0; k = 0; }
    } else if (k > 0) k--;
    else if (s > 0) { s--; k = SC[s].steps.length - 1; }
    draw();
  }
  root.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.s) { s = +b.dataset.s; k = 0; draw(); }
    else if (b.dataset.k) { k = +b.dataset.k; draw(); }
    else if (b.dataset.d) go(+b.dataset.d);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      if (e.target.closest(".ob-tabs")) { s = (s + (e.key === "ArrowRight" ? 1 : SC.length - 1)) % SC.length; k = 0; draw(); root.querySelector('.ob-tabs [aria-selected="true"]').focus(); }
      else { e.preventDefault(); go(e.key === "ArrowRight" ? 1 : -1); }
    }
  });
  root.tabIndex = -1;
  draw();
};
