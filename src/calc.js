/**
 * NFRS 16 / IFRS 16 lease measurement engine.
 *
 * Pure functions only — no DOM, no browser APIs. Every figure the UI shows is
 * produced here so that it can be unit-tested independently.
 *
 * Key measurements (NFRS 16):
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
 */

const FREQUENCY_MONTHS = { 1: 1, 3: 3, 6: 6, 12: 12 };
const FREQUENCY_LABELS = { 1: 'Monthly', 3: 'Quarterly', 6: 'Semi-annual', 12: 'Annual' };

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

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

export function humanDate(dt) {
  if (!dt) return '—';
  return `${pad2(dt.d)} ${MONTH_NAMES[dt.m - 1]} ${dt.y}`;
}

/** Whole calendar months between two dates (day of month ignored). */
export function monthSpan(start, end) {
  return (end.y * 12 + end.m) - (start.y * 12 + start.m);
}

export function fiscalYearOf(dt, startMonth, startDay) {
  const afterStart = dt.m > startMonth || (dt.m === startMonth && dt.d >= startDay);
  const startYear = afterStart ? dt.y : dt.y - 1;
  const endYear = startYear + 1;
  return {
    key: `${startYear}-${endYear}`,
    label: `FY ${startYear}/${pad2(endYear % 100)}`,
    startYear,
    endYear,
  };
}

/* ------------------------------------------------------------------ *
 * Inputs
 * ------------------------------------------------------------------ */

export const DEFAULT_INPUT = Object.freeze({
  commencementDate: '2026-01-01',
  termMonths: 60,
  frequency: 1,
  timing: 'advance',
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
  fyStartMonth: 7,
  fyStartDay: 17,
  formatLocale: 'en-IN',
  currency: 'NPR',
});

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
  input.fyStartMonth = clamp(Math.round(num(input.fyStartMonth, 7)), 1, 12);
  input.fyStartDay = clamp(Math.round(num(input.fyStartDay, 17)), 1, 28);
  input.formatLocale = input.formatLocale === 'en-US' ? 'en-US' : 'en-IN';
  input.currency = ['NPR', 'INR', 'USD', 'EUR', 'AED'].includes(input.currency)
    ? input.currency
    : 'NPR';
  return input;
}

function pickKnown(raw) {
  const out = {};
  for (const key of Object.keys(DEFAULT_INPUT)) {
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
  if (termMonths % freq !== 0 && n >= 1) {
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

  /* -------- payment schedule (contractual cash flows) -------- */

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

  const events = [];
  for (let k = 0; k < n; k += 1) {
    const t = input.timing === 'advance' ? k : k + 1;
    // Cash amounts are rounded to the cent here so that the discounted value
    // and the amortisation schedule are built from exactly the same payments.
    const gross = round2(grossFor(k));
    const net = input.vatInclusive ? round2(gross / vatFactor) : gross;
    const vat = round2(gross - net);
    events.push({
      t,
      k,
      kind: k === 0 && t === 0 ? 'commencement-payment' : 'payment',
      gross,
      net,
      vat,
      date: addMonths(commencement, t * freq),
    });
  }

  const terminalT = n;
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

  if (!events.some((e) => e.net > 0)) {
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
        'liability. If exercise becomes reasonably certain, remeasure under NFRS 16.39–43.',
    );
  }

  /* -------- present values -------- */

  const pvOf = (event) => event.net / Math.pow(1 + rate, event.t);

  const liabilityGross = round2(events.reduce((sum, e) => sum + pvOf(e), 0));
  const commencementPaymentNet = round2(
    events.filter((e) => e.t === 0).reduce((sum, e) => sum + e.net, 0),
  );
  const vatAtCommencement = round2(
    events.filter((e) => e.t === 0).reduce((sum, e) => sum + e.vat, 0),
  );
  const liabilityInitial = round2(liabilityGross - commencementPaymentNet);

  const rouComponents = {
    liability: liabilityInitial,
    commencementPayment: commencementPaymentNet,
    prepaid: input.prepaid,
    initialDirectCosts: input.initialDirectCosts,
    restoration: input.restoration,
    incentives: -input.incentives,
  };
  const rouAsset = round2(
    Object.values(rouComponents).reduce((sum, v) => sum + v, 0),
  );

  const depreciateOverUsefulLife =
    input.ownershipTransfer || (input.purchaseCertain && input.purchaseOption > 0);
  const depreciationMonths = depreciateOverUsefulLife
    ? Math.max(input.usefulLifeMonths || termMonths, 1)
    : termMonths;

  if (depreciateOverUsefulLife && input.usefulLifeMonths && input.usefulLifeMonths < termMonths) {
    warnings.push(
      'Useful life is shorter than the lease term. The ROU asset is fully depreciated before the ' +
        'lease ends; review the useful-life estimate.',
    );
  }

  const monthlyDepreciation = rouAsset / depreciationMonths;

  /* -------- build the transaction ledger -------- */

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

  // Commencement row: recognition, any payment made on day one.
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
    opening: balance,
    interest: 0,
    payment: commenceNet,
    vat: commenceVat,
    cash: round2(commenceNet + commenceVat),
    principal: commenceNet,
    closing: balance - commenceNet,
    depreciation: 0,
    accumulatedDepreciation: 0,
    rouClosing: rouAsset,
    notes: commenceNet > 0 ? 'Payment made at commencement' : 'Initial recognition',
  });
  balance -= commenceNet;

  let prevT = 0;
  let periodIndex = 0;

  const pushRow = (t, kind, label) => {
    const due = byTime.get(t) || [];
    const net = round2(due.reduce((s, e) => s + e.net, 0));
    const vat = round2(due.reduce((s, e) => s + e.vat, 0));
    const months = (t - prevT) * freq;
    const opening = balance;
    // Keep full precision internally; amounts are rounded for presentation only.
    const interest = balance * (Math.pow(1 + rate, t - prevT) - 1);
    balance += interest;
    const closing = balance - net;

    const remainingDep = Math.max(0, depreciationMonths - depreciatedMonths);
    const monthsThisRow = Math.min(months, remainingDep);
    // Plug the final depreciating period so the ROU asset lands exactly on zero.
    const depreciation =
      monthsThisRow > 0 && monthsThisRow >= remainingDep
        ? rouCarrying
        : monthlyDepreciation * monthsThisRow;
    depreciatedMonths += monthsThisRow;
    rouCarrying -= depreciation;

    const start = addMonths(commencement, prevT * freq);
    const end = addMonths(commencement, t * freq);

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
      paymentDate: toISO(due[0]?.date || end),
      opening,
      interest,
      payment: net,
      vat,
      cash: round2(net + vat),
      principal: net,
      closing,
      depreciation,
      accumulatedDepreciation: rouAsset - rouCarrying,
      rouClosing: rouCarrying,
      notes: due.map((e) => e.kind).filter((k) => k !== 'payment').join(', '),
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

  // Rounding plug. Discounting a day-one liability that is rounded to cents and
  // then rounding every cash flow leaves a few paisa of drift, which compounds
  // over long leases. Absorb it into the last interest-bearing period so the
  // liability closes at exactly zero and every roll-forward ties.
  const finalRow = rows[rows.length - 1];
  const plugTolerance = Math.max(1, Math.abs(liabilityInitial) * 0.000001);
  if (finalRow && Math.abs(finalRow.closing) > 0 && Math.abs(finalRow.closing) <= plugTolerance) {
    const residual = finalRow.closing;
    let target = null;
    // Prefer the last real payment period; fall back to the last period that
    // carries a material amount of interest.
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
      target.interest -= residual;
      target.closing -= residual;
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
  if (finalRow && Math.abs(finalRow.closing) > 0.05) {
    warnings.push(
      `The schedule closes with an unreconciled liability of ${finalRow.closing.toFixed(2)}. ` +
        'Check the payment and discount-rate inputs.',
    );
  }

  // Total depreciation cannot exceed the ROU asset.
  const totalDepreciation = round2(rows.reduce((s, r) => s + r.depreciation, 0));

  /* -------- summary -------- */

  const totalNetPayments = round2(events.reduce((s, e) => s + e.net, 0));
  const totalVat = round2(events.reduce((s, e) => s + e.vat, 0));
  const totalCash = round2(totalNetPayments + totalVat);
  const totalInterest = round2(rows.reduce((s, r) => s + r.interest, 0));

  const summary = {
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
    numberOfPayments: n,
    termMonths,
    frequencyMonths: freq,
    frequencyLabel: FREQUENCY_LABELS[freq],
    timing: input.timing,
    periodRate: rate,
    periodRatePercent: round4(rate * 100),
    annualRate: input.annualRate,
    totalNetPayments,
    totalVat,
    totalCash,
    totalInterest,
    totalDepreciation,
    rouAtTermEnd: round2(finalRow ? finalRow.rouClosing : 0),
    interestShare: totalNetPayments > 0 ? totalInterest / totalNetPayments : 0,
    terminalDate: toISO(addMonths(commencement, terminalT * freq)),
  };

  /* -------- exemption tests -------- */

  const straightLineTotal = round2(totalNetPayments);
  const exemption = {
    shortTerm: termMonths <= 12,
    termMonths,
    straightLineMonthly: round2(straightLineTotal / Math.max(termMonths, 1)),
    note:
      'NFRS 16.5 permits a lessee to expense short-term leases (≤12 months) and low-value assets ' +
      'on a straight-line basis instead of recognising a right-of-use asset.',
  };

  /* -------- fiscal-year grouping -------- *
   * Interest and depreciation are spread across the fiscal years they accrue
   * in (month by month), while cash flows land in the year of payment. That
   * matters for annual or quarterly payments that straddle 1 Shrawan.
   */

  const fiscalMap = new Map();
  const bucketFor = (dt) => {
    const fy = fiscalYearOf(dt, input.fyStartMonth, input.fyStartDay);
    if (!fiscalMap.has(fy.key)) {
      fiscalMap.set(fy.key, {
        ...fy,
        interest: 0,
        depreciation: 0,
        pnl: 0,
        netPayments: 0,
        vat: 0,
        cash: 0,
        closingLiability: 0,
        closingRou: 0,
        payments: 0,
      });
    }
    return fiscalMap.get(fy.key);
  };

  for (const row of rows) {
    const payDate = parseISO(row.date);
    if (payDate && (row.payment || row.cash)) {
      const bucket = bucketFor(payDate);
      bucket.netPayments += row.payment;
      bucket.vat += row.vat;
      bucket.cash += row.cash;
      if (row.payment > 0) bucket.payments += 1;
    }

    const start = parseISO(row.periodStart);
    const end = parseISO(row.periodEnd);
    const months = start && end ? monthSpan(start, end) : 0;
    if (months > 0 && (row.interest || row.depreciation)) {
      for (let m = 0; m < months; m += 1) {
        const bucket = bucketFor(addMonths(start, m));
        bucket.interest += row.interest / months;
        bucket.depreciation += row.depreciation / months;
      }
    }

    if (end) {
      const bucket = bucketFor(end);
      bucket.closingLiability = row.closing;
      bucket.closingRou = row.rouClosing;
    }
  }

  const fiscal = [...fiscalMap.values()]
    .map((bucket) => ({
      ...bucket,
      interest: round2(bucket.interest),
      depreciation: round2(bucket.depreciation),
      pnl: round2(bucket.interest + bucket.depreciation),
      netPayments: round2(bucket.netPayments),
      vat: round2(bucket.vat),
      cash: round2(bucket.cash),
      closingLiability: round2(bucket.closingLiability),
      closingRou: round2(bucket.closingRou),
    }))
    .sort((a, b) => a.startYear - b.startYear);

  /* -------- journal entries -------- */

  const journal = buildJournal({ input, summary, rows, commencement });
  const checks = buildChecks({ summary, rows, events, rate });

  return {
    ok: true,
    input,
    errors,
    warnings,
    commencement,
    summary,
    exemption,
    rows,
    fiscal,
    journal,
    checks,
  };
}

function buildJournal({ input, summary, rows, commencement }) {
  const entries = [];

  const dayOne = [];
  const rou = summary.rouAsset;
  if (rou !== 0) dayOne.push({ account: 'Right-of-use asset', debit: rou, credit: 0, group: 'asset' });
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

  entries.push({
    id: 'day-one',
    label: 'Day 1 — initial recognition',
    date: toISO(commencement),
    dateLabel: humanDate(commencement),
    lines: dayOne,
    debitTotal: round2(dayOne.reduce((s, l) => s + l.debit, 0)),
    creditTotal: round2(dayOne.reduce((s, l) => s + l.credit, 0)),
  });

  for (const row of rows) {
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
    entries.push({
      id: `row-${row.index}`,
      label: row.kind === 'maturity' ? 'End of lease term' : `Period ${row.index}`,
      date: row.date,
      dateLabel: row.dateLabel,
      lines,
      debitTotal: round2(lines.reduce((s, l) => s + l.debit, 0)),
      creditTotal: round2(lines.reduce((s, l) => s + l.credit, 0)),
    });
  }

  return entries;
}

function buildChecks({ summary, rows, events, rate }) {
  const pvOfEvents = round2(
    events.reduce((sum, e) => sum + e.net / Math.pow(1 + rate, e.t), 0),
  );
  const closing = rows.length ? rows[rows.length - 1].closing : 0;
  return [
    {
      label: 'Present value of lease payments',
      detail: 'Liability before payments made at commencement + those payments',
      expected: pvOfEvents,
      actual: round2(summary.liabilityInitial + summary.commencementPayments),
      tolerance: 0.05,
    },
    {
      label: 'Liability roll-forward',
      detail: 'Total payments less interest equals the day-one liability',
      expected: summary.liabilityInitial,
      actual: round2(summary.totalNetPayments - summary.totalInterest - summary.commencementPayments),
      tolerance: 0.05,
    },
    {
      label: 'ROU roll-forward',
      detail: 'Depreciation writes the ROU asset down to its carrying amount',
      expected: summary.rouAsset,
      actual: round2(summary.totalDepreciation + summary.rouAtTermEnd),
      tolerance: 0.05,
    },
    {
      label: 'Schedule closes at zero',
      detail: 'Closing liability at the end of the lease term',
      expected: 0,
      actual: closing,
      tolerance: 0.05,
    },
  ].map((check) => ({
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
