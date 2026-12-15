/**
 * Bikram Sambat ↔ Gregorian conversion and BS fiscal-year helpers.
 *
 * The BS calendar is not arithmetic: month lengths come from the bundled
 * table for BS 2000–2199. Conversion works on whole UTC days from the epoch
 * BS 2000-01-01 = 14 April 1943, so it never drifts with time zones.
 */

import {
  BS_BASE_AD,
  BS_END_YEAR,
  BS_MONTH_LENGTHS,
  BS_MONTH_NAMES,
  BS_START_YEAR,
} from './bs-data.js';

const DAY = 86400000;
const BASE_UTC = Date.UTC(BS_BASE_AD.y, BS_BASE_AD.m - 1, BS_BASE_AD.d);

/** First day of each BS year, in days from the epoch. */
const YEAR_START = new Map();
let cursor = 0;
for (let year = BS_START_YEAR; year <= BS_END_YEAR; year += 1) {
  YEAR_START.set(year, cursor);
  cursor += BS_MONTH_LENGTHS[year].reduce((sum, days) => sum + days, 0);
}
const TOTAL_DAYS = cursor;
const YEAR_KEYS = [...YEAR_START.keys()];

export { BS_MONTH_NAMES, BS_START_YEAR, BS_END_YEAR };

export function daysInBsMonth(year, month) {
  const months = BS_MONTH_LENGTHS[year];
  if (!months || month < 1 || month > 12) return 0;
  return months[month - 1];
}

export function isBsInRange(year) {
  return year >= BS_START_YEAR && year <= BS_END_YEAR;
}

/** Whole days between 1943-04-14 and an AD date. */
function adDayNumber({ y, m, d }) {
  return Math.round((Date.UTC(y, m - 1, d) - BASE_UTC) / DAY);
}

function fromDayNumber(days) {
  const date = new Date(BASE_UTC + days * DAY);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

/** AD {y,m,d} → BS {y,m,d}, or null outside the bundled range. */
export function adToBs(ad) {
  if (!ad) return null;
  const offset = adDayNumber(ad);
  if (!Number.isFinite(offset) || offset < 0 || offset >= TOTAL_DAYS) return null;

  let low = 0;
  let high = YEAR_KEYS.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (YEAR_START.get(YEAR_KEYS[mid]) <= offset) low = mid;
    else high = mid - 1;
  }
  const year = YEAR_KEYS[low];
  let remaining = offset - YEAR_START.get(year);
  const lengths = BS_MONTH_LENGTHS[year];
  for (let month = 1; month <= 12; month += 1) {
    const length = lengths[month - 1];
    if (remaining < length) return { y: year, m: month, d: remaining + 1 };
    remaining -= length;
  }
  return null;
}

/** BS {y,m,d} → AD {y,m,d}, or null outside the bundled range. */
export function bsToAd(bs) {
  if (!bs) return null;
  const { y, m, d } = bs;
  if (!isBsInRange(y) || m < 1 || m > 12 || d < 1) return null;
  const lengths = BS_MONTH_LENGTHS[y];
  if (d > lengths[m - 1]) return null;
  let offset = YEAR_START.get(y);
  for (let month = 1; month < m; month += 1) offset += lengths[month - 1];
  offset += d - 1;
  return fromDayNumber(offset);
}

export function bsDateToIso(bs) {
  const ad = bsToAd(bs);
  if (!ad) return null;
  return `${ad.y}-${String(ad.m).padStart(2, '0')}-${String(ad.d).padStart(2, '0')}`;
}

export function adIsoToBs(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return null;
  return adToBs({ y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) });
}

/** "17 Shrawan 2082" */
export function formatBsDate(bs, { short = false } = {}) {
  if (!bs) return '—';
  const month = BS_MONTH_NAMES[bs.m - 1] || '';
  if (short) return `${String(bs.d).padStart(2, '0')} ${month.slice(0, 3)} ${bs.y}`;
  return `${bs.d} ${month} ${bs.y}`;
}

/** "Shrawan 2082" */
export function formatBsMonth(bs) {
  if (!bs) return '—';
  return `${BS_MONTH_NAMES[bs.m - 1]} ${bs.y}`;
}

/**
 * Fiscal year of an AD date. Nepal's fiscal year runs 1 Shrawan – Ashadh end,
 * i.e. BS months 4–3. Returns labels and AD/BS boundaries.
 */
export function bsFiscalYear(ad) {
  const bs = adToBs(ad);
  if (!bs) {
    return {
      key: `${ad.y}`,
      label: `FY ${ad.y}`,
      startYear: ad.y,
      endYear: ad.y,
      system: 'BS',
      start: null,
      end: null,
    };
  }
  const startYear = bs.m >= 4 ? bs.y : bs.y - 1;
  const endYear = startYear + 1;
  const start = bsToAd({ y: startYear, m: 4, d: 1 });
  const end = bsToAd({ y: endYear, m: 3, d: daysInBsMonth(endYear, 3) });
  return {
    key: `BS-${startYear}-${endYear}`,
    label: `FY ${startYear}/${String(endYear % 100).padStart(2, '0')}`,
    shortLabel: `${startYear}/${String(endYear % 100).padStart(2, '0')}`,
    startYear,
    endYear,
    system: 'BS',
    start,
    end,
  };
}

/** BS fiscal year for a BS date, without a round trip through AD. */
export function bsFiscalYearFromBs(bs) {
  if (!bs) return null;
  const startYear = bs.m >= 4 ? bs.y : bs.y - 1;
  const endYear = startYear + 1;
  return {
    key: `BS-${startYear}-${endYear}`,
    label: `FY ${startYear}/${String(endYear % 100).padStart(2, '0')}`,
    startYear,
    endYear,
    system: 'BS',
  };
}
