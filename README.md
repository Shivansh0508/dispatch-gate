# Dispatch Gate

A concept for Razorpay's AI Assistant Product Manager assignment, Track 1 (Recover and Grow with AI): an Agent Studio agent that helps B2B sellers set the credit terms for each order before it ships.

Dispatch Gate is a concept, not a Razorpay product. The firms and people in it are made up, and the data is synthetic.

- **Live prototype:** https://dispatch-gate-rzp.netlify.app/
- **Video:** https://youtu.be/UkfunGOdkT4
- **AI build log:** [AI_BUILD_LOG.md](AI_BUILD_LOG.md)
- **Product spec:** [SPEC.md](SPEC.md): the four moves, the signals, the formula that prices each move, failure cases, evals and the pilot design

## What's here

- `prototype/` is the clickable prototype: a plain web page with no frameworks that works offline. Open `prototype/index.html` in a browser. The scoring and pricing run in `js/engine.js`, and `tools/parity.js` checks them against the Python model.
- `model/` holds the synthetic-ledger simulator, the risk model (logistic regression on 11 signals) and the replay against the trade's own rules. With Python 3, numpy and scikit-learn, `python model/build.py` rebuilds `model/results.json` and `prototype/js/data.js`. See `model/README.md` for the results and what they do and don't show.

## Notes

- No real merchant's data is used. The ledgers are synthetic, shaped by public sources.
- In `model/simulate.py`, the list of real shop and firm names that the synthetic names must never match is left out, to keep those names private. The published data was generated and checked with it, and this copy rebuilds the same results byte for byte.
- The IDs in brackets in `SPEC.md` point to a working fact sheet that isn't published, because it names real people from court cases. The pitch deck's Appendix 1 lists the sources.
