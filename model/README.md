# Model and replay

Everything in this folder runs on **synthetic data**. The traders, buyers, dalals and bills are generated. Every name is made up. The replay shows that the method works on a ledger shaped like a Surat trader's. It is not evidence of real-world results.

## Files

| File | What it does |
|---|---|
| `simulate.py` | Generates the ledger of a fictional trader: buyers, dalals, bills and receipts from January 2024 to 23 December 2026. Bill sizes, credit terms, the cost of money and the kinds of default are taken from public reports (FACT_SHEET.md). |
| `build.py` | Trains the risk model, prices each move, replays five traders against the trade's own rules and writes `../prototype/js/data.js` and `results.json`. |
| `results.json` | The replay numbers for all five traders. |
| `build_log.txt` | The console output of the last run. |

## How to run

You need Python 3.11 or later, with numpy and scikit-learn.

```
python build.py
```

It can be run from any folder, and the results are the same every time: the seeds are fixed. Trader 1 (seed 0) is the demo trader in the prototype.

Then check that the browser's copy of the scoring still matches Python:

```
node ../prototype/tools/parity.js
```

It compares every demo order: the risk, the best move, the value of each move, the buyer grades, and the number check on every sentence. The last run had zero mismatches. The largest risk difference was 0.0000009.

## The model

- **What it predicts:** that a bill is not fully paid within 90 days after its due date ("went bad").
- **Method:** logistic regression (scikit-learn, C = 0.5) on 11 standardised inputs:
  - how late the buyer usually pays, and how much later its last three bills were;
  - money overdue, compared with the buyer's usual bill;
  - billed against paid over the last 90 days, and owed against what the buyer's terms would explain;
  - the order's size, compared with the buyer's usual bill;
  - for new buyers only: being new, the dalal's record (smoothed) and how many new buyers that dalal brought in the last 45 days;
  - whether the GSTIN is less than a year old;
  - the share of recent receipts that were part-payments.
- **Floor for the unknown:** a new buyer from a dalal with no bills of known outcome is treated as at least 15% risk, until it has paid two bills. The merchant sets this in Controls.
- **Split by time:** each replay trains on bills whose outcome was known by 1 Jan 2026. It tests on bills dated January to June 2026 whose outcome is known by 23 December 2026.

## Replay results

Net margin = margin earned − bad debt after recovery − the cost of money, on the test bills. The policies are:

- **Gate:** what Dispatch Gate would have suggested, if followed.
- **Tally limit:** block any order over the limit typed in Tally.
- **60-day rule:** block buyers with a bill unpaid for more than 60 days.
- **Ship everything:** what the traders actually did.

| Trader | Test bills | Went bad | AUC | Gate | Tally limit | 60-day rule | Ship everything |
|---|---|---|---|---|---|---|---|
| 1 | 356 | 13 | 0.78 | ₹27.58 L | ₹14.40 L | ₹20.35 L | ₹26.57 L |
| 2 | 336 | 29 | 0.626 | ₹12.23 L | ₹13.29 L | ₹14.04 L | ₹7.26 L |
| 3 | 303 | 8 | 0.996 | ₹30.26 L | ₹12.71 L | ₹20.23 L | ₹25.86 L |
| 4 | 346 | 9 | 0.984 | ₹34.83 L | ₹15.45 L | ₹22.99 L | ₹30.15 L |
| 5 | 309 | 11 | 0.967 | ₹24.61 L | ₹9.96 L | ₹17.41 L | ₹21.17 L |

**How often it asks:**
- Cards suggesting a different move: 74, 41, 54, 57 and 75 orders, which is 12 to 24 in 100.
- Limit checks: 138, 137, 128, 148 and 96 orders, which is 31 to 43 in 100. These are orders that were safe to ship but went over a stale Tally limit.

## How to read it

- **The gate wins most, not all.** It beats strict Tally limits for 4 of 5 traders, the 60-day rule for 4 of 5, and shipping everything for 5 of 5.
- **Trader 2 is the weak spot.** Its bad bills came from buyers who paid well for a year and then stopped. Nothing in their own record warned of it. The strict limit did better there by ₹1.06 lakh, and the 60-day rule by ₹1.81 lakh. A fix to try next: give a dalal's most recent buyers more weight.
- **AUC near 1 is a warning, not a result.** The simulator plants the same warning signs that the model reads, so traders 3 to 5 are easy by construction. Real ledgers will score lower.
- **The Tally comparison depends on stale limits.** In the simulation, limits are typed once and never updated. Seven in ten orders over the limit are released by hand anyway. A trader who keeps limits current would see a smaller gap.
- **The money assumptions are assumptions.** They are a 12% margin, 35% recovered from a bad bill, 1.5% a month cost of money, and 75% of buyers paying a 20% advance. The "How it works" page in the earlier, detailed prototype (`../archive/prototype-v2-detailed/`) lets you move each one and watch the suggestion change.

## Two things the model learned that look odd

- **A long record of paying late lowers the risk a little**, once the last three bills are taken into account. In this simulation, steady slow payers do pay, and the buyers who stop paying usually paid on time first. The card groups both lateness inputs into one line, "paying later than this buyer's normal", which always points the right way.
- **Being new, on its own, carries a negative weight.** New buyers' risk is carried by the dalal's record and the GSTIN instead. Because this term is the same for every buyer with a record, the card shows the new-buyer terms only for new buyers.

## A known issue

- **Unpaid days count as lateness.** "How late the buyer usually pays" also counts the days past due of bills not yet paid. With the weight above, a buyer whose bills are all long overdue can score as safe. Jain Saree Mandir owes ₹6.97 lakh, all of it overdue, and its GSTIN is cancelled, yet it scores 5% (grade B).
- **What the earlier prototype did about it:** in its Buyers view (`../archive/prototype-v2-detailed/`), a buyer with a bill more than 90 days past due, a bill that has already gone bad by the model's own definition, is shown as grade D, "in default", whatever the score. This changes only what is shown. The score, the prices, the decisions and the replay numbers stay the same. An order from such a buyer would still be priced from the score; no demo order comes from one. The current 7-step prototype shows only the demo order, and its buyer is not in default.
- **The proper fix:** count lateness on paid bills only, and retrain. This changes the replay numbers, so it is left for later.

## What a real test needs

- Four weeks in shadow mode: cards are computed but not shown, and compared with what the merchant did.
- Then 80% of flagged orders get cards and 20% are held out, for at least one full credit cycle.
