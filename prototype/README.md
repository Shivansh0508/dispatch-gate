# Dispatch Gate: clickable prototype

Dispatch Gate is a concept agent for Razorpay's Agent Studio. It serves B2B sellers who sell on credit. Before an order ships, it prices each move in rupees and suggests one:

- ship as asked;
- ask for part of the money upfront, collected by a Razorpay Payment Link;
- ship half the order now;
- hold the order until an overdue bill is paid.

The owner approves every move. After that, Razorpay products that exist today do the work: the Payment Link, the `payment_link.paid` webhook and Smart Collect for the balance. If a bill still runs late, it goes to RazorpayX's Collections Agent, which Razorpay announced in March 2026.

The demo merchant is a fictional textile wholesaler, Kesariya Fabrics. The merchant, its buyers, its brokers and every number are **synthetic**. No real person or business is shown.

The colours follow Razorpay's open-source Blade design system. The type has two voices. Eczar, an Indian typeface by Vaibhav Singh at Rosetta with its own ₹ sign, sets the titles, the agent's decisions and the money figures. Inter, the text font of Blade, sets everything that is read or clicked. Both fonts are under the SIL Open Font License. They are embedded in the page, so it works offline, and their licence texts are in `fonts/`.

The Razorpay logo at the top left is Razorpay's own file, taken unchanged from razorpay.com. It is there to show that this is work for Razorpay's assignment, and the Start screen says so in words. It also says that Dispatch Gate is a concept, not a Razorpay product. The integration is a concept too: the page makes no network calls.

## Open it

Double-click `index.html`. It runs in Chrome, Edge, Brave or Firefox, straight from the file. It needs no server and no internet connection.

To share a link, host the folder yourself. Either option works:

- **Netlify:** drag this `prototype` folder onto app.netlify.com/drop.
- **GitHub Pages:** put the folder in a repository. Under Settings → Pages, choose the branch, then open the address it gives.

The browser remembers what you did in the demo. **Restart** (top right) starts again from the beginning.

## The walk-through (about 90 seconds)

The demo is a start screen and then one screen for each of the seven checkpoints in the brief, in the brief's order. The seven checkpoints run across the top, joined like a road: a solid line up to the current one, dashed after it. The column on the left gives the current checkpoint's number in large type, quotes it and answers it in a few lines, and a **Try this** box above the **Next** button says what to do. On **Your call**, the top of the screen shows where order SO-24129 is: a route from the seller in Surat, through the Dispatch Gate, to the buyer in Indore. The order waits at the gate and moves only when you do something: the barrier lifts and the order goes through when the advance is paid, and for "ship half" one half goes through while the other waits. A white panel always means one of the product's own screens; explanations sit on the grey background without a box. Move with **Next**, by clicking a checkpoint, or with the ← and → keys.

| Step | The brief asks for | What you do |
|---|---|---|
| Start | (Track 1) | Dispatch Gate is already switched on, as a new agent on an Agent Studio page next to the agents Razorpay already lists. Press **Open order SO-24129**. The switch still turns it off. |
| 1. Signal | The data or signal that identifies the opportunity | A broker's WhatsApp order arrives, and the agent reads it into a draft order by itself as the screen opens. Check the confidence on each field. The amount always needs the owner's yes: it waits, unticked, for a moment, and then the demo ticks it for you (untick it to try it by hand). The buyer's last 12 bills show the change: on time for a year, then late. |
| 2. Why AI | Why AI is necessary, and what it does better than a fixed rule | Tally's limit says ship, the 60-day rule says stop, the agent says ask 50% upfront. Try three other sample buyers with one click, or drag the three sliders (lateness, overdue amount, order size), and watch the rules flip while the agent changes its move. |
| 3. Suggestion | The recommendation or action the product produces | Four moves, each priced as the expected profit on this order. Pick another move, or drag the handle on the order bar to change the advance. The handle stops only at the advances the agent prices: 20%, 30%, 50% and 100%. |
| 4. Your call | What the merchant can review, change, approve or stop | Review the move, the WhatsApp message (English or Hinglish) and the Payment Links API call. Approve it, or ship as asked instead with a reason. Then play the buyer: pay the link, let it expire, or (for a hold) don't pay, and watch the order at the gate. |
| 5. Learning | How the system learns from the outcome | The loop for this order (signal, decision, fast signal, Sunday retrain) and the Sunday re-grade: approve or keep nine credit-limit changes. |
| 6. Trust | Accuracy, permissions, trust and failure cases | Change a number in a reason and watch the number check block it. See what the owner, staff and broker can each do. Use the kill switch. Read the failure cases and the audit trail of your own clicks. |
| 7. Outcome | The business outcome you would measure | Your results from this run, the replay on the synthetic ledger (net credit margin against the Tally limit, the 60-day rule and shipping to everyone), and what Razorpay gets. |

Skipping ahead is fine: each screen fills in the earlier steps so it still makes sense.

## What is real and what is simulated

| Real | Simulated |
|---|---|
| The risk model, trained in Python (`../model`). The same scoring runs in this page, and `tools/parity.js` checks that the two match. | The ledger and every name. |
| The price of each move, the sliders' results, the re-grade, the replay numbers and the number check. | The WhatsApp message and how it is read. The reasons' wording is written ahead of time, from computed facts. |
| | Payment Links, webhooks, Smart Collect, the Collections hand-off and Tally writes: no network calls are made, and the buyer's actions are buttons. |

## Files

| File | What it is |
|---|---|
| `index.html` | The page shell. |
| `css/app.css` | All styles. It respects "reduce motion" and works down to phone width. |
| `css/fonts.css` | The two fonts, embedded so the page needs no internet connection: Eczar, from the Google Fonts repository, cut down to Latin letters and the ₹ sign; and Inter, unchanged from Razorpay's Blade design system. |
| `fonts/` | The fonts' licence texts (SIL Open Font License 1.1). |
| `img/razorpay-logo.svg` | Razorpay's logo, as published at razorpay.com/assets/razorpay-logo.svg. Not edited. |
| `js/data.js` | The synthetic ledger, the model and the replay results. `../model/build.py` writes it; don't edit it by hand. |
| `js/engine.js` | The scoring and pricing, ported line by line from `build.py`. |
| `js/app.js` | The eight screens, the interactions and the demo state. |
| `tools/parity.js` | `node tools/parity.js` checks that the page's scoring matches Python on every demo order. |

Earlier versions are kept in `../archive/`: `prototype-v6-1-route/` is this demo in Blade's two fonts (TASA Orbiter and Inter), before the titles and figures moved to Eczar, `prototype-v6-drawing/` is this demo when the order was drawn above every screen (a bale on a road past a godown, a booth and a signpost), `prototype-v5-plain/` is it before it was redesigned around the gate, `prototype-v4-left-column/` is it before its second design pass, `prototype-v3-seven-steps/` is the same demo with a dark panel on the left and a step bar, and `prototype-v2-detailed/` is the more detailed version (orders queue, buyers, charts).
