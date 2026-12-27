"""Train the risk model on the synthetic ledger, backtest it against the trade's own rules,
and export what the prototype needs (../prototype/js/data.js).

Run:  python build.py
Everything here is synthetic. The backtest shows how the method works, not real-world results.
"""
from __future__ import annotations

import json
import math
from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score

import simulate as sim

ROOT = Path(__file__).resolve().parent
OUT_JS = ROOT.parent / "prototype" / "js" / "data.js"
OUT_RESULTS = ROOT / "results.json"

PARAMS = {
    "margin": 0.12,        # gross margin on a credit sale (assumption; N6)
    "recovery": 0.35,      # share recovered from a bad bill (assumption)
    "cost_month": 0.015,   # cost of money, 1.5% a month (C5, N1)
    "q20": 0.75,           # chance a buyer pays a 20% advance when asked (assumption; AD2)
    "q_slope": 1.0,        # bigger advances are paid less often: q(a) = q20 * (1 - (a - 0.2) * q_slope)
    "s_less": 0.90,        # chance a buyer accepts a smaller dispatch (assumption)
    "walk": 0.10,          # chance a good buyer walks away when held (assumption)
    "interrupt_rs": 2000,  # decision 2 default in SUBMISSION_PLAN.md
    "advances": [0.2, 0.3, 0.5, 1.0],   # 1.0 = full payment before dispatch
    "less_frac": 0.5,
    "p_cap": 0.15,         # re-grade: the highest risk a limit may carry
    "unknown_floor": 0.15, # a new buyer through a dalal with no record is treated as at least 15% risk (assumption)
    "buyer_ceiling": 1200000,
    "raise_max_late": 15,  # re-grade raises only for buyers who pay within 15 days of the due date (merchant setting)
}
TRAIN_CUT = date(2026, 1, 1)
TEST_FROM, TEST_TO = date(2026, 1, 1), date(2026, 6, 30)
FEATURES = ["late_long", "late_trend", "overdue_x", "credit_vs_paid", "exposure_x", "size_x",
            "is_new", "dalal_new", "burst_new", "gst_young", "part_share"]
PRIOR_LOGIT = math.log(1 / 20)      # a dalal with no record: 1 bad in 21 (the Beta(1, 19) prior)
DRIVER_GROUPS = [                   # how the card explains the score, in four plain groups
    ["Paying later than this buyer's normal", ["late_long", "late_trend", "overdue_x"]],
    ["Billing running ahead of payments", ["credit_vs_paid", "exposure_x", "part_share"]],
    ["Size of this order", ["size_x"]],
    ["New buyer: the broker's record and the GSTIN", ["is_new", "dalal_new", "burst_new", "gst_young"]],
]
FEATURE_LABELS = {
    "late_long": "Usual lateness",
    "late_trend": "Paying later than before",
    "overdue_x": "Overdue right now",
    "credit_vs_paid": "Billing outpacing payments (90 days)",
    "exposure_x": "Credit out against this buyer's usual",
    "size_x": "Order size against the usual bill",
    "is_new": "No payment history yet",
    "dalal_new": "The broker's record (new buyers only)",
    "burst_new": "Broker's burst of new buyers (new buyers only)",
    "gst_young": "GSTIN under a year old",
    "part_share": "Paying in pieces",
}


# ---------------------------------------------------------------- formatting helpers

def inr(x: float) -> str:
    """Indian digit grouping: 320000 -> 3,20,000."""
    s = str(int(round(x)))
    neg = s.startswith("-")
    s = s.lstrip("-")
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        s = ",".join(parts + [tail])
    return ("-" if neg else "") + s


def iso(d):
    return d.isoformat() if d else None


class Facts:
    """Records every number written into a reason, so the prototype can check them (the number check)."""

    def __init__(self):
        self.tokens = set()

    def n(self, v) -> str:
        s = str(v)
        self.tokens.add(s)
        return s

    def rs(self, v) -> str:
        s = inr(v)
        self.tokens.add(s)
        return "₹" + s

    def bill(self, no) -> str:
        self.tokens.add(str(no))
        return f"#{no}"


# ---------------------------------------------------------------- ledger and features

class Ledger:
    def __init__(self, world):
        self.buyers = {b.id: b for b in world["buyers"]}
        self.bills = world["bills"]
        self.dalals = {d["id"]: d for d in world["dalals"]}
        self.by_buyer = defaultdict(list)
        for x in self.bills:
            self.by_buyer[x.buyer].append(x)
        for v in self.by_buyer.values():
            v.sort(key=lambda x: x.date)
        self.median_all = float(np.median([x.amount for x in self.bills]))
        per = defaultdict(list)
        for x in self.bills:
            per[self.buyers[x.buyer].dalal].append((x.known_at, 1 if x.bad else 0))
        self.dalal_known = {}
        for dl, rows in per.items():
            rows.sort()
            self.dalal_known[dl] = ([r[0] for r in rows], np.cumsum([r[1] for r in rows]).tolist())
        self.dalal_since = defaultdict(list)
        for b in self.buyers.values():
            self.dalal_since[b.dalal].append((b.since, b.id))

    def dalal_stats(self, dalal, t, exclude=None):
        dates, cum = self.dalal_known.get(dalal, ([], []))
        n = bisect_right(dates, t)
        bad = cum[n - 1] if n else 0
        new45 = sum(1 for s, bid in self.dalal_since.get(dalal, [])
                    if t - timedelta(days=45) <= s < t and bid != exclude)
        return (bad + 1) / (n + 20), n, bad, new45

    def raw(self, bid, t, amount=None):
        b = self.buyers[bid]
        hist = [x for x in self.by_buyer.get(bid, []) if x.date < t]
        late, overdue, unpaid_flags = [], [], []
        overdue_amt = open_amt = open_not_due = 0.0
        oldest_unpaid = 0
        for x in hist:
            out = x.amount - x.paid_by(t)
            if out <= 1:
                late.append((x.settled_on() - x.due).days)
                unpaid_flags.append(False)
            else:
                open_amt += out
                oldest_unpaid = max(oldest_unpaid, (t - x.date).days)
                if t > x.due:
                    late.append((t - x.due).days)
                    unpaid_flags.append(True)
                    overdue_amt += out
                    overdue.append((x.no, out, (t - x.due).days, x.date))
                else:
                    open_not_due += out
        median_bill = float(np.median([x.amount for x in hist])) if hist else self.median_all
        t90 = t - timedelta(days=90)
        base_monthly = sum(x.amount for x in hist if t - timedelta(days=240) <= x.date < t - timedelta(days=60)) / 6
        late_long_now = float(np.mean(late[:-3])) if len(late) > 3 else (float(np.mean(late[-3:])) if late else 0.0)
        expected_open = base_monthly * (b.terms + max(0.0, late_long_now)) / 30
        recs = sorted(((d, a, x.amount) for x in hist for d, a in x.receipts if d <= t), key=lambda r: r[0])[-5:]
        rate, n_known, bad_known, new45 = self.dalal_stats(b.dalal, t, exclude=bid)
        return {
            "late_recent": float(np.mean(late[-3:])) if late else 0.0,
            "late_long": float(np.mean(late[:-3])) if len(late) > 3 else (float(np.mean(late[-3:])) if late else 0.0),
            "late_last3": late[-3:],
            "late_flags": unpaid_flags[-3:],
            "overdue_amt": overdue_amt,
            "overdue": overdue,
            "open_amt": open_amt,
            "open_not_due": open_not_due,
            "expected_open": expected_open,
            "oldest_unpaid_days": oldest_unpaid,
            "median_bill": median_bill,
            "billed_90": float(sum(x.amount for x in hist if x.date >= t90)),
            "paid_90": float(sum(a for x in hist for d, a in x.receipts if t90 <= d <= t)),
            "part_share": (sum(1 for d, a, amt in recs if a < amt - 1) / len(recs)) if recs else 0.0,
            "tenure_m": max(0, (t - b.since).days) / 30.44,
            "is_new": 0 if late else 1,
            "dalal_rate": rate,
            "dalal_known": n_known,
            "dalal_bad": bad_known,
            "dalal_new45": new45,
            "gst_young": 1 if (t - b.gst_reg).days < 365 else 0,
            "gst_active": 0 if (b.gst_cancel and b.gst_cancel <= t) else 1,
            "terms": b.terms,
            "n_bills": len(hist),
        }


def transform(raw, amount):
    mb = raw["median_bill"]
    return [
        min(max(raw["late_long"], -15), 120) / 30,
        min(max(raw["late_recent"] - raw["late_long"], -60), 90) / 30,
        math.log1p(min(max(raw["overdue_amt"] / mb, 0), 20)),
        math.log((raw["billed_90"] + mb) / (raw["paid_90"] + mb)),
        math.log((raw["open_amt"] + mb) / (raw["expected_open"] + mb)),
        math.log(min(max(amount / mb, 0.2), 4)),
        float(raw["is_new"]),
        raw["is_new"] * (math.log(raw["dalal_rate"] / (1 - raw["dalal_rate"])) - PRIOR_LOGIT),
        raw["is_new"] * math.log1p(raw["dalal_new45"]),
        float(raw["gst_young"]),
        raw["part_share"],
    ]


class Model:
    def __init__(self, X, y, C=0.5):
        X = np.asarray(X, dtype=float)
        self.mean = X.mean(0)
        self.std = X.std(0)
        self.std[self.std < 1e-9] = 1.0
        lr = LogisticRegression(C=C, max_iter=5000).fit((X - self.mean) / self.std, y)
        self.coef = lr.coef_[0]
        self.b0 = float(lr.intercept_[0])

    def p(self, raw, amount):
        z = (np.asarray(transform(raw, amount)) - self.mean) / self.std
        return 1.0 / (1.0 + math.exp(-(self.b0 + float(z @ self.coef))))

    def contributions(self, raw, amount):
        z = (np.asarray(transform(raw, amount)) - self.mean) / self.std
        return (z * self.coef).tolist()

    def export(self):
        return {"features": FEATURES, "labels": FEATURE_LABELS, "groups": DRIVER_GROUPS, "prior_logit": PRIOR_LOGIT,
                "mean": self.mean.round(6).tolist(),
                "std": self.std.round(6).tolist(), "coef": self.coef.round(6).tolist(), "b0": round(self.b0, 6)}


def train(ledger, cut):
    rows = [x for x in ledger.bills if x.known_at <= cut]
    X = [transform(ledger.raw(x.buyer, x.date), x.amount) for x in rows]
    y = [1 if x.bad else 0 for x in rows]
    return Model(X, y), len(rows), sum(y)


# ---------------------------------------------------------------- pricing the moves (SPEC.md section 6)

def q_of(a, P):
    return max(0.0, min(1.0, P["q20"] * (1 - (a - 0.2) * P["q_slope"])))


def expected_days(raw, terms, avg_late):
    lateness = avg_late if raw["is_new"] else 0.6 * raw["late_recent"] + 0.4 * raw["late_long"]
    return terms + max(0.0, lateness)


def option_values(model, raw, amount, terms, P, avg_late):
    m, r, c = P["margin"], P["recovery"], P["cost_month"]
    D = expected_days(raw, terms, avg_late)
    carry = c * D / 30
    floor = P["unknown_floor"] if (raw["is_new"] and raw["dalal_known"] == 0) else 0.0

    def risk(x):
        return max(model.p(raw, x), floor)

    pA = risk(amount)
    out = {"ship": {"value": amount * (m - pA * (1 - r) - carry), "p": pA, "p_model": model.p(raw, amount),
                    "floor": floor}}
    for a in P["advances"]:
        pc = risk((1 - a) * amount)
        q = q_of(a, P)
        out[f"adv{int(a * 100)}"] = {"value": q * amount * (m - (1 - a) * (pc * (1 - r) + carry)),
                                     "p": pc, "q": q, "advance": round(a * amount, -2)}
    b = P["less_frac"]
    pb = risk(b * amount)
    out["less"] = {"value": P["s_less"] * b * amount * (m - pb * (1 - r) - carry), "p": pb, "frac": b}
    if raw["overdue_amt"] > 1:
        after = dict(raw, overdue_amt=0.0, paid_90=raw["paid_90"] + raw["overdue_amt"])
        p_after = model.p(after, amount)
        p_now = model.p(raw, raw["median_bill"])
        v_after = amount * (m - p_after * (1 - r) - carry)
        out["hold"] = {"value": (1 - p_now) * (1 - P["walk"]) * (v_after + raw["overdue_amt"] * c),
                       "p": p_after, "p_clear": 1 - p_now}
    return out, D


def recommend(vals, raw, amount, limit, P):
    best = max(vals, key=lambda k: vals[k]["value"])
    gain = vals[best]["value"] - vals["ship"]["value"]
    if best != "ship" and gain < P["interrupt_rs"]:     # not worth the friction: keep usual terms
        best, gain = "ship", 0.0
    over = raw["open_amt"] + amount > limit
    interrupt = (best != "ship" and gain >= P["interrupt_rs"]) or over or not raw["gst_active"]
    return best, gain, over, interrupt


# ---------------------------------------------------------------- backtest

def realized(x, P, frac=1.0, credit_share=1.0):
    """Profit actually earned by shipping a share of bill x, with credit_share of it on credit."""
    m, r, c = P["margin"], P["recovery"], P["cost_month"]
    A = x.amount * frac
    if not x.bad:
        days = (x.settled_on() - x.date).days
        return A * (m - credit_share * c * days / 30)
    return A * (m - credit_share * ((1 - r) + c * (x.terms + 90) / 30))


def realized_move(move, x, raw, P, ledger):
    if move == "ship":
        return realized(x, P), (x.amount if x.bad else 0.0), 0.0
    if move.startswith("adv"):
        a = int(move[3:]) / 100
        q = q_of(a, P)
        lost_good = 0.0 if x.bad else (1 - q) * x.amount
        return q * realized(x, P, credit_share=1 - a), (q * (1 - a) * x.amount if x.bad else 0.0), lost_good
    if move == "less":
        b, s = P["less_frac"], P["s_less"]
        return s * realized(x, P, frac=b), (s * b * x.amount if x.bad else 0.0), (0.0 if x.bad else (1 - s * b) * x.amount)
    if move == "hold":
        olds = [o for o in ledger.by_buyer[x.buyer] if o.no in {n for n, *_ in raw["overdue"]}]
        clears = all(o.settled_on() is not None for o in olds)
        if not clears:
            return 0.0, 0.0, (0.0 if x.bad else x.amount)
        w = P["walk"]
        v = (1 - w) * (realized(x, P) + raw["overdue_amt"] * P["cost_month"])
        return v, ((1 - w) * x.amount if x.bad else 0.0), (0.0 if x.bad else w * x.amount)
    raise ValueError(move)


def backtest(ledger, model, P, avg_late):
    test = [x for x in ledger.bills if TEST_FROM <= x.date <= TEST_TO and x.known_at <= sim.TODAY]
    pol = {k: {"margin": 0.0, "bad_shipped": 0.0, "good_lost": 0.0, "shipped": 0.0, "cards": 0,
               "cards_value": 0, "cards_limit": 0}
           for k in ("ship_all", "tally", "sixty", "gate")}
    preds, labels, cases = [], [], []
    for x in test:
        b = ledger.buyers[x.buyer]
        raw = ledger.raw(x.buyer, x.date)
        vals, _ = option_values(model, raw, x.amount, x.terms, P, avg_late)
        best, gain, over, interrupt = recommend(vals, raw, x.amount, b.limit, P)
        preds.append(vals["ship"]["p"])
        labels.append(1 if x.bad else 0)
        ship_v = realized(x, P)
        tally_ok = raw["open_amt"] + x.amount <= b.limit
        sixty_ok = raw["oldest_unpaid_days"] <= 60
        for k, ok in (("ship_all", True), ("tally", tally_ok), ("sixty", sixty_ok)):
            if ok:
                pol[k]["margin"] += ship_v
                pol[k]["shipped"] += x.amount
                pol[k]["bad_shipped"] += x.amount if x.bad else 0.0
            elif not x.bad:
                pol[k]["good_lost"] += x.amount
        v, bad_amt, lost = realized_move(best, x, raw, P, ledger)
        g = pol["gate"]
        g["margin"] += v
        g["bad_shipped"] += bad_amt
        g["good_lost"] += lost
        g["cards"] += 1 if interrupt else 0
        g["cards_value"] += 1 if best != "ship" else 0          # the gate suggests a different move
        g["cards_limit"] += 1 if (best == "ship" and over) else 0  # Tally would stop it; the gate says it is safe
        cases.append({"bill": x, "buyer": b, "raw": raw, "best": best, "vals": vals, "interrupt": interrupt,
                      "tally_ok": tally_ok, "sixty_ok": sixty_ok, "bad": x.bad, "gate_value": v, "ship_value": ship_v})
    preds, labels = np.array(preds), np.array(labels)
    order = np.argsort(preds)
    calib = []
    for chunk in np.array_split(order, 5):
        calib.append({"p_mean": round(float(preds[chunk].mean()), 4), "rate": round(float(labels[chunk].mean()), 4),
                      "n": int(len(chunk))})
    metrics = {
        "n_test": int(len(test)), "bad_test": int(labels.sum()),
        "auc": round(float(roc_auc_score(labels, preds)), 3) if 0 < labels.sum() < len(labels) else None,
        "brier": round(float(brier_score_loss(labels, preds)), 4),
        "calibration": calib,
    }
    del pol["gate"]["shipped"]   # the gate's moves ship part orders and advances; its result is the margin, not one shipped figure
    return pol, metrics, cases


def pick_cases(cases):
    """One order the Tally rule ships that went bad, and one it blocks that was paid."""
    a = [c for c in cases if c["tally_ok"] and c["bad"] and c["best"] != "ship" and c["interrupt"]]
    b = [c for c in cases if not c["tally_ok"] and not c["bad"] and c["best"] == "ship"]
    out = []
    for kind, pool in (("rule_ships_bad", a), ("rule_blocks_good", b)):
        if not pool:
            continue
        c = max(pool, key=lambda c: c["bill"].amount)
        x, buyer, raw = c["bill"], c["buyer"], c["raw"]
        out.append({
            "kind": kind, "buyer": buyer.name, "city": buyer.city, "bill_no": x.no, "date": iso(x.date),
            "amount": x.amount, "limit": buyer.limit, "open": round(raw["open_amt"]),
            "rule": "Ships: within the Tally limit" if c["tally_ok"] else "Blocks: over the Tally limit",
            "gate": c["best"], "p": round(c["vals"]["ship"]["p"], 4),
            "late_recent": round(raw["late_recent"], 1), "late_long": round(raw["late_long"], 1),
            "outcome": ("Not paid 90 days after the due date" if c["bad"]
                        else f"Paid {max(0, (x.settled_on() - x.due).days)} days after the due date"),
            "rule_value": round(c["ship_value"] if c["tally_ok"] else 0.0),
            "gate_value": round(c["gate_value"]),
        })
    return out


# ---------------------------------------------------------------- today's orders, reasons and the re-grade

def after_due(f, avg):
    """'on average 3 days after the due date', with the number recorded for the number check."""
    if avg <= 0:
        return "on average by the due date"
    return f"on average {f.n(avg)} day{'s' if avg != 1 else ''} after the due date"


WORDS = {1: "one", 2: "two", 3: "three"}


def join_and(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def last_bills(f, raw):
    """'Of the last 3 bills, two were paid 14 and 5 days late, and one is 27 days overdue and unpaid.'"""
    vals = [int(v) for v in raw["late_last3"]]
    flags = list(raw["late_flags"])
    paid = [v for v, u in zip(vals, flags) if not u]
    unpaid = [v for v, u in zip(vals, flags) if u]

    def paid_txt(xs):
        if all(v > 0 for v in xs):
            return f"paid {join_and([f.n(v) for v in xs])} days late"
        return "paid " + join_and(["on time" if v <= 0 else f"{f.n(v)} days late" for v in xs])

    n = len(vals)
    if not unpaid:
        return f"The last {f.n(n)} bills were {paid_txt(paid)}."
    if not paid:
        return f"The last {f.n(n)} bills are all unpaid: {join_and([f.n(v) for v in unpaid])} days overdue."
    return (f"Of the last {f.n(n)} bills, {WORDS[len(paid)]} {'was' if len(paid) == 1 else 'were'} {paid_txt(paid)}, "
            f"and {WORDS[len(unpaid)]} {'is' if len(unpaid) == 1 else 'are'} "
            f"{join_and([f.n(v) for v in unpaid])} days overdue and unpaid.")


def grade(p):
    return "A" if p < 0.04 else "B" if p < 0.10 else "C" if p < 0.20 else "D"


def reasons_for(ledger, bid, raw, amount, order_terms):
    b = ledger.buyers[bid]
    f = Facts()
    out = []
    hist = [x for x in ledger.by_buyer.get(bid, []) if x.date < sim.TODAY]
    dalal = ledger.dalals[b.dalal]["name"]
    if raw["is_new"]:
        if not hist:
            out.append("New buyer: no bills with you yet.")
        else:
            out.append(f"Only {f.n(len(hist))} bill so far, and it isn't due yet." if len(hist) == 1
                       else f"{f.n(len(hist))} bills so far, none due yet.")
    else:
        lead = 0
        for x in hist:
            s = x.settled_on()
            if s and s <= sim.TODAY and (s - x.due).days <= 10:
                lead += 1
            else:
                break
        last3 = [int(v) for v in raw["late_last3"]]
        if raw["late_recent"] > 10 and lead >= 3:
            out.append(f"Paid its first {f.n(lead)} bills within {f.n(10)} days of the due date. {last_bills(f, raw)}")
        elif raw["late_recent"] <= 10:
            settled = [x for x in hist if x.settled_on() and x.settled_on() <= sim.TODAY]
            if settled:
                avg = round(float(np.mean([(x.settled_on() - x.due).days for x in settled])))
                out.append(f"Paid all {f.n(len(settled))} settled bills, {after_due(f, avg)}.")
    if raw["overdue"]:
        nos = [o[0] for o in raw["overdue"]]
        bills_txt = " and ".join(f.bill(n) for n in nos) if len(nos) <= 2 else f"{f.n(len(nos))} bills"
        out.append(f"{f.rs(raw['overdue_amt'])} is overdue on {bills_txt}.")
    if raw["billed_90"] > 1.3 * raw["paid_90"] and raw["billed_90"] > 0 and not raw["is_new"]:
        out.append(f"Billed {f.rs(raw['billed_90'])} in the last {f.n(90)} days, paid {f.rs(raw['paid_90'])}.")
    ratio = amount / raw["median_bill"]
    if hist and ratio >= 1.6:
        out.append(f"This order ({f.rs(amount)}) is {f.n(round(ratio, 1))}× the usual bill ({f.rs(raw['median_bill'])}).")
    elif not hist and ratio >= 1.6:
        out.append(f"First order of {f.rs(amount)} is {f.n(round(ratio, 1))}× your usual bill ({f.rs(raw['median_bill'])}).")
    if order_terms and order_terms != b.terms:
        out.append(f"Asks for {f.n(order_terms)} days; this buyer's usual terms are {f.n(b.terms)} days.")
    if raw["gst_young"]:
        months_old = int((sim.TODAY - b.gst_reg).days / 30.44)
        out.append(f"GSTIN registered {f.n(months_old)} months ago.")
    if not raw["gst_active"]:
        out.append("GSTIN is no longer active.")
    dalal_buyers = [x for x in ledger.buyers.values() if x.dalal == b.dalal and x.id != bid and x.since < sim.TODAY]
    if raw["dalal_known"] == 0 and not dalal_buyers:
        out.append(f"Introduced by {dalal}, a broker with no other buyers with you.")
    elif raw["is_new"]:
        late60, owed = set(), 0.0
        for x in ledger.bills:
            if ledger.buyers[x.buyer].dalal == b.dalal and x.buyer != bid:
                out_amt = x.amount - x.paid_by(sim.TODAY)
                if out_amt > 1 and (sim.TODAY - x.due).days > 60:
                    late60.add(x.buyer)
                    owed += out_amt
        if len(late60) >= 2:
            out.append(f"Introduced by {dalal}: {f.n(len(late60))} of the {f.n(len(dalal_buyers))} other buyers they "
                       f"brought owe {f.rs(owed)} that is more than {f.n(60)} days overdue.")
            if raw["dalal_new45"] >= 1:
                out.append(f"{dalal} brought {f.n(raw['dalal_new45'] + 1)} new buyers in the last {f.n(45)} days, "
                           f"including this one.")
    if raw["open_amt"] + amount > b.limit:
        out.append(f"Takes the buyer {f.rs(raw['open_amt'] + amount - b.limit)} over the Tally limit of {f.rs(b.limit)}.")
    return out, sorted(f.tokens)


def what_would_change(ledger, model, bid, raw, amount, terms, P, avg_late):
    f = Facts()
    vals0, _ = option_values(model, raw, amount, terms, P, avg_late)
    best0, _, _, _ = recommend(vals0, raw, amount, ledger.buyers[bid].limit, P)
    if best0 == "ship":
        return "Nothing about the buyer needs to change. Only the Tally limit stands in the way; see the weekly re-grade.", []
    if raw["overdue"]:
        after = dict(raw, overdue_amt=0.0, overdue=[], paid_90=raw["paid_90"] + raw["overdue_amt"])
        vals, _ = option_values(model, after, amount, terms, P, avg_late)
        best = max(vals, key=lambda k: vals[k]["value"])
        nos = " and ".join(f.bill(o[0]) for o in raw["overdue"][:2])
        if best == "ship":
            return f"Once {nos} ({f.rs(raw['overdue_amt'])}) is cleared, shipping on usual terms is the best move.", sorted(f.tokens)
        return f"Even after {nos} is cleared, an advance would still be the better move.", sorted(f.tokens)
    step = 10000
    a = int(amount // step) * step
    while a >= step:
        vals, _ = option_values(model, raw, a, terms, P, avg_late)
        if max(vals, key=lambda k: vals[k]["value"]) == "ship" and vals["ship"]["value"] > 0:
            return f"An order up to {f.rs(a)} would ship on usual terms.", sorted(f.tokens)
        a -= step
    if vals0["ship"]["floor"] > 0:
        return (f"Two bills paid on time. Until then it carries the {f.n(round(100 * P['unknown_floor']))}% starting risk "
                f"set for new buyers from a broker with no record.", sorted(f.tokens))
    return "Two bills paid on time. Until then, part of each order upfront.", sorted(f.tokens)


def regrade(ledger, model, P, avg_late, pending=None):
    pending = pending or {}
    out, slow = [], []
    t = sim.TODAY
    for b in ledger.buyers.values():
        hist = [x for x in ledger.by_buyer.get(b.id, []) if x.date < t]
        if not hist or (t - b.since).days < 180 or (t - hist[-1].date).days > 150:
            continue
        raw = ledger.raw(b.id, t)
        if not raw["gst_active"]:
            continue
        mb = raw["median_bill"]
        best_a, a = 0, 10000
        while a <= 6 * mb:
            vals, _ = option_values(model, raw, a, b.terms, P, avg_late)
            if vals["ship"]["value"] > 0 and vals["ship"]["p"] <= P["p_cap"]:
                best_a = a
            a += 10000
        room = raw["open_not_due"] + best_a
        uses = raw["open_amt"] + pending.get(b.id, 0)
        p_now = model.p(raw, mb)
        settled = [x for x in hist if x.settled_on() and x.settled_on() <= t and x.date >= t - timedelta(days=365)]
        avg = round(float(np.mean([(x.settled_on() - x.due).days for x in settled]))) if settled else 0
        if p_now < 0.10:                      # grades A and B: raise if they use the limit, at most 1.5x per review
            if uses < 0.6 * b.limit or room <= b.limit:
                continue
            if avg > P["raise_max_late"]:     # safe but slow: more credit would lock up more of the trader's cash
                slow.append({"buyer": b.id, "name": b.name, "city": b.city, "avg_late": avg, "terms": b.terms,
                             "open": round(raw["open_amt"]), "grade": grade(p_now)})
                continue
            suggested = min(P["buyer_ceiling"], 25000 * math.floor(min(room, 1.5 * b.limit) / 25000))
        else:                                 # grades C and D: cut to what the risk supports, at least a quarter
            suggested = sim.round_to(max(0.25 * b.limit, min(0.75 * b.limit, room)), 25000)
        suggested = int(suggested)
        if b.limit <= 0 or abs(suggested - b.limit) / b.limit < 0.25:
            continue
        f = Facts()
        reasons = []
        if suggested > b.limit:
            if settled:
                reasons.append(f"Paid {f.n(len(settled))} bills in the last {f.n(12)} months, {after_due(f, avg)}.")
            if not raw["overdue"]:
                reasons.append("Nothing overdue today.")
            if pending.get(b.id):
                reasons.append(f"Today's order takes them to {f.n(round(100 * uses / b.limit))}% of the limit set in Tally.")
            else:
                reasons.append(f"Owes {f.rs(raw['open_amt'])} today, {f.n(round(100 * raw['open_amt'] / b.limit))}% of the limit set in Tally.")
        else:
            if raw["late_last3"]:
                before = round(raw["late_long"])
                reasons.append(last_bills(f, raw) + (f" Before that it paid about {f.n(before)} days late on average."
                                                     if before > 0 else " Before that it paid on time."))
            if raw["overdue"]:
                reasons.append(f"{f.rs(raw['overdue_amt'])} is overdue now.")
        out.append({"buyer": b.id, "name": b.name, "city": b.city, "current": b.limit, "suggested": suggested,
                    "direction": "raise" if suggested > b.limit else "cut", "p": round(p_now, 4), "grade": grade(p_now),
                    "reasons": reasons, "tokens": sorted(f.tokens)})
    out.sort(key=lambda r: (r["buyer"] not in ("S01", "S02"), -abs(r["suggested"] - r["current"])))
    slow.sort(key=lambda r: -r["open"])
    return out[:9], slow[:4]


# ---------------------------------------------------------------- the demo's orders

ORDER_ITEMS = {
    "S01": [("Georgette printed sarees", "40 pcs"), ("Chiffon fancy sarees", "60 pcs")],
    "S02": [("Art silk wedding sarees", "80 pcs"), ("Zari-border dupattas", "120 pcs")],
    "S03": [("Dress material, cotton blend", "150 sets"), ("Printed kurti fabric", "600 m")],
    "S04": [("Satin sarees, festive", "70 pcs"), ("Lehenga choli sets", "25 sets")],
    "S06": [("Georgette printed sarees", "50 pcs")],
}
GENERIC_ITEMS = [("Georgette printed sarees", "pcs"), ("Dress material, cotton blend", "sets"),
                 ("Chiffon fancy sarees", "pcs"), ("Printed kurti fabric", "m"), ("Satin dupattas", "pcs"),
                 ("Lehenga choli sets", "sets")]


def build_order(ledger, model, P, avg_late, oid, bid, amount, terms, items, source, booked, dispatch):
    b = ledger.buyers[bid]
    raw = ledger.raw(bid, sim.TODAY)
    vals, D = option_values(model, raw, amount, terms, P, avg_late)
    best, gain, over, interrupt = recommend(vals, raw, amount, b.limit, P)
    reasons, tokens = reasons_for(ledger, bid, raw, amount, terms if terms != b.terms else None)
    change, change_tokens = what_would_change(ledger, model, bid, raw, amount, terms, P, avg_late)
    contrib = model.contributions(raw, amount)
    return {
        "id": oid, "buyer": bid, "amount": amount, "terms": terms, "items": items, "source": source,
        "booked": booked, "dispatch_by": dispatch,
        "raw": {k: (round(v, 9) if isinstance(v, float) else v) for k, v in raw.items()
                if k not in ("overdue", "late_last3", "late_flags")},
        "overdue": [{"no": n, "outstanding": round(o), "days": d, "date": iso(dt)} for n, o, d, dt in raw["overdue"]],
        "late_flags": raw["late_flags"],
        "late_last3": [int(v) for v in raw["late_last3"]],
        "why": [w for w, on in (("value", best != "ship" and gain >= P["interrupt_rs"]), ("limit", over),
                                 ("gst", not raw["gst_active"]), ("floor", vals["ship"]["floor"] > 0)) if on],
        "py": {"p": round(vals["ship"]["p"], 6), "p_model": round(vals["ship"]["p_model"], 6),
               "floor": vals["ship"]["floor"], "best": best, "gain": round(gain), "interrupt": interrupt,
               "values": {k: round(v["value"]) for k, v in vals.items()}, "days": round(D, 1)},
        "rules": {"tally_ok": raw["open_amt"] + amount <= b.limit, "limit": b.limit, "open": round(raw["open_amt"]),
                  "sixty_ok": raw["oldest_unpaid_days"] <= 60, "oldest_days": raw["oldest_unpaid_days"]},
        "reasons": reasons, "tokens": sorted(set(tokens)),
        "change": change, "change_tokens": change_tokens,
        "contrib": [round(c, 4) for c in contrib],
    }


def todays_orders(ledger, model, P, avg_late, rng):
    orders = [
        build_order(ledger, model, P, avg_late, "SO-24117", "S02", 260000, 90, ORDER_ITEMS["S02"],
                    "Phone order, typed by staff", "09:12", "2026-12-24"),
        build_order(ledger, model, P, avg_late, "SO-24118", "S03", 285000, 60, ORDER_ITEMS["S03"],
                    "WhatsApp from the broker", "09:41", "2026-12-24"),
        build_order(ledger, model, P, avg_late, "SO-24119", "S04", 195000, 60, ORDER_ITEMS["S04"],
                    "WhatsApp from the broker", "10:05", "2026-12-24"),
        build_order(ledger, model, P, avg_late, "SO-24125", "S06", 120000, 60, ORDER_ITEMS["S06"],
                    "Phone order, typed by staff", "10:39", "2026-12-24"),
    ]
    pool = []
    for b in ledger.buyers.values():
        if b.story or b.kind in ("burst", "run", "slipping") or (b.end and b.end <= sim.TODAY):
            continue
        hist = ledger.by_buyer.get(b.id, [])
        if len(hist) < 8 or (sim.TODAY - hist[-1].date).days > 60:
            continue
        pool.append(b)
    rng.shuffle(pool)
    n, k = 0, 24120
    times = ["08:48", "09:03", "09:27", "09:58", "10:16", "10:31", "10:47", "10:50"]
    for b in pool:
        raw = ledger.raw(b.id, sim.TODAY)
        amount = int(round(raw["median_bill"] * rng.uniform(0.8, 1.2), -2))
        it, unit = GENERIC_ITEMS[int(rng.integers(len(GENERIC_ITEMS)))]
        qty = int(max(10, round(amount / (2400 if unit == "pcs" else 1500 if unit == "sets" else 190), -1)))
        o = build_order(ledger, model, P, avg_late, f"SO-{k}", b.id, amount, b.terms, [(it, f"{qty} {unit}")],
                        ["Tally sales order", "Phone order, typed by staff", "WhatsApp from the broker"][n % 3],
                        times[n], "2026-12-24")
        if o["py"]["interrupt"]:
            continue
        orders.append(o)
        n += 1
        k += 1
        if n == 8:
            break
    orders.sort(key=lambda o: o["booked"])
    for i, o in enumerate(orders):
        o["id"] = f"SO-{24117 + i}"
    return orders


def export_buyers(ledger, model, P, avg_late):
    out = []
    for b in ledger.buyers.values():
        hist = ledger.by_buyer.get(b.id, [])
        if not hist and not b.story:
            continue
        raw = ledger.raw(b.id, sim.TODAY)
        p_now = model.p(raw, raw["median_bill"])
        if raw["is_new"] and raw["dalal_known"] == 0:
            p_now = max(p_now, P["unknown_floor"])
        bills = []
        for x in hist[-24:]:
            s = x.settled_on()
            paid = x.paid_by(sim.TODAY)
            if s and s <= sim.TODAY:
                status, days = "paid", (s - x.due).days
            elif sim.TODAY > x.due:
                status, days = "overdue", (sim.TODAY - x.due).days
            else:
                status, days = "open", None
            bills.append({"no": x.no, "date": iso(x.date), "amount": x.amount, "due": iso(x.due),
                          "paid_on": iso(s) if s and s <= sim.TODAY else None, "days": days, "status": status,
                          "outstanding": x.amount - paid})
        out.append({
            "id": b.id, "name": b.name, "city": b.city, "state": b.state, "dalal": b.dalal, "terms": b.terms,
            "limit": b.limit, "since": iso(b.since), "gst_reg": iso(b.gst_reg),
            "gst_status": "Cancelled" if not raw["gst_active"] else "Active",
            "p": round(p_now, 4), "grade": grade(p_now), "open": round(raw["open_amt"]),
            "overdue": round(raw["overdue_amt"]), "median_bill": round(raw["median_bill"]),
            "late_recent": round(raw["late_recent"], 1), "late_long": round(raw["late_long"], 1),
            "n_bills": len(hist), "bills": bills, "is_new": raw["is_new"],
            "active": bool(hist and (sim.TODAY - hist[-1].date).days <= 120) or b.story,
        })
    out.sort(key=lambda r: -r["open"])
    return out


def export_dalals(ledger):
    out = []
    for d in ledger.dalals.values():
        rate, n, bad, new45 = ledger.dalal_stats(d["id"], sim.TODAY)
        buyers = [b for b in ledger.buyers.values() if b.dalal == d["id"] and b.since <= sim.TODAY]
        bad_buyers = len({x.buyer for x in ledger.bills if ledger.buyers[x.buyer].dalal == d["id"]
                          and x.known_at <= sim.TODAY and x.bad})
        out.append({"id": d["id"], "name": d["name"], "since": iso(d["since"]), "buyers": len(buyers),
                    "bad_buyers": bad_buyers, "bills_known": n, "bills_bad": bad, "rate": round(rate, 4),
                    "new45": new45})
    return out


WHATSAPP = {
    "from": "Dinesh P. (broker)",
    "time": "10:52",
    "text": "Rathi Saree Kendra, Indore ka order\nGeorgette printed saree - 40 pc\nChiffon fancy saree - 60 pc\n"
            "Total approx 3,20,000\nDhara 90 din. Kal dispatch kar dena bhai",
    "fields": [
        {"key": "buyer", "label": "Buyer", "value": "Rathi Saree Kendra, Indore", "conf": 0.97,
         "note": "Matched to the ledger party"},
        {"key": "items", "label": "Items", "value": "Georgette printed sarees, 40 pcs; Chiffon fancy sarees, 60 pcs",
         "conf": 0.93, "note": ""},
        {"key": "amount", "label": "Amount", "value": "₹3,20,000", "conf": 0.71,
         "note": "The message says \u201capprox\u201d. Please confirm the amount."},
        {"key": "terms", "label": "Credit terms", "value": "90 days", "conf": 0.95,
         "note": "This buyer's usual terms are 60 days"},
        {"key": "dispatch", "label": "Dispatch", "value": "24 Dec 2026", "conf": 0.90, "note": "\"Kal\" read as tomorrow"},
        {"key": "dalal", "label": "Broker", "value": "Dinesh P.", "conf": 1.0, "note": "Sender's saved contact"},
    ],
}

AUDIT = [
    {"time": "2026-12-23T09:00", "actor": "Tally sync", "action": "Ledger synced", "detail": "{bills} bills and {receipts} receipts read. Nothing written."},
    {"time": "2026-12-22T11:05", "actor": "Gate → RazorpayX Collections", "action": "Handed over an overdue bill", "detail": "Bill sent with the buyer's grade and payment history. The gate does not chase."},
    {"time": "2026-12-21T16:40", "actor": "Razorpay webhook", "action": "payment_link.paid", "detail": "Advance of ₹31,500 received 3 h 12 min after the link was sent. Dispatch released."},
    {"time": "2026-12-21T13:28", "actor": "Owner", "action": "Approved: ship with 30% advance", "detail": "Order of ₹1,05,000. Link sent to the buyer with consent."},
    {"time": "2026-12-19T12:10", "actor": "Owner", "action": "Override: shipped on usual terms", "detail": "Card suggested a 20% advance. Reason given: \"Known family; pays after the wedding season.\""},
    {"time": "2026-12-16T18:20", "actor": "Owner", "action": "Approved last week's re-grade", "detail": "4 of 6 limit changes approved; 2 left as they were."},
]

EVIDENCE = [
    {"id": "L1–L3", "text": "Courts treat non-payment alone as a civil dispute and quash cheating cases over unpaid cloth.",
     "source": "Supreme Court, 1 May 2025; Gujarat High Court, 2 Apr 2025 and 2 Nov 2026",
     "url": "https://indiankanoon.org/doc/139653603/"},
    {"id": "C2", "text": "Buyers fall into informal grades, from 30–45 days to 90–150 days.", "source": "Patrika, 18 Dec 2023", "url": None},
    {"id": "R1", "text": "Surat Mercantile Association: sell only to traders who can pay within 60 days.",
     "source": "Loktej, 28 Dec 2025", "url": "https://www.loktej.com/article/144882/surat-textile-business-is-going-through-its-worst-phase-in"},
    {"id": "R8", "text": "Tally: the owner types a credit limit for each party; nothing adjusts itself.",
     "source": "Tally help pages", "url": "https://help.tallysolutions.com/docs/te9rel60/Advanced_Features/Advanced_Accounting_Features/Credit_Limits.htm"},
    {"id": "C5", "text": "Late-payment interest along the chain runs at about 1.5% a month.",
     "source": "Loktej, 21 Sep 2026", "url": "https://www.loktej.com/article/151899/surat-yarn-expensive-weaving-charges-remain-the-same-weavers-in"},
    {"id": "S3", "text": "FOSTTA's complaint app logged about 3,000 complaints alleging more than ₹170 crore of defaults in its first month.",
     "source": "KNN India, 22 May 2025 (association figure)", "url": "https://knnindia.co.in/news/newsdetails/sectors/textilegarmentshandicraft/surat-textile-federations-app-based-mechanism-receives-over-3000-complaints-of-payment-delays-fraud-within-one-month"},
    {"id": "K1", "text": "A buyer paid the first ₹10 lakh on time, then took ₹70 lakh of goods on 66 bills and paid nothing more.",
     "source": "DeshGujarat, 23 Oct 2024", "url": None},
    {"id": "K2", "text": "A broker agency brought 12 outstation traders who took ₹39.51 lakh of sarees on a 60-day promise.",
     "source": "DeshGujarat, 29 Aug 2026", "url": "https://deshgujarat.com/2026/08/29/surat-textile-firm-duped-of-%e2%82%b940-lakh-by-12-traders-from-tamil-nadu-andhra-pradesh-karnataka/"},
    {"id": "K5", "text": "A buyer took ₹74.78 lakh of cloth from three firms, paid ₹90,000, and his GST registration was later cancelled.",
     "source": "Gujarat Samachar, 5 Mar 2026", "url": "https://english.gujaratsamachar.com/news/gujarat/ahmedabad-cloth-trader-booked-for-74-lakh-cheating-after-bulk-purchase-on-credit-25464291869.html"},
    {"id": "S8", "text": "Nov 2026: traders reported Diwali turnover down 30–50% and outstation payments not arriving on time.",
     "source": "Loktej, 1 Nov 2026", "url": "https://www.loktej.com/article/154161/payment-crisis-in-surats-textile-business-crisis-on-the-existence"},
    {"id": "T1", "text": "The 45-day rule pushes traders to pay their small suppliers fast; traders are excluded as suppliers.",
     "source": "ClearTax", "url": "https://cleartax.in/s/section-43bh-of-income-tax-act"},
    {"id": "G9", "text": "Payment Links: fixed-amount Standard links, expiry, and paid/expired webhooks.",
     "source": "Razorpay API docs", "url": "https://razorpay.com/docs/api/payments/payment-links/create-standard.md"},
    {"id": "G3", "text": "Agent Studio guardrails: review-first, the merchant's ceiling, audit trail, kill switch.",
     "source": "Razorpay blog, 30 Mar 2026", "url": "https://razorpay.com/blog/razorpay-agent-studio-principles-guardrails-and-merchant-control/"},
]


# ---------------------------------------------------------------- main

def run_seed(seed, P):
    world = sim.simulate(seed)
    ledger = Ledger(world)
    known = [x for x in ledger.bills if x.known_at <= TRAIN_CUT]
    settled = [x for x in known if not x.bad]
    avg_late = float(np.mean([(x.settled_on() - x.due).days for x in settled])) if settled else 5.0
    model, n_rows, n_bad = train(ledger, TRAIN_CUT)
    pol, metrics, cases = backtest(ledger, model, P, avg_late)
    metrics.update({"train_rows": n_rows, "train_bad": n_bad})
    return world, ledger, pol, metrics, cases


def main():
    P = dict(PARAMS)
    seeds = {}
    demo_cases = []
    for seed in range(5):
        world, ledger, pol, metrics, cases = run_seed(seed, P)
        seeds[seed] = {"policies": {k: {kk: round(vv) for kk, vv in v.items()} for k, v in pol.items()},
                       "metrics": metrics, "n_bills": len(ledger.bills)}
        g, t, s, a = (pol[k]["margin"] for k in ("gate", "tally", "sixty", "ship_all"))
        print(f"seed {seed}: bills {len(ledger.bills)}, test {metrics['n_test']} ({metrics['bad_test']} bad), "
              f"AUC {metrics['auc']}, net margin  gate {g/1e5:6.2f}L  tally {t/1e5:6.2f}L  60-day {s/1e5:6.2f}L  ship-all {a/1e5:6.2f}L")
        bad = [c for c in cases if c["bad"]]
        kinds = {}
        for c in bad:
            kinds.setdefault(c["buyer"].kind, []).append(round(c["vals"]["ship"]["p"], 3))
        print("    bad test bills by true type (model risk):", {k: v[:8] for k, v in kinds.items()})
        for c in pick_cases(cases):
            c["merchant"] = seed + 1
            if not any(d["kind"] == c["kind"] for d in demo_cases):
                demo_cases.append(c)
        if seed == 0:
            demo_world, demo_ledger, demo_pol, demo_metrics = world, ledger, pol, metrics

    ledger = demo_ledger
    known = [x for x in ledger.bills if x.known_at <= sim.TODAY]
    settled = [x for x in known if not x.bad]
    avg_late = float(np.mean([(x.settled_on() - x.due).days for x in settled]))
    model, n_rows, n_bad = train(ledger, sim.TODAY)
    rng = np.random.default_rng(7)
    orders = todays_orders(ledger, model, P, avg_late, rng)
    wa = build_order(ledger, model, P, avg_late, f"SO-{24117 + len(orders)}", "S01", 320000, 90, ORDER_ITEMS["S01"],
                     "WhatsApp from the broker", WHATSAPP["time"], "2026-12-24")
    buyers = export_buyers(ledger, model, P, avg_late)
    receipts = sum(len(x.receipts) for x in ledger.bills if x.date <= sim.TODAY)
    audit = [dict(a, detail=a["detail"].format(bills=inr(len(ledger.bills)), receipts=inr(receipts))) for a in AUDIT]

    def summary(key):
        vals = [seeds[s]["policies"][key]["margin"] for s in seeds]
        return vals

    gate_vs_tally = [seeds[s]["policies"]["gate"]["margin"] - seeds[s]["policies"]["tally"]["margin"] for s in seeds]
    gate_vs_sixty = [seeds[s]["policies"]["gate"]["margin"] - seeds[s]["policies"]["sixty"]["margin"] for s in seeds]
    rg_rows, rg_slow = regrade(ledger, model, P, avg_late, pending={o["buyer"]: o["amount"] for o in orders + [wa]})
    data = {
        "meta": {"today": iso(sim.TODAY), "merchant": {"name": "Kesariya Fabrics", "place": "Ring Road, Surat",
                                                         "note": "Fictional firm. Synthetic ledger."},
                 "ledger_from": iso(sim.START), "bills": len(ledger.bills), "receipts": receipts},
        "params": P,
        "model": dict(model.export(), version="2026-12-23.1", trained_rows=n_rows, trained_bad=n_bad,
                      avg_late=round(avg_late, 2)),
        "dalals": export_dalals(ledger),
        "buyers": buyers,
        "orders": orders,
        "whatsapp": dict(WHATSAPP, order=wa),
        "regrade": rg_rows,
        "slow_safe": rg_slow,
        "backtest": {
            "window": [iso(TEST_FROM), iso(TEST_TO)], "train_cut": iso(TRAIN_CUT),
            "demo": {"policies": {k: {kk: round(vv) for kk, vv in v.items()} for k, v in demo_pol.items()},
                     "metrics": demo_metrics},
            "seeds": {"gate_vs_tally": [round(v) for v in gate_vs_tally],
                      "gate_vs_sixty": [round(v) for v in gate_vs_sixty],
                      "auc": [seeds[s]["metrics"]["auc"] for s in seeds],
                      "n_test": [seeds[s]["metrics"]["n_test"] for s in seeds],
                      "bad_test": [seeds[s]["metrics"]["bad_test"] for s in seeds],
                      "cards_value": [seeds[s]["policies"]["gate"]["cards_value"] for s in seeds],
                      "cards_limit": [seeds[s]["policies"]["gate"]["cards_limit"] for s in seeds],
                      "gate": [round(v) for v in summary("gate")], "tally": [round(v) for v in summary("tally")],
                      "sixty": [round(v) for v in summary("sixty")], "ship_all": [round(v) for v in summary("ship_all")]},
            "cases": demo_cases,
        },
        "audit": audit,
        "evidence": EVIDENCE,
    }
    OUT_JS.parent.mkdir(parents=True, exist_ok=True)
    OUT_JS.write_text("/* Synthetic data generated by model/build.py. No real merchant, buyer or broker. */\n"
                      "window.CG_DATA = " + json.dumps(data, ensure_ascii=False, default=str) + ";\n", encoding="utf-8")
    OUT_RESULTS.write_text(json.dumps({"params": P, "seeds": seeds, "demo_cases": demo_cases,
                                       "production_model": {"rows": n_rows, "bad": n_bad}},
                                      indent=2, default=str), encoding="utf-8")

    print("\nproduction model:", n_rows, "rows,", n_bad, "bad")
    for f, c in zip(FEATURES, model.coef):
        print(f"  {f:15s} {c:+.3f}")
    print("\ntoday's orders:")
    for o in orders + [wa]:
        py = o["py"]
        print(f"  {o['id']} {o['buyer']:5s} Rs{o['amount']:>8,}  p={py['p']:.3f}  best={py['best']:6s} "
              f"gain={py['gain']:>7,}  interrupt={py['interrupt']}  values={py['values']}")
    print("\nre-grade:")
    for r in data["regrade"]:
        print(f"  {r['buyer']} {r['name'][:24]:24s} {r['current']:>9,} -> {r['suggested']:>9,} ({r['direction']}) p={r['p']}")
    print("\ncases:", json.dumps(demo_cases, indent=1, default=str)[:1500])
    print("\nwrote", OUT_JS, f"({OUT_JS.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
