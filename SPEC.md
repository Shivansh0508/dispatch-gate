# Dispatch Gate: product spec

Version 1, 23 Dec 2026. IDs in brackets point to FACT_SHEET.md. "Assumption" marks a number no source gives us. Each one can be changed in the prototype.

## 1. In one line

Surat's textile traders give credit using fixed limits and blanket rules, but buyers change. Dispatch Gate helps them set the right terms for each buyer, before each order ships.

This is **Track 1: Recover and Grow with AI**.
- **Step 1**, this spec, is the gate.
- **Step 2**, on the roadmap only, is per-buyer early-payment discounts (vatav) built into the Payment Link.

## 2. Who it is for

**The merchant** is a trader in Surat's textile markets. It is a composite, not a real firm.
- Sells sarees and dress material to 40–80 shops in other states (S6), mostly introduced by dalals (brokers) (K1, K2, R6).
- Gives 60–150 days' credit (C2).
- Keeps its books in Tally or Busy (C13).
- Pays its own small suppliers within 45 days (T1).
- Once cloth ships to a real buyer who then doesn't pay, its only remedy is a civil suit (L1–L4).

**Who can do what:**

| Role | Can | Cannot |
|---|---|---|
| Owner (seth) | Approve, change, or override with a reason; set ceilings and limits; pause the gate | — |
| Munim or dispatch staff | See cards, send an approved link, mark goods dispatched | Approve limits, override a hold |
| Dalal | Receive the terms message for their buyer | See scores, reasons or other buyers |
| Buyer | Receive the terms and the payment link | See scores or reasons |
| Dispatch Gate | Read the ledger, score orders, draft cards; create a link or set a Tally hold **after approval** | Message anyone without consent, hold goods on its own, let the language model write any number |

## 3. The moment and the decision

**Trigger:** an order is booked. It may come from a dalal's WhatsApp message, a phone order typed in by staff, or a sales order in Tally. The card appears hours before dispatch, not at the truck.

**Output:** one of four moves, each priced in rupees.
1. **Ship on usual terms.**
2. **Ship with an advance** of 20%, 30% or 50%, or full payment before dispatch, collected by a fixed-amount Standard Payment Link (G9). The goods are released when the `payment_link.paid` webhook arrives.
3. **Ship less:** half now, the rest after the next payment.
4. **Hold until bill #N clears.** This is only offered when the buyer has an overdue bill.

**When the card interrupts:**
- only when the best move beats "ship on usual terms" by at least ₹2,000 (decision 2 in SUBMISSION_PLAN.md), or the order breaks the buyer's limit, or the buyer's GSTIN is no longer active;
- otherwise the order shows "Ready to ship", and nothing changes for the merchant.

**Two kinds of card.**
- A **value card** suggests a different move. In the backtest, 12 to 24 in 100 orders got one.
- A **limit check** appears when shipping is the best move but the order goes over the limit typed in Tally. It is a one-tap release. In the backtest, 31 to 43 in 100 orders hit a stale limit. The weekly re-grade (section 7) is meant to shrink this group.

**New buyers from an unknown dalal.** When a new buyer comes through a dalal with no bills of known outcome, the gate treats the order as at least 15% risk until the buyer has paid two bills. The merchant sets this floor in Controls. Without it, the model has nothing to go on and would rate the buyer as average.

**It fails open.** If nobody decides by the dispatch cut-off, today's process runs. The gate never holds goods on its own.

## 4. Signals

Step 1 uses only the merchant's own data.

| Signal | Why it matters | Pattern in the record |
|---|---|---|
| Lateness on the last 3 bills, compared with the buyer's own past | A buyer who is slipping | K1, K6, K8, F3 |
| Overdue amount, compared with the buyer's usual bill | Silence that is noticed late | K7 |
| Billed against paid over the last 90 days | Credit growing faster than payments | K1, K6 |
| Order size, compared with the buyer's usual | A big order after a run of trust | K1, K2 |
| How long the buyer has been with the merchant; new buyer or not | New buyers and the cold start | K2, K3 |
| The dalal's record across every buyer they introduced, smoothed | Bad brokers | K2, R7 |
| New buyers from one dalal in the last 45 days | A burst | K2 |
| GSTIN age; GSTIN status as a hard check | Fake or cancelled registrations | K4, K5 |
| Share of part-payments among recent receipts | Paying in small pieces | C11 |

**Left out on purpose:**
- other sellers' data (it needs consent; later);
- credit bureau data;
- social media.

## 5. The model

- **What it predicts:** that a bill is not fully paid within 90 days after its due date. Call such a bill "bad".
- **Method:** logistic regression on 11 standardised features.
  - Why: its probabilities are reasonably well calibrated, each feature's contribution becomes a reason on the card, and it is cheap to run and easy to audit.
  - Gradient boosting is the upgrade once there is enough data.
- **Training data:** the merchant's own ledger.
  - The backtest is split by time: train on bills whose outcome was known at the cut-off, test on later bills.
  - In production the model retrains monthly: a bill's outcome is known only when it is settled or 90 days past due, so labels arrive slowly. A weekly calibration check watches for drift (section 11). Every version is kept, so it can be rolled back.
- **Output:** the chance this order goes bad, plus the top drivers behind it.

**What the language model does:**
- Reads the dalal's message into fields: buyer, items, amount, terms and dispatch date. Any field it is unsure of goes to the seller to confirm, and the amount is always confirmed.
- Drafts the reasons from computed facts. A number check rejects any draft containing a ₹ figure, day count or bill number that is not in the facts; a plain template is shown instead.
- Summarises override notes each month.

**What it never does:** set a number, a limit or a decision.

## 6. Pricing each move

This is the formula behind N4.

| Symbol | Meaning | Default |
|---|---|---|
| A | Order value | From the order |
| m | Gross margin on a credit sale | 12% (assumption; N6) |
| r | Share recovered from a bad bill | 35% (assumption) |
| c | Cost of money | 1.5% a month (C5, N1) |
| D | Expected days to pay: terms plus the buyer's expected lateness | From the ledger |
| P(x) | The model's risk for a credit amount x; never below 15% for a new buyer from a dalal with no record | From the model |
| q(α) | Chance the buyer pays an advance α when asked | 75% for a 20% advance, falling in a straight line as the advance grows: q(α) = 0.75 × (1 − (α − 0.2)). That gives 52% for a 50% advance and 15% for full payment (assumption; the riskiest, AD2) |
| s | Chance the buyer accepts a smaller dispatch | 90% (assumption) |
| w | Chance a good buyer walks away when held | 10% (assumption) |

- **Ship:** V = A × (m − P(A)·(1−r) − c·D/30)
- **Advance α:** V = q(α) × A × (m − (1−α)·[P((1−α)A)·(1−r) + c·D/30]). If the buyer refuses, the order is lost (V = 0). With α = 100% nothing is at risk, and the only question is whether the buyer pays at all.
- **Ship less (β):** V = s × βA × (m − P(βA)·(1−r) − c·D/30)
- **Hold until bill #N clears:** V = (1 − P_now) × (1 − w) × (V_after + O·c), where:
  - O is the overdue amount;
  - V_after is the value of shipping once that bill is paid;
  - so if the buyer is good, they clear the bill and the goods ship; if not, nothing ships into a bad debt.

The card shows each value, the best one, and its difference from shipping as usual. The merchant can move the advance, the quantity and every assumption, and the values update straight away.

## 7. Weekly re-grade

For each buyer with at least six months of history, a bill in the last 150 days and an active GSTIN:
1. **Find the room.** Find the largest order A*, in ₹10,000 steps up to 6× the buyer's usual bill, that still has a positive value with risk at or below 15% (assumption). Room = open credit not yet due + A*.
2. **Grades A and B** (risk under 10% on a usual-size bill) may get a raise. All three of these must hold:
   - the buyer uses at least 60% of the limit, counting today's orders;
   - the room is above the limit;
   - over the last 12 months the buyer paid within 15 days of the due date on average (a merchant setting).

   The raise goes to the room, but no more than 1.5× the current limit and no more than the merchant's ceiling (₹12,00,000 by default). It is rounded down to ₹25,000.
3. **Safe but slow buyers** keep their limit: more credit would lock up more of the trader's cash. They are listed separately, as the first candidates for Step 2 (the early-payment discount).
4. **Grades C and D** get a cut. The new limit is the room, but no more than 75% of the old limit and no less than 25% of it, rounded to ₹25,000.
5. **Propose a change only** when the suggestion differs from the current limit by 25% or more.

The owner approves each change, and only approved limits are written to Tally or Busy. A raise is the "Grow" half: credit the buyer has earned. A cut protects the merchant.

## 8. Screens in the prototype

The prototype is framed as a concept agent in Razorpay's Agent Studio. On screen, dalals are called brokers and the munim is called staff, so a reader outside Surat can follow it.

It is a guided demo: a start screen, then one screen for each of the brief's seven checkpoints, in the brief's order. Each screen quotes the checkpoint, answers it in a few lines, and gives the reader one thing to do in the product. The checkpoints run across the top, the current one is answered in a column on the left, and the product fills the right, in the colours of Razorpay's open-source Blade design system. Titles, the agent's decisions and money figures are set in Eczar, an Indian typeface with its own ₹ sign; everything read or clicked is set in Inter, Blade's text font. On the "Your call" screen, a route at the top shows the order on its way from the seller, through the Dispatch Gate, to the buyer's city. It moves only when the reader acts: it waits at the gate until the owner decides, and the barrier lifts when the advance is paid.

0. **Start.** An Agent Studio page with Dispatch Gate as a new agent, and a map of when Razorpay's agents act in a sale, with examples from its public lists. Dispatch Gate sits before the goods leave, the same point where Razorpay's COD Confirmation checks cash-on-delivery orders. It opens switched on, with the Tally ledger connected (read-only), and lists what it uses: Payment Links, Smart Collect and RazorpayX Collections. The switch still turns it off.
1. **Signal.** A broker's WhatsApp order is read into a draft order as soon as the screen opens, with no button to press, and with a confidence for each field. The amount always needs confirming. In the demo it shows as unconfirmed for a moment and then the demo ticks it, with a note that in use the owner confirms every amount. Beside it: the buyer's last 12 bills, and four signals with every number checked against the ledger.
2. **Why AI.** Tally's limit, the 60-day rule and the gate, side by side on the same order. Four sample buyers can be tried with one click, and three sliders change the order by hand: lateness, the overdue amount and the order size. The rules flip between ship and stop, while the gate changes its move and its ₹ value.
3. **Suggestion.** The decision card: the risk, the four moves with their ₹ values, the suggested move, the order drawn as one bar with a handle for the advance, and the reasons. The handle stops only at the advances the model prices (20%, 30%, 50% and 100%), so a reader cannot pick an advance the agent never scored.
4. **Your call.** The move to approve, the buyer's WhatsApp message (English or Hinglish, terms only) and the Payment Links API call. The owner can approve, change, or ship as asked instead; a change asks for a reason. After approval, a timeline shows what happens next:
   - link sent → paid (webhook) → dispatch released → balance due by Smart Collect;
   - or the link expires → the card comes back to the owner;
   - or, for a hold, no payment → the bill goes to RazorpayX Collections.

   The link can be cancelled before the buyer pays.
5. **Learning.** The loop for this order (signal, decision, fast signal, Sunday retrain), the date the final label is set, and the Sunday re-grade: nine limit changes to approve or keep.
6. **Trust.** The number check (edit a reason, and a wrong number is blocked), the roles (owner, staff, broker), the kill switch, the failure cases from section 11, and an audit trail of the reader's own actions.
7. **Outcome.** The results of the reader's run, the replay on synthetic data (net credit margin for the gate, shipping to everyone, the 60-day rule and the Tally limit), and what Razorpay gets.

Not shown in this prototype: the orders queue, the buyers ledger with grades, ceilings, the never-hold list, pauses for one buyer or broker, and the audit export. An earlier, more detailed version of the prototype showed them. It is kept in `archive/prototype-v2-detailed/`. Earlier looks of this demo are kept in `archive/prototype-v6-1-route/`, `archive/prototype-v6-drawing/`, `archive/prototype-v5-plain/`, `archive/prototype-v4-left-column/` and `archive/prototype-v3-seven-steps/`.

## 9. Integrations and APIs

| Need | Product | Detail |
|---|---|---|
| Read bills, receipts, parties and limits | Tally connector in Agent Studio (G12); Busy export | Read-only by default. Sync every 15 minutes (assumption). Every card shows when the data is from |
| Collect the advance | Payment Links API: a Standard link with a fixed amount (G9) | `reference_id` = the order ID. `expire_by` = 48 hours (the API allows 15 minutes to 6 months). Webhooks `payment_link.paid` and `payment_link.expired`. No part-payments on advances |
| See who paid | Smart Collect: one virtual account per buyer (G10) | Payments arrive tagged with the buyer; bill-by-bill matching comes from the ledger |
| Chase after dispatch | RazorpayX's Collections Agent (G4), which the June 2026 release calls the Receivables Agent (G5). Announced, but not yet shown as available on Razorpay's pages | Overdue bills are handed over with the buyer's grade and history |
| Write decisions | Tally hold, limit update | Only after approval |
| Messages | WhatsApp, with consent (G3) | Terms only |

**Speed:**
- Scoring takes milliseconds. Reading the message is the slow step: a few seconds.
- The card should be ready within 5 seconds of booking, and a link created in under 2 seconds.
- The card appears hours before dispatch, so speed isn't the constraint. How fresh the data is matters more.

## 10. Data model

Simplified.

- **Party (buyer):** id, name, city, state, gstin, gstin_registered_on, gstin_status, dalal_id, terms_days, credit_limit, never_hold, paused.
- **Dalal:** id, name, phone, first_seen.
- **Bill:** number, party_id, date, amount, due_date.
- **Receipt:** id, party_id, date, amount, mode, and the bills it is allocated to (or "on account").
- **Order:** id, party_id, source (WhatsApp, phone or Tally), items, amount, terms_days, dispatch_by, status.
- **Decision:** order_id, model_version, risk, features, option values, recommended move, chosen move, changed fields, override_reason, approver, time.
- **PaymentLink:** order_id, link_id, amount, status, paid_at.
- **AuditEvent:** time; actor (gate, owner, staff, webhook or sync); action; details.
- **Outcome:** bill number, paid_on, days_late, bad flag. Outcomes feed training.

## 11. Failure cases

| What goes wrong | What happens |
|---|---|
| The ledger sync fails | The card shows the data's age in red. After 24 hours the gate stops interrupting and orders follow the usual process |
| Receipts aren't matched to bills | They are matched to the oldest bill first, and the card is marked "estimated" |
| A new buyer | The buyer starts from their dalal's record |
| A new dalal | There is no record, so a cautious default applies: ask for an advance or ship less. A hold is only possible when there is an overdue bill |
| A buyer is already in default (a bill more than 90 days past due) | The buyer shows as grade D, "in default", whatever the score. Known issue: days overdue on unpaid bills count as lateness, which the model weighs as safer, so the score itself can be low. The fix is to count lateness on paid bills only and retrain (model README) |
| The language model misreads a message | Unsure fields need confirming; the amount always does |
| A drafted reason contains a number that isn't in the facts | The number check fails, a template is shown, and it is logged |
| The model drifts, for example in a bad season (S8) | A weekly calibration check raises an alert if predicted and actual bad rates differ by more than 5 points, and the last good version is used |
| The buyer doesn't pay the link within 48 hours | The link expires and the card comes back with "ship less" or "hold". Nothing is cancelled automatically |
| The advance is paid but the goods can't ship | A refund from the dashboard; logged |
| A wrong hold on a key buyer | The never-hold list. Holds always need approval |
| Nobody decides | Today's process runs, and nothing is blocked |
| The kill switch | One tap: no cards, no links, everything as before |

## 12. Evals

**Offline, before every model release:**
- **Score check:** calibration by decile, Brier score and ranking (AUC) on a test set split by time.
- **Decision backtest:** net credit margin against the Tally-limit rule (R8) and the 60-day rule (R1), on the same orders.
- **Number check:** every drafted reason must pass, or it is not shown.
- **Message-reading test:** a fixed set of made-up dalal messages in Hinglish, Gujarati and English, with known answers. Field accuracy is reported. A release is blocked if amount accuracy falls below 99% (assumption).

**Online:**
- Acceptance and override rates for each move.
- How overridden orders turn out compared with followed ones.
- The holdout comparison (section 13).

On synthetic data, these show the method, not real-world accuracy.

## 13. How it learns

- Every bill's outcome becomes a training label when the bill is settled or crosses 90 days past due.
- **Fast signals:** whether the advance is paid within 48 hours, the bill's status at day 30, part-payments and overrides.
- **Overrides are data.** If the owner overrides a hold and the buyer pays, the model learns what the owner knew.
- **The holdout:** 20% of flagged orders get no card, and the merchant decides as today.
  - That gives a fair comparison.
  - It also gives outcomes for orders the gate would have held, so the model doesn't learn only from its own choices.
- **New buyers** start from their dalal's record.

## 14. Metrics and pilot

- **Main metric:** net credit margin (N3) = gross margin on credit sales − write-offs − carrying cost at 18% a year.
- **Guardrails:**
  - DSO;
  - the share of bills more than 90 days late;
  - reorder rate, which shows whether buyers are being lost;
  - override rate.
- **Usage:**
  - the first card decided within 7 days of connecting;
  - the share of cards decided before dispatch;
  - still active after 30 days.
- **Pilot:**
  1. Four weeks in shadow mode: cards are computed but not shown, and compared with what the merchant did.
  2. Then randomised: 80% of flagged orders get cards and 20% are the holdout.
  3. Run for at least one credit cycle, about 4–6 months, to read net credit margin.

  Go/no-go thresholds are fixed before the pilot. That decision is Shivansh's.

## 15. What we left out

- No chasing: RazorpayX Collections does that.
- No lending: it is regulated.
- No automatic holds.
- No numbers written by the language model.
- No shared blacklist or data from other sellers.
- No chatbot.
- No Step 2 in this build.

## 16. Assumptions, and how to test them

| # | Assumption | Test |
|---|---|---|
| 1 | Merchants act on the card before dispatch | The share of cards decided before dispatch, in shadow mode and the pilot |
| 2 | Credit buyers introduced by dalals pay a part-advance when asked. This is the riskiest (AD2) | Whether the advance is paid within 48 hours, by dalal, city and grade. Advances are switched off for any segment below the threshold |
| 3 | The model ranks buyers better than the merchant's current rule | A backtest on the merchant's own ledger before the pilot |
| 4 | Margin 12%, recovery 35%, walk-away 10% | Ask the merchant. All three can be edited in the product |
| 5 | Ledgers hold bill-by-bill receipts | Check at onboarding; fall back to oldest-first matching |

## 17. What is real in the prototype

- **Real:**
  - The model: a logistic regression trained in Python on synthetic data. The same scoring runs in the browser.
  - The option values, the re-grade, the backtest numbers and the number check.
- **Simulated:**
  - The ledger: synthetic, calibrated to public figures (N5, C2, C5, F3, S8).
  - The WhatsApp message and how it is read, and the reason text, all written ahead of time.
  - The Payment Link and its webhook: there are no network calls.
  - The Tally writes.
- **No real merchant, buyer or dalal.** Every name is fictional.
