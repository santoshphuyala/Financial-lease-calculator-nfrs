import test from 'node:test';
import assert from 'node:assert/strict';

import {
  adToBs,
  bsToAd,
  bsDateToIso,
  adIsoToBs,
  formatBsDate,
  bsFiscalYear,
  daysInBsMonth,
} from '../src/bs.js';

const AD = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
};

test('known Bikram Sambat new-year dates', () => {
  assert.deepEqual(adToBs(AD('1943-04-14')), { y: 2000, m: 1, d: 1 });
  assert.deepEqual(adToBs(AD('2024-04-13')), { y: 2081, m: 1, d: 1 });
  assert.deepEqual(adToBs(AD('2025-04-14')), { y: 2082, m: 1, d: 1 });
  assert.deepEqual(adToBs(AD('2026-04-14')), { y: 2083, m: 1, d: 1 });
  assert.deepEqual(adToBs(AD('2023-04-14')), { y: 2080, m: 1, d: 1 });
});

test('BS to AD and back', () => {
  assert.equal(bsDateToIso({ y: 2082, m: 1, d: 1 }), '2025-04-14');
  assert.equal(bsDateToIso({ y: 2081, m: 1, d: 1 }), '2024-04-13');
  assert.deepEqual(bsToAd({ y: 2083, m: 4, d: 1 }), { y: 2026, m: 7, d: 17 });
});

test('round-trips every day across a leap-year boundary', () => {
  let iso = '2024-01-01';
  for (let i = 0; i < 1200; i += 1) {
    const [y, m, d] = iso.split('-').map(Number);
    const bs = adToBs({ y, m, d });
    assert.ok(bs, iso);
    const back = bsToAd(bs);
    assert.deepEqual(back, { y, m, d }, iso);
    const date = new Date(Date.UTC(y, m - 1, d) + 86400000);
    iso = date.toISOString().slice(0, 10);
  }
});

test('month lengths match the bundled table', () => {
  assert.equal(daysInBsMonth(2082, 1), 31);
  assert.equal(daysInBsMonth(2082, 7), 30);
  assert.equal(daysInBsMonth(2081, 12), 31);
  assert.equal(daysInBsMonth(2081, 13), 0);
});

test('BS fiscal year runs from 1 Shrawan', () => {
  const before = bsFiscalYear(AD('2026-07-16'));
  const after = bsFiscalYear(AD('2026-07-17'));
  assert.equal(before.label, 'FY 2082/83');
  assert.equal(after.label, 'FY 2083/84');
  assert.equal(after.startYear, 2083);
  assert.deepEqual(after.start, { y: 2026, m: 7, d: 17 });
  assert.deepEqual(after.end, { y: 2027, m: 7, d: 16 });
});

test('dates outside the table fail safely', () => {
  assert.equal(adToBs(AD('1900-01-01')), null);
  assert.equal(adToBs(AD('2200-01-01')), null);
  assert.equal(bsToAd({ y: 1999, m: 1, d: 1 }), null);
  assert.equal(bsToAd({ y: 2082, m: 2, d: 32 }), null);
});

test('formatting', () => {
  assert.equal(formatBsDate({ y: 2082, m: 9, d: 17 }), '17 Poush 2082');
  assert.equal(formatBsDate({ y: 2082, m: 9, d: 17 }, { short: true }), '17 Pou 2082');
  assert.equal(adIsoToBs('2026-12-14').y, 2083);
});
