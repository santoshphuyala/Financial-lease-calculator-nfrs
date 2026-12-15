# Sajilo Lease · NFRS 16 lease calculator

A single-page lease accounting calculator for **NFRS 16** (Nepal's equivalent of IFRS 16).
It measures the lease liability and right-of-use asset, builds the amortisation ledger, produces
balanced journal entries, and reports the result by **Bikram Sambat or AD fiscal year** — with a
lessor finance-lease view and a multi-lease portfolio.

Built around local practice: the 1 Shrawan (mid-July) fiscal year and the full BS 2000–2199
calendar, 13% VAT on rentals, and lakh/crore number formatting — with an international grouping
toggle.

No build step, no framework, no runtime dependencies. Everything runs in the browser; nothing is
uploaded.

## Run it

```bash
npm start          # http://localhost:4173
npm test           # calculation-engine and workbook tests (node:test)
```

`server.mjs` is a zero-dependency static file server (Node 18+). Any static host works too — open
`index.html` from the repository root.

## What it calculates

| Output | Detail |
| --- | --- |
| **Lease liability** | Present value of lease payments not paid at commencement, discounted at the periodic rate |
| **Right-of-use asset** | Liability + payments at commencement + initial direct costs + restoration − incentives |
| **Amortisation ledger** | Opening liability, interest, payment, VAT, closing liability, depreciation, ROU carrying amount |
| **Journal entries** | Day-one recognition and one balanced entry per period |
| **Fiscal-year report** | Opening and closing liability and ROU, additions, interest, principal repaid, depreciation and cash by year |
| **Monthly roll-forward** | The same positions at every calendar month end — the raw material for BS monthly reporting |
| **Lessor view** | Net investment, gross investment, unearned finance income, profit on sale, finance income by year |
| **Portfolio** | Add several leases, compare balance-sheet exposure and first full-year charges, export the lot |
| **Exemptions** | Short-term (≤ 12 months) and low-value advisory, with the straight-line comparison |
| **Exports** | CSV and a real `.xlsx` workbook (Summary, Schedule, Fiscal, Monthly, Journal, Portfolio); print-ready report; shareable link |

### Inputs supported

- **AD or Bikram Sambat dates.** Pick a BS date from 2000–2199 and the AD date follows; the whole
  report — table dates, journals, fiscal labels — switches calendar. The fiscal-year label can
  optionally carry the AD year beside the BS year (e.g. `FY 2083/84 · AD 2026/27`).
- **Lessee or lessor.** The lessor view derecognises the asset and uses the net-investment method.
- Monthly, quarterly, semi-annual or annual payments, in **advance** or **arrears**
- **Payment dates on BS month ends** (the Nepali convention) or on the same day each period. On the
  month-end basis a lease that starts mid-month pays a **prorated first instalment**, and the closing
  part-month is prorated the same way, so the instalments cover exactly the term
- Annual escalation — compounding percentage or fixed amount per year
- VAT-inclusive rentals (recoverable VAT is stripped out and shown as an input credit)
- Residual value guarantees, purchase options (with a "reasonably certain" test)
- Ownership transfer / useful-life depreciation
- Initial direct costs, prepaid rent, lease incentives, restoration estimates
- Unguaranteed residual and the asset's carrying amount (lessor)
- Effective-annual or nominal rate conventions
- Configurable AD fiscal-year start (defaults to 17 July); BS fiscal years are always 1 Shrawan

## Method

The engine lives in [`src/calc.js`](src/calc.js) and is pure — every figure in the UI comes from it,
so the numbers can be tested without a browser.

1. **Discount rate.** The annual rate is converted to the payment period:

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

6. **Fiscal years.** A day-by-day roll-forward attributes interest and depreciation to the fiscal
   year each day falls in, so quarterly or annual payments that straddle a boundary are split
   correctly. Cash flows sit in the year of payment. Each year's closing balance is the next year's
   opening balance, and additions are shown once, in the year the lease is recognised.

7. **Bikram Sambat.** [`src/bs.js`](src/bs.js) converts between AD and BS using the bundled
   BS 2000–2199 month-length table in [`src/bs-data.js`](src/bs-data.js). The fiscal year is the BS
   year beginning 1 Shrawan (month 4). Labels come out as `FY 2082/83`.

8. **Lessor finance lease** (NFRS 16.61–66). The net investment is the PV of the lease receipts plus
   any unguaranteed residual; gross investment is the undiscounted total; unearned finance income
   is released over the term at the effective rate. Where the asset's carrying amount differs from
   the net investment, the difference is a day-one profit or loss on sale. Receipts at commencement
   reduce the net investment and are not finance income.

9. **Rounding.** Schedule amounts are rounded to the cent for display; the last depreciating month
   is plugged so the ROU asset lands exactly on zero, and sub-five-cent noise is cleared. The
   "integrity checks" card reconciles the PV, liability roll-forward, ROU roll-forward, closing
   balance and monthly roll-forward on every recalculation.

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
| Lessor finance leases | NFRS 16.61–66 |

## Assumptions and limitations

- Straight-line depreciation, no residual value on the ROU asset, no impairment review.
- Restoration costs are included at their estimated amount and not accreted.
- Recoverable VAT is excluded from the liability. Non-recoverable VAT should stay inside the
  payment.
- No reassessment, remeasurement or modification is modelled — a change in term, rate, payments or
  estimates needs a fresh calculation.
- Lessor accounting is the finance-lease (sales-type) model only. Operating-lease accounting is out
  of scope.
- Tax depreciation, deferred tax and TDS withholding are out of scope.
- Interest accrues once per payment period at the periodic rate (compound, not a 365-day
  money-market basis); only the fiscal-year allocation is day-based.
- The portfolio is stored in this browser's `localStorage` only and holds one currency at a time.
- The tool is an analytical aid, not audit, tax or accounting advice. Confirm the discount rate,
  lease term and classification with your auditor before reporting.

## Project structure

```
index.html             markup and panels
assets/styles.css      design system, responsive layout, print stylesheet
assets/app.js          form binding, rendering, charts, portfolio, exports, share links
src/calc.js            NFRS 16 measurement engine (pure functions)
src/bs.js              AD ⇄ Bikram Sambat conversion and BS fiscal years
src/bs-data.js         bundled BS 2000–2199 month-length calendar
src/format.js          money / percentage / CSV formatting
src/chart.js           dependency-free SVG charts
src/xlsx.js            zero-dependency XLSX writer (SpreadsheetML in a stored ZIP)
tests/calc.test.js     engine tests (node:test)
tests/bs.test.js       calendar and fiscal-year tests
tests/xlsx.test.js     workbook / ZIP structure tests
server.mjs             zero-dependency static server
```

## Tests

`npm test` runs 49 tests, including:

- the IFRS 16 reference example — 10,000 paid annually in arrears for five years at 5%, which must
  discount to **43,294.77**;
- a lessor case: net investment 47,212.40, gross investment 55,000, unearned finance income 7,787.60;
- BS anchors (BS 2083-01-01 = 14 April 2026), round-trip conversions and fiscal-year boundaries;
- fiscal roll-forwards in both calendars and both perspectives, checking that opening balances
  chain and additions appear exactly once;
- payments in advance, VAT stripping, escalation, residual guarantees and purchase options;
- a reconciliation sweep over every frequency/timing/term combination;
- the XLSX writer's ZIP headers, CRCs, escaping and sheet-name sanitisation;
- month-end clamping and hostile input handling.

## Keyboard and accessibility

- Tabs follow the ARIA tabs pattern: arrow keys, Home and End move between views.
- Every input has a label; invalid inputs are marked with `aria-invalid` and described in the error
  banner.
- Charts carry text summaries and hover titles; tables are real tables with sticky headers.
- The print stylesheet hides the controls and lays the whole calculation out as a report.
