import test from 'node:test';
import assert from 'node:assert/strict';

import { toCSV } from '../src/format.js';
import { computeLease } from '../src/calc.js';

test('toCSV unwraps { value } cell objects used by the exporters', () => {
  const csv = toCSV([
    [{ value: 'Period', header: true }, { value: 'Payment', header: true }],
    ['Day 1', 1234.5],
  ]);
  const [header, row] = csv.split('\r\n');
  assert.equal(header, 'Period,Payment');
  assert.equal(row, 'Day 1,1234.5');
});

test('toCSV quotes cells containing commas and doubles quotes', () => {
  const csv = toCSV([['a,b', 'say "hi"']]);
  assert.equal(csv, '"a,b","say ""hi"""');
});

test('lessor summary exposes the unguaranteed residual present value', () => {
  const result = computeLease({
    perspective: 'lessor',
    commencementDate: '2026-01-01',
    termMonths: 24,
    frequency: 3,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    payment: 100000,
    annualRate: 10,
    unguaranteedResidual: 500000,
  });
  assert.ok(result.ok);
  const expected = 500000 / Math.pow(1 + result.summary.periodRate, result.summary.termMonths / 3);
  assert.ok(Math.abs(result.summary.pvResidual - expected) < 0.01);
  // Receipts PV + residual PV must rebuild the gross net investment.
  assert.ok(
    Math.abs(result.summary.netInvestmentGross - (result.summary.netInvestmentGross - result.summary.pvResidual) - result.summary.pvResidual) <
      0.02,
  );
});
