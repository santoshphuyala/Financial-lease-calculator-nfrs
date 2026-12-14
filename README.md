# Sajilo Lease · NFRS 16 lease calculator

A single-page lease accounting calculator for lessees reporting under **NFRS 16** (Nepal's
equivalent of IFRS 16). It measures the lease liability and right-of-use asset, builds the full
amortisation ledger, produces balanced journal entries, and reports the result by Nepali fiscal
year.

Built around local practice: the 1 Shrawan (mid-July) fiscal year, 13% VAT on rentals, and
lakh/crore number formatting — with an international grouping toggle.

No build step, no framework, no dependencies. Everything runs in the browser; nothing is uploaded.


## Run it

```bash
npm start          # http://localhost:4173
```

`server.mjs` is a zero-dependency static file server (Node 18+). Any static host works too — open
`index.html` from the repository root.

```bash
npm test           # calculation-engine tests (node:test)
```

## What it calculates

| Output | Detail |
| --- | --- |
| **Lease liability** | Present value of lease payments not paid at commencement, discounted at the periodic rate |
| **Right-of-use asset** | Liability + payments at commencement + initial direct costs + restoration − incentives |
| **Amortisation ledger** | Opening liability, interest, payment, VAT, closing liability, depreciation, ROU carrying amount |
| **Journal entries** | Day-one recognition and one balanced entry per period |
| **Fiscal-year report** | Interest, depreciation, P&L charge, principal repaid, cash paid and closing balances by Nepali FY |
| **Exemptions** | Short-term (≤ 12 months) and low-value advisory, with the straight-line comparison |
| **Exports** | CSV for the schedule, journals and fiscal-year report; print-ready report; shareable link |

### Inputs supported

- Monthly, quarterly, semi-annual or annual payments, in **advance** or **arrears**
- Annual escalation — compounding percentage or fixed amount per year
- VAT-inclusive rentals (recoverable VAT is stripped out and shown as an input credit)
- Residual value guarantees and purchase options (with a "reasonably certain" test)
- Ownership transfer / useful-life depreciation
- Initial direct costs, prepaid rent, lease incentives, restoration estimates
- Effective-annual or nominal rate conventions
- Configurable fiscal-year start (defaults to 17 July)

## Method

The engine lives in [`src/calc.js`](src/calc.js) and is pure — every figure in the UI comes from it,
so the numbers can be tested without a browser.

1. **Discount rate.** The annual incremental borrowing rate is converted to the payment period:

   - *Effective annual* (default): `r = (1 + a)^(months/12) − 1`
   - *Nominal annual*: `r = a × months/12`

2. **Lease liability** (NFRS 16.26–28): `PV = Σ paymentₜ ÷ (1 + r)ᵗ`, including residual value
   guarantees and purchase options that are reasonably certain to be exercised.

3. **Payments at commencement.** A payment made on day one is *not* included in the liability
   (NFRS 16.26 measures the payments "not paid at that date"). It is added to the ROU asset
   instead, so the Day 1 schedule row opens at the pre-payment balance and closes at the reported
   liability.

4. **Right-of-use asset** (NFRS 16.24): liability + payments at/before commencement + initial
   direct costs + restoration provision − incentives received.

5. **Subsequent measurement** (NFRS 16.29–38): interest accretes on the liability at `r`, payments
   reduce it, and the ROU asset is depreciated straight line over the lease term — or over the
   useful life where ownership transfers or a purchase option is reasonably certain.

6. **Fiscal years.** Interest and depreciation are spread month by month across the fiscal years
   they accrue in, so quarterly or annual payments that straddle 1 Shrawan are split correctly.
   Cash flows sit in the year of payment.

7. **Rounding.** Schedule amounts are rounded to the cent for display; the last depreciating month
   is plugged so the ROU asset lands exactly on zero, and sub-five-cent liability noise is cleared.
   The "integrity checks" card reconciles the PV, the liability roll-forward, the ROU roll-forward
   and the closing balance on every recalculation.

### NFRS 16 references

| Area | Reference |
| --- | --- |
| Recognition exemptions — short-term and low-value | NFRS 16.5–8 |
| Initial measurement of the ROU asset | NFRS 16.24 |
| Initial measurement of the lease liability | NFRS 16.26–28 |
| Subsequent measurement of the ROU asset | NFRS 16.29–32 |
| Subsequent measurement of the lease liability | NFRS 16.36–38 |
| Reassessment and modification | NFRS 16.39–46 |
| Presentation and disclosure | NFRS 16.47–60 |

## Assumptions and limitations

- Straight-line depreciation, no residual value on the ROU asset, no impairment review.
- Restoration costs are included at their estimated amount and not accreted.
- Recoverable VAT is excluded from the liability. Non-recoverable VAT should stay inside the
  payment.
- No reassessment, remeasurement or modification is modelled — a change in term, rate, payments or
  estimates needs a fresh calculation.
- Tax depreciation, deferred tax, TDS withholding and lessor accounting are out of scope.
- Day counts are ignored; each period is an equal fraction of a year.
- The tool is an analytical aid, not audit, tax or accounting advice. Confirm the discount rate,
  lease term and classification with your auditor before reporting.

## Project structure

```
index.html             markup and panels
assets/styles.css      design system, responsive layout, print stylesheet
assets/app.js          form binding, rendering, charts, exports, share links
src/calc.js            NFRS 16 measurement engine (pure functions)
src/format.js          money / percentage / CSV formatting
src/chart.js           dependency-free SVG charts
tests/calc.test.js     engine tests (node:test)
server.mjs             zero-dependency static server
```

## Tests

`npm test` runs 25 tests, including:

- the IFRS 16 reference example — 10,000 paid annually in arrears for five years at 5%, which must
  discount to **43,294.77**;
- payments in advance, where the commencement payment is excluded from the liability;
- VAT stripping, escalation, residual guarantees and purchase options;
- fiscal-year allocation across a 1 Shrawan boundary;
- a reconciliation sweep over every frequency/timing/term combination;
- month-end clamping and hostile input handling.

## Keyboard and accessibility

- Tabs follow the ARIA tabs pattern: arrow keys, Home and End move between views.
- Every input has a label; invalid inputs are marked with `aria-invalid` and described in the error
  banner.
- Charts carry text summaries and hover titles; tables are real tables with sticky headers.
- The print stylesheet hides the controls and lays the whole calculation out as a report.
