"""Synthetic ledger for one fictional Surat textile trader.

Every number below is either calibrated to a public figure (IDs from FACT_SHEET.md)
or an assumption. The data is synthetic: it shows how the method works, not real results.

Calibration:
  N5, K1   a typical bill is about Rs 1.1 lakh
  K2       first purchases in a dalal-led burst are about Rs 3.3 lakh each
  C2       credit grades of 45 / 60 / 90 / 120 days
  F3, S8   collections stretch in a bad season: +5 to +15 days on bills raised Aug-Nov 2026
  K1, K6   pays on time first, then credit balloons, then stops paying       (type "run")
  K2       one dalal brings a burst of new outstation buyers who never pay   (type "burst")
  K3       a dalal with no track record                                       (D8)
  K4, K5   young GSTINs; registrations cancelled after a default
  R8       the Tally limit is typed once by hand and never adjusts
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta

import numpy as np

START = date(2024, 1, 1)
TODAY = date(2026, 12, 23)
SHOCK = (date(2026, 8, 1), date(2026, 11, 30))

SEASON = {1: 1.10, 2: 0.90, 3: 0.80, 4: 0.85, 5: 0.80, 6: 0.75,
          7: 1.00, 8: 1.35, 9: 1.50, 10: 1.40, 11: 1.00, 12: 1.15}
SEASONAL_BOOST = {7: 2.0, 8: 2.2, 9: 2.2, 10: 1.8, 12: 1.4, 1: 1.4}

DALALS = [  # id, name, working with the merchant since
    ("D1", "Dinesh P.", date(2016, 4, 1)),
    ("D2", "Sanjay K.", date(2012, 7, 1)),
    ("D3", "Haresh M.", date(2018, 1, 15)),
    ("D4", "Kamlesh T.", date(2015, 9, 1)),
    ("D5", "Naresh J.", date(2020, 2, 1)),
    ("D6", "Mahesh V.", date(2019, 6, 1)),
    ("D7", "Pankaj R.", date(2025, 2, 1)),
    ("D8", "Vimal S.", date(2026, 12, 10)),
]

CITIES = [
    ("Jaipur", "Rajasthan"), ("Jodhpur", "Rajasthan"), ("Udaipur", "Rajasthan"), ("Kota", "Rajasthan"),
    ("Bhopal", "Madhya Pradesh"), ("Gwalior", "Madhya Pradesh"), ("Jabalpur", "Madhya Pradesh"),
    ("Raipur", "Chhattisgarh"), ("Pune", "Maharashtra"), ("Aurangabad", "Maharashtra"),
    ("Kanpur", "Uttar Pradesh"), ("Lucknow", "Uttar Pradesh"), ("Varanasi", "Uttar Pradesh"),
    ("Bareilly", "Uttar Pradesh"), ("Patna", "Bihar"), ("Gaya", "Bihar"), ("Ranchi", "Jharkhand"),
    ("Kolkata", "West Bengal"), ("Cuttack", "Odisha"), ("Ludhiana", "Punjab"), ("Amritsar", "Punjab"),
    ("Delhi", "Delhi"), ("Dehradun", "Uttarakhand"), ("Guwahati", "Assam"),
]
SOUTH_CITIES = [
    ("Coimbatore", "Tamil Nadu"), ("Madurai", "Tamil Nadu"), ("Tiruppur", "Tamil Nadu"),
    ("Vijayawada", "Andhra Pradesh"), ("Guntur", "Andhra Pradesh"), ("Nellore", "Andhra Pradesh"),
    ("Hyderabad", "Telangana"), ("Bengaluru", "Karnataka"), ("Hubballi", "Karnataka"),
    ("Mysuru", "Karnataka"),
]
STEMS = [
    "Mahalaxmi Vastralaya", "Bansal Cloth House", "Kumar Silk Palace", "Annapurna Sarees",
    "Bhagwati Fashion", "Saraswati Saree Centre", "Laxmi Narayan Cloth Store", "Venkateshwara Silks",
    "Royal Fashion Point", "New Bombay Cloth Centre", "Kothari Textiles", "Pooja Garments", "Sona Silks",
    "Rajlaxmi Sarees", "Ganga Vastra Bhandar", "Jain Saree Mandir", "Maheshwari Textiles",
    "Tirupati Fabrics", "Shubham Saree House", "Gupta Cloth Emporium", "Khandelwal Vastralaya",
    "Singhal Textiles", "Modi Saree Centre", "Chandan Silk House", "Nandini Sarees", "Varsha Sarees",
    "Neha Fashions", "Ashirwad Cloth Stores", "Vandana Textiles", "Sangam Saree Kendra",
    "Mangalam Vastra", "Shringar Sarees", "Rangoli Saree Centre", "Swastik Textiles",
    "Prakash Cloth House", "Mohan Saree Palace", "Gokul Fabrics", "Vrindavan Sarees",
    "Balaji Vastra Kendra", "Krishna Silk House", "Anand Textile Mart", "Bharat Cloth Store",
    "Deepak Saree Bhandar", "Sagar Fashions", "Lakshmi Silk Centre", "Murli Textiles", "Rupam Sarees",
    "Kiran Cloth House", "Sundar Silks", "Paras Vastralaya", "Seema Saree Centre", "Ambika Fabrics",
    "Navrang Sarees", "Pushpa Textiles", "Milan Cloth Centre", "Sapna Saree House", "Kanchan Fabrics",
]
# Names that must never appear: real shops, and firms named in the public cases. That list is left out of this
# public copy to keep those names private. The published data was generated and checked with it.
AVOID: list = []


def months(n: float) -> timedelta:
    return timedelta(days=int(round(30.44 * n)))


def first_of_next_month(d: date) -> date:
    return date(d.year + (d.month == 12), d.month % 12 + 1, 1)


def round_to(x: float, step: int) -> int:
    return int(step * round(x / step))


@dataclass
class Buyer:
    id: str
    name: str
    city: str
    state: str
    dalal: str
    kind: str              # steady | slow | seasonal | slipping | run | burst
    since: date            # party created in the books
    terms: int
    size: float            # typical bill
    rate: float            # bills a month
    late_mu: float         # usual days past due
    gst_reg: date
    limit: int = 0         # typed once in Tally (R8)
    gst_cancel: date | None = None
    t0: date | None = None       # slipping starts / trust phase ends
    t_stop: date | None = None   # stops paying
    k: float = 0.0               # extra days late per month once slipping
    end: date | None = None      # stops ordering
    story: bool = False


@dataclass
class Bill:
    no: int
    buyer: str
    date: date
    amount: int
    terms: int
    due: date
    receipts: list = field(default_factory=list)   # [(date, amount)]

    def paid_by(self, t: date) -> int:
        return sum(a for d, a in self.receipts if d <= t)

    def settled_on(self) -> date | None:
        total = 0
        for d, a in sorted(self.receipts):
            total += a
            if total >= self.amount - 1:
                return d
        return None

    @property
    def known_at(self) -> date:          # the label is known 90 days after the due date
        return self.due + timedelta(days=90)

    @property
    def bad(self) -> bool:               # not fully paid within 90 days after the due date
        return self.paid_by(self.known_at) < self.amount - 1


class NameBook:
    def __init__(self, rng):
        self.rng = rng
        self.used = set()

    def city(self, south=False):
        pool = SOUTH_CITIES if south else CITIES
        return pool[self.rng.integers(len(pool))]

    def shop(self, city):
        for _ in range(500):
            name = STEMS[self.rng.integers(len(STEMS))]
            if (name, city) not in self.used and name not in {n for n, _ in self.used}:
                break
        else:
            stem = STEMS[self.rng.integers(len(STEMS))]   # same draw as before, so the random stream is unchanged
            taken = {n for n, _ in self.used}
            name = next((v for v in (f"New {stem}", f"{stem} & Sons", f"Jai {stem}", f"{stem} & Co.")
                         if v not in taken and not v.startswith("New New")), f"{stem} ({city})")
        assert not any(a in name.lower() for a in AVOID), name
        self.used.add((name, city))
        return name

    def reserve(self, name, city):
        self.used.add((name, city))


def pick_dalal(rng, kind):
    ids = ["D1", "D2", "D3", "D4", "D5", "D6"]
    if kind in ("slipping", "run"):   # some brokers bring worse buyers (K2, R7)
        p = [.08, .08, .12, .12, .30, .30]
    else:
        p = [.22, .22, .18, .18, .10, .10]
    return ids[rng.choice(len(ids), p=p)]


def make_buyer(rng, names, idx, kind, since, dalal, south=False) -> Buyer:
    city, state = names.city(south)
    name = names.shop(city)
    terms = int(rng.choice([45, 60, 90, 120], p=[.12, .45, .30, .13]))      # C2
    size = float(np.clip(rng.lognormal(np.log(105000), 0.40), 35000, 320000))  # N5
    rate = float(rng.uniform(0.9, 2.2))
    late_mu = {"steady": rng.uniform(-6, 8), "seasonal": rng.uniform(0, 14), "slow": rng.uniform(22, 45),
               "slipping": rng.uniform(-4, 8), "run": rng.uniform(-3, 4), "burst": 0.0}[kind]
    if kind == "burst":
        terms, size, rate = 60, float(rng.uniform(250000, 400000)), 2.0              # K2
        gst_reg = since - months(rng.uniform(1, 7))                                  # K4
    elif kind == "run":
        gst_reg = since - months(rng.uniform(8, 40))
    elif since >= START and rng.random() < 0.2:
        gst_reg = since - months(rng.uniform(1, 10))                                 # a new shop, not a fraud
    else:
        gst_reg = since - months(rng.uniform(18, 150))
    b = Buyer(f"B{idx:03d}", name, city, state, dalal, kind, since, terms, size, rate, float(late_mu), gst_reg)

    if kind == "slipping":
        lo = max(since, START) + months(6)
        hi = date(2026, 10, 1)
        if lo >= hi:
            lo = hi - months(2)
        b.t0 = lo + timedelta(days=int(rng.uniform(0, (hi - lo).days)))
        b.k = float(rng.uniform(5, 10))
        if rng.random() < 0.55:
            b.t_stop = b.t0 + months(rng.uniform(3, 8))
    elif kind == "run":                                                              # K1, K6
        b.t0 = max(since, START) + months(rng.uniform(6, 11))                        # trust phase ends
        if rng.random() < 0.5:
            b.gst_cancel = b.t0 + months(rng.uniform(6, 12))                         # K5
    elif kind == "burst":
        b.gst_cancel = since + months(rng.uniform(4, 9))
        b.end = since + timedelta(days=30)
    elif kind == "steady" and rng.random() < 0.15:
        b.end = max(since, START) + months(rng.uniform(8, 30))                       # some buyers drift away

    b.limit = int(np.clip(round_to(3.0 * size * max(1.0, terms / 60), 25000), 100000, 1200000))
    if kind == "burst":
        b.limit = round_to(size * 1.3, 25000)
    return b


def draw_amount(rng, b: Buyer, t: date) -> int:
    base = b.size
    if b.kind == "run" and t >= b.t0:
        base *= 1.4                                                                  # credit balloons
    elif b.kind in ("steady", "slow", "seasonal") and rng.random() < 0.08:
        base *= rng.uniform(1.6, 2.4)                                                # a festival stock-up from a good buyer
    return int(round(float(np.clip(rng.lognormal(np.log(base), 0.30), 20000, 650000)), -1))


def merchant_ships(rng, b: Buyer, t: date, amount: int, history: list) -> bool:
    """How the merchant decided in the past: stop at 90+ days overdue; override Tally's warning 70% of the time."""
    open_amt = 0
    for x in history:
        out = x.amount - x.paid_by(t)
        if out > 1:
            open_amt += out
            if (t - x.due).days > 90:
                return False
    if open_amt + amount > b.limit and rng.random() > 0.7:
        return False
    return True


def outcome(rng, b: Buyer, t: date, amount: int) -> list:
    due = t + timedelta(days=b.terms)
    never, split = False, False
    if b.kind in ("steady", "seasonal"):
        late = rng.normal(b.late_mu, 6)
        never = rng.random() < 0.004
    elif b.kind == "slow":
        late = rng.normal(b.late_mu, 9)
        never = rng.random() < 0.008
        split = rng.random() < 0.5
    elif b.kind == "slipping":
        if t < b.t0:
            late = rng.normal(b.late_mu, 6)
        else:
            m = (t - b.t0).days / 30.44
            late = rng.normal(b.late_mu + b.k * m, 6 + 2 * m)
            split = rng.random() < 0.6
            never = b.t_stop is not None and t >= b.t_stop
    elif b.kind == "run":
        if t < b.t0:
            late = rng.normal(b.late_mu, 4)
        else:
            never = True                                                             # K1: "paid nothing more"
    else:  # burst
        never = True
        late = 0.0

    if never:
        rec = []
        if b.kind in ("slipping", "run") and rng.random() < 0.45:
            rec.append((due + timedelta(days=int(rng.uniform(5, 40))), int(round(amount * rng.uniform(0.1, 0.35), -2))))
        elif b.kind == "burst" and rng.random() < 0.2:
            rec.append((t + timedelta(days=int(rng.uniform(20, 50))), 20000))
        return rec

    if SHOCK[0] <= t <= SHOCK[1]:
        late += rng.uniform(5, 15)                                                   # S8, F3
    late = float(np.clip(late, -20, 150))
    pay = due + timedelta(days=int(round(late)))
    if pay <= t:
        pay = t + timedelta(days=1)
    if split and amount > 40000:
        first = int(round(amount * rng.uniform(0.35, 0.7), -2))
        d1 = t + timedelta(days=max(1, int((pay - t).days * rng.uniform(0.55, 0.85))))
        return [(d1, first), (pay, amount - first)]
    return [(pay, amount)]


def generate_bills(rng, buyers: list) -> list:
    bills, history = [], {b.id: [] for b in buyers}
    month = START
    while month <= TODAY:
        nxt = first_of_next_month(month)
        for b in buyers:
            begin = max(b.since, month)
            stop = min(b.end or TODAY, nxt - timedelta(days=1), TODAY - timedelta(days=1))
            if begin > stop or b.rate <= 0:
                continue
            lam = b.rate * SEASON[month.month]
            if b.kind == "seasonal":
                lam *= SEASONAL_BOOST.get(month.month, 0.4)
            if b.kind == "run" and month >= b.t0:
                lam *= 2.2
            span = (stop - begin).days + 1
            n = rng.poisson(lam * span / 30.44)
            for off in sorted(rng.integers(0, span, size=n)):
                t = begin + timedelta(days=int(off))
                amount = draw_amount(rng, b, t)
                if not merchant_ships(rng, b, t, amount, history[b.id]):
                    continue
                bill = Bill(0, b.id, t, amount, b.terms, t + timedelta(days=b.terms), outcome(rng, b, t, amount))
                bills.append(bill)
                history[b.id].append(bill)
        month = nxt
    return bills


# ---------------------------------------------------------------- the demo's story buyers
# Fixed, so the demo tells the same story every run. Each re-creates a pattern from a public case.

def story_buyers(names) -> list:
    s = []
    rathi = Buyer("S01", "Rathi Saree Kendra", "Indore", "Madhya Pradesh", "D1", "steady", date(2025, 3, 10), 60,
                  145000, 1.4, 1.5, date(2019, 8, 1), limit=800000, end=date(2026, 7, 20), story=True)
    murugan = Buyer("S02", "Sri Murugan Silks", "Salem", "Tamil Nadu", "D2", "seasonal", date(2019, 6, 1), 90,
                    165000, 1.3, 4.0, date(2017, 7, 1), limit=600000, end=date(2026, 7, 31), story=True)
    omsai = Buyer("S03", "Om Sai Fashions", "Nagpur", "Maharashtra", "D8", "steady", date(2026, 12, 21), 60,
                  150000, 0.0, 0.0, date(2026, 8, 19), limit=300000, end=date(2026, 12, 21), story=True)
    goyal = Buyer("S04", "Goyal Vastra Bhandar", "Agra", "Uttar Pradesh", "D7", "steady", date(2026, 11, 26), 60,
                  110000, 0.0, 3.0, date(2021, 5, 10), limit=400000, end=date(2026, 11, 26), story=True)
    sagar = Buyer("S05", "Sagar Fashions", "Aligarh", "Uttar Pradesh", "D7", "steady", date(2026, 12, 5), 60,
                  140000, 0.0, 3.0, date(2022, 2, 14), limit=400000, end=date(2026, 12, 5), story=True)
    bhagwati = Buyer("S06", "Bhagwati Fashion", "Kanpur", "Uttar Pradesh", "D3", "steady", date(2023, 2, 1), 60,
                     118000, 1.2, 4.0, date(2018, 3, 1), limit=450000, end=date(2026, 8, 31), story=True)
    for b in (rathi, murugan, omsai, goyal, sagar, bhagwati):
        names.reserve(b.name, b.city)
        s.append(b)
    return s


def story_bills() -> list:
    B = Bill
    d = date
    return [
        # Rathi (K1 pattern): on time until July, then bigger and more frequent bills, paid late and in pieces.
        B(0, "S01", d(2026, 7, 28), 121600, 60, d(2026, 9, 26), [(d(2026, 9, 29), 121600)]),
        B(0, "S01", d(2026, 8, 19), 138900, 60, d(2026, 10, 18), [(d(2026, 10, 24), 80000), (d(2026, 11, 1), 58900)]),
        B(0, "S01", d(2026, 9, 27), 118450, 60, d(2026, 11, 26), [(d(2026, 12, 5), 20000)]),
        B(0, "S01", d(2026, 10, 8), 164700, 60, d(2026, 12, 7), [(d(2026, 12, 12), 164700)]),
        B(0, "S01", d(2026, 10, 29), 182300, 60, d(2026, 12, 28), []),
        B(0, "S01", d(2026, 11, 24), 158400, 60, d(2027, 1, 23), []),
        # Murugan (seasonal, safe): big season, every bill paid within days of its due date.
        B(0, "S02", d(2026, 8, 12), 242600, 90, d(2026, 11, 10), [(d(2026, 11, 14), 242600)]),
        B(0, "S02", d(2026, 9, 9), 268900, 90, d(2026, 12, 8), [(d(2026, 12, 8), 150000), (d(2026, 12, 12), 118900)]),
        B(0, "S02", d(2026, 10, 14), 192500, 90, d(2027, 1, 12), []),
        B(0, "S02", d(2026, 11, 18), 214800, 90, d(2027, 2, 16), []),
        # Goyal and Sagar: new buyers from D7, the dalal behind July's burst (K2).
        B(0, "S04", d(2026, 11, 30), 110000, 60, d(2027, 1, 29), []),
        B(0, "S05", d(2026, 12, 7), 140000, 60, d(2027, 2, 5), []),
        # Bhagwati: pays well, but one September bill is stuck while newer ones get paid.
        B(0, "S06", d(2026, 9, 12), 146200, 60, d(2026, 11, 11), []),
        B(0, "S06", d(2026, 10, 20), 118700, 60, d(2026, 12, 19), [(d(2026, 12, 22), 118700)]),
        B(0, "S06", d(2026, 11, 25), 105300, 60, d(2027, 1, 24), []),
    ]


def simulate(seed: int = 0) -> dict:
    rng = np.random.default_rng(seed)
    names = NameBook(rng)
    story = story_buyers(names)
    buyers, idx = [], 1

    for _ in range(40):                                   # the book before the ledger window
        kind = str(rng.choice(["steady", "slow", "seasonal", "slipping", "run"], p=[.50, .20, .12, .13, .05]))
        since = START - timedelta(days=int(rng.uniform(60, 2600)))
        buyers.append(make_buyer(rng, names, idx, kind, since, pick_dalal(rng, kind)))
        idx += 1

    month = START                                         # new buyers through dalals, about 0.9 a month
    while month < date(2026, 11, 1):
        for _ in range(rng.poisson(0.9)):
            kind = str(rng.choice(["steady", "slow", "seasonal", "slipping", "run"], p=[.42, .18, .10, .20, .10]))
            since = month + timedelta(days=int(rng.uniform(0, 28)))
            buyers.append(make_buyer(rng, names, idx, kind, since, pick_dalal(rng, kind)))
            idx += 1
        month = first_of_next_month(month)

    for start, n in ((date(2025, 4, 3), 3), (date(2025, 10, 6), 2)):            # D6's two bursts (K2, R7)
        for _ in range(n):
            buyers.append(make_buyer(rng, names, idx, "burst", start + timedelta(days=int(rng.uniform(0, 20))), "D6"))
            idx += 1
    for since in (date(2025, 3, 12), date(2025, 6, 3), date(2025, 10, 20)):    # D7's ordinary start
        buyers.append(make_buyer(rng, names, idx, "steady", since, "D7"))
        idx += 1
    for _ in range(7):                                                          # D7's July burst (K2)
        since = date(2026, 7, 4) + timedelta(days=int(rng.uniform(0, 24)))
        buyers.append(make_buyer(rng, names, idx, "burst", since, "D7", south=True))
        idx += 1

    buyers.extend(story)
    generic = generate_bills(rng, buyers)
    story_ids = {b.id for b in story}
    for x in generic:                       # the story buyers' earlier history is clean by design
        if x.buyer in story_ids:
            x.receipts = [(x.due + timedelta(days=int(rng.uniform(-3, 7))), x.amount)]
    bills = generic + story_bills()
    bills.sort(key=lambda x: (x.date, x.buyer, x.amount))
    for i, x in enumerate(bills):
        x.no = 4101 + i
    return {"seed": seed, "buyers": buyers, "bills": bills,
            "dalals": [{"id": i, "name": n, "since": s} for i, n, s in DALALS]}


if __name__ == "__main__":
    w = simulate(0)
    print(len(w["buyers"]), "buyers,", len(w["bills"]), "bills")
    known = [x for x in w["bills"] if x.known_at <= TODAY]
    print(f"bad rate among known bills: {sum(x.bad for x in known) / len(known):.3f} ({len(known)} known)")
