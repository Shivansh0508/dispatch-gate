/* Dispatch Gate: a concept agent for Razorpay Agent Studio.
   A guided demo: a start screen, then one screen for each checkpoint in Razorpay's brief.
   The steps run across the top and the left column answers the current checkpoint. On the right is
   the agent's own screen for that step. On "Your call", the order waits at the gate on its way to the buyer.
   Scoring runs in the browser with js/engine.js on the synthetic ledger in js/data.js. */
(function () {
  "use strict";

  var D = window.CG_DATA, E = window.CGEngine, F = E.fmt;
  var M = D.model, P = D.params;
  var W = D.whatsapp, O = W.order;
  var BUY = {};
  D.buyers.forEach(function (b) { BUY[b.id] = b; });
  var B = BUY[O.buyer];
  var BROKER = D.dalals.filter(function (d) { return d.id === B.dalal; })[0];
  var OVD = O.overdue[0];
  var TODAY = D.meta.today;
  var LINK_ID = "plink_Q7vRk2mXc9TfLa";
  var KEY = "dispatchgate-demo-v8";
  var REDUCED = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  var $track = document.getElementById("track");
  var $brief = document.getElementById("brief");
  var $lane = document.getElementById("lane");
  var $page = document.getElementById("page");
  var $stage = $page.parentNode;
  var $status = document.getElementById("status");

  /* ================================================================ icons, only where they carry meaning */
  var PATHS = {
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    minus: '<path d="M6 12h12"/>',
    play: '<path d="M8.5 6.5v11l9-5.5z"/>',
    alert: '<path d="M12 4 21 20H3z"/><path d="M12 10v4"/><path d="M12 17.2v.3"/>'
  };
  function icon(name, size) {
    var s = size || 16;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (PATHS[name] || "") + "</svg>";
  }
  // The agent's mark is a dispatch gate. Arm up: the order ships. Arm down: it waits.
  function gate(up, size) {
    var s = size || 28;
    return '<svg class="gg' + (up ? " up" : "") + '" viewBox="0 0 40 40" width="' + s + '" height="' + s + '" aria-hidden="true">' +
      '<rect x="26" y="15" width="6" height="21" rx="1.5"/><rect x="22" y="34" width="14" height="3.5" rx="1.2"/>' +
      '<g class="gg-arm"><rect x="5.8" y="15.8" width="25.4" height="6.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.6"/>' +
        '<rect x="5" y="15" width="6" height="8" rx="1.4"/><rect x="15" y="15" width="6" height="8"/><rect x="25" y="15" width="7" height="8" rx="1.4"/></g></svg>';
  }

  /* ================================================================ small helpers */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // Order numbers such as SO-24129 never break at their hyphen. Use on text that esc() has already made safe.
  function keepIds(h) { return h.replace(/SO-\d+/g, '<span class="nw">$&</span>'); }
  var rs = F.rs, signed = F.signedRs;
  function pct(p) { return Math.round(p * 100) + "%"; }
  function lk(x) { return (x < 0 ? "\u2212" : "") + "\u20b9" + String(+(Math.abs(x) / 1e5).toFixed(2)) + " L"; }
  function lk1(x) { return (x < 0 ? "\u2212" : "") + "\u20b9" + (Math.abs(x) / 1e5).toFixed(1) + " L"; }
  function sum(a) { return a.reduce(function (s, x) { return s + x; }, 0); }
  function setHTML(id, h) { var el = document.getElementById(id); if (el) el.innerHTML = h; }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  /* ================================================================ the decision, from the shared engine */
  function decide(order, opts) { return E.decide(order, B.limit, P, M, M.avg_late, opts); }
  function fam(k) { return k.indexOf("adv") === 0 ? "adv" : k; }
  var BASE = decide(O);
  var SUG = { k: fam(BASE.best), a: BASE.bestAdvance };
  var SHIP_V = BASE.vals.ship.value;
  var LESS_V = BASE.vals.less.value;
  var HOLD_V = BASE.vals.hold ? BASE.vals.hold.value : null;
  var KINDS = ["ship", "adv", "less", "hold"].filter(function (k) { return k !== "hold" || HOLD_V !== null; });
  var GRADE = E.grade(BASE.p);
  // The agent prices these advances and no others (20%, 30%, 50% and 100%), so the handle stops only there.
  var ADV = P.advances.map(function (a) { return Math.round(a * 100); });
  function snapAdv(v) {
    var best = ADV[0];
    ADV.forEach(function (s) {
      var d = Math.abs(s - v), bd = Math.abs(best - v);
      if (d < bd || (d === bd && s > best)) best = s;
    });
    return best;
  }

  function advAmt(a) { return Math.round(a * O.amount / 100) * 100; }
  function valueOf(k, a) {
    if (k === "adv") return decide(O, { advance: a }).custom.advance.value;
    if (k === "less") return LESS_V;
    if (k === "hold") return HOLD_V;
    return SHIP_V;
  }
  function moveName(k, a) {
    if (k === "adv") return a >= 0.999 ? "Ask for full payment upfront" : "Ask " + Math.round(a * 100) + "% upfront";
    if (k === "less") return "Ship half now";
    if (k === "hold") return "Hold until #" + OVD.no + " is paid";
    return "Ship as asked";
  }
  // One scale for every move's bar, so a bar never changes size because another one did.
  var MAXV = Math.max.apply(null, [SHIP_V, LESS_V, HOLD_V || 0].concat(ADV.map(function (s) { return valueOf("adv", s / 100); })).map(Math.abs));

  /* ================================================================ fixed facts */
  var ACTIVE = D.buyers.filter(function (b) { return b.active; });
  var STATES = {};
  ACTIVE.forEach(function (b) { STATES[b.state] = 1; });
  var N_STATES = Object.keys(STATES).length;
  var CARDS = D.orders.filter(function (o) { return o.py.interrupt; }).length;
  var TOTAL = D.orders.length + 1;
  var CARDS_TODAY = CARDS + (BASE.interrupt ? 1 : 0);
  var RG = D.regrade;
  var RAISES = RG.filter(function (r) { return r.direction === "raise"; });
  var CUTS = RG.filter(function (r) { return r.direction === "cut"; });
  var RAISE_SUM = sum(RAISES.map(function (r) { return r.suggested - r.current; }));
  var CUT_SUM = sum(CUTS.map(function (r) { return r.suggested - r.current; }));
  var RATHI_RG = RG.filter(function (r) { return r.buyer === O.buyer; })[0];
  var DUE = F.addDays(O.dispatch_by, O.terms);
  var FINAL = F.addDays(DUE, 90);
  var OLD_DUE = F.dateShort(F.addDays(OVD.date, B.terms));
  var OLDEST_OPEN = B.bills.filter(function (b) { return b.status === "open"; })[0];
  var NEXT_SUN = (function () { var d = F.parseDate(TODAY).getUTCDay(); return F.addDays(TODAY, d === 0 ? 7 : 7 - d); })();
  var DAY = F.dateShort(TODAY);
  var EXPIRES_TXT = F.dateShort(F.addDays(TODAY, 2)) + ", 10:55";
  var EXPIRE_UNIX = F.parseDate(F.addDays(TODAY, 2)).getTime() / 1000 + 10 * 3600 + 55 * 60 - 19800;
  var POL = D.backtest.demo.policies, SEEDS = D.backtest.seeds;
  var BEAT_TALLY = SEEDS.gate_vs_tally.filter(function (v) { return v > 0; }).length;
  var BEAT_SHIP = SEEDS.gate.filter(function (g, i) { return g > SEEDS.ship_all[i]; }).length;
  var CARD_RATES = SEEDS.cards_value.map(function (c, i) { return Math.round(c / SEEDS.n_test[i] * 100); });
  var RATE_LO = Math.min.apply(null, CARD_RATES), RATE_HI = Math.max.apply(null, CARD_RATES);
  var HALF = O.amount * P.less_frac;

  /* ================================================================ state */
  // The demo opens with the agent already on: the owner switched it on earlier this morning.
  function fresh() {
    return {
      v: 8, on: true, read: false, confirmed: false, cby: null, tickDone: false,
      sb: { late: O.raw.late_recent, od: O.raw.overdue_amt, amt: O.amount },
      move: { k: SUG.k, a: SUG.a }, lang: "en", reason: null,
      dec: null, out: null, limits: null, off: false, view: "owner",
      nc: O.reasons[2],
      log: [{ t: DAY + ", 10:40", who: "Owner", what: "Switched Dispatch Gate on", detail: "Tally connected, read-only. Watching today's orders." }]
    };
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 8) {
        s = Object.assign(fresh(), s);
        // An older copy of this demo allowed any advance in steps of 10%; keep only the ones the agent prices.
        s.move.a = snapAdv(Math.round(s.move.a * 100)) / 100;
        if (s.dec) s.dec.a = snapAdv(Math.round(s.dec.a * 100)) / 100;
        return s;
      }
    } catch (e) { /* storage blocked: start fresh */ }
    return fresh();
  }
  var S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ignore */ } }
  // Each action has a time in the story. The audit trail never runs backwards: an action done
  // after a later one in the demo (say, the kill switch after Sunday's re-grade) takes the next minute.
  var MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function stampMin(t) {
    var m = /^(\d+) ([A-Z][a-z]{2}), (\d\d):(\d\d)$/.exec(t || "");
    if (!m) return 0;
    var mon = MON3.indexOf(m[2]), y = +TODAY.slice(0, 4) + (mon < +TODAY.slice(5, 7) - 1 ? 1 : 0);
    return Date.UTC(y, mon, +m[1], +m[3], +m[4]) / 60000;
  }
  function stampText(min) {
    var d = new Date(min * 60000), two = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getUTCDate() + " " + MON3[d.getUTCMonth()] + ", " + two(d.getUTCHours()) + ":" + two(d.getUTCMinutes());
  }
  function log(who, what, detail, t) {
    var m = stampMin(t || DAY + ", 11:00"), prev = S.log.length ? stampMin(S.log[S.log.length - 1].t) : 0;
    if (m < prev) m = prev + 1;
    S.log.push({ t: stampText(m), who: who, what: what, detail: detail || "" });
    if (S.log.length > 60) S.log.shift();
    save();
  }

  /* ================================================================ steps: the brief's seven checkpoints */
  var STEPS = [
    { id: "start", name: "Start: the agent in Agent Studio", short: "Start" },
    { id: "signal", name: "The signal", short: "Signal", q: "The data or signal that identifies the opportunity" },
    { id: "why-ai", name: "Why AI, not a rule", short: "Why AI", q: "Why AI is necessary, and what it does better than a fixed rule" },
    { id: "suggestion", name: "The suggestion", short: "Suggestion", q: "The recommendation or action the product produces" },
    { id: "your-call", name: "Your call", short: "Your call", q: "What the merchant can review, change, approve, or stop" },
    { id: "learning", name: "Learning from outcomes", short: "Learning", q: "How the system learns from the outcome" },
    { id: "trust", name: "Trust and failure cases", short: "Trust", q: "How you handle accuracy, permissions, trust, and failure cases" },
    { id: "outcome", name: "The business outcome", short: "Outcome", q: "The business outcome you would measure" }
  ];
  function at() {
    var id = (location.hash || "").replace(/^#\/?/, "");
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].id === id) return i;
    return 0;
  }
  function go(i) {
    i = Math.max(0, Math.min(STEPS.length - 1, i));
    var h = "#/" + STEPS[i].id;
    if (location.hash === h) render(); else location.hash = h;
  }
  // Skipping ahead fills in the earlier steps, so every screen makes sense on its own.
  function ensure(i) {
    if (i >= 1 && !S.on) { S.on = true; log("Demo", "Switched Dispatch Gate on", "Skipped ahead from the start screen.", DAY + ", 10:40"); }
    if (i >= 2 && !S.read) { S.read = true; logRead(); }
    if (i >= 2 && !S.confirmed) {
      S.confirmed = true; S.cby = "demo"; S.tickDone = true;
      log("Demo", "Confirmed the amount", "Skipped ahead, so the demo ticked the box.", DAY + ", 10:53");
    }
  }
  function logRead() {
    log("Dispatch Gate", "Read a WhatsApp order", O.id + " drafted from " + BROKER.name + "'s message. The amount needs confirming.", DAY + ", " + W.time);
  }

  /* ================================================================ the left column: what each checkpoint answers */
  var STORY = {
    start: function () {
      return {
        h: "An Agent Studio agent for B2B sellers who sell on credit.",
        p: ["B2B sellers give credit on fixed limits and blanket rules. But buyers change, and the seller finds out only after the goods have left.",
          "One of Razorpay's agents already checks risky cash-on-delivery orders before dispatch. In the public list, none sets the credit terms for a B2B order before it ships. Dispatch Gate does.",
          "The sample merchant is Kesariya Fabrics, a Surat textile wholesaler with " + ACTIVE.length + " active buyers in " + N_STATES + " states."],
        todo: S.on ? "Open order " + O.id + " and follow it through the gate." : "Switch the agent on to begin."
      };
    },
    signal: function () {
      return {
        h: "A good buyer is quietly changing.",
        p: [B.name + " used to pay within days of the due date. Lately one bill came two weeks late, another is still unpaid, and now the broker asks for a bigger order on longer terms.",
          "All of it comes from the seller's own Tally ledger, which no fixed rule reads this way."],
        todo: !S.read ? "The agent is reading the order. It takes a moment."
          : !S.confirmed ? (S.tickDone ? "Tick the box to confirm the amount." : "The amount needs the owner's yes. The demo ticks the box for you.")
          : "Point at a signal to see it on the chart, then press Next."
      };
    },
    "why-ai": function () {
      return {
        h: "Fixed rules say yes or no. Here they disagree, and both get it wrong.",
        p: ["Tally's limit and the 60-day rule each look at one number. Dispatch Gate weighs " + M.features.length + " signals learned from " + F.inr(M.trained_rows) + " past bills, and prices each move in rupees. So it can say \u201cship, but ask for half upfront\u201d.",
          "It also reads what no rule can: a Hinglish WhatsApp order."],
        todo: "Try another buyer with the buttons, or drag a slider. The rules flip between yes and no, while the agent changes its move."
      };
    },
    suggestion: function () {
      return {
        h: SUG.k === "adv" && SUG.a < 0.999 ? "Ship it, with " + (Math.abs(SUG.a - 0.5) < 0.001 ? "half" : pct(SUG.a)) + " paid upfront." : moveName(SUG.k, SUG.a) + ".",
        p: ["Not a yes or no. The agent prices four moves: the margin earned, minus the expected loss if the bill goes bad, minus the cost of waiting for the money.",
          "The advance comes in through a Razorpay Payment Link, and the balance through Smart Collect."],
        todo: "Drag the handle on the order to change the advance, or pick another move."
      };
    },
    "your-call": function () {
      return {
        h: "Nothing goes out without the owner's yes.",
        dl: [["Review", "the move, the exact message the buyer gets, and the Razorpay API call behind it."],
          ["Change", "pick another move or another advance."],
          ["Approve", "one tap sends the Payment Link on WhatsApp. The buyer has opted in to these messages."],
          ["Stop", "ship as asked instead, with a reason, or cancel the link before the buyer pays."]],
        todo: !S.dec ? (isChanged(S.move) ? "Pick a reason for the change, then approve." : "Approve the move, or choose \u201cShip as asked instead\u201d.")
          : !S.out && S.dec.k !== "ship" ? "Now play the buyer with the buttons under \u201cWhat happens next\u201d, and watch the gate."
          : S.out === "expire" ? "Reopen the card to choose again, or press Next to see what the agent learns from this."
          : "Press Next to see what the agent learns from this."
      };
    },
    learning: function () {
      return {
        h: "Every outcome trains next week's decisions.",
        p: ["The agent saves what it suggested, what the owner chose and what the buyer did. Fast signals arrive within days. The final label comes when the bill is paid, or 90 days after it is due.",
          "Every Sunday it retrains and proposes new credit limits, and 20% of flagged orders get no card, so it is always measured against the old way."],
        todo: S.limits ? "Press Next for trust and safety." : "Approve Sunday's new limits, or keep the old ones."
      };
    },
    trust: function () {
      return {
        h: "Safe when it is wrong, and easy to switch off.",
        dl: [["Accuracy", "the language model writes the words, never the numbers. Every number is matched against the ledger before anyone sees it."],
          ["Permissions", "only the owner approves. Staff can send a link the owner approved. Brokers only get the terms for their own buyers."],
          ["Trust", "one switch turns the agent off, and every order follows the usual process."],
          ["Failure cases", "each one has a safe default, listed on this page."]],
        todo: "Change a number in the reason and watch it get blocked."
      };
    },
    outcome: function () {
      return {
        h: "More profit from credit sales, and more B2B money on Razorpay.",
        p: ["One main number for the merchant, net credit margin, with four guardrails and a fair test before any claim.",
          "For Razorpay: B2B advances on Payment Links, balances on Smart Collect and better leads for RazorpayX Collections."],
        todo: "Press Restart to take a different path, or go back to the sliders."
      };
    }
  };

  function trackHtml(i) {
    return '<p class="t-label">Track 1: Recover and Grow with AI</p><ol class="t-list">' + STEPS.map(function (x, j) {
      var cls = j < i ? "done" : j === i ? "cur" : "todo";
      var mark = j < i ? icon("check", 12) : j === 0 ? icon("play", 10) : String(j);
      return '<li class="t-item ' + cls + '"><a href="#/' + x.id + '"' + (j === i ? ' aria-current="step"' : "") + ' title="' + esc(x.name) + '">' +
        '<span class="t-num">' + mark + '</span><span class="t-name">' + esc(x.short) + "</span></a></li>";
    }).join("") + "</ol>";
  }

  function briefHtml(i) {
    var st = STEPS[i], s = STORY[st.id](), last = i === STEPS.length - 1;
    return '<div class="b-body">' +
        (i === 0 ? '<p class="b-meta">Before the checkpoints</p>'
                 : '<p class="b-meta b-step"><span>Checkpoint</span> <span class="b-n">' + i + "</span> <span>of 7</span></p>") +
        (st.q ? '<blockquote class="b-q"><p>\u201c' + esc(st.q) + '\u201d</p><cite>Razorpay\'s brief</cite></blockquote>' : "") +
        '<h2 class="b-h">' + esc(s.h) + "</h2>" +
        (s.p ? s.p.map(function (t) { return "<p>" + keepIds(esc(t)) + "</p>"; }).join("") : "") +
        (s.dl ? '<dl class="b-dl">' + s.dl.map(function (d) { return "<div><dt>" + esc(d[0]) + "</dt> <dd>" + esc(d[1]) + "</dd></div>"; }).join("") + "</dl>" : "") +
      "</div>" +
      '<div class="b-nav"><div class="b-try"><b>Try this</b><p class="b-do" role="status">' + keepIds(esc(s.todo)) + "</p></div>" +
        '<div class="b-btns">' +
          (i > 0 ? '<button type="button" class="btn" data-act="prev" title="Or press the \u2190 key">Back</button>' : "<span></span>") +
          (last ? '<button type="button" class="btn" data-act="restart">Restart</button>'
                : '<button type="button" class="btn primary" data-act="next" title="Or press the \u2192 key">Next: ' + esc(STEPS[i + 1].short) + "</button>") +
      "</div></div>";
  }

  /* ================================================================ the gate: where the order is right now */
  // A route from the seller to the buyer, with the agent's gate halfway. It sits at the top of the
  // "Your call" screen only: that is the step where the owner's yes and the buyer's payment move the
  // order. Built once and then only moved, so every change can travel. Each place is where the right
  // edge of a parcel stops on the route. At the gate that is --gx left of the middle (set in the CSS),
  // just clear of the barrier's arm.
  var AT_GATE = "calc(50% - var(--gx))", AT_END = "calc(100% - 24px)";
  var LX = { yard: "calc(var(--pw) + 22px)", gate: AT_GATE, hA: AT_GATE, hB: AT_GATE, hGate: AT_GATE,
    out: AT_END, hFirst: AT_END, hB2: AT_END, hA2: "calc(100% - var(--hw) - 32px)" };
  var BOX = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9"/></svg>';
  function parcel(cls, label) { return '<span class="parcel ' + cls + '">' + BOX + "<span>" + esc(label) + "</span></span>"; }
  // The barrier on the route, drawn at 1:1: a post standing on the road at x 66, and a striped arm
  // that pivots at (66, 30), the height of a parcel's middle. Its tip stops 4px from the left edge.
  function boom() {
    var stripes = "";
    for (var x = 4; x < 70; x += 10) stripes += '<rect x="' + x + '" y="25" width="' + Math.min(10, 70 - x) + '" height="10" fill="' + ((x - 4) % 20 ? "#ffffff" : "#072654") + '"/>';
    return '<svg class="boom" viewBox="0 0 80 50" width="80" height="50" aria-hidden="true">' +
      '<rect class="bm-ink" x="62" y="22" width="8" height="24" rx="2"/><rect class="bm-ink" x="54" y="43" width="24" height="4" rx="2"/>' +
      '<g class="bm-arm"><clipPath id="bm-clip"><rect x="4" y="25" width="66" height="10" rx="3"/></clipPath>' +
        '<g clip-path="url(#bm-clip)">' + stripes + '</g><rect class="bm-line" x="4.75" y="25.75" width="64.5" height="8.5" rx="2.5"/></g>' +
      '<circle class="bm-ink" cx="66" cy="30" r="4.5"/><circle cx="66" cy="30" r="1.6" fill="#ffffff"/></svg>';
  }
  function laneSkeleton() {
    return '<div class="trk" aria-hidden="true">' +
        '<i class="trk-rail"></i><i class="trk-run"></i><i class="trk-end from"></i><i class="trk-end to"></i>' +
        '<span class="trk-gate">' + boom() + "</span>" +
        parcel("full", O.id) + parcel("half ha", "2 of 2") + parcel("half hb", "1 of 2") +
      "</div>" +
      '<div class="trk-names">' +
        "<p><b>Kesariya Fabrics</b><span>Surat</span></p>" +
        '<p class="tn-gate"><b>Dispatch Gate</b><span class="lane-pill" id="lane-pill" hidden></span></p>' +
        "<p><b>" + esc(B.name) + "</b><span>" + esc(B.city) + "</span></p>" +
      "</div>" +
      '<p class="sr" aria-live="polite"><b id="lane-t"></b> <span id="lane-d"></span></p>';
  }
  function laneModel() {
    var d = S.dec, out = S.out, m = { full: "gate", ha: "hA", hb: "hB", open: false, off: false, pill: null, t: "", s: "" };
    if (!S.read) {
      m.full = "yard";
      m.t = "New order, not read yet.";
      m.s = "Every credit order stops at the gate for a check before it ships.";
    } else if (!d) {
      m.t = "Held at the gate.";
      m.s = "This buyer's payments are slipping, so the order waits for the owner's decision.";
      m.pill = ["Waiting for your yes", "wait"];
    } else if (d.k === "adv") {
      var amt = rs(advAmt(d.a)), bal = O.amount - advAmt(d.a);
      if (!out) { m.t = "Waiting for the advance."; m.s = amt + " by Payment Link. The link expires on " + EXPIRES_TXT + "."; m.pill = ["Payment Link sent", "sent"]; }
      else if (out === "pay") {
        m.full = "out"; m.open = true; m.t = "Dispatched.";
        m.s = "The advance of " + amt + " came in at 14:07 and opened the gate." + (bal > 0 ? " The balance of " + rs(bal) + " is due " + F.dateLong(DUE) + "." : "");
        m.pill = ["Advance paid", "paid"];
      } else { m.t = "Still at the gate."; m.s = "The link expired unpaid. Nothing shipped, and the card is back with the owner."; m.pill = ["Link expired", "bad"]; }
    } else if (d.k === "hold") {
      if (!out) { m.t = "On hold."; m.s = "It ships in full once #" + OVD.no + " (" + rs(OVD.outstanding) + ") is paid by Payment Link."; m.pill = ["Payment Link sent for #" + OVD.no, "sent"]; }
      else if (out === "clear") { m.full = "out"; m.open = true; m.t = "Dispatched in full."; m.s = "#" + OVD.no + " was paid on 24 Dec at 11:30, so the gate opened."; m.pill = ["#" + OVD.no + " paid", "paid"]; }
      else { m.t = "Still on hold."; m.s = "No payment in 7 days. #" + OVD.no + " went to RazorpayX Collections, and nothing has shipped."; m.pill = ["Unpaid after 7 days", "bad"]; }
    } else if (d.k === "less") {
      m.full = null;
      if (!out) { m.ha = "hGate"; m.hb = "hFirst"; m.t = "Half dispatched."; m.s = rs(HALF) + " of goods leave on " + F.dateShort(O.dispatch_by) + ". The other half waits for the next payment."; m.pill = ["Half shipped", "wait"]; }
      else { m.ha = "hA2"; m.hb = "hB2"; m.open = true; m.t = "Both halves dispatched."; m.s = "#" + OVD.no + " was paid into Smart Collect on 28 Dec, so the second half goes out on 29 Dec."; m.pill = ["#" + OVD.no + " paid", "paid"]; }
    } else {
      m.full = "out"; m.open = true; m.t = "Dispatched on " + O.terms + " days' credit.";
      m.s = rs(O.amount) + ", due " + F.dateLong(DUE) + ". The agent watches it until it is paid.";
      m.pill = ["Shipped as asked", "paid"];
    }
    if (S.off) { m.off = true; m.open = true; m.t = "Dispatch Gate is switched off."; m.s = "Orders go out without a check, as before. This screen shows what the agent would have done."; m.pill = ["Switched off", "off"]; }
    return m;
  }
  var laneBuilt = false, laneLast = null;
  function paintLane(i, quiet) {
    // Only the "Your call" screen has a place for the route. Elsewhere it waits, hidden, beside the page.
    var slot = $page.querySelector("#trk-slot");
    if (!slot || !S.on) {
      if ($lane.parentNode !== $stage) $stage.insertBefore($lane, $page);
      $lane.hidden = true;
      return;
    }
    if (!laneBuilt) { $lane.innerHTML = laneSkeleton(); laneBuilt = true; quiet = true; }
    if ($lane.hidden) { $lane.hidden = false; quiet = true; }
    slot.appendChild($lane);
    void $lane.offsetWidth; // the screen was redrawn: let the route take its last look again, so what changes next can travel
    var m = laneModel(), key = JSON.stringify(m);
    if (laneLast && laneLast.key === key) return;
    var still = quiet || REDUCED || !laneLast;
    if (still) $lane.classList.add("still");
    // The first half leaves through a closed gate: the arm lifts for it and comes down again.
    if (!still && laneLast && laneLast.m.full && !m.full && !m.open) {
      $lane.classList.remove("pass"); void $lane.offsetWidth; $lane.classList.add("pass");
      setTimeout(function () { $lane.classList.remove("pass"); }, 2000);
    }
    var place = function (sel, pos) {
      var g = $lane.querySelector(sel);
      g.classList.toggle("gone", !pos);
      if (pos) g.style.left = LX[pos];
    };
    place(".full", m.full);
    place(".ha", m.full ? "hA" : m.ha);
    place(".hb", m.full ? "hB" : m.hb);
    $lane.querySelector(".ha").classList.toggle("gone", !!m.full);
    $lane.querySelector(".hb").classList.toggle("gone", !!m.full);
    // The solid part of the route runs up to the parcel in front.
    $lane.querySelector(".trk-run").style.width = LX[m.full || m.hb];
    $lane.classList.toggle("open", m.open);
    $lane.classList.toggle("off", m.off);
    $lane.setAttribute("data-state", m.full === "out" || (!m.full && m.open) ? "out" : m.full === "yard" ? "yard" : "gate");
    setHTML("lane-t", esc(m.t));
    setHTML("lane-d", esc(m.s));
    var pill = document.getElementById("lane-pill");
    pill.hidden = !m.pill;
    if (m.pill) { pill.className = "lane-pill " + m.pill[1]; pill.innerHTML = (m.pill[1] === "sent" ? icon("link", 14) : m.pill[1] === "paid" ? icon("check", 14) : m.pill[1] === "bad" ? icon("x", 14) : "") + "<span>" + esc(m.pill[0]) + "</span>"; }
    // A jump, not a move: the new places are laid out with transitions off, and then they come back on.
    if (still) { void $lane.offsetWidth; $lane.classList.remove("still"); }
    laneLast = { m: m, key: key };
  }

  /* ================================================================ page frame */
  function pausedBanner(i) {
    if (!S.off || i === 0 || i >= 6) return "";
    return '<div class="paused" role="status"><span><b>Dispatch Gate is switched off.</b> Orders follow the usual process. This screen shows what it would have done.</span>' +
      '<button type="button" class="link" data-act="kill">Switch it back on</button></div>';
  }
  // One window per step: the screen the merchant would see. Explanations sit outside it.
  function win(title, sub, body, cls) {
    return pausedBanner(at()) + '<section class="win' + (cls ? " " + cls : "") + '"><header class="win-h"><h1>' + esc(title) + "</h1>" + (sub ? "<p>" + esc(sub) + "</p>" : "") + "</header>" + body + "</section>";
  }
  // Marks each number as matching the ledger or not. A ₹ sign goes inside the mark.
  function marks(parts, okc, badc, tip) {
    var RS = /\u20b9$/;
    return parts.map(function (p, j) {
      if (!p.num) return esc(parts[j + 1] && parts[j + 1].num ? p.text.replace(RS, "") : p.text);
      var pre = j > 0 && !parts[j - 1].num && RS.test(parts[j - 1].text) ? "\u20b9" : "";
      return '<span class="' + (p.ok ? okc : badc) + '"' + (p.ok && tip ? ' title="Matches the ledger"' : "") + ">" + esc(pre + p.text) + "</span>";
    }).join("");
  }
  function checked(text, tokens) { return marks(E.numberCheck(text, tokens || O.tokens).parts, "n-ok", "n-bad", true); }
  function chatHead(av, name, sub, when) {
    return '<div class="chat-h"><span class="chat-av" aria-hidden="true">' + esc(av) + "</span><div><b>" + esc(name) + "</b><small>" + esc(sub) + "</small></div>" +
      (when ? '<span class="when">' + esc(when) + "</span>" : "") + "</div>";
  }

  /* ================================================================ start: the agent in Agent Studio */
  var justOn = false;
  function flagged(o) { return o === O ? !!BASE.interrupt : !!(o.py && o.py.interrupt); }
  function cardWord(o) {
    var k = o === O ? BASE.best : o.py.best;
    if (fam(k) === "adv") return k === "adv100" ? "Ask for full payment" : "Ask " + k.replace("adv", "") + "% upfront";
    if (k === "hold") return "Hold until a bill is paid";
    if (k === "less") return "Ship half now";
    return "Over the Tally limit";
  }
  function pStart() {
    var setup = [
      "Tally connected, read-only: " + F.inr(D.meta.bills) + " bills and " + F.inr(D.meta.receipts) + " receipts read.",
      "Watching today's " + TOTAL + " orders, including WhatsApp orders from brokers.",
      "Payment Links ready for advances. Each link needs the owner's yes.",
      "One Smart Collect account per buyer, for balances.",
      "Late bills go to RazorpayX Collections. This agent does not chase."
    ];
    var anim = justOn && !REDUCED;
    justOn = false;
    var all = D.orders.concat([O]);
    var chip = function (o, j) {
      var b = BUY[o.buyer], card = flagged(o), mine = o === O;
      var tip = o.id + ", " + b.name + ", " + b.city + ": " + rs(o.amount) + " on " + o.terms + " days. " + (card ? "Card: " + cardWord(o).toLowerCase() + "." : "No card, shipped as usual.");
      var inner = '<span class="fo-name">' + esc(b.name) + '</span><span class="fo-amt">' + lk(o.amount) + (card ? ", " + esc(cardWord(o).toLowerCase()) : "") + "</span>";
      var st = anim ? ' style="--i:' + j + '"' : "";
      return mine
        ? '<li' + st + '><button type="button" class="fo mine" data-act="next" title="' + esc(tip) + '">' + inner + '<span class="fo-open">Open</span></button></li>'
        : '<li' + st + '><span class="fo' + (card ? " card" : "") + '" title="' + esc(tip) + '">' + inner + "</span></li>";
    };
    var held = all.filter(flagged), passed = all.filter(function (o) { return !flagged(o); });
    held.sort(function (a, b) { return a === O ? -1 : b === O ? 1 : 0; });
    var fleet = '<div class="fleet' + (anim ? " fill" : "") + '">' +
      '<div class="fl held"><p class="fl-h"><b>' + held.length + " wait at the gate</b> for the owner's yes</p><ul>" + held.map(chip).join("") + "</ul></div>" +
      '<div class="fl-gate">' + gate(false, 40) + "</div>" +
      '<div class="fl passed"><p class="fl-h"><b>' + passed.length + " went through</b> with no card</p><ul>" + passed.map(function (o, j) { return chip(o, j + held.length); }).join("") + "</ul></div>" +
    "</div>";
    var agent = '<div class="agent' + (S.on ? " is-on" : "") + '">' +
      '<div class="agent-top"><span class="agent-mark">' + gate(S.on, 34) + "</span>" +
        '<div class="agent-id"><h2 class="agent-name">Dispatch Gate</h2><p class="agent-for">Sets the credit terms for each B2B order before it ships.</p></div>' +
        '<div class="switch-wrap"><span>' + (S.on ? "On" : "Off") + '</span><button type="button" class="switch" role="switch" aria-checked="' + S.on + '" aria-label="Dispatch Gate" data-act="enable"></button></div>' +
      "</div>" +
      '<p class="desc">It checks each credit order before dispatch. When a buyer\'s payments start to slip, it suggests one safer move: an advance by Payment Link, a smaller dispatch or a short hold. The owner approves every move.</p>' +
      (S.on ? '<ul class="setup' + (anim ? " fill" : "") + '">' + setup.map(function (t, j) { return '<li style="--i:' + j + '">' + icon("check", 15) + "<span>" + esc(t) + "</span></li>"; }).join("") + "</ul>" + fleet : "") +
      '<div class="agent-cta">' + (S.on
        ? '<button type="button" class="btn primary" data-act="next">Open order ' + esc(O.id) + '</button><span class="hint">' + CARDS_TODAY + " of today's " + TOTAL + " orders need a look. This is the newest.</span>"
        : '<span class="hint">Nothing is sent to any buyer without the owner\'s yes.</span>') +
      "</div></div>";
    // Razorpay's agents in the order they act in a sale. Examples, not the whole list: on 25 Dec 2026 Agent Studio
    // listed 21 agents. Its COD agent works at the same moment as Dispatch Gate, so the two share a column.
    var when = [
      ["At checkout", "Cart Recovery, Drop-off Recovery", "Ecommerce and insurance"],
      ["Before the goods leave", "Dispatch Gate", "B2B orders on credit, in this concept", true, "Razorpay's COD Confirmation checks cash-on-delivery orders at this point."],
      ["After the invoice", "Collections Agent", "RazorpayX, announced in March 2026"],
      ["Around a missed payment", "Loan Collection Prediction, EMI Recovery, SIP Failure Recovery, Payment Retry, Lapsed Policy Revival", "Lending, investments and insurance"]
    ];
    var map = '<section class="ground when"><div class="g-h"><h2>When each agent steps in</h2><span class="meta">Examples from Razorpay\'s public lists</span></div>' +
      '<ol class="when-row">' + when.map(function (w) {
        return '<li class="' + (w[3] ? "us" : "") + '"><p class="w-when">' + esc(w[0]) + '</p><p class="w-who">' + esc(w[1]) + '</p><p class="w-for">' + esc(w[2]) + "</p>" +
          (w[4] ? '<p class="w-also">' + esc(w[4]) + "</p>" : "") + "</li>";
      }).join("") + "</ol>" +
      '<p class="when-axis"><span>Earlier in a sale</span><span>Later</span></p></section>';
    return win("Agent Studio", "Razorpay's prebuilt agents, and Dispatch Gate, the new agent in this concept.", agent, "agent-win") + map +
      '<p class="footnote">Made for Razorpay\'s AI Assistant Product Manager assignment, Track 1: Recover and Grow with AI. Concept only: Dispatch Gate is not a Razorpay product. Kesariya Fabrics, its buyers and its brokers are fictional, and the ledger is synthetic.</p>';
  }

  /* ================================================================ 1. the signal */
  var reading = false, justRead = false, readTimer = 0, tickTimer = 0;
  // The agent reads the WhatsApp order by itself the first time this screen opens. Nobody presses a button.
  function startRead() {
    if (S.read || reading) return;
    reading = true;
    readTimer = setTimeout(function () {
      reading = false;
      if (!S.read) { S.read = true; justRead = true; logRead(); }
      if (STEPS[at()].id === "signal") { rerender(); startTick(); } else justRead = false;
    }, REDUCED ? 150 : 1400);
  }
  // The amount always needs a person's yes. It shows as unconfirmed for a moment, after the bills have
  // grown in, and then the demo ticks the box for the viewer. Once the box has been touched by hand,
  // or ticked once, this never runs again.
  function startTick() {
    if (!S.read || S.confirmed || S.tickDone || tickTimer) return;
    tickTimer = setTimeout(function () {
      tickTimer = 0;
      if (S.confirmed || S.tickDone) return;
      S.confirmed = true; S.cby = "demo"; S.tickDone = true;
      log("Demo", "Confirmed the amount", rs(O.amount) + " for " + O.id + ". The demo ticked the box; in use, the owner does.", DAY + ", 10:53");
      if (STEPS[at()].id === "signal") rerender();
    }, 1600);
  }
  function stopTick() { clearTimeout(tickTimer); tickTimer = 0; }
  // Where each field of the draft order came from in the broker's message.
  var SRC = [["buyer", "Rathi Saree Kendra, Indore"], ["items", "Georgette printed saree - 40 pc\nChiffon fancy saree - 60 pc"], ["amount", "Total approx 3,20,000"], ["terms", "Dhara 90 din"], ["dispatch", "Kal dispatch"]];
  function markedText() {
    var t = W.text, out = "", pos = 0, hits = [];
    SRC.forEach(function (s) { var a = t.indexOf(s[1]); if (a >= 0) hits.push([a, a + s[1].length, s[0]]); });
    hits.sort(function (a, b) { return a[0] - b[0]; });
    hits.forEach(function (h) {
      if (h[0] < pos) return;
      out += esc(t.slice(pos, h[0])) + '<mark class="src' + (h[2] === "amount" && !S.confirmed ? " unsure" : "") + '" data-f="' + h[2] + '">' + esc(t.slice(h[0], h[1])) + "</mark>";
      pos = h[1];
    });
    return out + esc(t.slice(pos));
  }
  function pSignal() {
    var foot;
    // The agent reads the order on its own as soon as the screen opens (see startRead).
    if (reading || !S.read) {
      foot = '<div class="reading" role="status"><div class="progress"><i></i></div><span>Reading the message and matching it to the ledger\u2026</span></div>';
    } else {
      foot = '<table class="fields"><caption>Draft order ' + esc(O.id) + '<span>Point at a row to see where it came from</span></caption><thead><tr><th scope="col">Field</th><th scope="col">Read as</th><th scope="col" class="num">Confidence</th></tr></thead><tbody>' +
        W.fields.map(function (f) {
          var isAmt = f.key === "amount", done = isAmt && S.confirmed;
          var note = done ? (S.cby === "demo" ? "Ticked by the demo. In use, the owner confirms every amount." : "Confirmed by the owner.") : f.note;
          return '<tr data-f="' + esc(f.key) + '" class="' + (isAmt && !S.confirmed ? "need" : "") + '"><td>' + esc(f.label) + "</td><td><b>" + esc(f.value) + "</b>" + (note ? "<small>" + esc(note) + "</small>" : "") +
            (isAmt ? '<label class="confirm"><input type="checkbox" data-in="confirm"' + (S.confirmed ? " checked" : "") + ">The amount is right: " + esc(f.value) + "</label>" : "") + "</td>" +
            '<td class="num' + (!done && f.conf < 0.8 ? " low" : "") + '">' + (done ? "Confirmed" : pct(f.conf)) + "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    var chat = '<div class="chat">' + chatHead("DP", W.from, "WhatsApp, to Kesariya Fabrics", F.dateDay(TODAY).replace(/ \d{4}$/, "")) +
      '<div class="chat-b"><div class="bubble">' + (S.read ? markedText() : esc(W.text)) + '<span class="b-time">' + esc(W.time) + "</span></div>" +
        (S.read ? '<div class="bubble note">Read by Dispatch Gate at ' + esc(W.time) + "</div>" : "") + "</div>" +
      '<div class="chat-f">' + foot + "</div></div>";

    var bills = B.bills.filter(function (b) { return b.status !== "open"; }).slice(-12);
    var maxD = Math.max.apply(null, bills.map(function (b) { return b.days; }));
    var CH = 92, grow = justRead && !REDUCED;
    justRead = false;
    var cols = bills.map(function (b, j) {
      var unpaid = b.status === "overdue", late = !unpaid && b.days > 10, d = b.days;
      var h = S.read ? Math.max(3, Math.round(Math.max(0, d) / maxD * CH)) : 3;
      var what = unpaid ? rs(b.outstanding) + " still unpaid, " + plural(d, "day", "days") + " past due"
        : d < 0 ? "paid " + plural(-d, "day", "days") + " early" : d === 0 ? "paid on the due date" : "paid " + plural(d, "day", "days") + " late";
      return '<li class="rb ' + (unpaid ? "unpaid" : late ? "late" : "ok") + (j >= bills.length - 3 ? " last3" : "") + '" style="--h:' + h + "px" + (grow ? ";--i:" + j : "") + '" title="' + esc("Bill #" + b.no + ", due " + F.dateShort(b.due) + ": " + what) + '">' +
        '<span class="rb-v">' + (S.read ? (d < 0 ? "\u2212" + -d : String(d)) : "") + "</span><i></i></li>";
    }).join("");
    var chart = '<div class="rhythm' + (grow ? " grow" : "") + '" style="--ten:' + Math.round(10 / maxD * CH) + 'px">' +
      '<div class="rh-head"><b>Days paid after the due date</b><span>Last 12 bills, oldest first</span></div>' +
      '<div class="rh-plot">' + (S.read ? '<p class="rh-last3"><span>Last 3: ' + Math.round(O.raw.late_recent) + " days late on average</span></p>" : "") +
        '<div class="rh-ten" aria-hidden="true"><span>10 days</span></div><ol class="rb-list" aria-label="Days paid after the due date for the last 12 bills">' + cols + "</ol></div>" +
      '<div class="rh-cap"><span>Due ' + F.monthYear(bills[0].due) + '</span><span class="legend"><span><i class="g"></i>Within 10 days</span><span><i class="a"></i>Later</span><span><i class="r"></i>Unpaid</span></span><span>Due ' + F.monthYear(bills[bills.length - 1].due) + "</span></div></div>";
    var flow = '<span class="bp" aria-hidden="true"><span class="bp-row"><span>Billed</span><i style="width:100%"></i></span><span class="bp-row paid"><span>Paid</span><i style="width:' + (O.raw.paid_90 / O.raw.billed_90 * 100).toFixed(1) + '%"></i></span></span>';
    var sigs = [
      ["last3", "Paying later than before", O.reasons[0]],
      ["unpaid", "A bill is overdue", O.reasons[1]],
      ["flow", "Billing is outpacing payments", O.reasons[2]],
      ["ask", "A bigger, longer ask", O.reasons[3] + " " + O.reasons[4]]
    ];
    var record = '<div class="record' + (S.read ? "" : " dim") + '">' +
      '<div class="rec-h"><h2>' + esc(B.name) + ", " + esc(B.city) + '</h2><span class="meta">From the Tally ledger</span></div>' +
      '<dl class="facts"><div><dt>Buyer since</dt><dd>' + F.monthYear(B.since) + "</dd></div><div><dt>Usual terms</dt><dd>" + B.terms + " days</dd></div>" +
        "<div><dt>Broker</dt><dd>" + esc(BROKER.name) + "</dd></div><div><dt>Bills so far</dt><dd>" + B.n_bills + "</dd></div></dl>" + chart +
      (S.read
        ? '<ul class="signals">' + sigs.map(function (s) { return '<li tabindex="0" data-hl="' + s[0] + '"><b>' + esc(s[1]) + "</b><p>" + checked(s[2]) + "</p>" + (s[0] === "flow" ? flow : "") + "</li>"; }).join("") + "</ul>" +
          '<p class="src-line">' + icon("check", 14) + "Every number above matches the ledger. Source: Kesariya's Tally ledger, synthetic.</p>"
        : '<p class="wait-note">Once the order is read, the agent pulls this buyer\'s record from the ledger.</p>') +
      "</div>";
    return win("New order on WhatsApp", W.from + " sent an order for " + B.name + " at " + W.time + " today.", '<div class="win-b sig-grid">' + chat + record + "</div>", "signal-win");
  }

  /* ================================================================ 2. why AI: the rules against the agent */
  var lastV = {};
  var SCN = [
    { id: "today", name: "Today's order", sb: function () { return { late: O.raw.late_recent, od: O.raw.overdue_amt, amt: O.amount }; } },
    { id: "ontime", name: "Always pays on time", sb: function () { return { late: 2, od: 0, amt: O.amount }; } },
    { id: "slipping", name: "Paying late, nothing overdue", sb: function () { return { late: 25, od: 0, amt: O.amount }; } },
    { id: "behind", name: "Far behind on bills", sb: function () { return { late: 35, od: 250000, amt: O.amount }; } }
  ];
  function scnOn(s) { var v = s.sb(); return Math.abs(S.sb.late - v.late) < 1e-6 && S.sb.od === v.od && S.sb.amt === v.amt; }
  function sbOrder() {
    var o = JSON.parse(JSON.stringify(O)), od = S.sb.od;
    o.amount = S.sb.amt;
    o.raw.late_recent = S.sb.late;
    o.raw.overdue_amt = od;
    o.raw.open_amt = O.raw.open_not_due + od;
    o.raw.paid_90 = Math.max(0, O.raw.paid_90 + (O.raw.overdue_amt - od));
    return o;
  }
  function sbRules(o) {
    var after = o.raw.open_amt + o.amount;
    var oldest = o.raw.overdue_amt > 1 ? { no: OVD.no, days: O.rules.oldest_days } : { no: OLDEST_OPEN.no, days: F.daysBetween(OLDEST_OPEN.date, TODAY) };
    return { after: after, tallyOk: after <= B.limit, oldest: oldest, sixtyOk: oldest.days <= 60 };
  }
  function verdict(kind, text) {
    return '<div class="verdict ' + kind + '">' + gate(kind === "ship", 30) + "<span>" + esc(text) + "</span></div>";
  }
  function vTally(ru) {
    return verdict(ru.tallyOk ? "ship" : "stop", ru.tallyOk ? "Ship" : "Stop") +
      "<p>Owed after this order: " + rs(ru.after) + ". " + (ru.tallyOk ? "Under the limit." : "Over the limit by " + rs(ru.after - B.limit) + ".") + "</p>";
  }
  function vSixty(ru) {
    return verdict(ru.sixtyOk ? "ship" : "stop", ru.sixtyOk ? "Ship" : "Stop") +
      "<p>" + (ru.sixtyOk ? "Oldest unpaid bill: #" + ru.oldest.no + ", " + ru.oldest.days + " days old." : "#" + ru.oldest.no + " is " + ru.oldest.days + " days old, so the order stops.") + "</p>";
  }
  function vGate(r) {
    var k = fam(r.best), line;
    if (k !== "ship") line = "Worth " + signed(r.gain) + " more than shipping as asked.";
    else if (r.over) line = "A safe buyer, but over the Tally limit, so the owner is asked.";
    else line = "Shipping as asked is the best move, so no card is shown.";
    return verdict(k, k === "ship" ? "Ship" : moveName(k, r.bestAdvance)) +
      "<p>Chance this bill goes bad: <b>" + pct(r.p) + '</b></p><p class="v-gain">' + esc(line) + "</p>";
  }
  function vLine(ru, r) {
    var k = fam(r.best);
    if (ru.tallyOk !== ru.sixtyOk) return "The two fixed rules disagree, and neither can say how much to ask for upfront.";
    if (ru.tallyOk && k === "ship") return "All three say ship. The agent stays quiet and shows no card.";
    if (ru.tallyOk) return "Both rules say ship. Only the agent sees the risk.";
    if (k === "ship") return "Both rules say stop. The agent would ship, and asks the owner because of the limit.";
    return "Both rules say stop. The agent finds a way to keep the sale.";
  }
  function pWhy() {
    var o = sbOrder(), r = decide(o), ru = sbRules(o);
    lastV = { tally: ru.tallyOk, sixty: ru.sixtyOk, gate: r.best };
    var sl = function (id, label, min, max, step, val, out) {
      return '<div class="sl"><label for="' + id + '">' + esc(label) + '</label><output id="o-' + id + '" for="' + id + '">' + out + "</output>" +
        '<input type="range" id="' + id + '" data-in="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></div>';
    };
    var scn = '<div class="scn" role="group" aria-label="Try another buyer"><span class="scn-l">Try a buyer</span>' + SCN.map(function (s) {
      return '<button type="button" class="chip" data-act="scn" data-v="' + s.id + '" aria-pressed="' + scnOn(s) + '">' + esc(s.name) + "</button>";
    }).join("") + "</div>";
    var body = '<div class="win-b">' + scn +
      '<div class="judges">' +
        '<div class="judge" id="vc-tally"><h3>Tally credit limit</h3><p class="checks">Ships if the total owed stays under ' + rs(B.limit) + '.</p><div class="j-v" id="v-tally">' + vTally(ru) + "</div></div>" +
        '<div class="judge" id="vc-sixty"><h3>60-day rule</h3><p class="checks">Stops if any unpaid bill is older than 60 days.</p><div class="j-v" id="v-sixty">' + vSixty(ru) + "</div></div>" +
        '<div class="judge agent-col" id="vc-gate"><h3>Dispatch Gate</h3><p class="checks">Reads ' + M.features.length + ' signals and prices each move.</p><div class="j-v" id="v-gate">' + vGate(r) + "</div></div>" +
      '</div><p class="vline" id="vline">' + esc(vLine(ru, r)) + "</p></div>" +
      '<div class="win-b sb"><h2 class="sub-h">Change the buyer by hand</h2><div class="sliders">' +
        sl("sb-late", "Average days late on the last 3 bills", 0, 45, 1, Math.round(S.sb.late), Math.round(S.sb.late) + " days") +
        sl("sb-od", "Overdue right now", 0, 300000, 50, S.sb.od, rs(S.sb.od)) +
        sl("sb-amt", "Size of this order", 50000, 600000, 10000, S.sb.amt, rs(S.sb.amt)) +
      '</div><p class="hint">These change this order for the demo only. The ledger is not touched.</p></div>';
    return win("Your rules and the agent, side by side", "The same order, judged three ways. Try another buyer and watch what each one says.", body, "why-win");
  }
  function paintV(id, key, html) {
    setHTML("v-" + id, html);
    if (lastV[id] !== key) {
      lastV[id] = key;
      var c = document.querySelector("#v-" + id + " .verdict");
      if (c && !REDUCED) c.classList.add("flash");
    }
  }
  function sbPaint() {
    var o = sbOrder(), r = decide(o), ru = sbRules(o);
    setHTML("o-sb-late", Math.round(S.sb.late) + " days");
    setHTML("o-sb-od", rs(S.sb.od));
    setHTML("o-sb-amt", rs(S.sb.amt));
    paintV("tally", ru.tallyOk, vTally(ru));
    paintV("sixty", ru.sixtyOk, vSixty(ru));
    paintV("gate", r.best, vGate(r));
    setHTML("vline", esc(vLine(ru, r)));
    SCN.forEach(function (s) {
      var b = document.querySelector('[data-act="scn"][data-v="' + s.id + '"]');
      if (b) b.setAttribute("aria-pressed", String(scnOn(s)));
    });
  }

  /* ================================================================ 3. the suggestion: the decision card */
  function tileData(k, a) {
    if (k === "ship") return { name: "Ship as asked", sub: rs(O.amount) + " on " + O.terms + " days' credit", v: SHIP_V };
    if (k === "adv") return { name: moveName("adv", a), sub: a >= 0.999 ? rs(O.amount) + " by Payment Link before dispatch" : rs(advAmt(a)) + " by Payment Link before dispatch, the rest on " + O.terms + " days", v: valueOf("adv", a) };
    if (k === "less") return { name: "Ship half now", sub: rs(HALF) + " now, the rest after the next payment", v: LESS_V };
    return { name: moveName("hold"), sub: "Ships in full once " + rs(OVD.outstanding) + " comes in", v: HOLD_V };
  }
  // The order as one bar: what is paid before dispatch, what ships on credit, and what waits.
  function obarParts(k, a) {
    if (k === "adv") { var amt = advAmt(a); return { paid: amt, credit: O.amount - amt, wait: 0 }; }
    if (k === "less") return { paid: 0, credit: HALF, wait: O.amount - HALF };
    if (k === "hold") return { paid: 0, credit: 0, wait: O.amount };
    return { paid: 0, credit: O.amount, wait: 0 };
  }
  var SEG = {
    paid: function () { return "Paid before dispatch, by Payment Link"; },
    credit: function (k) { return k === "less" ? "Ships now, on " + O.terms + " days' credit" : "Ships on " + O.terms + " days' credit"; },
    wait: function (k) { return k === "hold" ? "Waits until #" + OVD.no + " is paid" : "Waits for the next payment"; }
  };
  function advText(a) { return Math.round(a * 100) + "% upfront, " + rs(advAmt(a)); }
  function legendItem(c, k, v) { return "<i></i><span>" + esc(SEG[c](k)) + "</span> <b>" + rs(v) + "</b>"; }
  function obar(k, a, live) {
    var p = obarParts(k, a);
    var segs = ["paid", "credit", "wait"].map(function (c) {
      var w = p[c] / O.amount * 100;
      return '<div class="ob-seg ob-' + c + (w ? "" : " z") + '" style="width:' + w + '%"><span>' + (w >= 15 ? rs(p[c]) : "") + "</span></div>";
    }).join("");
    var handle = live ? '<input type="range" class="ob-range" data-in="adv" min="20" max="100" step="10" value="' + Math.round(a * 100) + '" aria-label="Share of the order paid before dispatch" aria-valuetext="' + esc(advText(a)) + '"' + (k === "adv" ? "" : " hidden") + ">" : "";
    var ticks = live ? '<div class="ob-ticks" aria-hidden="true"' + (k === "adv" ? "" : " hidden") + ">" + ADV.map(function (s) { return '<span style="left:' + s + '%">' + s + "%</span>"; }).join("") + "</div>" : "";
    var legend = '<ul class="ob-legend">' + ["paid", "credit", "wait"].map(function (c) {
      return '<li class="ob-l-' + c + '"' + (p[c] ? "" : " hidden") + ">" + legendItem(c, k, p[c]) + "</li>";
    }).join("") + "</ul>";
    return '<div class="obar' + (live ? " live" : "") + '"' + (live ? ' id="obar"' : "") + '><div class="ob-track"><div class="ob-fill">' + segs + "</div>" + handle + "</div>" + ticks + legend + "</div>";
  }
  function barW(v) { return Math.min(50, Math.abs(v) / MAXV * 50).toFixed(1); }
  function moveRow(k) {
    var t = tileData(k, S.move.a), sel = S.move.k === k;
    return '<li class="move' + (sel ? " sel" : "") + '" data-k="' + k + '"><label class="m-hit"><input type="radio" name="move" value="' + k + '"' + (sel ? " checked" : "") + ">" +
      '<span class="m-text"><span class="m-name"><span id="mn-' + k + '">' + esc(t.name) + "</span>" + (k === SUG.k ? '<span class="tag">Suggested</span>' : "") + "</span>" +
        '<span class="m-sub" id="ms-' + k + '">' + esc(t.sub) + "</span></span>" +
      '<span class="m-bar" aria-hidden="true"><i id="mb-' + k + '" class="' + (t.v >= 0 ? "pos" : "neg") + '" style="width:' + barW(t.v) + '%"></i></span>' +
      '<span class="m-val ' + (t.v >= 0 ? "pos" : "neg") + '" id="mv-' + k + '">' + signed(t.v) + "</span></label></li>";
  }
  function isChanged(m) { return m.k !== SUG.k || (m.k === "adv" && Math.abs(m.a - SUG.a) > 0.001); }
  function selSum() {
    var s = "Your pick: <b>" + esc(moveName(S.move.k, S.move.a)) + "</b>, expected profit <b>" + signed(valueOf(S.move.k, S.move.a)) + "</b>.";
    if (isChanged(S.move)) s += ' <span class="muted">The agent suggested ' + esc(moveName(SUG.k, SUG.a).toLowerCase()) + ".</span>";
    return s;
  }
  function bigLine() {
    if (SUG.k === "adv") return SUG.a >= 0.999 ? "Ask for the full " + rs(O.amount) + " before dispatch." : "Ask " + rs(advAmt(SUG.a)) + " upfront, then ship.";
    if (SUG.k === "hold") return "Hold until bill #" + OVD.no + " is paid.";
    if (SUG.k === "less") return "Ship half now, the rest after the next payment.";
    return "Ship as asked.";
  }
  function pSuggest() {
    var grades = ["A", "B", "C", "D"].map(function (g) { return '<span class="' + (g === GRADE ? "on" : "") + '">' + g + "</span>"; }).join("");
    var head = '<div class="d-head"><p class="by">Dispatch Gate suggests</p><p class="big">' + esc(bigLine()) + "</p>" +
      '<div class="d-facts"><span class="d-risk"><span class="grades" role="img" aria-label="Risk grade ' + GRADE + ' of A to D">' + grades + "</span><span><b>" + pct(BASE.p) + "</b> chance the bill is still unpaid 90 days after it is due</span></span>" +
        (fam(BASE.best) !== "ship" ? "<span><b>" + signed(BASE.gain) + "</b> against shipping as asked</span>" : "") + "</div></div>";
    var why = '<div class="d-why"><h2 class="sub-h">Why this move</h2><ul class="why-list">' +
      [O.reasons[0], O.reasons[3], O.reasons[1]].map(function (t) { return "<li>" + checked(t) + "</li>"; }).join("") + "</ul>" +
      '<p class="hint">' + checked(O.change, O.change_tokens) + "</p>" +
      '<p class="src-line">' + icon("check", 14) + "Every number checked against the ledger.</p></div>";
    var body = '<div class="win-b decision">' + head +
        '<div class="d-order"><div class="d-order-h"><h2 class="sub-h">The order, ' + rs(O.amount) + '</h2><span class="hint" id="ob-hint"' + (S.move.k === "adv" ? "" : " hidden") + ">Drag the handle: the agent prices 20%, 30%, 50% and 100% upfront</span></div>" + obar(S.move.k, S.move.a, true) + "</div>" +
        '<div class="d-moves"><h2 class="sub-h">Four moves, each priced as the expected profit on this order</h2>' +
          '<div class="m-axis" aria-hidden="true"><span class="m-axis-in"><span>Loses money</span><span>Earns more</span></span></div>' +
          '<ul class="moves" role="radiogroup" aria-label="Moves">' + KINDS.map(moveRow).join("") + "</ul></div>" +
        why + "</div>" +
      '<footer class="win-f"><span class="sel-sum" id="sel-sum">' + selSum() + '</span><button type="button" class="btn primary" data-act="next">Review and approve</button></footer>';
    return win("Order " + O.id, B.name + ", " + B.city + ". " + rs(O.amount) + " on " + O.terms + " days' credit, where " + B.terms + " is usual. To dispatch by " + F.dateShort(O.dispatch_by) + ".", body, "suggest-win");
  }
  // Updates the card in place when the move or the advance changes, so the bar slides instead of redrawing.
  function movePaint() {
    var k = S.move.k, a = S.move.a, p = obarParts(k, a), bar = document.getElementById("obar");
    if (bar) {
      ["paid", "credit", "wait"].forEach(function (c) {
        var seg = bar.querySelector(".ob-" + c), w = p[c] / O.amount * 100;
        if (seg) { seg.style.width = w + "%"; seg.classList.toggle("z", !w); seg.firstChild.textContent = w >= 15 ? rs(p[c]) : ""; }
        var li = bar.querySelector(".ob-l-" + c);
        if (li) { li.hidden = !p[c]; li.innerHTML = legendItem(c, k, p[c]); }
      });
      var r = bar.querySelector(".ob-range"), tk = bar.querySelector(".ob-ticks");
      if (r) { r.hidden = k !== "adv"; if (+r.value !== Math.round(a * 100)) r.value = Math.round(a * 100); r.setAttribute("aria-valuetext", advText(a)); }
      if (tk) tk.hidden = k !== "adv";
    }
    var hint = document.getElementById("ob-hint");
    if (hint) hint.hidden = k !== "adv";
    var t = tileData("adv", a);
    setHTML("mn-adv", esc(t.name));
    setHTML("ms-adv", esc(t.sub));
    var mv = document.getElementById("mv-adv");
    if (mv) { mv.textContent = signed(t.v); mv.className = "m-val " + (t.v >= 0 ? "pos" : "neg"); }
    var mb = document.getElementById("mb-adv");
    if (mb) { mb.className = t.v >= 0 ? "pos" : "neg"; mb.style.width = barW(t.v) + "%"; }
    Array.prototype.forEach.call(document.querySelectorAll(".move"), function (el) {
      var on = el.getAttribute("data-k") === k;
      el.classList.toggle("sel", on);
      var rd = el.querySelector('input[type="radio"]');
      if (rd) rd.checked = on;
    });
    setHTML("sel-sum", selSum());
  }

  /* ================================================================ 4. your call: review, change, approve, stop */
  var REASONS = {
    looser: ["Known family; I\u2019ll take the risk", "Buyer paid cash, not in Tally yet", "Broker guarantees this order", "Payment due after the wedding season"],
    stricter: ["Heard the buyer is in trouble", "Broker asked us to be careful", "I need the cash this week"],
    tweak: ["Buyer agreed this amount on the phone", "Same as last time\u2019s terms"]
  };
  var RANK = { ship: 0, less: 1, adv: 2, hold: 3 };
  function overrideKind(m) {
    if (m.k === SUG.k) return isChanged(m) ? "tweak" : null;
    return RANK[m.k] < RANK[SUG.k] ? "looser" : "stricter";
  }
  function money(v) { return '<b class="' + (v >= 0 ? "pos" : "neg") + '">' + signed(v) + "</b>"; }
  function kvFor(k, a) {
    var v = valueOf(k, a);
    var ev = ["Expected profit", money(v) + (k === "ship" ? "" : ' <span class="muted">(ship as asked: ' + signed(SHIP_V) + ")</span>")];
    if (k === "adv") {
      var amt = advAmt(a), bal = O.amount - amt;
      return [
        ["Advance", rs(amt) + " (" + pct(a) + ") by Payment Link"],
        ["Link expires", "In 48 hours, on " + EXPIRES_TXT],
        ["Balance", bal > 0 ? rs(bal) + ", due " + F.dateLong(DUE) + ", into the buyer's Smart Collect account" : "None. Paid in full before dispatch"],
        ["Dispatch", "As soon as the advance is paid"], ev
      ];
    }
    if (k === "less") return [["Ship now", rs(HALF) + " of goods on " + O.terms + " days"], ["The rest", rs(O.amount - HALF) + ", after the next payment comes in"], ["Tally", "A dispatch note for half the order"], ev];
    if (k === "hold") return [["Hold", "The order is packed and waits"], ["Released when", "#" + OVD.no + " (" + rs(OVD.outstanding) + ") is paid through a Payment Link"], ["Tally", "A hold on " + O.id + ", lifted when the money comes in"], ev];
    return [["Ship", rs(O.amount) + " on " + O.terms + " days"], ["Due", F.dateLong(DUE)], ["Chance it goes bad", pct(BASE.p)], ev];
  }
  function apiCall(k, a) {
    if (k !== "adv" && k !== "hold") return "";
    var amt = k === "adv" ? advAmt(a) : OVD.outstanding;
    var q = function (s) { return '<span class="k">"' + s + '"</span>'; };
    var s = function (v) { return '<span class="s">"' + esc(v) + '"</span>'; };
    var n = function (v) { return '<span class="n">' + v + "</span>"; };
    return '<span class="c">POST /v1/payment_links</span>\n{\n' +
      "  " + q("amount") + ": " + n(amt * 100) + ",\n" +
      "  " + q("currency") + ": " + s("INR") + ",\n" +
      "  " + q("accept_partial") + ": " + n("false") + ",\n" +
      "  " + q("reference_id") + ": " + s(k === "adv" ? O.id : "BILL-" + OVD.no) + ",\n" +
      "  " + q("description") + ": " + s(k === "adv" ? "Advance for order " + O.id : "Overdue bill #" + OVD.no) + ",\n" +
      "  " + q("expire_by") + ": " + n(EXPIRE_UNIX) + ",\n" +
      "  " + q("customer") + ": { " + q("name") + ": " + s(B.name) + " },\n" +
      "  " + q("notify") + ": { " + q("sms") + ": " + n("false") + ", " + q("email") + ": " + n("false") + " },\n" +
      "  " + q("notes") + ": { " + q("order") + ": " + s(O.id) + ", " + q("move") + ": " + s(k === "adv" ? "advance_" + Math.round(a * 100) : "hold") + " }\n}\n" +
      '<span class="c">// The agent sends the link on WhatsApp itself, with consent.\n// Webhook payment_link.paid then releases the dispatch.</span>';
  }
  function messageFor(k, a, lang) {
    var hi = lang === "hi", amt = advAmt(a), bal = O.amount - amt, due = F.dateLong(DUE), dd = F.dateShort(O.dispatch_by);
    var sign = hi ? "\nDhanyavaad,\nKesariya Fabrics" : "\nRegards,\nKesariya Fabrics";
    if (k === "adv") {
      if (a >= 0.999) return hi
        ? "Namaste ji,\nAapka order " + O.id + " (" + rs(O.amount) + ") " + dd + " ko dispatch ke liye taiyaar hai.\nDispatch se pehle poora " + rs(O.amount) + " neeche diye link se bhej dijiye." + sign
        : "Namaste ji,\nYour order " + O.id + " (" + rs(O.amount) + ") is packed for dispatch on " + dd + ".\nPlease pay the full " + rs(O.amount) + " before dispatch, using the link below." + sign;
      return hi
        ? "Namaste ji,\nAapka order " + O.id + " (" + rs(O.amount) + ") " + dd + " ko dispatch ke liye taiyaar hai.\nDispatch ke liye " + rs(amt) + " advance neeche diye link se bhej dijiye.\nBaaki " + rs(bal) + " " + O.terms + " din mein, " + due + " tak." + sign
        : "Namaste ji,\nYour order " + O.id + " (" + rs(O.amount) + ") is packed for dispatch on " + dd + ".\nTo dispatch, please pay an advance of " + rs(amt) + " using the link below.\nThe balance of " + rs(bal) + " is due in " + O.terms + " days, by " + due + "." + sign;
    }
    if (k === "less") {
      return hi
        ? "Namaste ji,\nOrder " + O.id + " mein se " + dd + " ko " + rs(HALF) + " ka maal dispatch kar rahe hain. Baaki " + rs(O.amount - HALF) + " ka maal agle payment ke baad bhejenge." + sign
        : "Namaste ji,\nFor order " + O.id + ", we are dispatching goods worth " + rs(HALF) + " on " + dd + ". The rest (" + rs(O.amount - HALF) + ") will follow after your next payment." + sign;
    }
    if (k === "hold") return hi
      ? "Namaste ji,\nOrder " + O.id + " (" + rs(O.amount) + ") taiyaar hai. Bill #" + OVD.no + " (" + rs(OVD.outstanding) + ", " + OLD_DUE + " ko due tha) clear hote hi dispatch kar denge. Neeche diye link se payment kar sakte hain." + sign
      : "Namaste ji,\nOrder " + O.id + " (" + rs(O.amount) + ") is packed and ready. We will dispatch it as soon as bill #" + OVD.no + " (" + rs(OVD.outstanding) + ", due " + OLD_DUE + ") is cleared. You can pay it using the link below." + sign;
    return hi
      ? "Namaste ji,\nAapka order " + O.id + " (" + rs(O.amount) + ") " + dd + " ko dispatch ho jayega. Payment " + O.terms + " din mein, " + due + " tak." + sign
      : "Namaste ji,\nYour order " + O.id + " (" + rs(O.amount) + ") will be dispatched on " + dd + ". Payment is due in " + O.terms + " days, by " + due + "." + sign;
  }
  function followUps(k, a) {
    var hi = S.lang === "hi", out = S.out, note = function (t) { return '<div class="bubble note">' + esc(t) + "</div>"; };
    var sent = function (t, time) { return '<div class="bubble out"><span class="b-by">Sent by Dispatch Gate after the owner\'s yes</span>' + keepIds(esc(t)) + '<span class="b-time">' + time + "</span></div>"; };
    if (k === "adv" && out === "pay") {
      var bal = O.amount - advAmt(a);
      return note("Payment of " + rs(advAmt(a)) + " received at 14:07") +
        sent(hi ? "Payment mil gaya, dhanyavaad. Order " + F.dateShort(O.dispatch_by) + " ko dispatch ho jayega, jaisa tay hua tha." + (bal > 0 ? "\nBaaki " + rs(bal) + " " + F.dateLong(DUE) + " tak." : "")
                : "Payment received, thank you. Your order will be dispatched on " + F.dateShort(O.dispatch_by) + ", as planned." + (bal > 0 ? "\nThe balance of " + rs(bal) + " is due by " + F.dateLong(DUE) + "." : ""), "14:08");
    }
    if (k === "adv" && out === "expire") return note("Payment Link expired unpaid on " + EXPIRES_TXT);
    if (k === "hold" && out === "clear") return note("Payment of " + rs(OVD.outstanding) + " received for #" + OVD.no + " on 24 Dec, 11:30") +
      sent(hi ? "Payment mil gaya, dhanyavaad. Order " + O.id + " aaj dispatch ho raha hai." : "Thank you, payment received. Order " + O.id + " ships today.", "11:31");
    if (k === "hold" && out === "nopay") return note("No payment for 7 days. The bill went to RazorpayX Collections.");
    if (k === "less" && out === "rest") return note(rs(OVD.outstanding) + " received in Smart Collect for #" + OVD.no) +
      sent(hi ? "Dhanyavaad. Order " + O.id + " ka baaki maal kal, 29 Dec ko dispatch hoga." : "Thank you. The rest of order " + O.id + " will be dispatched tomorrow, 29 Dec.", "16:21");
    return "";
  }
  function buyerChat(k, a) {
    var sent = !!S.dec;
    var link = k === "adv" || k === "hold"
      ? '<span class="paylink"><img src="img/razorpay-logo.svg" width="57" height="12" alt="Razorpay"><b>Pay ' + rs(k === "adv" ? advAmt(a) : OVD.outstanding) + " to Kesariya Fabrics</b><small>Payment Link. UPI, cards or netbanking.</small></span>"
      : "";
    return '<div class="phone"><div class="chat">' + chatHead("RS", B.name, "Opted in to WhatsApp updates", sent ? "Sent" : "Preview") +
      '<div class="chat-tools"><span>' + (sent ? "What the buyer got" : "What the buyer will get") + '</span><div class="seg" role="group" aria-label="Message language">' +
        '<button type="button" data-act="lang" data-v="en" aria-pressed="' + (S.lang === "en") + '">English</button>' +
        '<button type="button" data-act="lang" data-v="hi" aria-pressed="' + (S.lang === "hi") + '">Hinglish</button></div></div>' +
      '<div class="chat-b"><div class="bubble out">' + (sent ? '<span class="b-by">Sent by Dispatch Gate after the owner\'s yes</span>' : "") + keepIds(esc(messageFor(k, a, S.lang))) + link +
        '<span class="b-time">' + (sent ? "10:55" : "Draft") + "</span></div>" + (sent ? followUps(k, a) : "") + "</div></div></div>";
  }
  // Where the route sits: the top of this screen, the one step where the order moves.
  var TRK_SLOT = '<div class="trk-slot" id="trk-slot"></div>';
  function pDecide() {
    if (S.dec) return win("After your approval", "What happens next, step by step. The buyer's side is simulated in this demo.", TRK_SLOT + pFlow(), "call-win");
    var k = S.move.k, a = S.move.a, ovk = overrideKind(S.move), api = apiCall(k, a);
    var approveTxt = { adv: "Approve and send the link", hold: "Approve the hold", less: "Approve: ship half", ship: "Approve: ship as asked" }[k];
    var over = ovk
      ? '<div class="override"><p><b>' + (ovk === "tweak" ? "You changed the amount." : "You picked a different move from the suggestion.") + "</b> That's fine. Pick a reason: it is saved with the order and checked against what the buyer does.</p>" +
        '<div class="reasons" role="group" aria-label="Reason for the change">' + REASONS[ovk].map(function (r, j) {
          return '<button type="button" class="chip" data-act="reason" data-v="' + j + '" aria-pressed="' + (S.reason === j) + '">' + esc(r) + "</button>";
        }).join("") + "</div></div>"
      : "";
    var review = '<div class="review">' +
        '<p class="by">' + (ovk ? "Changed by you" : "The agent's suggestion") + ", not sent yet</p>" +
        '<h2 class="ap-title">' + esc(moveName(k, a)) + "</h2>" +
        '<p class="ap-sub">' + esc(O.id) + " for " + esc(B.name) + ", " + rs(O.amount) + ".</p>" +
        obar(k, a, false) +
        '<dl class="kv">' + kvFor(k, a).map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + r[1] + "</dd>"; }).join("") + "</dl>" +
        over +
        (api ? '<details class="api"><summary>See the Razorpay API call</summary><pre class="code">' + api + "</pre></details>"
             : '<p class="plain">No Razorpay call for this move. The bill is watched in the ledger, and goes to RazorpayX Collections if it runs late.</p>') +
        '<div class="ap-btns"><button type="button" class="btn primary" data-act="approve">' + esc(approveTxt) + "</button>" +
          '<button type="button" class="btn" data-act="goto" data-v="3">Change the move</button>' +
          (k !== "ship" ? '<button type="button" class="link" data-act="ship-instead">Ship as asked instead\u2026</button>' : "") +
        "</div>" +
      "</div>";
    return win("Review and approve", "Nothing reaches the buyer until you approve. Every decision is saved with its reason.", TRK_SLOT + '<div class="win-b call-grid">' + review + buyerChat(k, a) + "</div>", "call-win");
  }
  function sim(v, label, primary) {
    return '<button type="button" class="btn sm' + (primary ? " primary" : "") + '" data-act="sim" data-v="' + v + '">' + esc(label) + "</button>";
  }
  var seenT = {}, animate = false;
  function pFlow() {
    var d = S.dec, k = d.k, a = d.a, out = S.out, items = [], amt = advAmt(a);
    items.push({ c: "done", t: "Approved by you", s: "10:55. " + moveName(k, a) + (d.kind ? ", changed from the suggestion" : "") + "." + (d.reason ? " Reason: \u201c" + d.reason + "\u201d." : ""), key: "ok" });
    if (k === "adv") {
      items.push({ c: "done", t: "Payment Link sent on WhatsApp", s: LINK_ID + " for " + rs(amt) + ". It expires on " + EXPIRES_TXT + ".", tag: "Payment Links", key: "sent" });
      if (!out) items.push({ c: "cur", t: "Waiting for the advance", s: "The order stays packed. It ships when the payment_link.paid webhook arrives.", act: sim("pay", "Buyer pays the link", true) + sim("expire", "Link expires unpaid"), key: "wait" });
      else if (out === "pay") {
        items.push({ c: "done", t: "Advance paid: " + rs(amt), s: "At 14:07, 3 h 12 min after the link, through the payment_link.paid webhook.", tag: "Webhooks", key: "paid" });
        items.push({ c: "done", t: "Dispatch released", s: "The hold in Tally is lifted, and the goods leave on " + F.dateShort(O.dispatch_by) + ".", key: "disp" });
        if (O.amount - amt > 0) items.push({ c: "note", t: "Balance of " + rs(O.amount - amt) + " due " + F.dateLong(DUE), s: "It comes into the buyer's Smart Collect account. If it runs late, RazorpayX Collections takes over.", tag: "Smart Collect", key: "bal" });
      } else {
        items.push({ c: "bad", t: "Link expired unpaid", s: "On " + EXPIRES_TXT + ", through the payment_link.expired webhook. Nothing shipped, and nothing was cancelled.", key: "exp" });
        items.push({ c: "cur", t: "The card comes back to you", s: "Choose again: ship half now, hold until #" + OVD.no + " is paid, or call the buyer first.", act: '<button type="button" class="btn sm primary" data-act="undo">Reopen the card</button>', key: "back" });
      }
    } else if (k === "hold") {
      items.push({ c: "done", t: "Buyer told on WhatsApp", s: "With a Payment Link for #" + OVD.no + " (" + rs(OVD.outstanding) + "). The order is packed and waits.", tag: "Payment Links", key: "told" });
      if (!out) items.push({ c: "cur", t: "Waiting for #" + OVD.no, s: "The order is on hold in Tally. You can release it any time.", act: sim("clear", "Buyer pays #" + OVD.no, true) + sim("nopay", "No payment for 7 days"), key: "wait" });
      else if (out === "clear") {
        items.push({ c: "done", t: rs(OVD.outstanding) + " received for #" + OVD.no, s: "On 24 Dec at 11:30, through the payment_link.paid webhook.", tag: "Webhooks", key: "paid" });
        items.push({ c: "done", t: "Order released in full", s: rs(O.amount) + " ships on " + F.dateShort(O.dispatch_by) + ", due " + F.dateLong(DUE) + ".", key: "disp" });
      } else {
        items.push({ c: "bad", t: "Still unpaid after 7 days", s: "30 Dec. The order stays on hold, and nothing has shipped.", key: "late" });
        items.push({ c: "note", t: "#" + OVD.no + " handed to RazorpayX Collections", s: "With the buyer's grade and payment history. Dispatch Gate does not chase.", tag: "RazorpayX", key: "hand" });
      }
    } else if (k === "less") {
      items.push({ c: "done", t: "Half dispatched", s: rs(HALF) + " of goods leave on " + F.dateShort(O.dispatch_by) + ", due " + F.dateLong(DUE) + ".", key: "half" });
      if (!out) items.push({ c: "cur", t: "The other half waits", s: "It ships after the buyer's next payment.", act: sim("rest", "Buyer pays #" + OVD.no, true), key: "wait" });
      else {
        items.push({ c: "done", t: rs(OVD.outstanding) + " received for #" + OVD.no, s: "On 28 Dec at 16:20, into the buyer's Smart Collect account.", tag: "Smart Collect", key: "paid" });
        items.push({ c: "done", t: "Second half released", s: rs(O.amount - HALF) + " of goods ship on 29 Dec.", key: "disp" });
      }
    } else {
      items.push({ c: "done", t: "Dispatched on " + O.terms + " days", s: rs(O.amount) + " ships on " + F.dateShort(O.dispatch_by) + ", due " + F.dateLong(DUE) + ".", key: "disp" });
      items.push({ c: "note", t: "Watched until it is paid", s: "If it runs late, the bill goes to RazorpayX Collections with the buyer's history.", tag: "RazorpayX", key: "watch" });
    }
    var tl = '<ol class="timeline">' + items.map(function (it) {
      var id = k + ":" + it.key, isNew = animate && !seenT[id];
      seenT[id] = 1;
      var dot = it.c === "done" ? icon("check", 13) : it.c === "bad" ? icon("x", 13) : "";
      return '<li class="' + it.c + (isNew ? " new" : "") + '"><span class="t-dot">' + dot + "</span><div>" +
        '<p class="t-title">' + esc(it.t) + (it.tag ? '<span class="t-via">' + esc(it.tag) + "</span>" : "") + "</p>" +
        '<p class="t-sub">' + esc(it.s) + "</p>" + (it.act ? '<div class="t-act">' + it.act + "</div>" : "") + "</div></li>";
    }).join("") + "</ol>";
    var linkLive = (k === "adv" || k === "hold") && !out;
    return '<div class="win-b call-grid"><div class="flow"><h2 class="sub-h">What happens next</h2>' + tl +
      '<p class="flow-f"><span class="hint">' + (out ? "Want to see another path?" : "Changed your mind?") + '</span> <button type="button" class="link" data-act="undo">' + (linkLive ? "Cancel the link and choose again" : "Try another move") + "</button></p></div>" +
      buyerChat(k, a) + "</div>";
  }

  /* ================================================================ 5. learning */
  function outcomeNode() {
    var d = S.dec, out = S.out;
    if (!d) return { c: "wait", b: "Waiting for a decision", sp: "" };
    var map = {
      "adv:pay": ["Advance paid in 3 h 12 min", "A good sign, saved"],
      "adv:expire": ["Link expired unpaid", "A warning sign, saved"],
      "hold:clear": ["#" + OVD.no + " paid the next day", "A good sign, saved"],
      "hold:nopay": ["No payment in 7 days", "A warning sign, saved"],
      "less:rest": ["#" + OVD.no + " paid", "A good sign, saved"]
    };
    var m = map[d.k + ":" + out];
    if (m) return { c: "done", b: m[0], sp: m[1] };
    return { c: "wait", b: d.k === "ship" ? "Bill open, due " + F.dateShort(DUE) : "Waiting for the buyer", sp: d.k === "ship" ? "Checked again at day 30" : "Play the buyer in step 4" };
  }
  function pLearn() {
    var d = S.dec, on = outcomeNode();
    var nodes = [
      { c: "done", sm: "Signal", b: "Paying later; #" + OVD.no + " overdue", sp: DAY + ", " + O.booked },
      { c: d ? "done" : "wait", sm: "Decision", b: d ? moveName(d.k, d.a) : "Not decided yet", sp: d ? (d.kind ? "The owner changed the suggestion" : "The owner approved the suggestion") : "Decide it in step 4" },
      { c: on.c, sm: "Fast signal", b: on.b, sp: on.sp },
      { c: "next", sm: "Every Sunday", b: "Retrain and re-grade limits", sp: "Next run: " + F.dateDay(NEXT_SUN).replace(/ \d{4}$/, "") }
    ];
    var loop = '<div class="loop-wrap"><ol class="loop">' + nodes.map(function (n, j) {
      return '<li class="lp ' + n.c + '"><span class="lp-n">' + (j + 1) + ". " + esc(n.sm) + "</span><b>" + esc(n.b) + "</b>" + (n.sp ? '<span class="lp-s">' + esc(n.sp) + "</span>" : "") + "</li>";
    }).join("") + '</ol><p class="loop-back"><span>Next week\'s decisions start from what was learned</span></p></div>';
    var note = "The final label for this bill is set when it is paid, or on " + F.dateLong(FINAL) + " if it is still unpaid then (90 days past due).";
    if (d && d.kind) note += " Your reason" + (d.reason ? " (\u201c" + d.reason + "\u201d)" : "") + " is saved with the order. If the buyer pays, the model learns what you knew.";
    var LMAX = 1250000, x = function (v) { return (v / LMAX * 100).toFixed(2); };
    var rows = RG.map(function (r) {
      var up = r.direction === "raise", diff = r.suggested - r.current, mine = r.buyer === O.buyer;
      var lo = Math.min(r.current, r.suggested);
      return "<tr" + (mine ? ' class="hl"' : "") + '><td class="who"><b>' + esc(r.name) + "</b><small>" + esc(r.city) + (mine ? ", today's buyer" : "") + "</small></td>" +
        '<td class="dumb"><div class="db ' + (up ? "up" : "down") + '" title="' + esc(lk(r.current) + " now, " + lk(r.suggested) + " suggested") + '">' +
          '<i class="db-line" style="left:' + x(lo) + "%;width:" + (Math.abs(diff) / LMAX * 100).toFixed(2) + '%"></i><i class="db-from" style="left:' + x(r.current) + '%"></i><i class="db-to" style="left:' + x(r.suggested) + '%"></i></div></td>' +
        '<td class="lim"><span class="from">' + lk(r.current) + "</span> \u2192 <b>" + lk(r.suggested) + '</b><span class="delta ' + (up ? "up" : "down") + '">' + (up ? "+" : "") + lk(diff) + "</span></td>" +
        '<td><div class="why-cell" title="' + esc(r.reasons.join(" ")) + '">' + esc(r.reasons[0]) + "</div></td></tr>";
    }).join("");
    var scale = '<div class="db-scale" aria-hidden="true">' + [0, 400000, 800000, 1200000].map(function (v) { return '<span style="left:' + x(v) + '%">' + (v ? lk(v) : "\u20b90") + "</span>"; }).join("") + "</div>";
    var undo = '<button type="button" class="link" data-act="limits" data-v="">Undo</button>';
    var foot = S.limits === "approved"
      ? '<p class="done-line">' + icon("check") + "<span>Approved. The new limits apply from the next order. " + esc(B.name) + " is now at " + rs(RATHI_RG.suggested) + ".</span></p>" + undo
      : S.limits === "kept"
        ? '<p class="done-line kept">' + icon("minus") + "<span>Kept as they are. The suggestion stays in the log.</span></p>" + undo
        : '<div class="ap-btns flat"><button type="button" class="btn primary" data-act="limits" data-v="approved">Approve all ' + RG.length + '</button><button type="button" class="btn" data-act="limits" data-v="kept">Keep current limits</button></div><span class="hint">Nothing changes until you approve.</span>';
    var body = '<div class="win-b"><h2 class="sub-h">The learning loop for this order</h2>' + loop + '<p class="loop-note">' + esc(note) + "</p></div>" +
      '<div class="win-b rg"><div class="rg-h"><h2 class="sub-h">Sunday re-grade: ' + RG.length + ' credit limits to review</h2><span class="meta" id="rg-meta">' +
        RAISES.length + " raised, " + (RAISE_SUM >= 0 ? "+" : "") + lk(RAISE_SUM) + " in all. " + CUTS.length + " cut, " + lk(CUT_SUM) + " in all.</span></div>" +
        '<div class="tbl"><table class="limits"><thead><tr><th scope="col">Buyer</th><th scope="col" class="dumb-h">Credit limit, now and suggested' + scale + '</th><th scope="col">Change</th><th scope="col">Main reason</th></tr></thead><tbody>' + rows + "</tbody></table></div></div>" +
      '<footer class="win-f">' + foot + "</footer>";
    return win("Learning", "What the agent keeps from this order, and the credit limits it proposes every Sunday.", body, "learn-win");
  }

  /* ================================================================ 6. trust */
  var PERMS = {
    owner: [[1, "Approve, change or override a move, with a reason"], [1, "Approve new credit limits"], [1, "Switch the agent off"], [1, "See scores, reasons and the audit trail"]],
    staff: [[1, "See cards and their reasons"], [1, "Send a link the owner approved"], [1, "Mark goods as dispatched"], [0, "Approve moves or limits"]],
    broker: [[1, "Gets the terms message for their own buyers"], [0, "See scores or reasons"], [0, "See other buyers"], [0, "Approve anything"]]
  };
  var FAILS = [
    ["An unclear WhatsApp order.", "Unsure fields must be confirmed, and the amount always is."],
    ["A new buyer.", "No history, so the agent starts from the broker's record. A new broker gets a cautious default."],
    ["The buyer ignores the link.", "It expires in 48 hours and the card comes back. Nothing is cancelled on its own."],
    ["The Tally sync fails.", "The card shows how old the data is. After 24 hours the agent stops interrupting."],
    ["The model drifts in a bad season.", "A weekly check compares predicted and real bad rates. If they differ by more than 5 points, the last good version is used."],
    ["Nobody decides.", "The usual process runs. The agent never blocks an order on its own."]
  ];
  function ncState() {
    var res = E.numberCheck(S.nc, O.tokens);
    var view = marks(res.parts, "ok", "bad");
    var st;
    if (res.bad) {
      var bad = res.parts.filter(function (p) { return p.num && !p.ok; }).map(function (p) { return p.text; });
      st = { c: "bad", h: icon("x") + "<span>Blocked: " + esc(bad.join(", ")) + (bad.length > 1 ? " are" : " is") + " not in the ledger. The card falls back to a safe template, and this is logged.</span>" };
    } else if (res.ok) {
      st = { c: "ok", h: icon("check") + "<span>" + (res.ok === 1 ? "The number matches" : "All " + res.ok + " numbers match") + " the ledger. Safe to show.</span>" };
    } else {
      st = { c: "", h: icon("alert") + "<span>No numbers to check.</span>" };
    }
    return { res: res, view: view, st: st };
  }
  function ncPaint() {
    var n = ncState();
    setHTML("nc-view", n.view);
    var el = document.getElementById("nc-status");
    if (el) { el.className = "nc-status " + n.st.c; el.innerHTML = n.st.h; }
    var rb = document.getElementById("nc-reset");
    if (rb) rb.hidden = S.nc === O.reasons[2];
  }
  function pTrust() {
    var n = ncState();
    var kill = '<div class="win-b kill"><button type="button" class="switch big" role="switch" aria-checked="' + !S.off + '" aria-label="Dispatch Gate on or off" data-act="kill"></button>' +
      '<div class="kill-text"><p class="kill-h">' + (S.off ? "Dispatch Gate is off" : "Dispatch Gate is on") + "</p>" +
        '<p class="kill-state ' + (S.off ? "off" : "on") + '">' + (S.off
          ? "Off: all " + TOTAL + " of today's orders follow the usual process. No cards, no links. This is logged."
          : CARDS_TODAY + " of today's " + TOTAL + " orders get a card. The other " + (TOTAL - CARDS_TODAY) + " go through with no card.") + "</p>" +
        '<p class="set-note">The kill switch. The agent itself can\'t message anyone without consent, hold goods on its own, or write a number.</p></div></div>';
    // What you type on the left, what the check sees on the right.
    var nc = '<div class="nc"><div class="nc-h"><h2 class="sub-h">Accuracy: the number check</h2><button type="button" class="link" id="nc-reset" data-act="nc-reset"' + (S.nc === O.reasons[2] ? " hidden" : "") + ">Reset the text</button></div>" +
      "<p>This is a reason the card shows. Change any number in it.</p>" +
      '<textarea class="nc-in" id="nc" data-in="nc" rows="2" spellcheck="false" autocomplete="off" aria-label="Reason text, try changing a number">' + esc(S.nc) + "</textarea>" +
      '<div class="nc-view" id="nc-view">' + n.view + "</div>" +
      '<div class="nc-status ' + n.st.c + '" id="nc-status">' + n.st.h + "</div></div>";
    var roles = '<div class="roles"><div class="perm-h"><h2 class="sub-h">Who can do what</h2><div class="seg" role="group" aria-label="See it as">' + [["owner", "Owner"], ["staff", "Staff"], ["broker", "Broker"]].map(function (r) {
        return '<button type="button" data-act="view" data-v="' + r[0] + '" aria-pressed="' + (S.view === r[0]) + '">' + r[1] + "</button>";
      }).join("") + "</div></div>" +
      '<ul class="perm">' + PERMS[S.view].map(function (p) { return '<li class="' + (p[0] ? "y" : "n") + '">' + icon(p[0] ? "check" : "x", 15) + "<span>" + esc(p[1]) + "</span></li>"; }).join("") + "</ul></div>";
    var entries = S.log.slice().reverse().slice(0, 7);
    var audit = '<div class="win-b audit"><div class="audit-h"><h2 class="sub-h">Audit trail</h2><span class="meta">Every action, who did it and when</span></div><ol>' +
      (entries.length ? entries.map(function (e) {
        return '<li><span class="a-t">' + esc(e.t) + '</span><div><b class="a-who">' + esc(e.who) + "</b> " + esc(e.what) + (e.detail ? '<span class="a-d">' + esc(e.detail) + "</span>" : "") + "</div></li>";
      }).join("") : '<li><span class="a-t">Nothing yet</span><div>What you do in this demo shows up here.</div></li>') +
      "</ol></div>";
    var fails = '<section class="ground"><div class="g-h"><h2>When things go wrong</h2><span class="meta">Each case has a safe default</span></div>' +
      '<ul class="fails">' + FAILS.map(function (f) { return "<li><b>" + esc(f[0]) + "</b> " + esc(f[1]) + "</li>"; }).join("") + "</ul></section>";
    return win("Dispatch Gate settings", "How the agent checks its numbers, who can do what, and how to switch it off.", kill + '<div class="win-b set-grid">' + nc + roles + "</div>" + audit, "trust-win") + fails;
  }

  /* ================================================================ 7. outcome */
  var GETS = [
    ["B2B advances on Payment Links", "Credit orders that are paid by cheque or bank transfer today start on Razorpay."],
    ["Balances through Smart Collect", "One virtual account per buyer, so payments match themselves."],
    ["Better leads for RazorpayX Collections", "Late bills arrive with the buyer's grade and payment history."],
    ["A B2B agent for Agent Studio", "Any seller who gives credit can switch it on, not only textile traders."]
  ];
  function collected() {
    var d = S.dec, out = S.out;
    if (d && d.k === "adv" && out === "pay") {
      var bal = O.amount - advAmt(d.a);
      return { n: rs(advAmt(d.a)), l: "collected upfront through a Payment Link", s: bal > 0 ? "The balance of " + rs(bal) + " is due into Smart Collect" : "Paid in full before dispatch" };
    }
    if (d && d.k === "hold" && out === "clear") return { n: rs(OVD.outstanding), l: "overdue money collected through a Payment Link", s: "The order shipped the same day" };
    if (d && d.k === "less" && out === "rest") return { n: rs(OVD.outstanding), l: "collected through Smart Collect", s: "The second half shipped after it" };
    return { n: rs(0), l: "collected on Razorpay so far", s: d ? "Play the buyer in step 4 to see money move" : "Approve a move in step 4 first" };
  }
  function pOutcome() {
    var d = S.dec;
    var r1 = d
      ? { n: d.k === "ship" ? rs(0) : signed(valueOf(d.k, d.a) - SHIP_V), l: "expected gain on this order, against shipping as asked", s: "Your move: " + moveName(d.k, d.a).toLowerCase() }
      : { n: "\u2013", l: "no decision yet on this order", s: "Decide it in step 4" };
    var r3 = S.limits === "approved" ? { n: String(RG.length), l: "credit limits updated with your approval", s: RAISES.length + " raised, " + CUTS.length + " cut" }
      : S.limits === "kept" ? { n: "0", l: "credit limits changed, because you kept them", s: "The suggestion stays in the log" }
      : { n: String(RG.length), l: "limit changes waiting for your approval", s: "Approve them in step 5" };
    var res = [r1, collected(), r3].map(function (x) {
      return '<div class="res"><div class="r-n">' + esc(x.n) + '</div><div class="r-l">' + esc(x.l) + '</div><div class="r-s">' + esc(x.s) + "</div></div>";
    }).join("");
    var pol = [["gate", "Dispatch Gate"], ["ship_all", "Ship to everyone"], ["sixty", "60-day rule"], ["tally", "Tally limit"]];
    var max = Math.max.apply(null, pol.map(function (p) { return POL[p[0]].margin; }));
    var bars = pol.map(function (p) {
      var v = POL[p[0]].margin;
      return '<div class="bar' + (p[0] === "gate" ? " gate" : "") + '" title="' + esc(p[1] + ": net credit margin " + rs(v)) + '"><span class="b-l">' + esc(p[1]) + '</span><span class="b-t"><i style="width:' + (v / max * 100).toFixed(1) + '%"></i></span><span class="b-v">' + lk1(v) + "</span></div>";
    }).join("");
    var win0 = D.backtest.window;
    var replay = '<section class="ground replay"><div class="g-h"><h2>Net credit margin in the replay</h2><span class="meta">Synthetic ledger</span></div>' +
      '<div class="bars">' + bars + "</div>" +
      '<p class="hint">Orders from ' + F.monthYear(win0[0]) + " to " + F.monthYear(win0[1]) + ", with the model trained only on earlier bills. Across 5 synthetic ledgers the agent beat the Tally limit in " + BEAT_TALLY + " and shipping to everyone in " + BEAT_SHIP +
        ", and suggested a different move on " + RATE_LO + " to " + RATE_HI + " of every 100 orders. Synthetic data shows how the method works, not how big the real win is.</p></section>";
    var measure = '<section class="ground measure-sec"><div class="g-h"><h2>How it is measured</h2></div><dl class="measure">' +
      "<div><dt>Main metric: net credit margin</dt><dd>The margin on credit sales, minus write-offs, minus 18% a year for money stuck with buyers.</dd></div>" +
      "<div><dt>Guardrails</dt><dd>Days sales outstanding, the share of bills more than 90 days late, how often buyers reorder, and how often the owner overrides.</dd></div>" +
      "<div><dt>Pilot</dt><dd>4 weeks in shadow mode, with cards worked out but not shown. Then 80% of flagged orders get cards and 20% don't, for one credit cycle of 4 to 6 months.</dd></div>" +
      "</dl></section>";
    // The metric and its evidence come first; the recap of the reader's own run follows.
    return pausedBanner(at()) + '<div class="out-grid">' + replay + measure + "</div>" +
      '<section class="win run-win"><header class="win-h"><h1>Your run</h1><p>What your path through this demo produced.</p></header><div class="win-b results">' + res + "</div></section>" +
      '<section class="ground"><div class="g-h"><h2>What Razorpay gets</h2></div><ul class="gets">' +
        GETS.map(function (g) { return "<li><b>" + esc(g[0]) + "</b>" + esc(g[1]) + "</li>"; }).join("") +
      "</ul></section>" +
      '<p class="endrow">Want to test the agent against the fixed rules again? <button type="button" class="link" data-act="goto" data-v="2">Go back to the sliders</button></p>';
  }

  /* ================================================================ render */
  var PAGES = [pStart, pSignal, pWhy, pSuggest, pDecide, pLearn, pTrust, pOutcome];
  function paintStatus() {
    $status.className = "status" + (!S.on ? "" : S.off ? " off" : " on");
    var t = !S.on ? "Not switched on" : S.off ? "Switched off" : "On, watching " + TOTAL + " orders";
    $status.title = "Dispatch Gate: " + t;
    $status.innerHTML = "<i></i><span>" + t + "</span>";
  }
  var cur = -1, quietLane = true;
  function draw(i) {
    $track.innerHTML = trackHtml(i);
    $brief.innerHTML = briefHtml(i);
    $page.removeAttribute("data-show");
    $page.removeAttribute("data-show-f");
    $page.innerHTML = PAGES[i]();
    paintLane(i, quietLane);
    quietLane = false;
    paintStatus();
  }
  function render() {
    var i = at();
    ensure(i);
    if (STEPS[i].id === "signal") { startRead(); startTick(); }
    var entering = i !== cur;
    if (entering) { cur = i; animate = false; }
    draw(i);
    animate = true;
    if (entering) {
      window.scrollTo(0, 0);
      $brief.scrollTop = 0;
      var c = $track.querySelector(".t-item.cur");
      if (c && $track.scrollWidth > $track.clientWidth) $track.scrollLeft = Math.max(0, c.offsetLeft - 16);
    }
  }
  function focusKey(el) {
    if (!el || el === document.body || !el.getAttribute) return null;
    if (el.id) return "#" + el.id;
    if (el.name === "move") return 'input[name="move"][value="' + el.value + '"]';
    var a = el.getAttribute("data-act"), v = el.getAttribute("data-v");
    if (a) return '[data-act="' + a + '"]' + (v !== null ? '[data-v="' + v + '"]' : "");
    var din = el.getAttribute("data-in");
    return din ? '[data-in="' + din + '"]' : null;
  }
  // Redraw the current step, keeping the scroll position and the focus.
  function rerender() {
    var i = at(), key = focusKey(document.activeElement), y = window.scrollY, by = $brief.scrollTop, tx = $track.scrollLeft;
    draw(i);
    window.scrollTo(0, y);
    $brief.scrollTop = by;
    $track.scrollLeft = tx;
    if (key) {
      var f = $page.querySelector(key) || $brief.querySelector(key) || document.querySelector(key);
      if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
    }
  }
  // After the buyer acts, bring the gate into view so the reader sees what changed.
  function showLane() {
    if ($lane.hidden) return;
    var r = $lane.getBoundingClientRect();
    if (r.top < 0 || r.top > window.innerHeight * 0.6) window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 72), behavior: REDUCED ? "auto" : "smooth" });
  }

  /* ================================================================ actions */
  var SIM = {
    pay: function () { var a = S.dec.a; return ["Razorpay webhook", "payment_link.paid", rs(advAmt(a)) + " received 3 h 12 min after the link. Dispatch released.", DAY + ", 14:07"]; },
    expire: function () { return ["Razorpay webhook", "payment_link.expired", "No advance after 48 hours. The card went back to the owner.", EXPIRES_TXT]; },
    clear: function () { return ["Razorpay webhook", "payment_link.paid", rs(OVD.outstanding) + " received for #" + OVD.no + ". Order released.", "24 Dec, 11:30"]; },
    nopay: function () { return ["Dispatch Gate", "Handed #" + OVD.no + " to RazorpayX Collections", "Unpaid 7 days after the hold. Sent with the buyer's history.", "30 Dec, 10:55"]; },
    rest: function () { return ["Smart Collect", "Payment received", rs(OVD.outstanding) + " for #" + OVD.no + ". The second half is released.", "28 Dec, 16:20"]; }
  };
  var ACT = {
    next: function () { go(at() + 1); },
    prev: function () { go(at() - 1); },
    "goto": function (v) { go(+v); },
    restart: function () {
      S = fresh(); save(); clearTimeout(readTimer); stopTick(); reading = false; cur = -1; seenT = {}; quietLane = true; laneLast = null;
      go(0);
    },
    enable: function () {
      S.on = !S.on;
      if (S.on) {
        S.off = false;
        justOn = true;
        log("Owner", "Switched Dispatch Gate on", "Tally connected, read-only. Watching today's orders.", DAY + ", 10:40");
      } else {
        log("Owner", "Switched Dispatch Gate off", "From the Agent Studio page.", DAY + ", 10:41");
      }
      save(); rerender();
    },
    scn: function (v) {
      var s = SCN.filter(function (x) { return x.id === v; })[0];
      if (!s) return;
      S.sb = s.sb();
      var set = function (id, val) { var el = document.getElementById(id); if (el) el.value = val; };
      set("sb-late", Math.round(S.sb.late)); set("sb-od", S.sb.od); set("sb-amt", S.sb.amt);
      sbPaint(); save();
    },
    lang: function (v) { S.lang = v === "hi" ? "hi" : "en"; save(); rerender(); },
    reason: function (v) { S.reason = S.reason === +v ? null : +v; save(); rerender(); },
    "ship-instead": function () { S.move = { k: "ship", a: S.move.a }; S.reason = null; save(); rerender(); },
    approve: function () {
      var k = S.move.k, a = S.move.a, ovk = overrideKind(S.move);
      var reason = ovk && S.reason !== null ? REASONS[ovk][S.reason] : null;
      S.dec = { k: k, a: a, kind: ovk, reason: reason };
      S.out = null;
      seenT = {};
      log("Owner", (ovk ? "Changed the suggestion: " : "Approved: ") + moveName(k, a).toLowerCase(),
        O.id + " for " + B.name + ", " + rs(O.amount) + "." + (reason ? " Reason: \u201c" + reason + "\u201d." : ovk ? " No reason given." : ""), DAY + ", 10:55");
      if (k === "adv") log("Dispatch Gate", "Payment Link sent on WhatsApp", LINK_ID + " for " + rs(advAmt(a)) + ", expires " + EXPIRES_TXT + ".", DAY + ", 10:55");
      else if (k === "hold") log("Dispatch Gate", "Order held, buyer told", "Payment Link for #" + OVD.no + ", " + rs(OVD.outstanding) + ".", DAY + ", 10:55");
      save(); rerender();
      window.scrollTo(0, 0);
    },
    sim: function (v) {
      if (!S.dec || !SIM[v]) return;
      S.out = v;
      var x = SIM[v]();
      log(x[0], x[1], x[2], x[3]);
      save(); rerender();
      showLane();
    },
    undo: function () {
      if (!S.dec) return;
      if ((S.dec.k === "adv" || S.dec.k === "hold") && !S.out) log("Owner", "Cancelled the Payment Link", "Cancelled before payment. Back to the card.", DAY + ", 10:57");
      else log("Owner", "Reopened the card", "Trying another move.", DAY + ", 10:57");
      S.dec = null; S.out = null; S.reason = null; seenT = {};
      quietLane = true; // goods never travel back through the gate: the bale simply reappears at it
      save(); rerender();
    },
    limits: function (v) {
      S.limits = v || null;
      if (v === "approved") log("Owner", "Approved the Sunday re-grade", RG.length + " limits: " + RAISES.length + " raised, " + CUTS.length + " cut.", F.dateShort(NEXT_SUN) + ", 09:15");
      else if (v === "kept") log("Owner", "Kept the current limits", "The re-grade stays in the log.", F.dateShort(NEXT_SUN) + ", 09:15");
      else log("Owner", "Undid the limit decision", "", F.dateShort(NEXT_SUN) + ", 09:16");
      save(); rerender();
    },
    view: function (v) { if (PERMS[v]) { S.view = v; save(); rerender(); } },
    kill: function () {
      S.off = !S.off;
      if (S.off) S.on = true;
      log("Owner", S.off ? "Switched Dispatch Gate off" : "Switched Dispatch Gate back on", S.off ? "All orders follow the usual process." : "Cards start again from the next order.", DAY + ", 11:02");
      save(); rerender();
    },
    "nc-reset": function () {
      S.nc = O.reasons[2];
      var el = document.getElementById("nc");
      if (el) el.value = S.nc;
      save(); ncPaint();
    }
  };

  document.addEventListener("click", function (e) {
    var el = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!el || el.disabled) return;
    var fn = ACT[el.getAttribute("data-act")];
    if (!fn) return;
    e.preventDefault();
    fn(el.getAttribute("data-v"));
  });
  document.addEventListener("input", function (e) {
    var t = e.target, k = t.getAttribute ? t.getAttribute("data-in") : null;
    if (!k) return;
    if (k === "sb-late") { S.sb.late = +t.value; sbPaint(); }
    else if (k === "sb-od") { S.sb.od = +t.value; sbPaint(); }
    else if (k === "sb-amt") { S.sb.amt = +t.value; sbPaint(); }
    else if (k === "adv") {
      var v = snapAdv(+t.value);
      if (+t.value !== v) t.value = v;
      S.move = { k: "adv", a: v / 100 }; S.reason = null; movePaint();
    }
    else if (k === "nc") { S.nc = t.value; ncPaint(); }
    else return;
    save();
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.name === "move") {
      S.move = { k: t.value, a: S.move.a };
      S.reason = null; save();
      if (document.getElementById("obar")) movePaint(); else rerender();
    } else if (t.getAttribute && t.getAttribute("data-in") === "confirm") {
      // A tick by hand is the owner's, and the demo stops ticking for them.
      S.confirmed = t.checked; S.cby = t.checked ? "owner" : null; S.tickDone = true; stopTick();
      if (t.checked) log("Owner", "Confirmed the amount", rs(O.amount) + " for " + O.id + ".", DAY + ", 10:53");
      save(); rerender();
    } else if (t.getAttribute && t.getAttribute("data-in") === "nc") {
      var res = E.numberCheck(S.nc, O.tokens);
      if (res.bad) log("Dispatch Gate", "Number check blocked a reason", res.bad + " number" + (res.bad > 1 ? "s" : "") + " not in the ledger. A template was shown instead.", DAY + ", 11:05");
    }
  });
  document.addEventListener("keydown", function (e) {
    var t = e.target;
    // The advance handle steps between the advances the agent prices, not every 10%.
    if (t && t.classList && t.classList.contains("ob-range")) {
      var i = ADV.indexOf(snapAdv(+t.value)), n = i;
      if (e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "PageUp") n = Math.min(ADV.length - 1, i + 1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "PageDown") n = Math.max(0, i - 1);
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = ADV.length - 1;
      else return;
      e.preventDefault();
      t.value = ADV[n];
      t.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    var tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(at() + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(at() - 1); }
  });
  // Pointing at a field or a signal lights up where it came from.
  function point(e, on) {
    var t = e.target.closest ? e.target.closest("[data-f],[data-hl]") : null;
    if (!t || !$page.contains(t)) return;
    var f = t.getAttribute("data-f"), h = t.getAttribute("data-hl");
    if (f) { if (on) $page.setAttribute("data-show-f", f); else $page.removeAttribute("data-show-f"); }
    if (h) { if (on) $page.setAttribute("data-show", h); else $page.removeAttribute("data-show"); }
  }
  $page.addEventListener("mouseover", function (e) { point(e, true); });
  $page.addEventListener("mouseout", function (e) { point(e, false); });
  $page.addEventListener("focusin", function (e) { point(e, true); });
  $page.addEventListener("focusout", function (e) { point(e, false); });
  window.addEventListener("hashchange", render);
  render();
})();
