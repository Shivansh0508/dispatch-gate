/* Dispatch Gate scoring and pricing.
   A line-by-line port of model/build.py: transform(), Model.p(), option_values() and recommend().
   tools/parity.js checks that this file gives the same risk and the same suggestion as Python for every order. */
(function (root) {
  "use strict";

  var clip = function (x, lo, hi) { return Math.min(Math.max(x, lo), hi); };
  var MOVES = ["ship", "adv20", "adv30", "adv50", "adv100", "less", "hold"];

  function transform(raw, amount, M) {
    var mb = raw.median_bill;
    var rate = raw.dalal_rate;
    return [
      clip(raw.late_long, -15, 120) / 30,
      clip(raw.late_recent - raw.late_long, -60, 90) / 30,
      Math.log1p(clip(raw.overdue_amt / mb, 0, 20)),
      Math.log((raw.billed_90 + mb) / (raw.paid_90 + mb)),
      Math.log((raw.open_amt + mb) / (raw.expected_open + mb)),
      Math.log(clip(amount / mb, 0.2, 4)),
      raw.is_new ? 1 : 0,
      raw.is_new * (Math.log(rate / (1 - rate)) - M.prior_logit),
      raw.is_new * Math.log1p(raw.dalal_new45),
      raw.gst_young ? 1 : 0,
      raw.part_share
    ];
  }

  function contributions(raw, amount, M) {
    var x = transform(raw, amount, M);
    return x.map(function (v, i) { return ((v - M.mean[i]) / M.std[i]) * M.coef[i]; });
  }

  function prob(raw, amount, M) {
    var c = contributions(raw, amount, M);
    var s = M.b0;
    for (var i = 0; i < c.length; i++) s += c[i];
    return 1 / (1 + Math.exp(-s));
  }

  function qOf(a, P) { return clip(P.q20 * (1 - (a - 0.2) * P.q_slope), 0, 1); }

  function expectedDays(raw, terms, avgLate) {
    var lateness = raw.is_new ? avgLate : 0.6 * raw.late_recent + 0.4 * raw.late_long;
    return terms + Math.max(0, lateness);
  }

  function hasFloor(raw) { return raw.is_new && raw.dalal_known === 0; }

  /* The expected profit of each move, in rupees, after the risk of not being paid and the cost of waiting.
     opts.advance and opts.less price one extra custom advance or quantity for the sliders. */
  function optionValues(raw, amount, terms, P, M, avgLate, opts) {
    opts = opts || {};
    var m = P.margin, r = P.recovery, c = P.cost_month;
    var D = expectedDays(raw, terms, avgLate);
    var carry = c * D / 30;
    var floor = hasFloor(raw) ? P.unknown_floor : 0;
    var risk = function (x) { return Math.max(prob(raw, x, M), floor); };

    var pA = risk(amount);
    var out = { ship: { value: amount * (m - pA * (1 - r) - carry), p: pA, p_model: prob(raw, amount, M), floor: floor } };
    var advance = function (a) {
      var pc = risk((1 - a) * amount);
      var q = qOf(a, P);
      return { value: q * amount * (m - (1 - a) * (pc * (1 - r) + carry)), p: pc, q: q, a: a,
               advance: Math.round(a * amount / 100) * 100 };
    };
    P.advances.forEach(function (a) { out["adv" + Math.round(a * 100)] = advance(a); });
    var less = function (b) {
      var pb = risk(b * amount);
      return { value: P.s_less * b * amount * (m - pb * (1 - r) - carry), p: pb, frac: b };
    };
    out.less = less(P.less_frac);
    if (raw.overdue_amt > 1) {
      var after = Object.assign({}, raw, { overdue_amt: 0, paid_90: raw.paid_90 + raw.overdue_amt });
      var pAfter = prob(after, amount, M);
      var pNow = prob(raw, raw.median_bill, M);
      var vAfter = amount * (m - pAfter * (1 - r) - carry);
      out.hold = { value: (1 - pNow) * (1 - P.walk) * (vAfter + raw.overdue_amt * c), p: pAfter, p_clear: 1 - pNow };
    }
    var custom = {};
    if (opts.advance != null) custom.advance = advance(opts.advance);
    if (opts.less != null) custom.less = less(opts.less);
    return { vals: out, days: D, custom: custom };
  }

  function recommend(vals, raw, amount, limit, P) {
    var best = null;
    Object.keys(vals).forEach(function (k) { if (best === null || vals[k].value > vals[best].value) best = k; });
    var gain = vals[best].value - vals.ship.value;
    if (best !== "ship" && gain < P.interrupt_rs) { best = "ship"; gain = 0; }
    var over = raw.open_amt + amount > limit;
    var interrupt = (best !== "ship" && gain >= P.interrupt_rs) || over || !raw.gst_active;
    return { best: best, gain: gain, over: over, interrupt: interrupt };
  }

  /* Everything a decision card needs, from one order and the current settings. */
  function decide(order, limit, P, M, avgLate, opts) {
    var ov = optionValues(order.raw, order.amount, order.terms, P, M, avgLate, opts);
    ((opts && opts.exclude) || []).forEach(function (k) { delete ov.vals[k]; });   // e.g. the never-hold list
    var rec = recommend(ov.vals, order.raw, order.amount, limit, P);
    var bestAdv = ["adv20", "adv30", "adv50", "adv100"].reduce(function (a, k) {
      return ov.vals[k].value > ov.vals[a].value ? k : a;
    }, "adv20");
    return {
      vals: ov.vals, days: ov.days, custom: ov.custom, best: rec.best, gain: rec.gain, over: rec.over,
      interrupt: rec.interrupt, bestAdvance: ov.vals[bestAdv].a, p: ov.vals.ship.p, pModel: ov.vals.ship.p_model,
      floor: ov.vals.ship.floor,
      why: [
        rec.best !== "ship" && rec.gain >= P.interrupt_rs ? "value" : null,
        rec.over ? "limit" : null,
        !order.raw.gst_active ? "gst" : null,
        ov.vals.ship.floor > 0 ? "floor" : null
      ].filter(Boolean)
    };
  }

  function grade(p) { return p < 0.04 ? "A" : p < 0.10 ? "B" : p < 0.20 ? "C" : "D"; }

  /* ---------------------------------------------------------------- formatting */

  function inr(x) {
    var n = Math.round(Math.abs(x));
    var s = String(n);
    if (s.length > 3) {
      var head = s.slice(0, -3), tail = s.slice(-3), parts = [];
      while (head.length > 2) { parts.unshift(head.slice(-2)); head = head.slice(0, -2); }
      if (head) parts.unshift(head);
      s = parts.concat([tail]).join(",");
    }
    return (x < 0 && n !== 0 ? "\u2212" : "") + s;
  }
  function rs(x) { return (x < 0 && Math.round(Math.abs(x)) !== 0 ? "\u2212\u20b9" : "\u20b9") + inr(Math.abs(x)); }
  function signedRs(x) { return (x > 0.5 ? "+" : "") + rs(x); }
  function lakh(x, digits) {
    var d = digits == null ? 1 : digits;
    var v = Math.abs(x) / 1e5;
    return (x < 0 ? "\u2212" : "") + "\u20b9" + v.toFixed(d).replace(/\.0+$/, "") + " lakh";
  }
  function pct(p, digits) {
    var v = p * 100;
    if (digits == null) digits = v < 10 && v > 0 && Math.round(v) !== v ? (v < 1 ? 1 : 0) : 0;
    return v.toFixed(digits) + "%";
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function parseDate(iso) { var p = iso.slice(0, 10).split("-").map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2])); }
  function dateShort(iso) { var d = parseDate(iso); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()]; }
  function dateLong(iso) { var d = parseDate(iso); return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function dateDay(iso) { var d = parseDate(iso); return DAYS[d.getUTCDay()] + ", " + d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function monthYear(iso) { var d = parseDate(iso); return MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear(); }
  function addDays(iso, n) { var d = parseDate(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }

  /* ---------------------------------------------------------------- the number check
     Every number in a sentence must be one of the facts recorded when the sentence was written.
     Returns the sentence split into parts, with each number marked ok or not. */
  var NUM = /\d[\d,]*(?:\.\d+)?/g;
  function numberCheck(text, tokens) {
    var set = {}; (tokens || []).forEach(function (t) { set[String(t)] = true; });
    var parts = [], last = 0, m, ok = 0, bad = 0;
    NUM.lastIndex = 0;
    while ((m = NUM.exec(text)) !== null) {
      var tok = m[0].replace(/,$/, "");
      if (m.index > last) parts.push({ text: text.slice(last, m.index) });
      var good = !!set[tok];
      if (good) ok++; else bad++;
      parts.push({ text: tok, num: true, ok: good });
      last = m.index + tok.length;
    }
    if (last < text.length) parts.push({ text: text.slice(last) });
    return { parts: parts, ok: ok, bad: bad };
  }

  root.CGEngine = {
    MOVES: MOVES, transform: transform, contributions: contributions, prob: prob, qOf: qOf,
    expectedDays: expectedDays, optionValues: optionValues, recommend: recommend, decide: decide, grade: grade,
    hasFloor: hasFloor,
    fmt: { inr: inr, rs: rs, signedRs: signedRs, lakh: lakh, pct: pct, dateShort: dateShort, dateLong: dateLong,
           dateDay: dateDay, monthYear: monthYear, addDays: addDays, daysBetween: daysBetween, parseDate: parseDate },
    numberCheck: numberCheck
  };
})(typeof window !== "undefined" ? window : globalThis);
