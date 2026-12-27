/* Checks that js/engine.js gives the same answers as model/build.py.
   Run: node prototype/tools/parity.js   (exits 1 on any mismatch) */
"use strict";
var fs = require("fs");
var path = require("path");
var dir = path.join(__dirname, "..", "js");
var sandbox = {};
new Function("window", fs.readFileSync(path.join(dir, "data.js"), "utf8"))(sandbox);
new Function("window", fs.readFileSync(path.join(dir, "engine.js"), "utf8"))(sandbox);
var D = sandbox.CG_DATA, E = sandbox.CGEngine;
var limits = {};
D.buyers.forEach(function (b) { limits[b.id] = b.limit; });

var orders = D.orders.concat([D.whatsapp.order]);
var worst = 0, fails = 0;
orders.forEach(function (o) {
  var r = E.decide(o, limits[o.buyer], D.params, D.model, D.model.avg_late);
  var dp = Math.abs(r.p - o.py.p);
  worst = Math.max(worst, dp);
  var valsOk = Object.keys(o.py.values).every(function (k) { return Math.abs(r.vals[k].value - o.py.values[k]) < 2; });
  var ok = dp < 1e-4 && r.best === o.py.best && r.interrupt === o.py.interrupt && valsOk &&
           JSON.stringify(r.why) === JSON.stringify(o.why);
  if (!ok) fails++;
  console.log((ok ? "ok  " : "FAIL") + "  " + o.id + "  " + o.buyer + "  p js " + r.p.toFixed(6) + " py " + o.py.p.toFixed(6) +
              "  best " + r.best + "/" + o.py.best + "  interrupt " + r.interrupt + "/" + o.py.interrupt +
              (valsOk ? "" : "  values differ: " + JSON.stringify(Object.keys(o.py.values).map(function (k) {
                return [k, Math.round(r.vals[k].value), o.py.values[k]]; }))));
});

// The buyer grades on the Buyers page use the same model at the buyer's usual bill size.
var gradeFails = 0;
D.buyers.forEach(function (b) {
  var o = orders.find(function (x) { return x.buyer === b.id; });
  if (!o) return;
  var p = E.prob(o.raw, o.raw.median_bill, D.model);
  if (E.hasFloor(o.raw)) p = Math.max(p, D.params.unknown_floor);
  if (Math.abs(p - b.p) > 1e-3) { gradeFails++; console.log("FAIL grade", b.id, p, b.p); }
});

// The number check accepts every reason as written.
var nc = 0;
orders.forEach(function (o) {
  o.reasons.forEach(function (t) { if (E.numberCheck(t, o.tokens).bad) { nc++; console.log("FAIL number check", o.id, t); } });
  if (E.numberCheck(o.change, o.change_tokens).bad) { nc++; console.log("FAIL number check", o.id, o.change); }
});
D.regrade.forEach(function (r) {
  r.reasons.forEach(function (t) { if (E.numberCheck(t, r.tokens).bad) { nc++; console.log("FAIL number check", r.buyer, t); } });
});
console.log("\nworst |p js - p py| = " + worst.toExponential(2) + "; order mismatches " + fails +
            "; grade mismatches " + gradeFails + "; number-check failures " + nc);
process.exit(fails || gradeFails || nc ? 1 : 0);
