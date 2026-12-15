import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeLease,
  periodicRate,
  addMonths,
  addBsMonths,
  bsMonthEnd,
  dayDiff,
  monthsBetween,
  parseISO,
  toISO,
  fiscalYearOf,
  normalizeInput,
  round2,
} from '../src/calc.js';
import { adToBs, bsToAd, daysInBsMonth } from '../src/bs.js';

const bsToAdLocal = (bs) => bsToAd(bs);

const close = (actual, expected, tolerance = 0.02, message = '') => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message} expected ${expected} ±${tolerance}, got ${actual}`,
  );
};

const base = {
  commencementDate: '2026-01-01',
  termMonths: 60,
  frequency: 12,
  timing: 'arrears',
  paymentBasis: 'period',
  payment: 10000,
  escalationMode: 'none',
  annualRate: 5,
  rateConvention: 'effective',
};

test('IFRS 16 reference case: 10,000 p.a. in arrears for 5 years at 5%', () => {
  const result = computeLease(base);
  assert.equal(result.ok, true);
  close(result.summary.liabilityInitial, 43294.77, 0.02, 'initial liability');
  close(result.summary.rouAsset, 43294.77, 0.02, 'ROU asset');
  assert.equal(result.summary.numberOfPayments, 5);
  close(result.summary.totalInterest, 6705.23, 0.05, 'total interest');
  close(result.rows.at(-1).closing, 0, 0.001, 'closing balance');
});

test('payments in advance: commencement payment is excluded from the liability', () => {
  const result = computeLease({ ...base, timing: 'advance' });
  assert.equal(result.ok, true);
  close(result.summary.liabilityInitial, 35459.51, 0.03, 'net initial liability');
  close(result.summary.commencementPayments, 10000, 0.001, 'commencement payment');
  close(result.summary.liabilityGross, 45459.51, 0.03, 'gross liability');
  close(result.summary.rouAsset, 45459.51, 0.03, 'ROU asset');
  close(result.summary.totalInterest, 4540.49, 0.06, 'total interest');
  close(result.rows.at(-1).closing, 0, 0.05, 'closing balance');

  // Interest is lower than the arrears case because the first payment is prepaid.
  const arrears = computeLease(base);
  assert.ok(result.summary.totalInterest < arrears.summary.totalInterest);
});

test('periodic rate conversion', () => {
  close(periodicRate(12, 1, 'effective'), Math.pow(1.12, 1 / 12) - 1, 1e-12);
  close(periodicRate(12, 3, 'effective'), Math.pow(1.12, 0.25) - 1, 1e-12);
  close(periodicRate(8, 3, 'nominal'), 0.02, 1e-12);
  close(periodicRate(0, 1, 'effective'), 0, 1e-12);
});

test('nominal quarterly discounting matches a manual annuity', () => {
  const result = computeLease({
    ...base,
    termMonths: 12,
    frequency: 3,
    timing: 'arrears',
    payment: 1000,
    annualRate: 8,
    rateConvention: 'nominal',
  });
  const expected = (1000 * (1 - Math.pow(1.02, -4))) / 0.02;
  close(result.summary.liabilityInitial, expected, 0.01, 'PV of quarterly annuity');
  close(result.summary.totalInterest, 4000 - expected, 0.02, 'interest');
});

test('VAT-inclusive payments are stripped of recoverable VAT', () => {
  const result = computeLease({
    ...base,
    termMonths: 12,
    frequency: 1,
    payment: 11300,
    vatInclusive: true,
    vatRate: 13,
  });
  const net = computeLease({ ...base, termMonths: 12, frequency: 1, payment: 10000, vatInclusive: false });
  close(result.summary.liabilityInitial, net.summary.liabilityInitial, 0.01, 'liability net of VAT');
  close(result.summary.totalVat, 12 * 1300, 0.01, 'VAT total');
  close(result.summary.totalCash, 12 * 11300, 0.05, 'cash total');
  assert.ok(result.summary.totalCash > result.summary.totalNetPayments);
});

test('escalation compounds at each lease anniversary', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-01-01',
    termMonths: 24,
    frequency: 12,
    timing: 'arrears',
    payment: 1000,
    escalationMode: 'percent',
    escalationValue: 10,
    annualRate: 0,
  });
  close(result.summary.liabilityInitial, 2100, 0.01, 'undiscounted escalated payments');
  const pays = result.rows.filter((r) => r.payment > 0).map((r) => r.payment);
  assert.deepEqual(pays, [1000, 1100]);
});

test('fixed-amount escalation applies per year', () => {
  const result = computeLease({
    ...base,
    termMonths: 36,
    frequency: 12,
    payment: 1000,
    escalationMode: 'amount',
    escalationValue: 250,
    annualRate: 0,
  });
  const pays = result.rows.filter((r) => r.payment > 0).map((r) => r.payment);
  assert.deepEqual(pays, [1000, 1250, 1500]);
});

test('initial direct costs, incentives, prepaid rent and restoration flow into ROU', () => {
  const result = computeLease({
    ...base,
    timing: 'arrears',
    initialDirectCosts: 2000,
    incentives: 1500,
    prepaid: 800,
    restoration: 600,
  });
  close(
    result.summary.rouAsset,
    result.summary.liabilityInitial + 2000 - 1500 + 800 + 600,
    0.01,
    'ROU build-up',
  );
  assert.equal(result.summary.rouComponents.incentives, -1500);
});

test('residual value guarantee is discounted and settled at the end', () => {
  const plain = computeLease(base);
  const withRvg = computeLease({ ...base, residualGuarantee: 5000 });
  close(
    withRvg.summary.liabilityInitial - plain.summary.liabilityInitial,
    5000 / Math.pow(1.05, 5),
    0.02,
    'PV of RVG',
  );
  close(withRvg.rows.at(-1).closing, 0, 0.02, 'closing after RVG settlement');
  close(withRvg.summary.totalNetPayments - plain.summary.totalNetPayments, 5000, 0.01, 'cash added');
});

test('purchase option only enters the liability when reasonably certain', () => {
  const notCertain = computeLease({ ...base, purchaseOption: 8000, purchaseCertain: false });
  const certain = computeLease({ ...base, purchaseOption: 8000, purchaseCertain: true });
  close(
    certain.summary.liabilityInitial - notCertain.summary.liabilityInitial,
    8000 / Math.pow(1.05, 5),
    0.02,
    'option PV',
  );
  assert.ok(notCertain.warnings.some((w) => w.includes('reasonably certain')));
});

test('ownership transfer depreciates the ROU asset over the useful life', () => {
  const result = computeLease({
    ...base,
    termMonths: 24,
    frequency: 12,
    ownershipTransfer: true,
    usefulLifeMonths: 60,
  });
  close(result.summary.depreciationMonths, 60, 0);
  assert.ok(result.summary.rouAtTermEnd > 0, 'ROU remains after the lease term');
  close(result.summary.totalDepreciation, result.summary.rouAsset, 0.05, 'ROU fully depreciated');
  close(result.rows.at(-1).rouClosing, 0, 0.01, 'last row closes the ROU asset');
  assert.equal(result.rows.at(-1).kind, 'depreciation-end');
  assert.equal(result.rows.at(-1).date, '2031-01-01', 'tail row at the end of useful life');
});

test('short-term leases are flagged for the recognition exemption', () => {
  const short = computeLease({ ...base, termMonths: 12, frequency: 1, payment: 20000, annualRate: 0 });
  assert.equal(short.exemption.shortTerm, true);
  close(short.exemption.straightLineMonthly, 20000, 0.01, 'straight-line monthly cost');

  const long = computeLease({ ...base, termMonths: 36, frequency: 12 });
  assert.equal(long.exemption.shortTerm, false);
});

test('fiscal-year buckets reconcile to the schedule totals', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-01-15',
    termMonths: 36,
    frequency: 1,
  });
  const interest = round2(result.fiscal.reduce((s, f) => s + f.interest, 0));
  const depreciation = round2(result.fiscal.reduce((s, f) => s + f.depreciation, 0));
  const payments = round2(result.fiscal.reduce((s, f) => s + f.netPayments, 0));
  close(interest, result.summary.totalInterest, 0.05, 'fiscal interest');
  close(depreciation, result.summary.totalDepreciation, 0.05, 'fiscal depreciation');
  close(payments, result.summary.totalNetPayments, 0.05, 'fiscal payments');
  assert.ok(result.fiscal.length >= 3);
  assert.match(result.fiscal[0].label, /^FY \d{4}\/\d{2}$/);
});

test('fiscal-year boundary respects Shrawan 1 (17 July)', () => {
  const before = fiscalYearOf(parseISO('2026-07-16'), 7, 17);
  const after = fiscalYearOf(parseISO('2026-07-17'), 7, 17);
  assert.equal(before.label, 'FY 2025/26');
  assert.equal(after.label, 'FY 2026/27');
});

test('journal entries balance, including day one', () => {
  const result = computeLease({
    ...base,
    termMonths: 24,
    frequency: 3,
    timing: 'advance',
    payment: 25000,
    vatInclusive: true,
    initialDirectCosts: 5000,
    incentives: 3000,
    restoration: 2000,
  });
  for (const entry of result.journal) {
    close(entry.debitTotal, entry.creditTotal, 0.01, `entry ${entry.id} balances`);
    assert.ok(entry.lines.length > 0, `entry ${entry.id} has lines`);
  }
  const dayOne = result.journal[0];
  assert.equal(dayOne.id, 'day-one');
  close(dayOne.debitTotal, result.summary.rouAsset + result.summary.vatAtCommencement + 3000, 0.05);
});

test('schedule satisfies all internal checks', () => {
  const result = computeLease({
    ...base,
    termMonths: 48,
    frequency: 1,
    timing: 'advance',
    escalationMode: 'percent',
    escalationValue: 7.5,
    annualRate: 11.25,
    initialDirectCosts: 15000,
    incentives: 5000,
    residualGuarantee: 30000,
    restoration: 9000,
  });
  for (const check of result.checks) {
    assert.ok(
      check.pass,
      `${check.label}: expected ${check.expected}, got ${check.actual}`,
    );
  }
  close(result.summary.totalDepreciation + result.summary.rouAtTermEnd, result.summary.rouAsset, 0.1);
});

test('dates clamp to month end and never drift', () => {
  const jan31 = parseISO('2026-01-31');
  assert.equal(`${addMonths(jan31, 1).y}-02-28`, '2026-02-28');
  assert.equal(`${addMonths(jan31, 2).y}-03-31`, '2026-03-31');
  assert.equal(`${addMonths(jan31, 13).y}-02-28`, '2027-02-28');

  const result = computeLease({
    ...base,
    commencementDate: '2026-01-31',
    termMonths: 3,
    frequency: 1,
    timing: 'arrears',
  });
  assert.equal(result.rows[1].date, '2026-02-28');
  assert.equal(result.rows[2].date, '2026-03-31');
  assert.equal(result.rows[3].date, '2026-04-30');
});

test('invalid inputs produce field-level errors rather than NaN', () => {
  const result = computeLease({ ...base, commencementDate: '2026-02-30' });
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].field, 'commencementDate');

  const zero = computeLease({ ...base, payment: 0 });
  assert.equal(zero.ok, false);
  assert.ok(zero.errors.some((e) => e.field === 'payment'));

  const tooShort = computeLease({ ...base, termMonths: 6, frequency: 12 });
  assert.equal(tooShort.ok, false);
});

test('non-divisible terms fall back to whole periods with a warning', () => {
  const result = computeLease({ ...base, termMonths: 30, frequency: 12 });
  assert.equal(result.ok, true);
  assert.equal(result.summary.numberOfPayments, 2);
  assert.ok(result.warnings.some((w) => w.includes('not a whole number')));
});

test('zero discount rate behaves like a simple sum', () => {
  const result = computeLease({
    ...base,
    termMonths: 30,
    frequency: 1,
    timing: 'arrears',
    payment: 1000,
    annualRate: 0,
  });
  close(result.summary.liabilityInitial, 30000, 0.001);
  close(result.summary.totalInterest, 0, 0.001);
  assert.ok(result.checks.every((c) => c.pass));
});

test('normalisation rejects hostile input', () => {
  const input = normalizeInput({
    termMonths: '-12',
    frequency: 7,
    annualRate: '400',
    vatRate: -5,
    timing: 'whenever',
    payment: '1,250.50',
  });
  assert.equal(input.termMonths, 0);
  assert.equal(input.frequency, 1);
  assert.equal(input.annualRate, 100);
  assert.equal(input.vatRate, 0);
  assert.equal(input.paymentBasis, 'bsMonthEnd');
  assert.equal(input.timing, 'arrears');
  assert.equal(input.payment, 1250.5);
  assert.equal(normalizeInput({ paymentBasis: 'period', timing: 'advance' }).timing, 'advance');
});

test('annual payments straddling 1 Shrawan are split across fiscal years', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-01-01',
    termMonths: 24,
    frequency: 12,
    timing: 'arrears',
    payment: 100000,
    annualRate: 12,
    escalationMode: 'none',
  });
  const total = round2(result.fiscal.reduce((s, f) => s + f.interest, 0));
  close(total, result.summary.totalInterest, 0.05, 'fiscal interest total');

  const labels = result.fiscal.map((f) => f.label);
  assert.ok(labels.includes('FY 2025/26'), `labels: ${labels}`);
  assert.ok(labels.includes('FY 2026/27'));
  assert.ok(labels.includes('FY 2027/28'));

  // The first fiscal year only covers January–mid July 2026, so it cannot hold
  // a full year of interest.
  assert.ok(result.fiscal[0].interest > 0);
  assert.ok(result.fiscal[0].interest < result.summary.totalInterest / 2);

  // Cash is recognised in the year the payment is made.
  const fy2627 = result.fiscal.find((f) => f.label === 'FY 2026/27');
  assert.equal(fy2627.netPayments, 100000);
  assert.equal(fy2627.payments, 1);
});

test('every frequency and timing combination reconciles', () => {
  for (const frequency of [1, 3, 6, 12]) {
    for (const timing of ['advance', 'arrears']) {
      for (const termMonths of [12, 24, 36, 60]) {
        if (termMonths % frequency !== 0) continue;
        const result = computeLease({
          ...base,
          frequency,
          timing,
          termMonths,
          payment: 17500,
          annualRate: 9.75,
          escalationMode: 'percent',
          escalationValue: 6,
          vatInclusive: frequency === 3,
          initialDirectCosts: 12000,
          incentives: 4000,
          restoration: 7000,
          residualGuarantee: 15000,
        });
        assert.equal(result.ok, true, `${frequency}/${timing}/${termMonths}`);
        for (const check of result.checks) {
          assert.ok(check.pass, `${frequency}/${timing}/${termMonths}: ${check.label}`);
        }
        assert.ok(Math.abs(result.rows.at(-1).closing) <= 0.05);
        close(
          result.summary.totalDepreciation + result.summary.rouAtTermEnd,
          result.summary.rouAsset,
          0.1,
          `${frequency}/${timing}/${termMonths} ROU roll-forward`,
        );
      }
    }
  }
});

test('cash flows carry at most two decimals', () => {
  const result = computeLease({
    ...base,
    frequency: 1,
    payment: 33333.33,
    escalationMode: 'percent',
    escalationValue: 4.5,
    annualRate: 10.5,
    vatInclusive: true,
  });
  for (const row of result.rows) {
    close(row.payment, round2(row.payment), 1e-9, 'payment rounded to cents');
    close(row.vat, round2(row.vat), 1e-9, 'VAT rounded to cents');
  }
});

test('interest never goes negative and the balance never goes below zero', () => {
  const result = computeLease({ ...base, annualRate: 0.5, termMonths: 120, frequency: 1 });
  for (const row of result.rows) {
    assert.ok(row.interest >= 0);
    assert.ok(row.closing >= -0.01, `closing ${row.closing} at ${row.date}`);
    assert.ok(row.rouClosing >= -0.01);
  }
});

/* ------------------------------------------------------------------ *
 * Bikram Sambat fiscal reporting
 * ------------------------------------------------------------------ */

test('BS fiscal years group a lease that starts on 1 Shrawan', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2025-07-17',
    termMonths: 24,
    frequency: 1,
    timing: 'advance',
    payment: 100000,
    annualRate: 10,
    escalationMode: 'none',
    dateSystem: 'BS',
  });

  assert.deepEqual(result.fiscal.map((f) => f.label), ['FY 2082/83', 'FY 2083/84']);
  assert.deepEqual(result.fiscal.map((f) => f.shortLabel), ['2082/83', '2083/84']);
  assert.equal(result.fiscal[0].system, 'BS');
  assert.equal(result.fiscal[0].start, '2025-07-17');
  assert.equal(result.fiscal[0].end, '2026-07-16');
  assert.equal(result.fiscal[1].end, '2027-07-16');
  assert.deepEqual(result.fiscal.map((f) => f.months), [12, 12]);

  // Positions chain from year to year and the liability is fully settled.
  close(result.fiscal[0].openingLiability, 0, 0.01, 'opening liability');
  close(result.fiscal[0].additions, result.summary.liabilityInitial, 0.01, 'additions');
  close(result.fiscal[1].openingLiability, result.fiscal[0].closingLiability, 0.01, 'chained opening');
  close(result.fiscal[1].closingLiability, 0, 0.01, 'closing liability');
  close(result.fiscal[0].closingRou, result.fiscal[1].openingRou, 0.01, 'chained ROU');
  close(result.fiscal[1].closingRou, 0, 0.01, 'closing ROU');

  close(
    round2(result.fiscal.reduce((s, f) => s + f.interest, 0)),
    result.summary.totalInterest,
    0.02,
    'fiscal interest'
  );
  close(
    round2(result.fiscal.reduce((s, f) => s + f.principal, 0)),
    round2(result.summary.totalNetPayments - result.summary.commencementPayments),
    0.02,
    'principal repaid'
  );
  close(
    round2(result.fiscal.reduce((s, f) => s + f.cash, 0)),
    result.summary.totalCash,
    0.02,
    'cash'
  );
});

test('BS fiscal years roll-forward even when the lease starts mid-year', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-03-15',
    termMonths: 30,
    frequency: 1,
    timing: 'arrears',
    payment: 18750,
    annualRate: 11.5,
    escalationMode: 'none',
    dateSystem: 'BS',
  });

  assert.ok(result.fiscal.length >= 4);
  const total = round2(result.fiscal.reduce((s, f) => s + f.interest, 0));
  close(total, result.summary.totalInterest, 0.02, 'fiscal interest');

  let expectedOpening = 0;
  for (const bucket of result.fiscal) {
    close(bucket.openingLiability, expectedOpening, 0.01, `${bucket.label} opening`);
    close(
      bucket.closingLiability,
      round2(bucket.openingLiability + bucket.additions + bucket.interest - bucket.principal),
      0.01,
      `${bucket.label} closing`
    );
    expectedOpening = bucket.closingLiability;
  }
  close(result.fiscal.at(-1).closingLiability, 0, 0.01, 'fully settled');

  // The first fiscal year starts on 1 Shrawan, before the lease begins.
  const labels = result.fiscal.map((f) => f.label);
  assert.ok(labels.includes('FY 2082/83'));
  const first = result.fiscal.find((f) => f.label === 'FY 2082/83');
  assert.equal(first.start, '2025-07-17');
  assert.ok(first.months < 12);
});

test('AD fiscal labels stay in AD when BS mode is off', () => {
  const ad = computeLease({ ...base, commencementDate: '2025-07-17', dateSystem: 'AD' });
  const bs = computeLease({ ...base, commencementDate: '2025-07-17', dateSystem: 'BS' });
  assert.match(ad.fiscal[0].label, /^FY \d{4}\/\d{2}$/);
  assert.equal(ad.fiscal[0].start, '2025-07-17');
  assert.equal(bs.fiscal[0].label, 'FY 2082/83');
  close(ad.summary.totalInterest, bs.summary.totalInterest, 0.01, 'same economics');
});

/* ------------------------------------------------------------------ *
 * Lessor / finance-lease perspective
 * ------------------------------------------------------------------ */

const lessorBase = {
  commencementDate: '2026-01-01',
  termMonths: 60,
  frequency: 12,
  timing: 'arrears',
  paymentBasis: 'period',
  payment: 10000,
  annualRate: 5,
  escalationMode: 'none',
  vatRate: 0,
  unguaranteedResidual: 5000,
  perspective: 'lessor',
};

test('lessor net investment is the PV of receipts plus the unguaranteed residual', () => {
  const result = computeLease({ ...lessorBase, assetCarryingAmount: 0 });
  const s = result.summary;

  close(s.liabilityGross, 47212.4, 0.01, 'net investment in the schedule');
  close(s.netInvestmentGross, 47212.4, 0.01, 'net investment');
  close(s.grossInvestment, 55000, 0.01, 'gross investment');
  close(s.unearnedFinanceIncome, 7787.6, 0.01, 'unearned finance income');
  close(s.closingNetInvestment, 5000, 0.01, 'closing net investment = residual');
  close(s.totalFinanceIncome, 7787.6, 0.01, 'total finance income');
  close(s.totalDepreciation, 0, 0.01, 'no depreciation for the lessor');
  close(s.rouAsset, 0, 0.01, 'no ROU asset for the lessor');
  close(s.profitOnSale, 0, 0.01, 'no profit when cost equals net investment');
  close(s.assetCarryingAmount, 47212.4, 0.01, 'defaults to net investment');

  // The fiscal schedule closes at the unguaranteed residual.
  close(result.fiscal.at(-1).closingLiability, 5000, 0.01, 'final net investment');
  close(
    round2(result.fiscal.reduce((x, f) => x + f.interest, 0)),
    s.totalFinanceIncome,
    0.02,
    'finance income by year'
  );
  assert.ok(result.fiscal.every((f) => f.isLessor));
});

test('lessor recognises profit on sale when the carrying amount is lower', () => {
  const result = computeLease({ ...lessorBase, assetCarryingAmount: 40000 });
  close(result.summary.profitOnSale, 7212.4, 0.01, 'profit on sale');

  const dayOne = result.journal[0];
  close(dayOne.debitTotal, dayOne.creditTotal, 0.01, 'day-one balances');
  const assetLine = dayOne.lines.find((l) => l.account === 'Leased asset derecognised');
  assert.ok(assetLine, dayOne.lines.map((l) => l.account).join(' | '));
  close(assetLine.credit, 40000, 0.01, 'asset derecognised at carrying amount');
  assert.ok(dayOne.lines.some((l) => l.account === 'Profit on sale of leased asset'));
});

test('lessor journals balance with VAT and a commencement receipt', () => {
  const result = computeLease({
    ...lessorBase,
    timing: 'advance',
    vatRate: 13,
    vatInclusive: true,
    assetCarryingAmount: 30000,
    unguaranteedResidual: 2500,
  });
  assert.ok(result.journal.length > 5);
  for (const entry of result.journal) {
    close(entry.debitTotal, entry.creditTotal, 0.01, entry.label);
  }
  const cashIn = round2(result.journal.reduce(
    (s, e) => s + e.lines.filter((l) => l.account.startsWith('Cash')).reduce((x, l) => x + l.debit, 0),
    0
  ));
  assert.ok(result.summary.totalVat > 0, 'VAT is split out of the inclusive receipt');
  close(cashIn, result.summary.totalCash, 0.01, 'cash collected');
  assert.ok(result.checks.every((c) => c.pass), JSON.stringify(result.checks));
  close(result.fiscal.at(-1).closingLiability, 2500, 0.01, 'residual remains');
});

test('every fiscal year forms a complete roll-forward in both calendars', () => {
  const scenarios = [
    { dateSystem: 'AD', perspective: 'lessee', timing: 'advance' },
    { dateSystem: 'BS', perspective: 'lessee', timing: 'arrears' },
    { dateSystem: 'AD', perspective: 'lessor', timing: 'advance' },
    { dateSystem: 'BS', perspective: 'lessor', timing: 'arrears' },
  ];

  for (const scenario of scenarios) {
    const result = computeLease({
      commencementDate: '2025-09-11',
      termMonths: 42,
      frequency: 3,
      payment: 87500,
      annualRate: 10.75,
      escalationMode: 'percent',
      escalationValue: 4,
      vatRate: 13,
      vatInclusive: true,
      unguaranteedResidual: scenario.perspective === 'lessor' ? 150000 : 0,
      assetCarryingAmount: scenario.perspective === 'lessor' ? 2500000 : 0,
      ...scenario,
    });

    const label = `${scenario.perspective}/${scenario.dateSystem}/${scenario.timing}`;
    let opening = 0;
    let additions = 0;
    for (const bucket of result.fiscal) {
      close(bucket.openingLiability, opening, 0.02, `${label} ${bucket.label} opening`);
      close(
        bucket.closingLiability,
        round2(bucket.openingLiability + bucket.additions + bucket.interest - bucket.principal),
        0.02,
        `${label} ${bucket.label} closing`,
      );
      if (bucket.additions > 0) additions += 1;
      opening = bucket.closingLiability;
    }

    assert.equal(additions, 1, `${label}: the initial measurement appears once`);
    const expectedClose = scenario.perspective === 'lessor' ? 150000 : 0;
    close(result.fiscal.at(-1).closingLiability, expectedClose, 0.02, `${label} final balance`);
    close(
      round2(result.fiscal.reduce((sum, f) => sum + f.interest, 0)),
      result.summary.totalInterest,
      0.05,
      `${label} interest total`,
    );
    close(
      round2(result.fiscal.reduce((sum, f) => sum + f.additions, 0)),
      result.summary.liabilityInitial,
      0.02,
      `${label} additions total`,
    );
  }
});

test('journals post each cash flow exactly once', () => {
  const lessee = computeLease({
    ...base,
    commencementDate: '2026-01-15',
    termMonths: 36,
    frequency: 3,
    timing: 'advance',
    payment: 180000,
    vatInclusive: true,
    vatRate: 13,
    annualRate: 9.5,
    escalationMode: 'percent',
    escalationValue: 5,
    initialDirectCosts: 50000,
    prepaid: 25000,
    incentives: 15000,
    restoration: 100000,
    residualGuarantee: 200000,
    purchaseOption: 50000,
    purchaseCertain: true,
    usefulLifeMonths: 60,
  });

  for (const entry of lessee.journal) {
    close(entry.debitTotal, entry.creditTotal, 0.01, entry.label);
  }
  const paid = round2(lessee.journal.reduce(
    (sum, entry) =>
      sum + entry.lines.filter((l) => l.account === 'Cash / bank').reduce((x, l) => x + l.credit, 0),
    0,
  ));
  close(
    paid,
    round2(lessee.summary.totalCash + lessee.input.prepaid + lessee.input.initialDirectCosts),
    0.02,
    'cash paid once',
  );
  const received = round2(lessee.journal.reduce(
    (sum, entry) =>
      sum + entry.lines.filter((l) => l.account.startsWith('Cash')).reduce((x, l) => x + l.debit, 0),
    0,
  ));
  close(received, lessee.input.incentives, 0.01, 'incentive received once');

  const lessor = computeLease({
    ...lessorBase,
    timing: 'advance',
    vatInclusive: true,
    assetCarryingAmount: 30000,
    unguaranteedResidual: 2500,
  });
  const collected = round2(lessor.journal.reduce(
    (sum, entry) =>
      sum + entry.lines.filter((l) => l.account.startsWith('Cash')).reduce((x, l) => x + l.debit, 0),
    0,
  ));
  close(collected, lessor.summary.totalCash, 0.01, 'cash collected once');
});

test('custom fiscal-year starts clamp to the month and still chain', () => {
  // 31 December: a plain mid-month lease.
  const dec = computeLease({
    ...base,
    commencementDate: '2026-02-10',
    termMonths: 24,
    frequency: 1,
    timing: 'arrears',
    payment: 10000,
    annualRate: 9,
    fyStartMonth: 12,
    fyStartDay: 31,
  });
  assert.equal(dec.fiscal[0].start, '2025-12-31');
  assert.equal(dec.fiscal[0].end, '2026-12-30');
  assert.equal(dec.fiscal[1].start, '2026-12-31');
  assert.equal(dec.fiscal.at(-1).closingLiability, 0);

  // 29 February: the boundary itself moves in non-leap years and a monthly
  // period straddles it, so the ordering must follow the fiscal start.
  const feb = computeLease({
    ...base,
    commencementDate: '2026-02-10',
    termMonths: 24,
    frequency: 1,
    timing: 'arrears',
    payment: 10000,
    annualRate: 9,
    fyStartMonth: 2,
    fyStartDay: 29,
  });
  assert.deepEqual(feb.fiscal.map((f) => f.label), ['FY 2025/26', 'FY 2026/27', 'FY 2027/28']);
  let opening = 0;
  for (const bucket of feb.fiscal) {
    close(bucket.openingLiability, opening, 0.01, `${bucket.label} opening`);
    opening = bucket.closingLiability;
  }
  close(feb.fiscal.at(-1).closingLiability, 0, 0.01, 'settles');
});

test('BS month-end billing prorates the first payment and closes on the term end', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-12-01',
    termMonths: 24,
    frequency: 1,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    prorateFirst: true,
    payment: 29000,
    annualRate: 9,
    escalationMode: 'none',
    dateSystem: 'BS',
  });

  const s = result.summary;
  assert.equal(s.paymentBasis, 'bsMonthEnd');
  assert.equal(s.timing, 'arrears');
  assert.equal(s.firstPayment.date, '2026-12-15');
  assert.equal(s.firstPayment.days, 15);
  assert.equal(s.firstPayment.monthDays, 29);
  assert.equal(s.firstPayment.prorated, true);
  close(s.firstPayment.gross, round2((29000 * 15) / 29), 0.01, 'prorated first payment');

  const dates = result.rows.slice(1).map((row) => row.date);
  // Every date except the closing part-month is the last day of a BS month.
  for (const date of dates.slice(0, -1)) {
    assert.equal(toISO(bsMonthEnd(parseISO(date))), date, `${date} is a BS month end`);
  }
  // The closing part-month lands exactly on the lease term end.
  assert.equal(dates.at(-1), '2028-12-01');
  assert.equal(s.lastPayment.date, '2028-12-01');
  assert.equal(s.lastPayment.prorated, true);
  assert.equal(s.numberOfPayments, 25);

  // Periods tile the term without gaps or overlaps.
  let cursor = '2026-12-01';
  for (const row of result.rows.slice(1)) {
    assert.equal(row.periodStart, cursor);
    cursor = row.date;
  }
  assert.equal(cursor, '2028-12-01');
  assert.equal(
    result.rows
      .slice(1)
      .reduce((sum, row) => sum + dayDiff(parseISO(row.periodStart), parseISO(row.date)), 0),
    dayDiff(parseISO('2026-12-01'), parseISO('2028-12-01')),
  );

  // Every payment is at most one full instalment and the total is within one
  // instalment of the term's rent (the part-months use 29- and 30-day lengths).
  for (const row of result.rows.slice(1)) assert.ok(row.payment <= 29000 + 0.01);
  const total = result.rows.reduce((sum, row) => sum + row.payment, 0);
  close(total, 29000 * 24, 29000, 'payments cover the term');
  close(result.rows.at(-1).closing, 0, 0.05, 'settles');
  close(
    result.monthly.reduce((sum, row) => sum + row.interest, 0),
    s.totalInterest,
    0.05,
    'monthly interest reconciles',
  );
  close(
    result.fiscal.reduce((sum, bucket) => sum + bucket.interest, 0),
    s.totalInterest,
    0.05,
    'fiscal interest reconciles',
  );
  for (const entry of result.journal) {
    close(entry.debitTotal, entry.creditTotal, 0.011, `entry ${entry.id} balances`);
  }
});

test('BS month-end billing without proration charges full months only', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-12-01',
    termMonths: 24,
    frequency: 1,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    prorateFirst: false,
    payment: 29000,
    annualRate: 9,
    escalationMode: 'none',
    dateSystem: 'BS',
  });

  assert.equal(result.summary.firstPayment.gross, 29000);
  assert.equal(result.summary.firstPayment.prorated, false);
  assert.equal(result.summary.numberOfPayments, 24);
  close(result.summary.totalNetPayments, 29000 * 24, 0.01, '24 full payments');
  close(result.rows.at(-1).closing, 0, 0.05, 'settles');

  // The last date is the 24th BS month end, still inside the term.
  const startBs = adToBs(parseISO('2026-12-01'));
  const bs = addBsMonths(startBs, 23);
  const expected = toISO(bsToAdLocal({ ...bs, d: daysInBsMonth(bs.y, bs.m) }));
  assert.equal(result.summary.lastPayment.date, expected);
  assert.ok(result.summary.lastPayment.date < '2028-12-01');
  // The schedule still shows a closing row at the term end.
  assert.equal(result.rows.at(-1).date, '2028-12-01');
});

test('month-end billing forces arrears timing', () => {
  const result = computeLease({ ...base, paymentBasis: 'bsMonthEnd', timing: 'advance' });
  assert.equal(result.input.timing, 'arrears');
  assert.equal(result.input.paymentBasis, 'bsMonthEnd');
});

test('same-day grid keeps the period dates anchored on the commencement day', () => {
  const result = computeLease({
    ...base,
    commencementDate: '2026-01-15',
    termMonths: 12,
    frequency: 3,
    timing: 'advance',
    paymentBasis: 'period',
    payment: 10000,
    annualRate: 8,
    escalationMode: 'none',
  });
  // The first instalment is at commencement (row 0); the rest sit on the grid.
  assert.deepEqual(
    result.rows.filter((row) => row.kind === 'payment').map((row) => row.date),
    ['2026-04-15', '2026-07-15', '2026-10-15'],
  );
  assert.equal(result.rows[0].payment, 10000);
  assert.equal(result.summary.numberOfPayments, 4);
  close(result.rows.at(-1).closing, 0, 0.05, 'settles');
});

test('monthsBetween walks the calendar without drifting', () => {
  const start = parseISO('2026-02-15');
  assert.equal(monthsBetween(start, parseISO('2026-03-15')), 1);
  assert.equal(monthsBetween(start, parseISO('2026-04-15')), 2);
  close(monthsBetween(start, parseISO('2026-05-14')), 2 + 29 / 30, 0.0001);
  assert.equal(monthsBetween(start, start), 0);
});
