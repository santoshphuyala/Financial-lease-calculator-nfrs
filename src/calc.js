/**
 * NFRS 16 lease measurement engine — lessee (right-of-use) and lessor
 * (finance lease) perspectives, with a Bikram Sambat fiscal calendar.
 *
 * Pure functions only — no DOM, no browser APIs. Every figure the UI shows is
 * produced here so that it can be unit-tested independently.
 *
 * Lessee (NFRS 16):
 *   26–28  Lease liability = PV of lease payments not paid at commencement,
 *          discounted at the rate implicit in the lease or the lessee's IBR.
 *   24     ROU asset = liability + payments made at/before commencement
 *          + initial direct costs − lease incentives + restoration costs.
 *   29–32  ROU asset depreciated (straight line) over the lease term, or the
 *          useful life where ownership transfers / a purchase option is
 *          reasonably certain to be exercised.
 *   36–38  Liability accretes interest at the periodic discount rate and is
 *          reduced by payments; interest and depreciation hit P&L.
 *   5–8    Short-term (≤12 months) and low-value recognition exemptions.
 *
 * Lessor (NFRS 16.61–69, finance lease):
 *   Net investment = PV of lease payments + PV of unguaranteed residual.
 *   Gross investment = undiscounted payments + unguaranteed residual.
 *   Unearned finance income = gross − net investment. Finance income accrues
 *   on the net investment at the rate implicit in the lease.
 */

import { adToBs, bsFiscalYear, bsToAd, daysInBsMonth } from './bs.js';

const FREQUENCY_MONTHS = { 1: 1, 3: 3, 6: 6, 12: 12 };
const FREQUENCY_LABELS = { 1: 'Monthly', 3: 'Quarterly', 6: 'Semi-annual', 12: 'Annual' };

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const DAY_MS = 86400000;

/* ------------------------------------------------------------------ *
 * Date helpers (plain y/m/d objects, no timezone drift)
 * ------------------------------------------------------------------ */

const pad2 = (n) => String(n).padStart(2, '0');

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function parseISO(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12) return null;
  if (d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

export function toISO(dt) {
  return `${dt.y}-${pad2(dt.m)}-${pad2(dt.d)}`;
}

export function addMonths(dt, months) {
  const total = dt.y * 12 + (dt.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const d = Math.min(dt.d, daysInMonth(y, m));
  return { y, m, d };
}

export function addDays(dt, days) {
  const date = new Date(Date.UTC(dt.y, dt.m - 1, dt.d) + days * DAY_MS);
  return {
    y: date.getUTCFullYear(),
    m: date.getUTCMonth() + 1,
    d: date.getUTCDate(),
  };
}

export function dayDiff(from, to) {
  return Math.round(
    (Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / DAY_MS,
  );
}

export function humanDate(dt) {
  if (!dt) return '—';
  return `${pad2(dt.d)} ${MONTH_NAMES[dt.m - 1]} ${dt.y}`;
}

/** Whole calendar months between two dates (day of month ignored). */
export function monthSpan(start, end) {
  return (end.y * 12 + end.m) - (start.y * 12 + start.m);
}

/**
 * Continuous months between two dates: whole months plus the fraction of the
 * current month that has elapsed. `addMonths(a, monthsBetween(a, b)) === b`
 * whenever b sits on the same day-of-month grid as a.
 */
export function monthsBetween(from, to) {
  if (!from || !to) return 0;
  const target = toISO(to);
  let k = monthSpan(from, to);
  let base = addMonths(from, k);
  while (k > 0 && toISO(base) > target) {
    k -= 1;
    base = addMonths(from, k);
  }
  while (toISO(addMonths(from, k + 1)) <= target) {
    k += 1;
    base = addMonths(from, k);
  }
  const next = addMonths(from, k + 1);
  const span = dayDiff(base, next);
  const used = dayDiff(base, to);
  return span > 0 ? k + used / span : k;
}

/** Last day of the Bikram Sambat month that contains an AD date. */
export function bsMonthEnd(ad) {
  const bs = adToBs(ad);
  if (!bs) return null;
  return bsToAd({ y: bs.y, m: bs.m, d: daysInBsMonth(bs.y, bs.m) });
}

/** Advance a BS year/month by k months (day is irrelevant here). */
export function addBsMonths(bs, k) {
  const total = bs.y * 12 + (bs.m - 1) + k;
  return { y: Math.floor(total / 12), m: (total % 12) + 1 };
}

/**
 * Fiscal year of an AD date, using a fixed month/day start (default 17 July,
 * the usual Gregorian date of 1 Shrawan).
 */
export function fiscalYearOf(dt, startMonth, startDay) {
  // A 31st in a 30-day month (or a 29th in February) collapses onto the last
  // day of that month instead of rolling into the next one.
  const startDayThisYear = Math.min(startDay, daysInMonth(dt.y, startMonth));
  const afterStart = dt.m > startMonth || (dt.m === startMonth && dt.d >= startDayThisYear);
  const startYear = afterStart ? dt.y : dt.y - 1;
  const endYear = startYear + 1;
  const start = {
    y: startYear,
    m: startMonth,
    d: Math.min(startDay, daysInMonth(startYear, startMonth)),
  };
  const nextStart = {
    y: endYear,
    m: startMonth,
    d: Math.min(startDay, daysInMonth(endYear, startMonth)),
  };
  return {
    key: `AD-${startYear}`,
    label: `FY ${startYear}/${pad2(endYear % 100)}`,
    shortLabel: `${startYear}/${pad2(endYear % 100)}`,
    startYear,
    endYear,
    system: 'AD',
    start,
    end: addDays(nextStart, -1),
  };
}

/** Fiscal year in whichever calendar the report is set to. */
export function fiscalYearFor(dt, input) {
  if (input.dateSystem === 'BS') return bsFiscalYear(dt);
  return fiscalYearOf(dt, input.fyStartMonth, input.fyStartDay);
}

/* ------------------------------------------------------------------ *
 * Inputs
 * ------------------------------------------------------------------ */

export const DEFAULT_INPUT = Object.freeze({
  commencementDate: '2026-01-01',
  termMonths: 60,
  frequency: 1,
  timing: 'arrears',
  paymentBasis: 'bsMonthEnd',
  prorateFirst: true,
  payment: 25000,
  vatInclusive: false,
  vatRate: 13,
  escalationMode: 'percent',
  escalationValue: 5,
  annualRate: 10,
  rateConvention: 'effective',
  initialDirectCosts: 0,
  prepaid: 0,
  incentives: 0,
  restoration: 0,
  residualGuarantee: 0,
  purchaseOption: 0,
  purchaseCertain: false,
  ownershipTransfer: false,
  usefulLifeMonths: 0,
  unguaranteedResidual: 0,
  assetCarryingAmount: 0,
  perspective: 'lessee',
  dateSystem: 'AD',
  showAdFy: false,
  leaseName: '',
  fyStartMonth: 7,
  fyStartDay: 17,
  formatLocale: 'en-IN',
  currency: 'NPR',
});

const FIELD_KEYS = Object.keys(DEFAULT_INPUT);

const num = (value, fallback = 0) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
};

const bool = (value) => value === true || value === 'true' || value === 'on' || value === 'yes';

export function normalizeInput(raw = {}) {
  const input = { ...DEFAULT_INPUT, ...pickKnown(raw) };
  input.termMonths = Math.max(0, Math.round(num(input.termMonths, 0)));
  input.frequency = FREQUENCY_MONTHS[num(input.frequency, 1)] ? num(input.frequency, 1) : 1;
  input.timing = input.timing === 'arrears' ? 'arrears' : 'advance';
  input.paymentBasis = input.paymentBasis === 'period' ? 'period' : 'bsMonthEnd';
  // Month-end billing is an arrears schedule by definition.
  if (input.paymentBasis === 'bsMonthEnd') input.timing = 'arrears';
  input.prorateFirst = bool(input.prorateFirst);
  input.payment = Math.max(0, num(input.payment, 0));
  input.vatInclusive = bool(input.vatInclusive);
  input.vatRate = clamp(num(input.vatRate, 13), 0, 50);
  input.escalationMode = ['none', 'percent', 'amount'].includes(input.escalationMode)
    ? input.escalationMode
    : 'none';
  input.escalationValue = num(input.escalationValue, 0);
  if (input.escalationMode === 'percent') input.escalationValue = Math.max(-100, input.escalationValue);
  input.annualRate = clamp(num(input.annualRate, 0), 0, 100);
  input.rateConvention = input.rateConvention === 'nominal' ? 'nominal' : 'effective';
  input.initialDirectCosts = Math.max(0, num(input.initialDirectCosts, 0));
  input.prepaid = Math.max(0, num(input.prepaid, 0));
  input.incentives = Math.max(0, num(input.incentives, 0));
  input.restoration = Math.max(0, num(input.restoration, 0));
  input.residualGuarantee = Math.max(0, num(input.residualGuarantee, 0));
  input.purchaseOption = Math.max(0, num(input.purchaseOption, 0));
  input.purchaseCertain = bool(input.purchaseCertain);
  input.ownershipTransfer = bool(input.ownershipTransfer);
  input.usefulLifeMonths = Math.max(0, Math.round(num(input.usefulLifeMonths, 0)));
  input.unguaranteedResidual = Math.max(0, num(input.unguaranteedResidual, 0));
  input.assetCarryingAmount = Math.max(0, num(input.assetCarryingAmount, 0));
  input.perspective = input.perspective === 'lessor' ? 'lessor' : 'lessee';
  input.dateSystem = input.dateSystem === 'BS' ? 'BS' : 'AD';
  input.showAdFy = bool(input.showAdFy);
  input.leaseName = String(input.leaseName ?? '').slice(0, 80);
  input.fyStartMonth = clamp(Math.round(num(input.fyStartMonth, 7)), 1, 12);
  input.fyStartDay = clamp(Math.round(num(input.fyStartDay, 17)), 1, 31);
  input.formatLocale = input.formatLocale === 'en-US' ? 'en-US' : 'en-IN';
  input.currency = ['NPR', 'INR', 'USD', 'EUR', 'AED'].includes(input.currency)
    ? input.currency
    : 'NPR';
  return input;
}

function pickKnown(raw) {
  const out = {};
  for (const key of FIELD_KEYS) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') out[key] = raw[key];
  }
  return out;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/* ------------------------------------------------------------------ *
 * Discounting
 * ------------------------------------------------------------------ */

/**
 * Periodic discount rate for a payment frequency.
 * "effective" converts the annual rate with compound interest:
 *   r = (1 + a)^(months/12) − 1
 * "nominal" is the common simple convention: r = a × months/12
 */
export function periodicRate(annualPercent, frequencyMonths, convention = 'effective') {
  const annual = annualPercent / 100;
  if (convention === 'nominal') return annual * (frequencyMonths / 12);
  return Math.pow(1 + annual, frequencyMonths / 12) - 1;
}

/* ------------------------------------------------------------------ *
 * Main calculation
 * ------------------------------------------------------------------ */

export function computeLease(rawInput = {}) {
  const input = normalizeInput(rawInput);
  const errors = [];
  const warnings = [];
  const isLessor = input.perspective === 'lessor';

  if (isLessor) {
    // These are lessee measurement inputs. Ignore whatever is left in them
    // after a switch to the lessor view so they cannot leak into the numbers.
    input.prepaid = 0;
    input.incentives = 0;
    input.restoration = 0;
    input.purchaseOption = 0;
    input.purchaseCertain = false;
    input.ownershipTransfer = false;
    input.usefulLifeMonths = 0;
  }

  const commencement = parseISO(input.commencementDate);
  if (!commencement) {
    errors.push({ field: 'commencementDate', message: 'Enter a valid commencement date.' });
  }
  if (input.termMonths < 1) {
    errors.push({ field: 'termMonths', message: 'Lease term must be at least one month.' });
  }

  const freq = input.frequency;
  const termMonths = input.termMonths;
  const n = Math.floor(termMonths / freq);
  if (termMonths >= 1 && n < 1) {
    errors.push({
      field: 'termMonths',
      message: `Lease term must cover at least one ${FREQUENCY_LABELS[freq].toLowerCase()} payment period.`,
    });
  }
  if (input.paymentBasis !== 'bsMonthEnd' && termMonths % freq !== 0 && n >= 1) {
    const leftover = termMonths - n * freq;
    warnings.push(
      `A ${termMonths}-month term is not a whole number of ${FREQUENCY_LABELS[freq].toLowerCase()} periods. ` +
        `Modelling ${n} payments over ${n * freq} months; the final ${leftover} month(s) are not covered.`,
    );
  }

  const rate = periodicRate(input.annualRate, freq, input.rateConvention);
  const periodsPerYear = 12 / freq;

  if (errors.length) {
    return { ok: false, input, errors, warnings, commencement };
  }

  /* -------- contractual cash flows -------- */

  const grossFor = (k) => {
    const step = Math.floor(k / periodsPerYear);
    if (input.escalationMode === 'percent') {
      return input.payment * Math.pow(1 + input.escalationValue / 100, step);
    }
    if (input.escalationMode === 'amount') {
      return input.payment + input.escalationValue * step;
    }
    return input.payment;
  };

  const vatFactor = input.vatInclusive ? 1 + input.vatRate / 100 : 1;
  const termEnd = addMonths(commencement, termMonths);
  const monthEndBasis = input.paymentBasis === 'bsMonthEnd';

  /* Payment slots: a date plus the fraction of a full period it represents.
   * Month-end billing follows the Bikram Sambat calendar, so the first (and
   * last) part-month is prorated by days when the lease does not start on the
   * first of a BS month. */
  const slots = [];
  if (monthEndBasis) {
    const startBs = adToBs(commencement);
    if (startBs) {
      for (let k = 0; ; k += 1) {
        const bsMonth = addBsMonths(startBs, k * freq);
        const end = bsToAd({
          y: bsMonth.y,
          m: bsMonth.m,
          d: daysInBsMonth(bsMonth.y, bsMonth.m),
        });
        if (!end || toISO(end) > toISO(termEnd)) break;
        const part =
          k === 0 && input.prorateFirst
            ? (dayDiff(commencement, end) + 1) / daysInBsMonth(startBs.y, startBs.m)
            : 1;
        slots.push({ date: end, part, first: k === 0, last: false });
      }
      const lastSlot = slots[slots.length - 1];
      if (input.prorateFirst && lastSlot && toISO(lastSlot.date) < toISO(termEnd)) {
        const lastBs = adToBs(lastSlot.date);
        const days = dayDiff(lastSlot.date, termEnd);
        if (lastBs && days > 0) {
          slots.push({
            date: termEnd,
            part: days / daysInBsMonth(lastBs.y, lastBs.m),
            first: false,
            last: true,
          });
        }
      }
    }
    if (!slots.length) {
      // Term shorter than the first BS month end (or a date outside the BS
      // range): fall back to a single payment at the end of the term.
      slots.push({ date: termEnd, part: 1, first: true, last: true });
    }
  } else {
    for (let k = 0; k < n; k += 1) {
      const t = input.timing === 'advance' ? k : k + 1;
      slots.push({ date: addMonths(commencement, t * freq), part: 1, first: k === 0, last: k === n - 1 });
    }
  }

  const events = [];
  slots.forEach((slot, k) => {
    // Cash amounts are rounded to the cent so that the discounted value and the
    // amortisation schedules are built from exactly the same payments.
    const gross = round2(grossFor(k) * slot.part);
    const net = input.vatInclusive ? round2(gross / vatFactor) : gross;
    const vat = round2(gross - net);
    const months =
      (monthEndBasis ? monthsBetween(commencement, slot.date) : (input.timing === 'advance' ? k : k + 1) * freq);
    const t = months / freq;
    events.push({
      t,
      k,
      kind: t === 0 ? 'commencement-payment' : 'payment',
      gross,
      net,
      vat,
      date: slot.date,
      part: slot.part,
      first: slot.first,
      last: slot.last,
    });
  });

  const terminalT = monthEndBasis ? termMonths / freq : n;
  if (input.residualGuarantee > 0) {
    events.push({
      t: terminalT,
      k: null,
      kind: 'residual-guarantee',
      gross: round2(input.residualGuarantee),
      net: round2(input.residualGuarantee),
      vat: 0,
      date: addMonths(commencement, terminalT * freq),
    });
  }
  if (input.purchaseOption > 0 && input.purchaseCertain) {
    events.push({
      t: terminalT,
      k: null,
      kind: 'purchase-option',
      gross: round2(input.purchaseOption),
      net: round2(input.purchaseOption),
      vat: 0,
      date: addMonths(commencement, terminalT * freq),
    });
  }

  const paymentEvents = events.filter(
    (e) => e.kind === 'payment' || e.kind === 'commencement-payment',
  );
  const firstEvent = paymentEvents[0] || null;
  const lastEvent = paymentEvents[paymentEvents.length - 1] || null;
  const bsMonthDaysFor = (dt) => {
    const bs = adToBs(dt);
    return bs ? daysInBsMonth(bs.y, bs.m) : 0;
  };
  const firstPaymentInfo = firstEvent
    ? {
        date: toISO(firstEvent.date),
        gross: firstEvent.gross,
        net: firstEvent.net,
        part: round4(firstEvent.part),
        prorated: firstEvent.part < 0.99995,
        days: dayDiff(commencement, firstEvent.date) + 1,
        monthDays: bsMonthDaysFor(firstEvent.date),
        basis: input.paymentBasis,
      }
    : null;
  const lastPaymentInfo = lastEvent
    ? {
        date: toISO(lastEvent.date),
        gross: lastEvent.gross,
        net: lastEvent.net,
        part: round4(lastEvent.part),
        prorated: lastEvent.part < 0.99995,
        days: dayDiff(lastEvent.date, lastEvent.date) + Math.round(lastEvent.part * (bsMonthDaysFor(lastEvent.date) || 30)),
        monthDays: bsMonthDaysFor(lastEvent.date),
      }
    : null;

  if (!events.some((e) => e.net > 0) && !(isLessor && input.unguaranteedResidual > 0)) {
    errors.push({ field: 'payment', message: 'Enter a lease payment greater than zero.' });
    return { ok: false, input, errors, warnings, commencement };
  }
  if (events.some((e) => e.net < 0)) {
    errors.push({
      field: 'escalationValue',
      message: 'Escalation produces a negative lease payment. Check the escalation input.',
    });
    return { ok: false, input, errors, warnings, commencement };
  }

  if (input.purchaseOption > 0 && !input.purchaseCertain) {
    warnings.push(
      'The purchase option is not treated as reasonably certain, so it is excluded from the lease ' +
        'measurement. If exercise becomes reasonably certain, remeasure under NFRS 16.39–43.',
    );
  }
  if (isLessor && input.unguaranteedResidual > 0 && input.assetCarryingAmount === 0) {
    warnings.push(
      'No carrying amount was entered for the leased asset, so profit on sale is nil by default. ' +
        'Enter the asset cost to recognise a dealer or manufacturer profit.',
    );
  }

  /* -------- present values -------- */

  const pvOf = (event) => event.net / Math.pow(1 + rate, event.t);
  const pvPayments = round2(events.reduce((sum, e) => sum + pvOf(e), 0));
  const pvResidual = isLessor
    ? round2(input.unguaranteedResidual / Math.pow(1 + rate, terminalT))
    : 0;
  const commencementPaymentNet = round2(
    events.filter((e) => e.t === 0).reduce((sum, e) => sum + e.net, 0),
  );
  const vatAtCommencement = round2(
    events.filter((e) => e.t === 0).reduce((sum, e) => sum + e.vat, 0),
  );

  let liabilityGross;
  let liabilityInitial;
  let rouAsset;
  let rouComponents;
  let depreciationMonths;
  let monthlyDepreciation;
  let depreciateOverUsefulLife;
  let netInvestmentGross = 0;
  let netInvestmentInitial = 0;
  let grossInvestment = 0;
  let unearnedFinanceIncome = 0;
  let profitOnSale = 0;
  let carryingAmount = 0;

  if (isLessor) {
    netInvestmentGross = round2(pvPayments + pvResidual);
    netInvestmentInitial = round2(netInvestmentGross - commencementPaymentNet);
    liabilityGross = netInvestmentGross;
    liabilityInitial = netInvestmentInitial;
    grossInvestment = round2(
      events.reduce((sum, e) => sum + e.net, 0) + input.unguaranteedResidual,
    );
    unearnedFinanceIncome = round2(grossInvestment - netInvestmentGross);
    carryingAmount = input.assetCarryingAmount > 0 ? input.assetCarryingAmount : netInvestmentGross;
    profitOnSale = round2(netInvestmentGross - carryingAmount);
    rouAsset = 0;
    rouComponents = { liability: 0, commencementPayment: 0, prepaid: 0, initialDirectCosts: 0, restoration: 0, incentives: 0 };
    depreciationMonths = 0;
    monthlyDepreciation = 0;
    depreciateOverUsefulLife = false;
  } else {
    liabilityGross = pvPayments;
    liabilityInitial = round2(liabilityGross - commencementPaymentNet);
    rouComponents = {
      liability: liabilityInitial,
      commencementPayment: commencementPaymentNet,
      prepaid: input.prepaid,
      initialDirectCosts: input.initialDirectCosts,
      restoration: input.restoration,
      incentives: -input.incentives,
    };
    rouAsset = round2(Object.values(rouComponents).reduce((sum, v) => sum + v, 0));
    depreciateOverUsefulLife =
      input.ownershipTransfer || (input.purchaseCertain && input.purchaseOption > 0);
    depreciationMonths = depreciateOverUsefulLife
      ? Math.max(input.usefulLifeMonths || termMonths, 1)
      : termMonths;
    monthlyDepreciation = rouAsset / depreciationMonths;
    if (depreciateOverUsefulLife && input.usefulLifeMonths && input.usefulLifeMonths < termMonths) {
      warnings.push(
        'Useful life is shorter than the lease term. The ROU asset is fully depreciated before the ' +
          'lease ends; review the useful-life estimate.',
      );
    }
  }

  const targetClosing = isLessor ? input.unguaranteedResidual : 0;

  /* -------- period schedule (transaction ledger) -------- */

  const byTime = new Map();
  for (const e of events) {
    if (!byTime.has(e.t)) byTime.set(e.t, []);
    byTime.get(e.t).push(e);
  }
  const eventTimes = [...byTime.keys()].sort((a, b) => a - b);

  const rows = [];
  let balance = liabilityGross;
  let depreciatedMonths = 0;
  let rouCarrying = rouAsset;

  const commenceEvents = byTime.get(0) || [];
  const commenceNet = round2(commenceEvents.reduce((s, e) => s + e.net, 0));
  const commenceVat = round2(commenceEvents.reduce((s, e) => s + e.vat, 0));
  rows.push({
    kind: 'commencement',
    index: 0,
    t: 0,
    periodLabel: 'Commencement',
    date: toISO(commencement),
    dateLabel: humanDate(commencement),
    periodStart: toISO(commencement),
    periodEnd: toISO(commencement),
    paymentDate: toISO(commencement),
    opening: balance,
    interest: 0,
    payment: commenceNet,
    vat: commenceVat,
    cash: round2(commenceNet + commenceVat),
    principal: commenceNet,
    closing: balance - commenceNet,
    depreciation: 0,
    accumulatedDepreciation: 0,
    rouOpening: rouAsset,
    rouClosing: rouAsset,
    notes: commenceNet > 0 ? 'Payment at commencement' : 'Initial recognition',
  });
  balance -= commenceNet;

  let prevT = 0;
  let periodIndex = 0;

  // Month-end billing puts payments on dates that do not sit on the regular
  // period grid, so remember the actual date of each event time.
  const dateByT = new Map();
  for (const event of events) {
    if (!dateByT.has(event.t)) dateByT.set(event.t, event.date);
  }

  const pushRow = (t, kind, label) => {
    const due = byTime.get(t) || [];
    const net = round2(due.reduce((s, e) => s + e.net, 0));
    const vat = round2(due.reduce((s, e) => s + e.vat, 0));
    const months = (t - prevT) * freq;
    const opening = balance;
    const interest = balance * (Math.pow(1 + rate, t - prevT) - 1);
    balance += interest;
    const closing = balance - net;

    const rouOpening = rouCarrying;
    const remainingDep = Math.max(0, depreciationMonths - depreciatedMonths);
    const monthsThisRow = Math.min(months, remainingDep);
    const depreciation =
      monthsThisRow > 0 && monthsThisRow >= remainingDep
        ? rouCarrying
        : monthlyDepreciation * monthsThisRow;
    depreciatedMonths += monthsThisRow;
    rouCarrying -= depreciation;

    const previousRow = rows[rows.length - 1];
    const start = parseISO(previousRow?.date) || addMonths(commencement, prevT * freq);
    const end = dateByT.get(t) || addMonths(commencement, t * freq);

    periodIndex += 1;
    rows.push({
      kind,
      index: periodIndex,
      t,
      periodLabel: label,
      date: toISO(end),
      dateLabel: humanDate(end),
      periodStart: toISO(start),
      periodEnd: toISO(end),
      paymentDate: toISO(end),
      opening,
      interest,
      payment: net,
      vat,
      cash: round2(net + vat),
      principal: net,
      closing,
      depreciation,
      accumulatedDepreciation: rouAsset - rouCarrying,
      rouOpening,
      rouClosing: rouCarrying,
      notes: [
        due.map((e) => e.kind).filter((k) => k !== 'payment').join(', '),
        due.some((e) => e.part && e.part < 0.99995) ? 'Part month' : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });

    balance = closing;
    prevT = t;
  };

  for (const t of eventTimes) {
    if (t === 0) continue;
    pushRow(t, t === terminalT ? 'terminal' : 'payment', `Period ${periodIndex + 1}`);
  }
  if (prevT < terminalT) {
    pushRow(terminalT, 'maturity', 'End of term');
  }

  // When depreciation runs past the lease term (ownership transfer or a
  // reasonably-certain purchase option), add a final row so the schedule shows
  // the ROU asset reaching zero rather than stopping at the last payment.
  if (depreciatedMonths < depreciationMonths) {
    const tailT = prevT + (depreciationMonths - depreciatedMonths) / freq;
    pushRow(tailT, 'depreciation-end', 'Depreciation to useful life');
  }

  // Rounding plug: absorb the few paisa created by cent-level round-off into
  // the last real payment period, so the schedule lands exactly on its target
  // (zero for a lessee, the unguaranteed residual for a lessor).
  const finalRow = rows[rows.length - 1];
  const plugTolerance = Math.max(1, Math.abs(liabilityInitial) * 0.000001);
  const deviation = finalRow ? finalRow.closing - targetClosing : 0;
  if (finalRow && Math.abs(deviation) > 0 && Math.abs(deviation) <= plugTolerance) {
    let target = null;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (rows[i].payment > 0) {
        target = rows[i];
        break;
      }
    }
    if (!target) {
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (Math.abs(rows[i].interest) > 0.005) {
          target = rows[i];
          break;
        }
      }
    }
    if (target) {
      const index = rows.indexOf(target);
      target.interest -= deviation;
      target.closing -= deviation;
      for (let i = index + 1; i < rows.length; i += 1) {
        rows[i].opening = rows[i - 1].closing;
        rows[i].closing = rows[i].opening + rows[i].interest - rows[i].payment;
      }
      for (const row of rows.slice(-2)) {
        if (Math.abs(row.closing) < 0.005) row.closing = 0;
        if (Math.abs(row.opening) < 0.005) row.opening = 0;
      }
    }
  }
  if (finalRow && Math.abs(finalRow.closing - targetClosing) > 0.05) {
    warnings.push(
      `The schedule closes at ${finalRow.closing.toFixed(2)} rather than ` +
        `${targetClosing.toFixed(2)}. Check the payment and discount-rate inputs.`,
    );
  }

  const totalDepreciation = round2(rows.reduce((s, r) => s + r.depreciation, 0));

  /* -------- monthly roll-forward -------- */

  const monthly = buildMonthly({
    rows,
    commencement,
    months: isLessor ? termMonths : Math.max(termMonths, depreciationMonths),
    openingBalance: liabilityGross,
    rouAsset,
    targetClosing,
    timing: input.timing,
  });

  /* -------- fiscal-year grouping (from the monthly walk) -------- */

  const fiscal = buildFiscalReport({
    monthly,
    input,
    isLessor,
    commencementISO: toISO(commencement),
    initialLiability: liabilityInitial,
    initialRou: rouAsset,
    targetClosing,
  });

  /* -------- summary -------- */

  const totalNetPayments = round2(events.reduce((s, e) => s + e.net, 0));
  const totalVat = round2(events.reduce((s, e) => s + e.vat, 0));
  const totalCash = round2(totalNetPayments + totalVat);
  const totalInterest = round2(rows.reduce((s, r) => s + r.interest, 0));
  const monthlyInterest = round2(monthly.reduce((s, r) => s + r.interest, 0));

  const summary = {
    perspective: input.perspective,
    liabilityInitial,
    liabilityGross,
    commencementPayments: commencementPaymentNet,
    vatAtCommencement,
    rouAsset,
    rouComponents,
    monthlyDepreciation: round2(monthlyDepreciation),
    depreciationMonths,
    depreciationEndDate: toISO(addMonths(commencement, depreciationMonths)),
    depreciateOverUsefulLife,
    numberOfPayments: events.filter((e) => e.kind === 'payment' || e.kind === 'commencement-payment')
      .length,
    paymentBasis: input.paymentBasis,
    prorateFirst: input.prorateFirst,
    firstPayment: firstPaymentInfo,
    lastPayment: lastPaymentInfo,
    termMonths,
    frequencyMonths: freq,
    frequencyLabel: FREQUENCY_LABELS[freq],
    timing: input.timing,
    periodRate: rate,
    periodRatePercent: round4(rate * 100),
    monthlyRatePercent: round4((Math.pow(1 + rate, 1 / freq) - 1) * 100),
    annualRate: input.annualRate,
    totalNetPayments,
    totalVat,
    totalCash,
    totalInterest,
    totalDepreciation,
    rouAtTermEnd: round2(
      (rows.find((row) => row.t === terminalT) || finalRow)?.rouClosing || 0,
    ),
    interestShare: totalNetPayments > 0 ? totalInterest / totalNetPayments : 0,
    terminalDate: toISO(addMonths(commencement, terminalT * freq)),
    monthsCovered: monthly.length,
    monthlyInterest,
  };

  if (isLessor) {
    Object.assign(summary, {
      netInvestmentGross,
      netInvestmentInitial,
      pvResidual,
      grossInvestment,
      unearnedFinanceIncome,
      unguaranteedResidual: input.unguaranteedResidual,
      assetCarryingAmount: carryingAmount,
      profitOnSale,
      totalReceipts: totalNetPayments,
      totalFinanceIncome: totalInterest,
      closingNetInvestment: round2(finalRow ? finalRow.closing : 0),
    });
  }

  /* -------- recognition exemption (lessee only) -------- */

  const exemption = isLessor
    ? {
        applicable: false,
        shortTerm: false,
        termMonths,
        straightLineMonthly: 0,
        note: 'Recognition exemptions apply to lessees; a lessor classifies the lease instead.',
      }
    : {
        applicable: true,
        shortTerm: termMonths <= 12,
        termMonths,
        straightLineMonthly: round2(totalNetPayments / Math.max(termMonths, 1)),
        note:
          'NFRS 16.5 permits a lessee to expense short-term leases (≤12 months) and low-value assets ' +
          'on a straight-line basis instead of recognising a right-of-use asset.',
      };

  /* -------- journal entries and checks -------- */

  const journal = buildJournal({
    input,
    summary,
    rows,
    commencement,
    isLessor,
  });
  const checks = buildChecks({
    summary,
    rows,
    monthly,
    pvPayments,
    pvResidual,
    isLessor,
  });

  return {
    ok: true,
    input,
    errors,
    warnings,
    commencement,
    summary,
    exemption,
    rows,
    monthly,
    fiscal,
    journal,
    checks,
    perspective: input.perspective,
    dateSystem: input.dateSystem,
  };
}

/* ------------------------------------------------------------------ *
 * Monthly roll-forward
 * ------------------------------------------------------------------ */

function buildMonthly({
  rows,
  commencement,
  months,
  openingBalance,
  rouAsset,
  targetClosing,
  timing,
}) {
  const boundaries = [];
  for (let m = 0; m <= months; m += 1) boundaries.push(addMonths(commencement, m));
  const boundaryIso = boundaries.map((d) => toISO(d));

  const monthIndexAt = (dt) => {
    const iso = toISO(dt);
    for (let m = 0; m < months; m += 1) {
      if (iso >= boundaryIso[m] && iso <= boundaryIso[m + 1]) return m;
    }
    return iso < boundaryIso[0] ? 0 : months - 1;
  };

  const buckets = Array.from({ length: months }, () => ({
    interest: 0,
    depreciation: 0,
    startPay: 0,
    startVat: 0,
    endPay: 0,
    endVat: 0,
    payments: [],
  }));

  const record = (date, row, mode) => {
    // An arrears payment dated on a month boundary closes the previous month;
    // an advance payment on the boundary opens the month it falls in.
    const anchor = mode === 'start' ? date : addDays(date, -1);
    const bucket = buckets[monthIndexAt(anchor)];
    if (!bucket) return;
    if (mode === 'start') {
      bucket.startPay += row.payment;
      bucket.startVat += row.vat;
    } else {
      bucket.endPay += row.payment;
      bucket.endVat += row.vat;
    }
    bucket.payments.push({
      date: toISO(date),
      net: round2(row.payment),
      vat: round2(row.vat),
      cash: round2(row.cash),
      kind: mode === 'start' ? 'advance' : 'arrears',
    });
  };

  rows.forEach((row, index) => {
    const date = parseISO(row.date);
    if (!date) return;
    if (index === 0) {
      if (row.payment) record(date, row, 'start');
      return;
    }
    const previous = parseISO(rows[index - 1]?.date);
    if (previous) {
      const periodDays = dayDiff(previous, date);
      if (periodDays > 0) {
        const firstMonth = monthIndexAt(previous);
        const lastMonth = monthIndexAt(date);
        for (let m = firstMonth; m <= lastMonth && m < months; m += 1) {
          const segStart = toISO(previous) > boundaryIso[m] ? previous : boundaries[m];
          const segEnd = toISO(date) < boundaryIso[m + 1] ? date : boundaries[m + 1];
          const days = dayDiff(segStart, segEnd);
          if (days <= 0) continue;
          buckets[m].interest += (row.interest * days) / periodDays;
          buckets[m].depreciation += (row.depreciation * days) / periodDays;
        }
      }
      if (row.payment) record(date, row, timing === 'advance' ? 'start' : 'end');
    }
  });

  const out = [];
  let balance = openingBalance;
  let rouCarrying = rouAsset;

  for (let m = 0; m < months; m += 1) {
    const bucket = buckets[m];
    const opening = balance;
    balance -= bucket.startPay;
    balance += bucket.interest;
    balance -= bucket.endPay;
    const closing = balance;

    const payment = round2(bucket.startPay + bucket.endPay);
    const vat = round2(bucket.startVat + bucket.endVat);

    const rouOpening = rouCarrying;
    const depreciation = bucket.depreciation;
    rouCarrying -= depreciation;

    out.push({
      index: m + 1,
      monthStart: boundaryIso[m],
      monthEnd: boundaryIso[m + 1],
      date: boundaryIso[m + 1],
      opening: round2Seam(opening),
      interest: bucket.interest,
      payment,
      vat,
      cash: round2(payment + vat),
      principal: payment,
      closing: round2Seam(closing),
      depreciation,
      rouOpening: round2Seam(rouOpening),
      rouClosing: round2Seam(rouCarrying),
      paymentDate: bucket.payments.length
        ? bucket.payments[bucket.payments.length - 1].date
        : boundaryIso[m + 1],
      paymentList: bucket.payments,
      fiscalKey: null,
      fiscalLabel: null,
      paymentKind: bucket.startPay > 0 ? 'advance' : bucket.endPay > 0 ? 'arrears' : null,
    });
  }

  // Clear cent-level drift at the end of the walk.
  const last = out[out.length - 1];
  if (last && Math.abs(last.closing - targetClosing) < 0.05) {
    last.closing = round2(targetClosing);
    last.rouClosing = Math.abs(last.rouClosing) < 0.05 ? 0 : last.rouClosing;
  }

  return out;
}

/** Keep tiny floating point noise out of monthly balances. */
function round2Seam(value) {
  if (Math.abs(value) < 0.000001) return 0;
  return value;
}

/* ------------------------------------------------------------------ *
 * Fiscal-year report with opening and closing positions
 * ------------------------------------------------------------------ */

function buildFiscalReport({
  monthly,
  input,
  isLessor,
  commencementISO,
  initialLiability,
  initialRou,
  targetClosing,
}) {
  const map = new Map();

  const bucketFor = (fy, anchor) => {
    if (!map.has(fy.key)) {
      map.set(fy.key, {
        sortKey: anchor || null,
        key: fy.key,
        label: fy.label,
        shortLabel: fy.shortLabel,
        system: fy.system,
        startYear: fy.startYear,
        endYear: fy.endYear,
        start: fy.start ? toISO(fy.start) : null,
        end: fy.end ? toISO(fy.end) : null,
        interest: 0,
        depreciation: 0,
        pnl: 0,
        receipts: 0,
        principal: 0,
        vat: 0,
        cash: 0,
        openingLiability: 0,
        additions: 0,
        closingLiability: 0,
        openingRou: 0,
        rouAdditions: 0,
        closingRou: 0,
        payments: 0,
        paymentsCount: 0,
        months: 0,
      });
    }
    return map.get(fy.key);
  };

  const fyFor = (dt) => {
    if (input.dateSystem === 'BS') return bsFiscalYear(dt);
    return fiscalYearOf(dt, input.fyStartMonth, input.fyStartDay);
  };

  for (const row of monthly) {
    const start = parseISO(row.monthStart);
    const end = parseISO(row.monthEnd);
    if (!start || !end) continue;

    const displayFy = fyFor(addDays(end, -1));
    row.fiscalKey = displayFy.key;
    row.fiscalLabel = displayFy.label;

    // Cash flows land in the year of their payment date.
    const payments = row.paymentList && row.paymentList.length
      ? row.paymentList
      : row.payment
        ? [{ date: row.paymentDate, net: row.payment, vat: row.vat, cash: row.cash }]
        : [];
    for (const payment of payments) {
      const payDate = parseISO(payment.date) || start;
      const bucket = bucketFor(fyFor(payDate), row.monthStart);
      const isCommencement = payment.date === commencementISO;
      bucket.receipts += payment.net;
      if (!isCommencement) bucket.principal += payment.net;
      bucket.vat += payment.vat;
      bucket.cash += payment.cash;
      if (payment.net > 0) bucket.paymentsCount += 1;
    }

    // Interest and depreciation are spread by day across fiscal boundaries
    // (1 Shrawan rarely falls on a month end).
    const totalDays = dayDiff(start, end);
    if (totalDays > 0 && (row.interest || row.depreciation)) {
      let cursor = start;
      let guard = 0;
      while (dayDiff(cursor, end) > 0 && guard < 40) {
        guard += 1;
        const fy = fyFor(cursor);
        const bucket = bucketFor(fy, toISO(cursor));
        const exclusiveEnd = fy.end ? addDays(fy.end, 1) : end;
        const segmentEnd = dayDiff(exclusiveEnd, end) < 0 ? end : exclusiveEnd;
        const days = dayDiff(cursor, segmentEnd);
        if (days <= 0) break;
        bucket.interest += (row.interest * days) / totalDays;
        bucket.depreciation += (row.depreciation * days) / totalDays;
        cursor = segmentEnd;
      }
    }

    const startBucket = bucketFor(fyFor(start), row.monthStart);
    startBucket.months += 1;
  }

  // Sort by the first month that touches each year, so a month that straddles a
  // boundary — where the payment at the end belongs to the next year — still
  // chains in the right order.
  const ordered = [...map.values()].sort((a, b) => {
    const left = a.sortKey || '9999-12-31';
    const right = b.sortKey || '9999-12-31';
    return left < right ? -1 : left > right ? 1 : a.startYear - b.startYear;
  });

  // Chain positions and put the initial measurement in the commencement year.
  // The chain runs on unrounded values so paisa-level round-off never
  // accumulates into the closing position.
  let previousLiability = null;
  let previousRou = null;
  for (const bucket of ordered) {
    const openingLiability = previousLiability === null ? 0 : previousLiability;
    const openingRou = previousRou === null ? 0 : previousRou;
    bucket.openingLiability = round2(openingLiability);
    bucket.additions = previousLiability === null ? initialLiability : 0;
    bucket.openingRou = round2(openingRou);
    bucket.rouAdditions = previousRou === null ? initialRou : 0;
    bucket.receipts = round2(bucket.receipts);
    bucket.netPayments = bucket.receipts;
    bucket.payments = bucket.paymentsCount;
    bucket.principal = round2(bucket.principal);
    bucket.interest = round2(bucket.interest);
    bucket.depreciation = round2(bucket.depreciation);
    bucket.pnl = round2(bucket.interest + bucket.depreciation);
    bucket.vat = round2(bucket.vat);
    bucket.cash = round2(bucket.cash);
    bucket.openingLiability = round2(bucket.openingLiability);
    bucket.additions = round2(bucket.additions);
    bucket.openingRou = round2(bucket.openingRou);
    bucket.rouAdditions = round2(bucket.rouAdditions);
    // Positions at the fiscal year end follow from the roll-forward, so a year
    // that straddles 1 Shrawan carries the interest accrued up to that date.
    previousLiability =
      openingLiability + bucket.additions + bucket.interest - bucket.principal;
    previousRou = openingRou + bucket.rouAdditions - bucket.depreciation;
    bucket.closingLiability = round2(previousLiability);
    bucket.closingRou = round2(previousRou);
    if (Math.abs(bucket.closingLiability) < 0.05) bucket.closingLiability = 0;
    if (Math.abs(bucket.closingRou) < 0.05) bucket.closingRou = 0;
    bucket.financeIncome = bucket.interest;
    bucket.isLessor = isLessor;
  }

  // Absorb paisa-level float noise in the final year so the report closes on
  // exactly the same position as the schedule.
  const lastBucket = ordered[ordered.length - 1];
  if (lastBucket && previousLiability !== null) {
    const diff = targetClosing - previousLiability;
    if (Math.abs(diff) > 0.000001 && Math.abs(diff) < 0.05) {
      lastBucket.interest = round2(lastBucket.interest + diff);
      lastBucket.pnl = round2(lastBucket.interest + lastBucket.depreciation);
      lastBucket.financeIncome = lastBucket.interest;
      lastBucket.closingLiability = round2(targetClosing);
      previousLiability = targetClosing;
    }
  }

  return ordered;
}

/* ------------------------------------------------------------------ *
 * Journal entries
 * ------------------------------------------------------------------ */

function buildJournal({ input, summary, rows, commencement, isLessor }) {
  return isLessor
    ? buildLessorJournal({ input, summary, rows, commencement })
    : buildLesseeJournal({ input, summary, rows, commencement });
}

function buildLesseeJournal({ input, summary, rows, commencement }) {
  const entries = [];

  const dayOne = [];
  if (summary.rouAsset !== 0) {
    dayOne.push({ account: 'Right-of-use asset', debit: summary.rouAsset, credit: 0, group: 'asset' });
  }
  if (summary.vatAtCommencement > 0) {
    dayOne.push({ account: 'Input VAT receivable', debit: summary.vatAtCommencement, credit: 0, group: 'asset' });
  }
  if (input.incentives > 0) {
    dayOne.push({ account: 'Cash — lease incentive received', debit: input.incentives, credit: 0, group: 'asset' });
  }
  if (summary.liabilityInitial > 0) {
    dayOne.push({ account: 'Lease liability', debit: 0, credit: summary.liabilityInitial, group: 'liability' });
  }
  const cashPaid =
    summary.commencementPayments + summary.vatAtCommencement + input.prepaid + input.initialDirectCosts;
  if (cashPaid > 0) {
    dayOne.push({ account: 'Cash / bank', debit: 0, credit: cashPaid, group: 'asset' });
  }
  if (input.restoration > 0) {
    dayOne.push({ account: 'Provision for restoration', debit: 0, credit: input.restoration, group: 'liability' });
  }

  entries.push(entryWithTotals('day-one', 'Day 1 — initial recognition', commencement, dayOne));

  for (const row of rows) {
    // The commencement payment, its VAT and any prepaid rent are already in
    // the day-one entry above; posting the row again would double-count cash.
    if (row.kind === 'commencement') continue;
    if (!row.payment && !row.interest && !row.depreciation) continue;
    const lines = [];
    if (row.interest > 0) {
      lines.push({ account: 'Finance cost — lease interest', debit: row.interest, credit: 0, group: 'expense' });
      lines.push({ account: 'Lease liability', debit: 0, credit: row.interest, group: 'liability' });
    }
    if (row.payment > 0) {
      lines.push({ account: 'Lease liability', debit: row.payment, credit: 0, group: 'liability' });
    }
    if (row.vat > 0) {
      lines.push({ account: 'Input VAT receivable', debit: row.vat, credit: 0, group: 'asset' });
    }
    if (row.cash > 0) {
      lines.push({ account: 'Cash / bank', debit: 0, credit: row.cash, group: 'asset' });
    }
    if (row.depreciation > 0) {
      lines.push({ account: 'Depreciation — right-of-use asset', debit: row.depreciation, credit: 0, group: 'expense' });
      lines.push({ account: 'Accumulated depreciation — ROU', debit: 0, credit: row.depreciation, group: 'asset' });
    }
    if (!lines.length) continue;
    entries.push(
      entryWithTotals(
        `row-${row.index}`,
        row.kind === 'maturity'
          ? 'End of lease term'
          : row.kind === 'depreciation-end'
            ? 'Depreciation to end of useful life'
            : `Period ${row.index}`,
        parseISO(row.date),
        lines,
      ),
    );
  }

  return entries;
}

function buildLessorJournal({ input, summary, rows, commencement }) {
  const entries = [];

  const dayOne = [];
  if (summary.netInvestmentGross > 0) {
    dayOne.push({ account: 'Net investment in lease', debit: summary.netInvestmentGross, credit: 0, group: 'asset' });
  }
  if (input.initialDirectCosts > 0) {
    dayOne.push({ account: 'Initial direct costs (expense)', debit: input.initialDirectCosts, credit: 0, group: 'expense' });
  }
  if (summary.assetCarryingAmount > 0) {
    dayOne.push({ account: 'Leased asset derecognised', debit: 0, credit: summary.assetCarryingAmount, group: 'asset' });
  }
  if (input.initialDirectCosts > 0) {
    dayOne.push({ account: 'Cash / bank — initial direct costs', debit: 0, credit: input.initialDirectCosts, group: 'asset' });
  }
  if (summary.profitOnSale > 0) {
    dayOne.push({ account: 'Profit on sale of leased asset', debit: 0, credit: summary.profitOnSale, group: 'income' });
  } else if (summary.profitOnSale < 0) {
    dayOne.push({ account: 'Loss on sale of leased asset', debit: -summary.profitOnSale, credit: 0, group: 'expense' });
  }

  entries.push(entryWithTotals('day-one', 'Day 1 — net investment recognised', commencement, dayOne));

  for (const row of rows) {
    if (!row.payment && !row.interest) continue;
    const lines = [];
    if (row.interest > 0) {
      lines.push({ account: 'Net investment in lease', debit: row.interest, credit: 0, group: 'asset' });
      lines.push({ account: 'Finance income', debit: 0, credit: row.interest, group: 'income' });
    }
    if (row.payment > 0) {
      lines.push({ account: 'Cash / bank', debit: row.cash, credit: 0, group: 'asset' });
      lines.push({ account: 'Net investment in lease', debit: 0, credit: row.payment, group: 'asset' });
      if (row.vat > 0) {
        lines.push({ account: 'VAT payable', debit: 0, credit: row.vat, group: 'liability' });
      }
    }
    if (!lines.length) continue;
    entries.push(
      entryWithTotals(
        `row-${row.index}`,
        row.kind === 'maturity'
          ? 'End of lease term'
          : row.kind === 'commencement'
            ? 'Receipt at commencement'
            : `Period ${row.index}`,
        parseISO(row.date),
        lines,
      ),
    );
  }

  return entries;
}

function entryWithTotals(id, label, date, lines) {
  return {
    id,
    label,
    date: toISO(date),
    dateLabel: humanDate(date),
    lines,
    debitTotal: round2(lines.reduce((s, l) => s + l.debit, 0)),
    creditTotal: round2(lines.reduce((s, l) => s + l.credit, 0)),
  };
}

/* ------------------------------------------------------------------ *
 * Integrity checks
 * ------------------------------------------------------------------ */

function buildChecks({ summary, rows, monthly, pvPayments, pvResidual, isLessor }) {
  const closing = rows.length ? rows[rows.length - 1].closing : 0;
  const monthlyClosing = monthly.length ? monthly[monthly.length - 1].closing : 0;
  const checklist = [];

  if (isLessor) {
    checklist.push({
      label: 'Present value of lease receipts',
      detail: 'Discounted receipts plus the unguaranteed residual',
      expected: round2(pvPayments + pvResidual),
      actual: summary.netInvestmentGross,
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Gross investment build-up',
      detail: 'Net investment plus unearned finance income',
      expected: summary.grossInvestment,
      actual: round2(summary.netInvestmentGross + summary.unearnedFinanceIncome),
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Net investment roll-forward',
      detail: 'Receipts plus residual, less finance income earned',
      expected: summary.netInvestmentInitial,
      actual: round2(
        summary.totalNetPayments +
          summary.unguaranteedResidual -
          summary.totalInterest -
          summary.commencementPayments,
      ),
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Residual at end of term',
      detail: 'Net investment remaining after the final receipt',
      expected: summary.unguaranteedResidual,
      actual: round2(closing),
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Monthly roll-forward',
      detail: 'Month-by-month net investment closes on the residual',
      expected: summary.unguaranteedResidual,
      actual: round2(monthlyClosing),
      tolerance: 0.05,
    });
  } else {
    checklist.push({
      label: 'Present value of lease payments',
      detail: 'Liability before payments made at commencement + those payments',
      expected: round2(pvPayments),
      actual: summary.liabilityGross,
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Liability roll-forward',
      detail: 'Total payments less interest equals the day-one liability',
      expected: summary.liabilityInitial,
      actual: round2(summary.totalNetPayments - summary.totalInterest - summary.commencementPayments),
      tolerance: 0.05,
    });
    checklist.push({
      label: 'ROU roll-forward',
      detail: 'Depreciation writes the ROU asset down to zero',
      expected: summary.rouAsset,
      actual: round2(summary.totalDepreciation),
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Schedule closes at zero',
      detail: 'Closing liability at the end of the lease term',
      expected: 0,
      actual: round2(closing),
      tolerance: 0.05,
    });
    checklist.push({
      label: 'Monthly roll-forward',
      detail: 'Month-by-month interest reconciles to the payment-period schedule',
      expected: summary.totalInterest,
      actual: summary.monthlyInterest,
      tolerance: Math.max(0.5, Math.abs(summary.totalInterest) * 0.0005),
    });
  }

  return checklist.map((check) => ({
    ...check,
    pass: Math.abs(check.expected - check.actual) <= check.tolerance,
  }));
}

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

export function round2(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export { FREQUENCY_LABELS };
