import {
  computeLease,
  DEFAULT_INPUT,
  fiscalYearOf,
  periodicRate,
  addMonths,
  parseISO,
  round2,
} from '../src/calc.js';
import {
  adIsoToBs,
  bsDateToIso,
  formatBsDate,
  formatBsMonth,
  daysInBsMonth,
  BS_MONTH_NAMES,
  BS_START_YEAR,
  BS_END_YEAR,
} from '../src/bs.js';
import {
  createFormatter,
  currencySymbol,
  shortDate,
  rangeLabel,
  downloadCSV,
} from '../src/format.js';
import { renderLineChart, renderBarChart } from '../src/chart.js';
import { downloadXlsx } from '../src/xlsx.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const byId = (id) => document.getElementById(id);
const setText = (id, text) => {
  const node = byId(id);
  if (node) node.textContent = text;
};

const FIELD_KEYS = [
  'leaseName',
  'commencementDate',
  'termMonths',
  'frequency',
  'paymentBasis',
  'prorateFirst',
  'payment',
  'escalationMode',
  'escalationValue',
  'vatInclusive',
  'vatRate',
  'annualRate',
  'rateConvention',
  'initialDirectCosts',
  'prepaid',
  'incentives',
  'restoration',
  'residualGuarantee',
  'purchaseOption',
  'purchaseCertain',
  'ownershipTransfer',
  'usefulLifeMonths',
  'unguaranteedResidual',
  'assetCarryingAmount',
  'fyStartMonth',
  'fyStartDay',
  'showAdFy',
];

const PERIOD_UNIT = { 1: 'month', 3: 'quarter', 6: 'half-year', 12: 'year' };
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const BS_SHORT = ['Bai', 'Jes', 'Ash', 'Shra', 'Bhad', 'Ashw', 'Kar', 'Mans', 'Pou', 'Magh', 'Fal', 'Chai'];
const STORAGE_KEY = 'sajilo-lease:v1';
const PORTFOLIO_KEY = 'sajilo-lease:portfolio:v1';

const PRESETS = {
  office: {
    termMonths: 60,
    frequency: 1,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    prorateFirst: true,
    payment: 250000,
    escalationMode: 'percent',
    escalationValue: 5,
    annualRate: 10,
    initialDirectCosts: 100000,
    prepaid: 0,
    incentives: 0,
    restoration: 150000,
    residualGuarantee: 0,
    purchaseOption: 0,
    purchaseCertain: false,
    ownershipTransfer: false,
    usefulLifeMonths: 0,
    vatInclusive: false,
  },
  vehicle: {
    termMonths: 48,
    frequency: 1,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    prorateFirst: true,
    payment: 95000,
    escalationMode: 'none',
    escalationValue: 0,
    annualRate: 11.5,
    initialDirectCosts: 20000,
    prepaid: 0,
    incentives: 30000,
    restoration: 0,
    residualGuarantee: 300000,
    purchaseOption: 0,
    purchaseCertain: false,
    ownershipTransfer: false,
    usefulLifeMonths: 0,
    vatInclusive: false,
  },
  equipment: {
    termMonths: 36,
    frequency: 3,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    prorateFirst: true,
    payment: 180000,
    escalationMode: 'none',
    escalationValue: 0,
    annualRate: 9.5,
    initialDirectCosts: 0,
    prepaid: 0,
    incentives: 0,
    restoration: 0,
    residualGuarantee: 0,
    purchaseOption: 50000,
    purchaseCertain: true,
    ownershipTransfer: false,
    usefulLifeMonths: 0,
    vatInclusive: true,
    vatRate: 13,
  },
  short: {
    termMonths: 12,
    frequency: 1,
    timing: 'arrears',
    paymentBasis: 'bsMonthEnd',
    prorateFirst: true,
    payment: 45000,
    escalationMode: 'none',
    escalationValue: 0,
    annualRate: 9,
    initialDirectCosts: 0,
    prepaid: 0,
    incentives: 0,
    restoration: 0,
    residualGuarantee: 0,
    purchaseOption: 0,
    purchaseCertain: false,
    ownershipTransfer: false,
    usefulLifeMonths: 0,
    vatInclusive: false,
  },
};

const state = {
  input: { ...DEFAULT_INPUT },
  result: null,
  group: 'period',
  tab: 'overview',
  portfolio: [],
};

let fmt = createFormatter();

/* ================================================================== *
 * Boot
 * ================================================================== */

function init() {
  buildFiscalDayOptions();
  buildBsPickers();
  state.portfolio = readPortfolio();

  const shared = readHashState();
  const restored = shared || readStorage();
  state.input = {
    ...DEFAULT_INPUT,
    commencementDate: firstOfMonthISO(),
    ...(restored || {}),
  };

  bindEvents();
  syncForm();
  recalc();
  selectTab('overview');
  if (shared) toast('Shared calculation loaded');
}

function buildFiscalDayOptions() {
  const select = byId('fyStartDay');
  select.innerHTML = Array.from({ length: 31 }, (_, i) => i + 1)
    .map((day) => `<option value="${day}">${day}</option>`)
    .join('');
}

function buildBsPickers() {
  const year = byId('bsYear');
  year.innerHTML = Array.from({ length: BS_END_YEAR - BS_START_YEAR + 1 }, (_, i) => BS_START_YEAR + i)
    .map((y) => `<option value="${y}">${y}</option>`)
    .join('');
  byId('bsMonth').innerHTML = BS_MONTH_NAMES.map(
    (name, index) => `<option value="${index + 1}">${name}</option>`,
  ).join('');
}

/* ================================================================== *
 * Form <-> state
 * ================================================================== */

function readForm() {
  const input = { ...state.input };

  for (const key of FIELD_KEYS) {
    const node = byId(key);
    if (!node) continue;
    if (node.type === 'checkbox') {
      input[key] = node.checked;
    } else if (key === 'frequency' || key === 'fyStartMonth' || key === 'fyStartDay') {
      input[key] = Number(node.value);
    } else if (node.type === 'number') {
      input[key] = node.value === '' ? '' : Number(node.value);
    } else {
      input[key] = node.value;
    }
  }

  // The lessor view exposes its own guaranteed-residual field; it maps onto
  // the same residual value guarantee used by the lessee model.
  if (input.perspective === 'lessor' && byId('guaranteedResidual')) {
    input.residualGuarantee = byId('guaranteedResidual').value === ''
      ? 0
      : Number(byId('guaranteedResidual').value);
  }

  input.timing =
    input.paymentBasis === 'bsMonthEnd'
      ? 'arrears'
      : $('[data-timing].is-active')?.dataset.timing || 'advance';
  input.perspective = state.input.perspective === 'lessor' ? 'lessor' : 'lessee';
  input.dateSystem = state.input.dateSystem === 'BS' ? 'BS' : 'AD';
  input.formatLocale = state.input.formatLocale;
  input.currency = state.input.currency;
  return input;
}

function syncForm() {
  const input = state.input;

  for (const key of FIELD_KEYS) {
    const node = byId(key);
    if (!node) continue;
    if (node.type === 'checkbox') node.checked = Boolean(input[key]);
    else node.value = input[key] ?? '';
  }

  $$('[data-timing]').forEach((button) => {
    const active = button.dataset.timing === input.timing;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  $$('[data-perspective]').forEach((button) => {
    const active = button.dataset.perspective === input.perspective;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  $$('[data-date-system]').forEach((button) => {
    const active = button.dataset.dateSystem === input.dateSystem;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  if (byId('guaranteedResidual')) byId('guaranteedResidual').value = input.residualGuarantee ?? '';
  byId('currency').value = input.currency || 'NPR';
  $$('[data-locale]').forEach((button) => {
    const active = button.dataset.locale === (input.formatLocale || 'en-IN');
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  syncBsPicker();
  updateVisibility();
}

function syncBsPicker() {
  const iso = state.input.commencementDate;
  const bs = adIsoToBs(iso);
  if (!bs) {
    setText('bsDateHelp', 'Bikram Sambat dates are available from 1943 to 2143 AD.');
    return;
  }
  byId('bsYear').value = String(bs.y);
  byId('bsMonth').value = String(bs.m);
  renderBsDays(bs.y, bs.m, bs.d);
  setText(
    'bsDateHelp',
    `Gregorian ${shortDate(iso)} · ${formatBsDate(bs)} BS. Changing the BS date updates the lease.`,
  );
}

function renderBsDays(year, month, selectedDay) {
  const length = daysInBsMonth(year, month);
  const select = byId('bsDay');
  select.innerHTML = Array.from({ length }, (_, i) => i + 1)
    .map((d) => `<option value="${d}">${d}</option>`)
    .join('');
  select.value = String(Math.min(Math.max(1, selectedDay || 1), length));
}

function updateVisibility() {
  const input = state.input;
  const symbol = currencySymbol(input.currency);
  const isLessor = input.perspective === 'lessor';
  const isBs = input.dateSystem === 'BS';

  byId('vatRateWrap').hidden = !input.vatInclusive;
  byId('escalationValueWrap').hidden = input.escalationMode === 'none';
  byId('escalationValueLabel').textContent =
    input.escalationMode === 'amount' ? `Amount in ${input.currency}` : 'Rate';
  byId('escalationSuffix').textContent =
    input.escalationMode === 'amount' ? input.currency || 'NPR' : '%';

  const lifeMatters = !isLessor && Boolean(input.ownershipTransfer || input.purchaseCertain);
  byId('usefulLifeWrap').hidden = !lifeMatters;
  if (lifeMatters && !Number(byId('usefulLifeMonths').value)) {
    byId('usefulLifeMonths').value = input.termMonths || 60;
    state.input.usefulLifeMonths = Number(input.termMonths) || 60;
  }

  // Lessee-only fields disappear in the lessor view.
  for (const id of [
    'prepaidWrap',
    'incentivesWrap',
    'restorationWrap',
    'purchaseWrap',
    'purchaseCertainWrap',
    'ownershipTransferWrap',
    'usefulLifeWrap',
  ]) {
    const node = byId(id);
    if (node) node.hidden = isLessor;
  }
  const residualField = byId('residualGuarantee')?.closest('.field');
  if (residualField) residualField.hidden = isLessor;
  const endOfTermGroup = byId('residualGuarantee')?.closest('details');
  if (endOfTermGroup) endOfTermGroup.hidden = isLessor;
  byId('lessorGroup').hidden = !isLessor;

  byId('rateLabel').innerHTML = isLessor
    ? 'Rate implicit in the lease <span class="unit">% p.a.</span>'
    : 'Incremental borrowing rate <span class="unit">% p.a.</span>';
  setText(
    'rateHelp',
    isLessor
      ? 'The rate that discounts the lease receipts and any unguaranteed residual to the asset’s fair value (NFRS 16.26–28).'
      : 'Use the rate implicit in the lease if readily determinable; otherwise the lessee’s incremental borrowing rate (NFRS 16.26–28).',
  );
  byId('paymentLabel').innerHTML = isLessor
    ? 'Lease receipt <span class="unit">per period</span>'
    : 'Lease payment <span class="unit">per period</span>';

  const idcHelp = byId('idcHelp');
  if (idcHelp) {
    idcHelp.textContent = isLessor
      ? 'Charged to profit or loss on day one in this lessor model.'
      : 'Incremental costs of obtaining the lease, capitalised into the ROU asset.';
  }

  byId('adDateWrap').hidden = isBs;
  byId('bsDateWrap').hidden = !isBs;
  byId('fyStartWrap').hidden = isBs;
  byId('fyFixedWrap').hidden = !isBs;
  byId('showAdFyWrap').hidden = !isBs;

  $$('[data-currency-symbol]').forEach((node) => {
    node.textContent = symbol;
  });

  const monthEnd = input.paymentBasis === 'bsMonthEnd';
  $$('[data-timing]').forEach((button) => {
    button.disabled = monthEnd;
    button.setAttribute('aria-disabled', String(monthEnd));
  });
  byId('prorateWrap').hidden = !monthEnd;
  if (monthEnd) {
    $$('[data-timing]').forEach((button) => {
      const active = button.dataset.timing === 'arrears';
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  byId('timingHelp').textContent = monthEnd
    ? 'Month-end billing: every payment falls at the end of a BS month, so timing is arrears.'
    : input.timing === 'advance'
      ? isLessor
        ? 'Receipts at the start of each period. The first receipt is collected at commencement.'
        : 'Paid at the start of each period. The first payment is made at commencement.'
      : isLessor
        ? 'Receipts at the end of each period.'
        : 'Paid at the end of each period.';

  const basisHelp = byId('paymentBasisHelp');
  if (basisHelp) {
    basisHelp.textContent = monthEnd
      ? 'Due on the last day of each Bikram Sambat month (29–32 days) — the Nepali convention.'
      : 'Due on the same day each period, counted from the commencement date (actual month lengths).';
  }
  const prorateHelp = byId('prorateHelp');
  if (prorateHelp) {
    prorateHelp.textContent = monthEnd
      ? input.prorateFirst
        ? 'A lease that starts mid-month pays only for the days up to the first month end; the final part-month is prorated the same way.'
        : 'The first payment is charged in full at the first month end; no final part-month is added.'
      : '';
  }

  const annual = Number(input.annualRate) || 0;
  const freq = Number(input.frequency) || 1;
  const rate = periodicRate(annual, freq, input.rateConvention) * 100;
  byId('periodRateHelp').textContent =
    `Equivalent to ${rate.toFixed(4)}% per ${PERIOD_UNIT[freq] || 'period'} ` +
    `(${input.rateConvention === 'nominal' ? 'nominal' : 'effective annual'} convention).`;

  // BS help line stays in step with the AD date.
  if (isBs) {
    const bs = adIsoToBs(input.commencementDate);
    if (bs) {
      setText(
        'bsDateHelp',
        `Gregorian ${shortDate(input.commencementDate)} · ${formatBsDate(bs)} BS. Changing the BS date updates the lease.`,
      );
    }
  } else {
    const bs = adIsoToBs(input.commencementDate);
    setText(
      'dateHelp',
      bs
        ? `Bikram Sambat: ${formatBsDate(bs)} (${formatBsMonth(bs)}).`
        : 'The date the lessee obtains control of the asset.',
    );
  }
}

/* ================================================================== *
 * Calculation & orchestration
 * ================================================================== */

function recalc() {
  const raw = readForm();
  state.input = raw;
  const result = computeLease(raw);

  if (!result.ok) {
    showErrors(result);
    return;
  }

  clearErrors();
  state.result = result;
  state.input = result.input;
  saveState();
  renderAll();
}

function renderAll() {
  const result = state.result;
  if (!result) return;
  fmt = createFormatter({
    locale: state.input.formatLocale,
    currency: state.input.currency,
  });

  updateVisibility();
  renderPrintMeta(result);
  renderKpis(result);
  renderPaymentTerms(result);
  renderOverview(result);
  renderSchedule(result);
  renderJournal(result);
  renderFiscal(result);
  renderMonthly(result);
  renderPortfolio();
  renderCharts(result);
}

function renderPaymentTerms(result) {
  const s = result.summary;
  const el = byId('prorateHelp');
  if (!el) return;
  if (s.paymentBasis !== 'bsMonthEnd' || !s.firstPayment) {
    el.textContent = '';
    return;
  }
  const first = s.firstPayment;
  const bs = adIsoToBs(first.date);
  const dateText =
    result.input.dateSystem === 'BS' && bs ? formatBsDate(bs) : shortDate(first.date);
  const money = fmt.money2(first.gross);
  el.textContent = first.prorated
    ? `First payment ${money} on ${dateText} — ${first.days} of ${first.monthDays} days. ` +
      `${s.numberOfPayments} payments in all, with the closing part-month prorated too.`
    : `First payment ${money} on ${dateText} — a full month. ${s.numberOfPayments} payments in all.`;
}

function renderPrintMeta(result) {
  const input = result.input;
  const s = result.summary;
  const bs = adIsoToBs(input.commencementDate);
  const parts = [
    input.leaseName ? input.leaseName : null,
    input.perspective === 'lessor' ? 'Lessor — finance lease' : 'Lessee',
    input.dateSystem === 'BS' ? 'BS dates' : 'AD dates',
    `Commencement ${shortDate(input.commencementDate)}${bs && input.dateSystem === 'BS' ? ` (${formatBsDate(bs)})` : ''}`,
    `Term ${s.termMonths} months`,
    `${s.frequencyLabel} in ${s.timing}`,
    s.paymentBasis === 'bsMonthEnd' ? 'Payments on BS month ends' : 'Payments on the period grid',
    `${input.perspective === 'lessor' ? 'Receipt' : 'Payment'} ${fmt.money2(input.payment)}`,
    `${input.perspective === 'lessor' ? 'Rate' : 'IBR'} ${fmt.percent(input.annualRate)} p.a. (${input.rateConvention})`,
    `Currency ${input.currency}`,
  ].filter(Boolean);
  setText('printMeta', parts.join(' · '));
}

/* ================================================================== *
 * KPIs
 * ================================================================== */

function renderKpis(result) {
  const s = result.summary;
  const isLessor = result.input.perspective === 'lessor';

  if (isLessor) {
    byId('kpiLiabilityLabel').innerHTML = 'Net investment <span>in the lease</span>';
    setText('kpiLiability', fmt.money2(s.netInvestmentInitial));
    byId('kpiLiability').title = fmt.money2(s.netInvestmentInitial);
    setText(
      'kpiLiabilitySub',
      s.commencementPayments > 0
        ? `${fmt.money(s.commencementPayments)} collected on day one · gross ${fmt.money(s.netInvestmentGross)}`
        : s.unguaranteedResidual > 0
          ? `PV of ${s.numberOfPayments} receipt${s.numberOfPayments === 1 ? '' : 's'} + residual`
          : `PV of ${s.numberOfPayments} receipt${s.numberOfPayments === 1 ? '' : 's'} at ${fmt.percent(s.annualRate)} p.a.`,
    );

    byId('kpiRouLabel').textContent = 'Gross investment';
    setText('kpiRou', fmt.money2(s.grossInvestment));
    byId('kpiRou').title = fmt.money2(s.grossInvestment);
    setText(
      'kpiRouSub',
      s.unguaranteedResidual > 0
        ? `Receipts + ${fmt.money(s.unguaranteedResidual)} unguaranteed residual`
        : 'Undiscounted receipts over the term',
    );

    byId('kpiInterestLabel').innerHTML = 'Finance income <span>over the term</span>';
    setText('kpiInterest', fmt.money2(s.totalFinanceIncome));
    byId('kpiInterest').title = fmt.money2(s.totalFinanceIncome);
    setText(
      'kpiInterestSub',
      `${fmt.percent((s.unearnedFinanceIncome / (s.grossInvestment || 1)) * 100, 1)} of gross investment`,
    );

    byId('kpiPaymentsLabel').textContent = 'Total receipts';
    setText('kpiPayments', fmt.money2(s.totalReceipts));
    byId('kpiPayments').title = fmt.money2(s.totalReceipts);
    setText(
      'kpiPaymentsSub',
      s.totalVat > 0 ? `Net of VAT · ${fmt.money(s.totalCash)} cash collected` : `Undiscounted, over ${s.numberOfPayments} periods`,
    );

    setText(
      'liveSummary',
      `Calculation updated. Net investment ${fmt.money2(s.netInvestmentInitial)}. ` +
        `Gross investment ${fmt.money2(s.grossInvestment)}. Finance income ${fmt.money2(s.totalFinanceIncome)}.`,
    );
    return;
  }

  byId('kpiLiabilityLabel').innerHTML = 'Lease liability <span>at commencement</span>';
  setText('kpiLiability', fmt.money2(s.liabilityInitial));
  byId('kpiLiability').title = `${fmt.money2(s.liabilityInitial)} at commencement`;
  setText(
    'kpiLiabilitySub',
    s.commencementPayments > 0
      ? `${fmt.money(s.commencementPayments)} paid on day one · ${s.numberOfPayments} payment${s.numberOfPayments === 1 ? '' : 's'}`
      : `PV of ${s.numberOfPayments} payment${s.numberOfPayments === 1 ? '' : 's'} at ${fmt.percent(s.annualRate)} p.a.`,
  );

  byId('kpiRouLabel').textContent = 'Right-of-use asset';
  setText('kpiRou', fmt.money2(s.rouAsset));
  byId('kpiRou').title = fmt.money2(s.rouAsset);
  setText('kpiRouSub', `${fmt.money(s.monthlyDepreciation)} per month over ${s.depreciationMonths} months`);

  byId('kpiInterestLabel').innerHTML = 'Finance cost <span>over the term</span>';
  setText('kpiInterest', fmt.money2(s.totalInterest));
  byId('kpiInterest').title = fmt.money2(s.totalInterest);
  setText('kpiInterestSub', `${fmt.percent(s.interestShare * 100, 1)} of undiscounted payments`);

  byId('kpiPaymentsLabel').textContent = 'Total lease payments';
  setText('kpiPayments', fmt.money2(s.totalNetPayments));
  byId('kpiPayments').title = fmt.money2(s.totalNetPayments);
  if (s.totalVat > 0) {
    setText('kpiPaymentsSub', `Excl. VAT · ${fmt.money(s.totalCash)} cash`);
  } else if (s.rouAtTermEnd > 0) {
    setText('kpiPaymentsSub', `Undiscounted · ROU ${fmt.money(s.rouAtTermEnd)} remains at term end`);
  } else {
    setText('kpiPaymentsSub', `Undiscounted, over ${s.numberOfPayments} periods`);
  }

  setText(
    'liveSummary',
    `Calculation updated. Lease liability ${fmt.money2(s.liabilityInitial)}. ` +
      `Right-of-use asset ${fmt.money2(s.rouAsset)}. ` +
      `Finance cost ${fmt.money2(s.totalInterest)}.`,
  );
}

/* ================================================================== *
 * Overview
 * ================================================================== */

function renderOverview(result) {
  const isLessor = result.input.perspective === 'lessor';
  if (isLessor) renderLessorBuild(result);
  else renderLesseeBuild(result);

  // Integrity checks
  const passed = result.checks.filter((c) => c.pass).length;
  byId('checksList').innerHTML = result.checks
    .map(
      (check) => `
      <li>
        <span class="check-icon ${check.pass ? 'pass' : 'fail'}" aria-hidden="true">${check.pass ? '✓' : '!'}</span>
        <span class="check-text">
          <strong>${escapeHtml(check.label)}</strong>
          <span>${escapeHtml(check.detail)}${
            check.pass ? '' : ` — expected ${fmt.money2(check.expected)}, got ${fmt.money2(check.actual)}`
          }</span>
        </span>
      </li>`,
    )
    .join('');

  const summaryPill = byId('checkSummary');
  summaryPill.textContent = passed === result.checks.length ? 'All checks pass' : 'Review required';
  summaryPill.className = `pill ${passed === result.checks.length ? 'pill-teal' : 'pill-amber'}`;

  renderAdvisory(result);

  // Warnings
  const warningsCard = byId('warningsCard');
  if (result.warnings.length) {
    warningsCard.hidden = false;
    byId('warningsList').innerHTML = result.warnings
      .map((warning) => `<li>${escapeHtml(warning)}</li>`)
      .join('');
  } else {
    warningsCard.hidden = true;
  }
}

function renderLesseeBuild(result) {
  const s = result.summary;
  const comp = s.rouComponents;

  byId('buildCardTitle').textContent = 'Day-one build-up';
  byId('buildCardNote').textContent = 'How the right-of-use asset is measured (NFRS 16.24).';

  const rows = [
    ['Lease liability at commencement', 'PV of lease payments not paid on day one', comp.liability],
  ];
  if (comp.commencementPayment > 0) {
    rows.push(['Payments made at commencement', 'Added to the ROU asset (NFRS 16.24)', comp.commencementPayment]);
  }
  if (comp.prepaid > 0) rows.push(['Prepaid rent', 'Paid at or before commencement', comp.prepaid]);
  if (comp.initialDirectCosts > 0) {
    rows.push(['Initial direct costs', 'Incremental costs of obtaining the lease', comp.initialDirectCosts]);
  }
  if (comp.restoration > 0) {
    rows.push(['Restoration provision', 'Dismantling / make-good estimate', comp.restoration]);
  }
  if (comp.incentives < 0) {
    rows.push(['Less: lease incentives', 'Received from the lessor', comp.incentives]);
  }

  byId('rouBuildTable').querySelector('tbody').innerHTML =
    rows
      .map(
        ([label, hint, value]) => `
        <tr>
          <td>${escapeHtml(label)}<span class="sub">${escapeHtml(hint)}</span></td>
          <td class="num">${fmt.money2(value)}</td>
        </tr>`,
      )
      .join('') +
    `<tr class="total">
       <td>Right-of-use asset</td>
       <td class="num">${fmt.money2(s.rouAsset)}</td>
     </tr>`;
}

function renderLessorBuild(result) {
  const s = result.summary;
  const residualPV =
    s.unguaranteedResidual > 0
      ? round2(s.unguaranteedResidual / Math.pow(1 + s.periodRate, s.numberOfPayments))
      : 0;
  const receiptsPV = round2(s.netInvestmentGross - residualPV);

  byId('buildCardTitle').textContent = 'Net investment build-up';
  byId('buildCardNote').textContent = "How the lessor's net investment is measured (NFRS 16.63–66).";

  const rows = [
    [
      'Lease receipts',
      `Discounted at ${fmt.percent(s.periodRatePercent, 3)} per period`,
      receiptsPV,
    ],
  ];
  if (residualPV > 0) {
    rows.push(['Unguaranteed residual value', 'Present value at the end of the term', residualPV]);
  }

  const memo = [
    ['Gross investment', 'Undiscounted receipts plus unguaranteed residual', s.grossInvestment],
    ['Unearned finance income', 'Released over the term at the effective rate', s.unearnedFinanceIncome],
    ['Carrying amount of the asset', 'Derecognised on day one', s.assetCarryingAmount],
  ];
  if (Math.abs(s.profitOnSale) > 0.005) {
    memo.push([
      s.profitOnSale >= 0 ? 'Profit on sale' : 'Loss on sale',
      s.profitOnSale >= 0 ? 'Net investment less carrying amount' : 'Carrying amount less net investment',
      s.profitOnSale,
    ]);
  }

  byId('rouBuildTable').querySelector('tbody').innerHTML =
    rows
      .map(
        ([label, hint, value]) => `
        <tr>
          <td>${escapeHtml(label)}<span class="sub">${escapeHtml(hint)}</span></td>
          <td class="num">${fmt.money2(value)}</td>
        </tr>`,
      )
      .join('') +
    `<tr class="total">
       <td>Net investment (gross)<span class="sub">Before receipts collected at commencement</span></td>
       <td class="num">${fmt.money2(s.netInvestmentGross)}</td>
     </tr>` +
    (s.commencementPayments > 0
      ? `<tr>
           <td>Less: receipt at commencement</td>
           <td class="num">${fmt.money2(-s.commencementPayments)}</td>
         </tr>
         <tr class="total">
           <td>Net investment at commencement</td>
           <td class="num">${fmt.money2(s.netInvestmentInitial)}</td>
         </tr>`
      : '') +
    `<tr class="row-group"><td colspan="2">Investment summary</td></tr>` +
    memo
      .map(
        ([label, hint, value]) => `
        <tr>
          <td>${escapeHtml(label)}<span class="sub">${escapeHtml(hint)}</span></td>
          <td class="num">${fmt.money2(value)}</td>
        </tr>`,
      )
      .join('');
}

function renderAdvisory(result) {
  const advisory = byId('advisory');

  if (result.input.perspective === 'lessor') {
    const s = result.summary;
    byId('advisoryTitle').textContent = 'Lessor classification';
    byId('advisoryNote').textContent = 'Finance lease — substantially all risks and rewards transfer to the lessee.';
    const cards = [
      `<div class="advisory">
        <span class="advisory-icon" aria-hidden="true">✓</span>
        <div>
          <strong>Finance lease — net investment method</strong>
          <p>
            The asset is derecognised and a net investment of ${fmt.money2(s.netInvestmentInitial)} is recognised.
            Finance income of ${fmt.money2(s.totalFinanceIncome)} is released over the term on the
            effective-interest basis, leaving ${fmt.money2(s.closingNetInvestment)}${
              s.unguaranteedResidual > 0 ? ' of unguaranteed residual' : ''
            } at the end of the term.
          </p>
          <p class="advisory-meta">
            Gross investment ${fmt.money2(s.grossInvestment)} · unearned finance income
            ${fmt.money2(s.unearnedFinanceIncome)}${
              Math.abs(s.profitOnSale) > 0.005
                ? ` · ${s.profitOnSale >= 0 ? 'profit' : 'loss'} on sale ${fmt.money2(Math.abs(s.profitOnSale))}`
                : ''
            }.
          </p>
        </div>
      </div>`,
      `<div class="advisory is-muted">
        <span class="advisory-icon amber" aria-hidden="true">i</span>
        <div>
          <strong>Short-term and low-value exemptions</strong>
          <p>
            These exemptions belong to the lessee. A lessor still classifies the arrangement as a finance
            or operating lease using the risks-and-rewards test. Operating-lease accounting — where the
            asset stays on the lessor's books and rental income is recognised straight line — is not
            modelled here.
          </p>
        </div>
      </div>`,
    ];
    advisory.innerHTML = cards.join('');
    return;
  }

  const s = result.summary;
  byId('advisoryTitle').textContent = 'Recognition exemptions';
  byId('advisoryNote').textContent = 'Short-term and low-value leases may be expensed instead.';
  const cards = [];

  if (result.exemption.shortTerm) {
    const straightMonth = result.exemption.straightLineMonthly;
    const firstYear = firstYearCharge(result);
    const diff = firstYear - straightMonth * 12;
    cards.push(`
      <div class="advisory">
        <span class="advisory-icon" aria-hidden="true">✓</span>
        <div>
          <strong>Short-term lease exemption available</strong>
          <p>
            This lease runs for ${s.termMonths} months or less, so NFRS 16.5 permits straight-line
            expensing instead of recognising a right-of-use asset and lease liability.
          </p>
          <p class="advisory-meta">
            Straight line: ${fmt.money2(straightMonth)} per month · ${fmt.money2(straightMonth * 12)} per year.
            Year 1 under ROU accounting: ${fmt.money2(firstYear)}
            (${diff >= 0 ? '+' : '−'}${fmt.money2(Math.abs(diff))} versus straight line).
          </p>
        </div>
      </div>`);
  } else {
    cards.push(`
      <div class="advisory is-muted">
        <span class="advisory-icon amber" aria-hidden="true">i</span>
        <div>
          <strong>No short-term exemption</strong>
          <p>The ${s.termMonths}-month term exceeds 12 months, so the lease must be recognised on balance sheet under NFRS 16.</p>
        </div>
      </div>`);
  }

  cards.push(`
    <div class="advisory is-muted">
      <span class="advisory-icon amber" aria-hidden="true">i</span>
      <div>
        <strong>Low-value exemption</strong>
        <p>
          Assets worth about USD 5,000 or less when new may also be expensed (NFRS 16.5–8).
          The test applies to the asset, not to the size of the lease payment, and is applied by class.
        </p>
      </div>
    </div>`);

  advisory.innerHTML = cards.join('');
}

function firstYearCharge(result) {
  const cutoff = addMonths(result.commencement, 12);
  const cutoffISO = `${cutoff.y}-${String(cutoff.m).padStart(2, '0')}-${String(cutoff.d).padStart(2, '0')}`;
  return round2(
    result.rows
      .filter((row) => row.date <= cutoffISO)
      .reduce((sum, row) => sum + row.interest + row.depreciation, 0),
  );
}

/* ================================================================== *
 * Schedule
 * ================================================================== */

function renderSchedule(result) {
  const isLessor = result.input.perspective === 'lessor';
  const mode = state.group;
  const hasVat = result.summary.totalVat > 0.005;
  const table = byId('scheduleTable');
  const head = [];
  const body = [];
  let totals;

  if (mode === 'period') {
    head.push('#', 'Period end', isLessor ? 'Opening net investment' : 'Opening liability', isLessor ? 'Finance income' : 'Interest accrued', isLessor ? 'Receipt' : 'Payment');
    if (hasVat) head.push('VAT', isLessor ? 'Cash received' : 'Cash paid');
    head.push(isLessor ? 'Closing net investment' : 'Closing liability');
    if (!isLessor) head.push('Depreciation', 'ROU carrying amount');

    for (const row of result.rows) {
      const cells = [
        `<td class="muted">${row.kind === 'commencement' ? 'Day 1' : row.index}</td>`,
        `<td>${dateLabel(row.date)}${
          row.notes.includes('Part month') ? '<span class="sub">Part month</span>' : ''
        }</td>`,
        numCell(fmt.money2(row.opening)),
        numCell(fmt.money2(row.interest)),
        numCell(row.payment ? fmt.money2(row.payment) : '—', row.payment ? '' : 'muted'),
      ];
      if (hasVat) {
        cells.push(numCell(row.vat ? fmt.money2(row.vat) : '—', row.vat ? '' : 'muted'));
        cells.push(numCell(row.cash ? fmt.money2(row.cash) : '—', row.cash ? '' : 'muted'));
      }
      cells.push(numCell(fmt.money2(row.closing), 'strong'));
      if (!isLessor) {
        cells.push(numCell(row.depreciation ? fmt.money2(row.depreciation) : '—', row.depreciation ? '' : 'muted'));
        cells.push(numCell(fmt.money2(row.rouClosing)));
      }
      body.push(`<tr>${cells.join('')}</tr>`);
    }

    totals = {
      interest: result.summary.totalInterest,
      payment: result.summary.totalNetPayments,
      vat: result.summary.totalVat,
      cash: result.summary.totalCash,
      depreciation: result.summary.totalDepreciation,
    };
  } else {
    const groups = groupSchedule(result, mode);
    head.push('Period', 'Dates', isLessor ? 'Opening net investment' : 'Opening liability', isLessor ? 'Finance income' : 'Interest', isLessor ? 'Receipts' : 'Payments');
    if (hasVat) head.push('VAT', isLessor ? 'Cash received' : 'Cash paid');
    head.push(isLessor ? 'Closing net investment' : 'Closing liability');
    if (!isLessor) head.push('Depreciation', 'ROU at end');

    for (const group of groups) {
      const cells = [
        `<td class="strong">${escapeHtml(group.label)}</td>`,
        `<td class="muted">${escapeHtml(group.dates)}</td>`,
        numCell(fmt.money2(group.opening)),
        numCell(fmt.money2(group.interest)),
        numCell(group.payment ? fmt.money2(group.payment) : '—', group.payment ? '' : 'muted'),
      ];
      if (hasVat) {
        cells.push(numCell(group.vat ? fmt.money2(group.vat) : '—', group.vat ? '' : 'muted'));
        cells.push(numCell(group.cash ? fmt.money2(group.cash) : '—', group.cash ? '' : 'muted'));
      }
      cells.push(numCell(fmt.money2(group.closing), 'strong'));
      if (!isLessor) {
        cells.push(numCell(group.depreciation ? fmt.money2(group.depreciation) : '—', group.depreciation ? '' : 'muted'));
        cells.push(numCell(fmt.money2(group.rou)));
      }
      body.push(`<tr>${cells.join('')}</tr>`);
    }

    totals = {
      interest: round2(groups.reduce((sum, g) => sum + g.interest, 0)),
      payment: round2(groups.reduce((sum, g) => sum + g.payment, 0)),
      vat: round2(groups.reduce((sum, g) => sum + g.vat, 0)),
      cash: round2(groups.reduce((sum, g) => sum + g.cash, 0)),
      depreciation: round2(groups.reduce((sum, g) => sum + g.depreciation, 0)),
    };
  }

  table.querySelector('thead').innerHTML = `<tr>${head
    .map((label, index) => `<th class="${index >= 2 ? 'num' : ''}">${escapeHtml(label)}</th>`)
    .join('')}</tr>`;
  table.querySelector('tbody').innerHTML = body.join('');

  const foot = [
    '<td colspan="2">Total</td>',
    '<td></td>',
    numCell(fmt.money2(totals.interest), 'strong'),
    numCell(fmt.money2(totals.payment), 'strong'),
  ];
  if (hasVat) {
    foot.push(numCell(fmt.money2(totals.vat), 'strong'));
    foot.push(numCell(fmt.money2(totals.cash), 'strong'));
  }
  foot.push('<td></td>');
  if (!isLessor) {
    foot.push(numCell(fmt.money2(totals.depreciation), 'strong'));
    foot.push('<td></td>');
  }
  table.querySelector('tfoot').innerHTML = `<tr>${foot.join('')}</tr>`;

  setText(
    'scheduleCaption',
    `${result.summary.frequencyLabel} ${isLessor ? 'receipts' : 'payments'} in ${result.summary.timing} · ` +
      `${result.summary.numberOfPayments} ${isLessor ? 'receipts' : 'payments'} · ` +
      `${fmt.percent(result.summary.periodRatePercent, 3)} per period · ` +
      `${fmt.percent(result.summary.annualRate)} p.a.`,
  );

  setText(
    'scheduleNote',
    'Each row covers the period since the previous row: interest and depreciation accrue over ' +
      'that period, and the payment shown is the one made on the row date. ' +
      (result.summary.paymentBasis === 'bsMonthEnd'
        ? `Payments fall on the last day of each BS month, so the first and last rows can cover a part-month${
            result.summary.prorateFirst ? ' and those payments are prorated by days' : ''
          }.`
        : result.summary.timing === 'advance'
          ? `Payments in advance are made at the start of each period, so the Day 1 row shows the ${
              isLessor ? 'net investment' : 'liability'
            } before the commencement ${isLessor ? 'receipt' : 'payment'} and its closing balance is the ${
              isLessor ? 'initial net investment' : 'liability measured under NFRS 16'
            }.`
          : 'Payments in arrears are made at the end of each period.') +
      ' Rows are rounded to two decimals for display; the totals are computed on unrounded ' +
      'amounts, so a column may differ from its total by a few paisa.',
  );
}

function groupSchedule(result, mode) {
  const map = new Map();
  const out = [];

  for (const row of result.rows) {
    const start = parseISO(row.periodStart);
    const elapsed = (start.y - result.commencement.y) * 12 + (start.m - result.commencement.m);
    const year = Math.floor(elapsed / 12) + 1;
    const key = `Y${year}`;
    const label = `Year ${year}`;

    if (!map.has(key)) {
      const group = {
        key,
        label,
        opening: row.opening,
        closing: row.closing,
        interest: 0,
        payment: 0,
        vat: 0,
        cash: 0,
        depreciation: 0,
        rou: row.rouClosing,
        start: row.periodStart,
        end: row.periodEnd,
      };
      map.set(key, group);
      out.push(group);
    }

    const group = map.get(key);
    group.interest += row.interest;
    group.payment += row.payment;
    group.vat += row.vat;
    group.cash += row.cash;
    group.depreciation += row.depreciation;
    group.closing = row.closing;
    group.rou = row.rouClosing;
    group.end = row.periodEnd;
  }

  return out.map((group) => ({
    ...group,
    interest: round2(group.interest),
    payment: round2(group.payment),
    vat: round2(group.vat),
    cash: round2(group.cash),
    depreciation: round2(group.depreciation),
    dates: rangeLabel(group.start, group.end),
  }));
}

/* ================================================================== *
 * Journal
 * ================================================================== */

function renderJournal(result) {
  const isLessor = result.input.perspective === 'lessor';
  const dayOne = result.journal[0];
  const table = byId('journalDayOne');

  byId('journalDayOneTitle').textContent = 'Day 1 — initial recognition';
  byId('journalDayOneNote').textContent = isLessor
    ? 'Dr net investment in lease; Cr leased asset, profit on sale and cash.'
    : 'Dr right-of-use asset; Cr lease liability, cash and provisions.';

  table.querySelector('tbody').innerHTML = dayOne.lines
    .map(
      (line) => `<tr>
        <td>${escapeHtml(line.account)}</td>
        <td class="num">${line.debit ? fmt.money2(line.debit) : '—'}</td>
        <td class="num">${line.credit ? fmt.money2(line.credit) : '—'}</td>
      </tr>`,
    )
    .join('');

  let footer = table.querySelector('tfoot');
  if (!footer) {
    footer = document.createElement('tfoot');
    table.appendChild(footer);
  }
  footer.innerHTML = `<tr>
      <td>Total</td>
      <td class="num">${fmt.money2(dayOne.debitTotal)}</td>
      <td class="num">${fmt.money2(dayOne.creditTotal)}</td>
    </tr>`;

  const balanced = Math.abs(dayOne.debitTotal - dayOne.creditTotal) < 0.01;
  const pill = byId('journalDayOneBalance');
  pill.textContent = balanced ? 'Balanced' : 'Out of balance';
  pill.className = `pill ${balanced ? 'pill-teal' : 'pill-amber'}`;

  const entries = result.journal.slice(1);
  const columns = journalColumns(entries);
  const matrix = byId('journalTable');

  matrix.querySelector('thead').innerHTML = `<tr>
      <th>Date</th>
      <th>Entry</th>
      ${columns.map((column) => `<th class="num">${escapeHtml(column.label)}</th>`).join('')}
    </tr>`;

  const totals = columns.map(() => 0);

  matrix.querySelector('tbody').innerHTML = entries
    .map((entry) => {
      const cells = columns.map((column, index) => {
        const value = entry.lines
          .filter((line) => line.account === column.account && (line.debit ? 'debit' : 'credit') === column.side)
          .reduce((sum, line) => sum + line[column.side], 0);
        totals[index] += value;
        return moneyOrDash(value);
      });
      return `<tr>
        <td>${dateLabel(entry.date)}</td>
        <td class="muted">${escapeHtml(entry.label)}</td>
        ${cells.join('')}
      </tr>`;
    })
    .join('');

  let matrixFoot = matrix.querySelector('tfoot');
  if (!matrixFoot) {
    matrixFoot = document.createElement('tfoot');
    matrix.appendChild(matrixFoot);
  }
  matrixFoot.innerHTML = `<tr>
      <td colspan="2">Total</td>
      ${totals.map((value) => moneyOrDash(value, 'strong')).join('')}
    </tr>`;

  setText(
    'journalNote',
    isLessor
      ? 'Finance income accretes the net investment (Dr Net investment, Cr Finance income) and each receipt ' +
          'reduces it (Dr Cash, Cr Net investment), with VAT collected recorded as a payable. Every entry balances.'
      : 'Dr Finance cost and Dr Lease liability are funded by Cr Cash; interest accretes back to the ' +
          'liability. Depreciation is charged against accumulated depreciation. Each row balances.',
  );
}

function journalColumns(entries) {
  const map = new Map();
  for (const entry of entries) {
    for (const line of entry.lines) {
      const side = line.debit ? 'debit' : 'credit';
      const key = `${side}|${line.account}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          side,
          account: line.account,
          label: `${side === 'debit' ? 'Dr' : 'Cr'} ${line.account}`,
        });
      }
    }
  }
  return [...map.values()].sort((a, b) =>
    a.side === b.side ? a.account.localeCompare(b.account) : a.side === 'debit' ? -1 : 1,
  );
}

function moneyOrDash(value, cls = '') {
  const classes = ['num', cls].filter(Boolean).join(' ');
  if (!value) return `<td class="${classes} muted">—</td>`;
  return `<td class="${classes}">${fmt.money2(value)}</td>`;
}

/* ================================================================== *
 * Fiscal year
 * ================================================================== */

function renderFiscal(result) {
  const isLessor = result.input.perspective === 'lessor';
  const table = byId('fiscalTable');

  const head = isLessor
    ? [
        'Fiscal year',
        'Opening net investment',
        'Additions',
        'Finance income',
        'Receipts applied',
        'Closing net investment',
        'Cash received',
      ]
    : [
        'Fiscal year',
        'Opening liability',
        'Additions',
        'Interest',
        'Principal repaid',
        'Closing liability',
        'Opening ROU',
        'Depreciation',
        'Closing ROU',
        'Cash paid',
      ];

  table.querySelector('thead').innerHTML = `<tr>${head
    .map((label, index) => `<th class="${index ? 'num' : ''}">${escapeHtml(label)}</th>`)
    .join('')}</tr>`;

  const totals = result.fiscal.reduce(
    (acc, row) => ({
      additions: acc.additions + row.additions,
      interest: acc.interest + row.interest,
      principal: acc.principal + row.principal,
      cash: acc.cash + row.cash,
      depreciation: acc.depreciation + row.depreciation,
      rouAdditions: acc.rouAdditions + row.rouAdditions,
    }),
    { additions: 0, interest: 0, principal: 0, cash: 0, depreciation: 0, rouAdditions: 0 },
  );

  table.querySelector('tbody').innerHTML = result.fiscal
    .map((row) => {
      const fyLabelText =
        row.system === 'BS' && result.input.showAdFy
          ? `${row.label} · AD ${fiscalYearOf(parseISO(row.start), 7, 17).shortLabel}`
          : row.label;
      const fy = `<td class="fy">
          <span class="strong">${escapeHtml(fyLabelText)}</span>
          <span class="sub">${escapeHtml(fiscalRange(row))}</span>
        </td>`;
      if (isLessor) {
        return `<tr>
          ${fy}
          ${numCell(fmt.money2(row.openingLiability))}
          ${numCell(row.additions ? fmt.money2(row.additions) : '—', row.additions ? '' : 'muted')}
          ${numCell(fmt.money2(row.interest))}
          ${numCell(row.principal ? fmt.money2(row.principal) : '—', row.principal ? '' : 'muted')}
          ${numCell(fmt.money2(row.closingLiability), 'strong')}
          ${numCell(row.cash ? fmt.money2(row.cash) : '—', row.cash ? '' : 'muted')}
        </tr>`;
      }
      return `<tr>
        ${fy}
        ${numCell(fmt.money2(row.openingLiability))}
        ${numCell(row.additions ? fmt.money2(row.additions) : '—', row.additions ? '' : 'muted')}
        ${numCell(fmt.money2(row.interest))}
        ${numCell(row.principal ? fmt.money2(row.principal) : '—', row.principal ? '' : 'muted')}
        ${numCell(fmt.money2(row.closingLiability), 'strong')}
        ${numCell(fmt.money2(row.openingRou))}
        ${numCell(fmt.money2(row.depreciation))}
        ${numCell(fmt.money2(row.closingRou), 'strong')}
        ${numCell(row.cash ? fmt.money2(row.cash) : '—', row.cash ? '' : 'muted')}
      </tr>`;
    })
    .join('');

  const foot = isLessor
    ? `<td>Total</td>
       <td></td>
       ${numCell(fmt.money2(totals.additions), 'strong')}
       ${numCell(fmt.money2(totals.interest), 'strong')}
       ${numCell(fmt.money2(totals.principal), 'strong')}
       <td></td>
       ${numCell(fmt.money2(totals.cash), 'strong')}`
    : `<td>Total</td>
       <td></td>
       ${numCell(fmt.money2(totals.additions), 'strong')}
       ${numCell(fmt.money2(totals.interest), 'strong')}
       ${numCell(fmt.money2(totals.principal), 'strong')}
       <td></td>
       <td></td>
       ${numCell(fmt.money2(totals.depreciation), 'strong')}
       <td></td>
       ${numCell(fmt.money2(totals.cash), 'strong')}`;

  table.querySelector('tfoot').innerHTML = `<tr>${foot}</tr>`;

  const system = result.input.dateSystem === 'BS' ? 'Bikram Sambat' : 'AD';
  const fyLabel =
    result.input.dateSystem === 'BS'
      ? '1 Shrawan – end of Ashadh'
      : `${result.input.fyStartDay} ${MONTH_NAMES[result.input.fyStartMonth - 1]}`;
  setText(
    'fiscalCaption',
    `Balance-sheet positions, lease expense and cash flows by ${system} fiscal year (${fyLabel}).`,
  );
  setText(
    'fiscalNote',
    (isLessor
      ? 'Finance income is spread across the days it accrues in, so annual or quarterly periods that ' +
        'straddle a fiscal-year boundary are split correctly. '
      : 'Interest and depreciation are spread across the days they accrue in, so annual or quarterly ' +
        'periods that straddle a fiscal-year boundary are split correctly. ') +
      'Cash flows sit in the year of ' +
      'payment, and additions are shown in the year the lease is recognised. Opening balances carry ' +
      'forward from one year to the next, so the columns form a complete roll-forward. ' +
      (result.summary.commencementPayments > 0
        ? isLessor
          ? 'Receipts collected at commencement appear in cash received but not in receipts applied, ' +
            'because the net investment is recognised after that receipt. '
          : 'A payment made at commencement appears in cash paid but not in principal repaid, ' +
            'because the liability is measured after that payment. '
        : '') +
      `Amounts in ${result.input.currency}, rounded for display.`,
  );

  const monthlyCaption = isLessor
    ? 'Finance income, receipts and the closing net investment for each month.'
    : 'Interest, payments, depreciation and the closing liability and ROU asset for each month.';
  setText('monthlyCaption', monthlyCaption);
  setText(
    'monthlyNote',
    'The roll-forward is built month by month: payments reduce the balance on the day they are made, ' +
      'interest accrues on the reduced balance, and depreciation runs straight line. The first month ' +
      `opens at the gross balance before any payment made at commencement, so it can differ from the ${
        isLessor ? 'net investment' : 'liability'
      } shown above by that payment. ` +
      (result.input.dateSystem === 'BS'
        ? 'Fiscal years follow the Bikram Sambat calendar.'
        : 'Fiscal years follow the AD start date chosen in Reporting.'),
  );
}

/** The date range under a fiscal-year label, in the reporting calendar. */
function fiscalRange(row) {
  if (row.system === 'BS') {
    const start = adIsoToBs(row.start);
    const end = adIsoToBs(row.end);
    if (start && end) return `${formatBsMonth(start)} – ${formatBsMonth(end)}`;
  }
  return rangeLabel(row.start, row.end);
}

function renderMonthly(result) {
  const isLessor = result.input.perspective === 'lessor';
  const table = byId('monthlyTable');
  const head = isLessor
    ? ['Month', 'Opening net investment', 'Finance income', 'Receipt', 'Closing net investment', 'Fiscal year']
    : ['Month', 'Opening liability', 'Interest', 'Payment', 'Closing liability', 'Depreciation', 'ROU closing', 'Fiscal year'];

  table.querySelector('thead').innerHTML = `<tr>${head
    .map((label, index) => `<th class="${index ? 'num' : ''}">${escapeHtml(label)}</th>`)
    .join('')}</tr>`;

  table.querySelector('tbody').innerHTML = result.monthly
    .map((row) => {
      const bs = adIsoToBs(row.monthEnd);
      const label =
        result.input.dateSystem === 'BS' && bs
          ? formatBsMonth(bs)
          : `${MONTH_NAMES[parseISO(row.monthEnd).m - 1].slice(0, 3)} ${parseISO(row.monthEnd).y}`;
      const cells = [
        `<td>${escapeHtml(label)}</td>`,
        numCell(fmt.money2(row.opening)),
        numCell(fmt.money2(row.interest)),
        numCell(row.payment ? fmt.money2(row.payment) : '—', row.payment ? '' : 'muted'),
        numCell(fmt.money2(row.closing), 'strong'),
      ];
      if (!isLessor) {
        cells.push(numCell(row.depreciation ? fmt.money2(row.depreciation) : '—', row.depreciation ? '' : 'muted'));
        cells.push(numCell(fmt.money2(row.rouClosing)));
      }
      cells.push(numCell(escapeHtml(row.fiscalLabel || '—'), 'muted'));
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');
}

/* ================================================================== *
 * Portfolio
 * ================================================================== */

const portfolioResults = new Map();

function portfolioResult(entry) {
  if (!portfolioResults.has(entry.id)) {
    portfolioResults.set(entry.id, computeLease({ ...DEFAULT_INPUT, ...entry.input }));
  }
  return portfolioResults.get(entry.id);
}

function portfolioCharge(result) {
  const full = result.fiscal.find((row) => row.months === 12);
  return full ? full.pnl : result.fiscal[0]?.pnl || 0;
}

/** The balance-sheet amount a lease brings on day one, by perspective. */
function portfolioExposure(summary) {
  return summary.perspective === 'lessor' ? summary.netInvestmentInitial : summary.liabilityInitial;
}

/** The asset-side amount: ROU for a lessee, gross investment for a lessor. */
function portfolioAsset(summary) {
  return summary.perspective === 'lessor' ? summary.grossInvestment : summary.rouAsset;
}

function renderPortfolio() {
  const list = state.portfolio;
  const entries = list
    .map((entry) => ({ entry, result: portfolioResult(entry) }))
    .filter((item) => item.result.ok);

  const isLessor = entries.some((item) => item.result.input.perspective === 'lessor');
  const totalLiability = round2(
    entries.reduce((sum, { result }) => sum + portfolioExposure(result.summary), 0),
  );
  const totalRou = round2(entries.reduce((sum, { result }) => sum + portfolioAsset(result.summary), 0));
  const totalCharge = round2(entries.reduce((sum, { result }) => sum + portfolioCharge(result), 0));

  setText('pfCount', String(entries.length));
  setText('pfCountSub', entries.length ? 'Saved in this browser' : 'Nothing saved yet');
  setText('pfLiability', entries.length ? fmt.money2(totalLiability) : '—');
  setText('pfLiabilitySub', entries.length ? 'Liability at commencement' : 'At commencement');
  setText('pfRou', entries.length ? fmt.money2(totalRou) : '—');
  setText('pfRouSub', entries.length ? 'ROU asset at commencement' : 'At commencement');
  setText('pfCharge', entries.length ? fmt.money2(totalCharge) : '—');
  setText('pfChargeSub', entries.length ? 'First full year, interest / finance income + depreciation' : 'Interest + depreciation');
  if (isLessor) {
    setText('pfLiabilitySub', 'Liability / net investment at commencement');
    setText('pfRouSub', 'ROU asset / gross investment');
  }

  byId('portfolioEmpty').hidden = entries.length > 0;
  byId('portfolioTableWrap').hidden = entries.length === 0;
  byId('portfolioActions').hidden = entries.length === 0;

  const table = byId('portfolioTable');
  table.querySelector('thead').innerHTML = `<tr>
      <th>Lease</th>
      <th>Commencement</th>
      <th>Term</th>
      <th class="num">Liability / net investment</th>
      <th class="num">ROU / gross investment</th>
      <th class="num">First full-year charge</th>
      <th></th>
    </tr>`;

  table.querySelector('tbody').innerHTML = entries
    .map(({ entry, result }) => {
      const s = result.summary;
      const input = result.input;
      const sub = [
        input.perspective === 'lessor' ? 'Lessor' : 'Lessee',
        input.dateSystem === 'BS' ? 'BS' : 'AD',
        s.frequencyLabel,
        s.timing,
      ].join(' · ');
      return `<tr>
        <td>
          <span class="strong">${escapeHtml(entry.name)}</span>
          <span class="sub">${escapeHtml(sub)}</span>
        </td>
        <td>${dateLabel(input.commencementDate, input.dateSystem)}<span class="sub">${s.termMonths} months</span></td>
        <td class="muted">${fmt.percent(input.annualRate)}</td>
        ${numCell(fmt.money2(portfolioExposure(s)))}
        ${numCell(fmt.money2(portfolioAsset(s)))}
        ${numCell(fmt.money2(portfolioCharge(result)))}
        <td class="actions">
          <button type="button" class="link-btn" data-load="${escapeHtml(entry.id)}">Open</button>
          <button type="button" class="link-btn danger" data-remove="${escapeHtml(entry.id)}" aria-label="Remove ${escapeHtml(entry.name)}">Remove</button>
        </td>
      </tr>`;
    })
    .join('');

  table.querySelector('tfoot').innerHTML = `<tr>
      <td colspan="3">Total (${entries.length} lease${entries.length === 1 ? '' : 's'})</td>
      ${numCell(fmt.money2(totalLiability), 'strong')}
      ${numCell(fmt.money2(totalRou), 'strong')}
      ${numCell(fmt.money2(totalCharge), 'strong')}
      <td></td>
    </tr>`;
}

function addToPortfolio() {
  const result = state.result;
  if (!result || !result.ok) {
    toast('Finish the lease inputs first');
    return;
  }

  const input = { ...state.input };
  const existingCurrency = state.portfolio[0]?.input?.currency || input.currency;
  if (state.portfolio.length && existingCurrency !== input.currency) {
    toast(`The portfolio is kept in ${existingCurrency}. Clear it before adding ${input.currency} leases.`);
    return;
  }
  const name = (input.leaseName || '').trim() || defaultLeaseName();
  const fingerprint = JSON.stringify([
    name,
    input.commencementDate,
    input.termMonths,
    input.frequency,
    input.timing,
    input.paymentBasis,
    input.prorateFirst,
    input.payment,
    input.annualRate,
    input.escalationMode,
    input.escalationValue,
    input.vatInclusive,
    input.residualGuarantee,
    input.perspective,
  ]);

  if (state.portfolio.some((entry) => entry.fingerprint === fingerprint)) {
    toast('That lease is already in the portfolio');
    return;
  }

  state.portfolio.push({
    id: `lease-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    fingerprint,
    input,
    addedAt: new Date().toISOString(),
  });
  portfolioResults.clear();
  savePortfolio();
  renderPortfolio();
  toast(`Added “${name}” to the portfolio`);
}

function defaultLeaseName() {
  const base = state.input.leaseName?.trim();
  if (base) return base;
  const count = state.portfolio.length + 1;
  return `Lease ${count}`;
}

function removeFromPortfolio(id) {
  state.portfolio = state.portfolio.filter((entry) => entry.id !== id);
  portfolioResults.delete(id);
  savePortfolio();
  renderPortfolio();
  toast('Lease removed from the portfolio');
}

function openPortfolioLease(id) {
  const entry = state.portfolio.find((item) => item.id === id);
  if (!entry) return;
  state.input = { ...DEFAULT_INPUT, ...entry.input };
  syncForm();
  recalc();
  selectTab('overview');
  toast(`Loaded “${entry.name}”`);
}

function readPortfolio() {
  try {
    const raw = localStorage.getItem(PORTFOLIO_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePortfolio() {
  try {
    localStorage.setItem(PORTFOLIO_KEY, JSON.stringify(state.portfolio));
  } catch {
    /* storage may be unavailable */
  }
}

/* ================================================================== *
 * Charts
 * ================================================================== */

function renderCharts(result) {
  const isLessor = result.input.perspective === 'lessor';
  const labels = result.rows.map((row) => {
    if (result.input.dateSystem === 'BS') {
      const bs = adIsoToBs(row.date);
      if (bs) return `${BS_SHORT[bs.m - 1]} ${String(bs.y).slice(2)}`;
    }
    const dt = parseISO(row.date);
    return `${MONTH_NAMES[dt.m - 1].slice(0, 3)} ${String(dt.y).slice(2)}`;
  });

  if (isLessor) {
    let cumulative = 0;
    const finance = result.rows.map((row) => {
      cumulative += row.interest;
      return cumulative;
    });
    renderLineChart(byId('chartLiability'), {
      labels,
      series: [
        { name: 'Net investment', color: '#B42318', values: result.rows.map((row) => row.closing) },
        { name: 'Finance income to date', color: '#0E7C66', values: finance },
      ],
      formatAxis: fmt.compact,
      formatValue: fmt.money,
      height: 240,
    });
    byId('chartLiabilityNote').textContent = 'Net investment unwinds as receipts and finance income are recognised.';
    byId('chartLiabilityLegend').innerHTML =
      '<span><i class="swatch" style="--swatch:#B42318"></i>Net investment</span>' +
      '<span><i class="swatch" style="--swatch:#0E7C66"></i>Finance income to date</span>';
  } else {
    renderLineChart(byId('chartLiability'), {
      labels,
      series: [
        { name: 'Lease liability', color: '#B42318', values: result.rows.map((row) => row.closing) },
        { name: 'ROU asset', color: '#0E7C66', values: result.rows.map((row) => row.rouClosing) },
      ],
      formatAxis: fmt.compact,
      formatValue: fmt.money,
      height: 240,
    });
    byId('chartLiabilityNote').textContent = 'How the two carrying amounts unwind over the lease term.';
    byId('chartLiabilityLegend').innerHTML =
      '<span><i class="swatch" style="--swatch:#B42318"></i>Lease liability</span>' +
      '<span><i class="swatch" style="--swatch:#0E7C66"></i>ROU asset</span>';
  }

  byId('chartPnlNote').textContent = isLessor
    ? 'Finance income recognised in each fiscal year.'
    : 'Interest and depreciation, the two components of lease expense.';
  byId('chartPnlLegend').innerHTML = isLessor
    ? '<span><i class="swatch" style="--swatch:#B42318"></i>Finance income</span>'
    : '<span><i class="swatch" style="--swatch:#B42318"></i>Interest</span>' +
      '<span><i class="swatch" style="--swatch:#E3A008"></i>Depreciation</span>';

  renderBarChart(byId('chartPnl'), {
    groups: result.fiscal
      .filter((row) => row.pnl > 0)
      .map((row) => ({
        label: row.shortLabel || row.label.replace('FY ', ''),
        segments: isLessor
          ? [{ name: 'Finance income', value: row.interest, color: '#B42318' }]
          : [
              { name: 'Interest', value: row.interest, color: '#B42318' },
              { name: 'Depreciation', value: row.depreciation, color: '#E3A008' },
            ],
      })),
    formatAxis: fmt.compact,
    formatValue: fmt.money,
    height: 240,
  });
}

/* ================================================================== *
 * Errors
 * ================================================================== */

function showErrors(result) {
  const banner = byId('errorBanner');
  banner.hidden = false;
  banner.innerHTML =
    '<div><strong>Check these inputs</strong><ul>' +
    result.errors.map((error) => `<li>${escapeHtml(error.message)}</li>`).join('') +
    '</ul></div>';

  $$('#leaseForm [aria-invalid="true"]').forEach((node) => node.removeAttribute('aria-invalid'));
  for (const error of result.errors) {
    const field = byId(error.field);
    if (field) field.setAttribute('aria-invalid', 'true');
  }
}

function clearErrors() {
  const banner = byId('errorBanner');
  banner.hidden = true;
  banner.innerHTML = '';
  $$('#leaseForm [aria-invalid="true"]').forEach((node) => node.removeAttribute('aria-invalid'));
}

/* ================================================================== *
 * Events
 * ================================================================== */

function bindEvents() {
  const form = byId('leaseForm');
  form.addEventListener('input', onFormChange);
  form.addEventListener('change', onFormChange);

  $$('[data-timing]').forEach((button) => {
    button.addEventListener('click', () => {
      $$('[data-timing]').forEach((b) => {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      button.classList.add('is-active');
      button.setAttribute('aria-pressed', 'true');
      state.input.timing = button.dataset.timing;
      updateVisibility();
      recalc();
    });
  });

  $$('[data-perspective]').forEach((button) => {
    button.addEventListener('click', () => {
      state.input.perspective = button.dataset.perspective;
      syncForm();
      recalc();
    });
  });

  $$('[data-date-system]').forEach((button) => {
    button.addEventListener('click', () => {
      state.input.dateSystem = button.dataset.dateSystem;
      syncForm();
      recalc();
    });
  });

  for (const id of ['bsYear', 'bsMonth', 'bsDay']) {
    byId(id).addEventListener('change', onBsDateChange);
  }

  byId('termChips').addEventListener('click', (event) => {
    const button = event.target.closest('[data-months]');
    if (!button) return;
    byId('termMonths').value = button.dataset.months;
    recalc();
  });

  $$('[data-preset]').forEach((button) => {
    button.addEventListener('click', () => applyPreset(button.dataset.preset));
  });

  byId('resetBtn').addEventListener('click', () => {
    state.input = {
      ...DEFAULT_INPUT,
      commencementDate: firstOfMonthISO(),
      formatLocale: state.input.formatLocale,
      currency: state.input.currency,
      perspective: state.input.perspective,
      dateSystem: state.input.dateSystem,
    };
    syncForm();
    recalc();
    toast('Inputs reset');
  });

  byId('currency').addEventListener('change', (event) => {
    state.input.currency = event.target.value;
    updateVisibility();
    recalc();
  });

  $$('[data-locale]').forEach((button) => {
    button.addEventListener('click', () => {
      state.input.formatLocale = button.dataset.locale;
      $$('[data-locale]').forEach((b) => {
        b.classList.toggle('is-active', b === button);
        b.setAttribute('aria-pressed', String(b === button));
      });
      recalc();
    });
  });

  byId('scheduleGroup').addEventListener('change', (event) => {
    state.group = event.target.value;
    if (state.result) renderSchedule(state.result);
  });

  byId('downloadSchedule').addEventListener('click', exportSchedule);
  byId('downloadScheduleXlsx').addEventListener('click', () => exportWorkbook(['schedule']));
  byId('downloadJournal').addEventListener('click', exportJournal);
  byId('downloadJournalXlsx').addEventListener('click', () => exportWorkbook(['journal']));
  byId('downloadFiscal').addEventListener('click', exportFiscal);
  byId('downloadFiscalXlsx').addEventListener('click', () => exportWorkbook(['summary', 'fiscal']));
  byId('downloadMonthly').addEventListener('click', exportMonthly);
  byId('xlsxBtn').addEventListener('click', () => exportWorkbook());
  byId('addToPortfolio').addEventListener('click', addToPortfolio);
  byId('downloadPortfolio').addEventListener('click', exportPortfolio);
  byId('downloadPortfolioXlsx').addEventListener('click', () => exportWorkbook(['portfolio']));
  byId('clearPortfolio').addEventListener('click', () => {
    if (!state.portfolio.length) return;
    if (!window.confirm('Remove every lease from the portfolio?')) return;
    state.portfolio = [];
    portfolioResults.clear();
    savePortfolio();
    renderPortfolio();
    toast('Portfolio cleared');
  });

  byId('portfolioTable').addEventListener('click', (event) => {
    const load = event.target.closest('[data-load]');
    if (load) {
      openPortfolioLease(load.dataset.load);
      return;
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) removeFromPortfolio(remove.dataset.remove);
  });

  byId('shareBtn').addEventListener('click', share);
  byId('printBtn').addEventListener('click', () => window.print());

  $$('[role="tab"]').forEach((tab) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
    tab.addEventListener('keydown', onTabKeydown);
  });
}

function onBsDateChange(event) {
  const year = Number(byId('bsYear').value);
  const month = Number(byId('bsMonth').value);
  if (event.target.id !== 'bsDay') {
    renderBsDays(year, month, Number(byId('bsDay').value));
  }
  const day = Number(byId('bsDay').value);
  const iso = bsDateToIso({ y: year, m: month, d: day });
  if (!iso) return;
  byId('commencementDate').value = iso;
  state.input.commencementDate = iso;
  updateVisibility();
  recalc();
}

function onFormChange(event) {
  if (event.target && event.target.id === 'currency') return;
  updateVisibility();
  recalc();
}

function applyPreset(name) {
  const preset = PRESETS[name];
  if (!preset) return;
  state.input = {
    ...DEFAULT_INPUT,
    commencementDate: state.input.commencementDate,
    formatLocale: state.input.formatLocale,
    currency: state.input.currency,
    perspective: state.input.perspective,
    dateSystem: state.input.dateSystem,
    ...preset,
  };
  syncForm();
  recalc();
  toast(`Loaded the ${name} example`);
}

function onTabKeydown(event) {
  const tabs = $$('[role="tab"]');
  const index = tabs.indexOf(event.currentTarget);
  let next = null;

  if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
  else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = tabs.length - 1;
  else return;

  event.preventDefault();
  selectTab(tabs[next].dataset.tab, true);
}

function selectTab(name, focus = false) {
  state.tab = name;
  $$('[role="tab"]').forEach((tab) => {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected && focus) tab.focus();
  });
  $$('.panel').forEach((panel) => {
    panel.hidden = panel.id !== `panel-${name}`;
  });
  if (name === 'overview' && state.result) renderCharts(state.result);
  if (name === 'portfolio') renderPortfolio();
}

/* ================================================================== *
 * Export
 * ================================================================== */

function scheduleRows(result) {
  const isLessor = result.input.perspective === 'lessor';
  const hasVat = result.summary.totalVat > 0.005;
  const rows = [];

  const header = [
    'Period',
    isLessor ? 'Receipt date' : 'Payment date',
    'Period start',
    'Period end',
    isLessor ? 'Opening net investment' : 'Opening liability',
    isLessor ? 'Finance income' : 'Interest',
    isLessor ? 'Receipt' : 'Payment',
  ];
  if (hasVat) header.push('VAT');
  header.push(isLessor ? 'Cash received' : 'Cash paid', isLessor ? 'Closing net investment' : 'Closing liability');
  if (!isLessor) header.push('Depreciation', 'ROU carrying amount');
  rows.push(header.map((value) => ({ value, header: true })));

  for (const row of result.rows) {
    const payDate = result.input.timing === 'advance' ? row.periodStart : row.periodEnd;
    const cells = [
      row.kind === 'commencement' ? 'Day 1' : row.index,
      payDate,
      row.periodStart,
      row.periodEnd,
      round2(row.opening),
      round2(row.interest),
      round2(row.payment),
    ];
    if (hasVat) cells.push(round2(row.vat));
    cells.push(round2(row.cash), round2(row.closing));
    if (!isLessor) cells.push(round2(row.depreciation), round2(row.rouClosing));
    rows.push(cells);
  }

  const total = [
    'Total',
    '',
    '',
    '',
    '',
    round2(result.summary.totalInterest),
    round2(result.summary.totalNetPayments),
  ];
  if (hasVat) total.push(round2(result.summary.totalVat));
  total.push(round2(result.summary.totalCash), '');
  if (!isLessor) total.push(round2(result.summary.totalDepreciation), '');
  rows.push(total.map((value) => (typeof value === 'number' ? { value, bold: true } : value)));
  return rows;
}

function fiscalRows(result) {
  const isLessor = result.input.perspective === 'lessor';
  const isBs = result.input.dateSystem === 'BS';
  const rows = [];
  const bsDates = (row) => {
    if (!isBs) return [];
    const start = adIsoToBs(row.start);
    const end = adIsoToBs(row.end);
    return [start ? formatBsDate(start) : '', end ? formatBsDate(end) : ''];
  };
  const bsHead = isBs ? ['BS start', 'BS end'] : [];

  if (isLessor) {
    rows.push(
      ['Fiscal year', 'Start', 'End', ...bsHead, 'Opening net investment', 'Additions', 'Finance income', 'Receipts applied', 'Closing net investment', 'Cash received', 'Payments'].map(
        (value) => ({ value, header: true }),
      ),
    );
    for (const row of result.fiscal) {
      rows.push([
        row.label,
        row.start,
        row.end,
        ...bsDates(row),
        round2(row.openingLiability),
        round2(row.additions),
        round2(row.interest),
        round2(row.principal),
        round2(row.closingLiability),
        round2(row.cash),
        row.payments,
      ]);
    }
  } else {
    rows.push(
      ['Fiscal year', 'Start', 'End', ...bsHead, 'Opening liability', 'Additions', 'Interest', 'Principal repaid', 'Closing liability', 'Opening ROU', 'ROU additions', 'Depreciation', 'Closing ROU', 'Cash paid', 'Payments'].map(
        (value) => ({ value, header: true }),
      ),
    );
    for (const row of result.fiscal) {
      rows.push([
        row.label,
        row.start,
        row.end,
        ...bsDates(row),
        round2(row.openingLiability),
        round2(row.additions),
        round2(row.interest),
        round2(row.principal),
        round2(row.closingLiability),
        round2(row.openingRou),
        round2(row.rouAdditions),
        round2(row.depreciation),
        round2(row.closingRou),
        round2(row.cash),
        row.payments,
      ]);
    }
  }
  return rows;
}

function journalRows(result) {
  const rows = [['Date', 'Entry', 'Account', 'Debit', 'Credit'].map((value) => ({ value, header: true }))];
  for (const entry of result.journal) {
    for (const line of entry.lines) {
      rows.push([
        entry.date,
        entry.label,
        line.account,
        line.debit ? round2(line.debit) : '',
        line.credit ? round2(line.credit) : '',
      ]);
    }
  }
  return rows;
}

function monthlyRows(result) {
  const isLessor = result.input.perspective === 'lessor';
  const header = [
    'Month start',
    'Month end',
    'Opening',
    isLessor ? 'Finance income' : 'Interest',
    isLessor ? 'Receipt' : 'Payment',
    'VAT',
    isLessor ? 'Closing net investment' : 'Closing liability',
  ];
  if (!isLessor) header.push('Depreciation', 'ROU closing', 'Fiscal year');
  const rows = [header.map((value) => ({ value, header: true }))];
  for (const row of result.monthly) {
    const cells = [
      row.monthStart,
      row.monthEnd,
      round2(row.opening),
      round2(row.interest),
      round2(row.payment),
      round2(row.vat),
      round2(row.closing),
    ];
    if (!isLessor) cells.push(round2(row.depreciation), round2(row.rouClosing), row.fiscalLabel);
    rows.push(cells);
  }
  return rows;
}

function summaryRows(result) {
  const s = result.summary;
  const input = result.input;
  const isLessor = input.perspective === 'lessor';
  const bs = adIsoToBs(input.commencementDate);
  const rows = [
    [{ value: 'Sajilo Lease — NFRS 16 working', header: true }],
    [],
    ['Lease', input.leaseName || '—'],
    ['Perspective', isLessor ? 'Lessor — finance lease' : 'Lessee'],
    ['Date system', input.dateSystem === 'BS' ? 'Bikram Sambat' : 'AD'],
    ['Commencement (AD)', input.commencementDate],
    ['Commencement (BS)', bs ? formatBsDate(bs) : '—'],
    ['Term (months)', s.termMonths],
    ['Frequency', s.frequencyLabel],
    ['Timing', s.timing],
    [
      'Payment dates',
      s.paymentBasis === 'bsMonthEnd'
        ? `BS month end${input.prorateFirst ? ', first payment prorated' : ', full first payment'}`
        : 'Same day each period from commencement',
    ],
    ['Payments in all', s.numberOfPayments],
    ['First payment date', s.firstPayment ? s.firstPayment.date : '—'],
    ['First payment', s.firstPayment ? round2(s.firstPayment.gross) : 0],
    ['Last payment date', s.lastPayment ? s.lastPayment.date : '—'],
    ['Payment per period', round2(input.payment)],
    ['Annual rate (%)', input.annualRate],
    ['Rate convention', input.rateConvention],
    ['Periodic rate (%)', Number(s.periodRatePercent.toFixed(4))],
    [],
    [{ value: 'Key figures', header: true }],
  ];

  if (isLessor) {
    rows.push(
      ['Net investment at commencement', round2(s.netInvestmentInitial)],
      ['Net investment before day-one receipts', round2(s.netInvestmentGross)],
      ['Gross investment', round2(s.grossInvestment)],
      ['Unearned finance income', round2(s.unearnedFinanceIncome)],
      ['Finance income over the term', round2(s.totalFinanceIncome)],
      ['Unguaranteed residual value', round2(s.unguaranteedResidual)],
      ['Carrying amount of the asset', round2(s.assetCarryingAmount)],
      ['Profit (loss) on sale', round2(s.profitOnSale)],
      ['Total receipts (net of VAT)', round2(s.totalReceipts)],
      ['Total cash received', round2(s.totalCash)],
    );
  } else {
    rows.push(
      ['Lease liability at commencement', round2(s.liabilityInitial)],
      ['Liability before day-one payment', round2(s.liabilityGross)],
      ['Right-of-use asset', round2(s.rouAsset)],
      ['Finance cost over the term', round2(s.totalInterest)],
      ['Total lease payments (net of VAT)', round2(s.totalNetPayments)],
      ['Total cash paid', round2(s.totalCash)],
      ['Depreciation over the term', round2(s.totalDepreciation)],
      ['Monthly depreciation', round2(s.monthlyDepreciation)],
      ['Depreciation period (months)', s.depreciationMonths],
    );
  }

  const passed = result.checks.filter((check) => check.pass).length;
  rows.push([], [{ value: 'Integrity checks', header: true }]);
  for (const check of result.checks) rows.push([check.label, check.pass ? 'Pass' : 'Fail']);
  rows.push(['Checks passed', `${passed} of ${result.checks.length}`]);
  return rows;
}

function portfolioRows() {
  const rows = [
    ['Lease', 'Perspective', 'Date system', 'Commencement', 'Term (months)', 'Liability / net investment', 'ROU / gross investment', 'First full-year charge'].map(
      (value) => ({ value, header: true }),
    ),
  ];
  for (const entry of state.portfolio) {
    const result = portfolioResult(entry);
    if (!result.ok) continue;
    const s = result.summary;
    rows.push([
      entry.name,
      s.perspective === 'lessor' ? 'Lessor' : 'Lessee',
      result.input.dateSystem,
      result.input.commencementDate,
      s.termMonths,
      round2(portfolioExposure(s)),
      round2(portfolioAsset(s)),
      round2(portfolioCharge(result)),
    ]);
  }
  return rows;
}

function exportWorkbook(only) {
  const result = state.result;
  if (!result) return;
  const wanted = only ? new Set(only) : null;
  const sheets = [];
  const add = (key, sheet) => {
    if (!wanted || wanted.has(key)) sheets.push(sheet);
  };

  add('summary', { name: 'Summary', rows: summaryRows(result) });
  add('schedule', { name: 'Schedule', rows: scheduleRows(result) });
  add('fiscal', { name: 'Fiscal years', rows: fiscalRows(result) });
  add('monthly', { name: 'Monthly', rows: monthlyRows(result) });
  add('journal', { name: 'Journal', rows: journalRows(result) });
  if ((!wanted || wanted.has('portfolio')) && state.portfolio.length) {
    add('portfolio', { name: 'Portfolio', rows: portfolioRows() });
  }

  downloadXlsx(`sajilo-lease-${result.input.commencementDate}.xlsx`, sheets);
  toast('Excel workbook downloaded');
}

function exportSchedule() {
  const result = state.result;
  if (!result) return;
  downloadCSV(`nfrs16-schedule-${result.input.commencementDate}.csv`, scheduleRows(result));
  toast('Schedule downloaded');
}

function exportJournal() {
  const result = state.result;
  if (!result) return;
  downloadCSV(`nfrs16-journal-${result.input.commencementDate}.csv`, journalRows(result));
  toast('Journal entries downloaded');
}

function exportFiscal() {
  const result = state.result;
  if (!result) return;
  downloadCSV(`nfrs16-fiscal-${result.input.commencementDate}.csv`, fiscalRows(result));
  toast('Fiscal-year report downloaded');
}

function exportMonthly() {
  const result = state.result;
  if (!result) return;
  downloadCSV(`nfrs16-monthly-${result.input.commencementDate}.csv`, monthlyRows(result));
  toast('Monthly roll-forward downloaded');
}

function exportPortfolio() {
  if (!state.portfolio.length) {
    toast('Add a lease to the portfolio first');
    return;
  }
  downloadCSV('sajilo-lease-portfolio.csv', portfolioRows());
  toast('Portfolio downloaded');
}

/* ================================================================== *
 * Share, storage, helpers
 * ================================================================== */

async function share() {
  const encoded = encodeState(state.input);
  const url = `${location.origin}${location.pathname}#d=${encoded}`;
  try {
    history.replaceState(null, '', `#d=${encoded}`);
  } catch {
    /* ignore */
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied — every input is embedded in the URL');
  } catch {
    // Clipboard access can be blocked in embedded previews; the address bar
    // already holds the shareable link because of the replaceState above.
    toast('Link updated in the address bar — copy it from there');
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.input));
  } catch {
    /* storage may be unavailable */
  }
}

function readStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readHashState() {
  const match = /(?:^|[#&])d=([A-Za-z0-9\-_]+)/.exec(location.hash);
  if (!match) return null;
  try {
    const base64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function encodeState(input) {
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Date shown in BS when the report is set to Bikram Sambat, AD otherwise. */
function dateLabel(iso, system = state.input.dateSystem) {
  if (!iso) return '—';
  if (system === 'BS') {
    const bs = adIsoToBs(iso);
    if (bs) return formatBsDate(bs);
  }
  return shortDate(iso);
}

function numCell(text, cls = '') {
  const classes = ['num', cls].filter(Boolean).join(' ');
  return `<td class="${classes}">${text}</td>`;
}

function firstOfMonthISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]),
  );
}

let toastTimer = null;

function toast(message) {
  const node = byId('toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 2800);
}

/* Start the app once every module-level binding is initialised. */
init();
