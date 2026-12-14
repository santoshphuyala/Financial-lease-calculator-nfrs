import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeLease,
  periodicRate,
  addMonths,
  parseISO,
  fiscalYearOf,
  normalizeInput,
  round2,
} from '../src/calc.js';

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
  close(
    result.summary.totalDepreciation + result.summary.rouAtTermEnd,
    result.summary.rouAsset,
    0.05,
    'ROU roll-forward',
  );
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
  assert.equal(input.timing, 'advance');
  assert.equal(input.payment, 1250.5);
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
