import {
  computeLease,
  DEFAULT_INPUT,
  periodicRate,
  addMonths,
  parseISO,
  round2,
} from '../src/calc.js';
import {
  createFormatter,
  currencySymbol,
  shortDate,
  rangeLabel,
  downloadCSV,
} from '../src/format.js';
import { renderLineChart, renderBarChart } from '../src/chart.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const byId = (id) => document.getElementById(id);
const setText = (id, text) => {
  const node = byId(id);
  if (node) node.textContent = text;
};

const FIELD_KEYS = [
  'commencementDate',
  'termMonths',
  'frequency',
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
  'fyStartMonth',
  'fyStartDay',
];

const PERIOD_UNIT = { 1: 'month', 3: 'quarter', 6: 'half-year', 12: 'year' };
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const STORAGE_KEY = 'sajilo-lease:v1';

const PRESETS = {
  office: {
    termMonths: 60,
    frequency: 1,
    timing: 'advance',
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
    timing: 'advance',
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
    timing: 'advance',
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
};

let fmt = createFormatter();

/* ================================================================== *
 * Boot
 * ================================================================== */

function init() {
  buildFiscalDayOptions();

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

  input.timing = $('[data-timing].is-active')?.dataset.timing || 'advance';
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

  byId('currency').value = input.currency || 'NPR';
  $$('[data-locale]').forEach((button) => {
    const active = button.dataset.locale === (input.formatLocale || 'en-IN');
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  updateVisibility();
}

function updateVisibility() {
  const input = state.input;
  const symbol = currencySymbol(input.currency);

  byId('vatRateWrap').hidden = !input.vatInclusive;
  byId('escalationValueWrap').hidden = input.escalationMode === 'none';
  byId('escalationValueLabel').textContent =
    input.escalationMode === 'amount' ? `Amount in ${input.currency}` : 'Rate';
  byId('escalationSuffix').textContent =
    input.escalationMode === 'amount' ? input.currency || 'NPR' : '%';

  const lifeMatters = Boolean(input.ownershipTransfer || input.purchaseCertain);
  byId('usefulLifeWrap').hidden = !lifeMatters;
  if (lifeMatters && !Number(byId('usefulLifeMonths').value)) {
    byId('usefulLifeMonths').value = input.termMonths || 60;
    state.input.usefulLifeMonths = Number(input.termMonths) || 60;
  }

  $$('[data-currency-symbol]').forEach((node) => {
    node.textContent = symbol;
  });

  byId('timingHelp').textContent =
    input.timing === 'advance'
      ? 'Paid at the start of each period. The first payment is made at commencement.'
      : 'Paid at the end of each period.';

  const annual = Number(input.annualRate) || 0;
  const freq = Number(input.frequency) || 1;
  const rate = periodicRate(annual, freq, input.rateConvention) * 100;
  byId('periodRateHelp').textContent =
    `Equivalent to ${rate.toFixed(4)}% per ${PERIOD_UNIT[freq] || 'period'} ` +
    `(${input.rateConvention === 'nominal' ? 'nominal' : 'effective annual'} convention).`;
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

  renderPrintMeta(result);
  renderKpis(result);
  renderOverview(result);
  renderSchedule(result);
  renderJournal(result);
  renderFiscal(result);
  renderCharts(result);
}

function renderPrintMeta(result) {
  const input = result.input;
  const s = result.summary;
  setText(
    'printMeta',
    `Commencement ${shortDate(input.commencementDate)} · Term ${s.termMonths} months · ` +
      `${s.frequencyLabel} in ${s.timing} · Payment ${fmt.money2(input.payment)} · ` +
      `IBR ${fmt.percent(input.annualRate)} p.a. (${input.rateConvention}) · ` +
      `Currency ${input.currency}`,
  );
}

/* ================================================================== *
 * KPIs
 * ================================================================== */

function renderKpis(result) {
  const s = result.summary;

  setText('kpiLiability', fmt.money2(s.liabilityInitial));
  byId('kpiLiability').title = `${fmt.money2(s.liabilityInitial)} at commencement`;
  setText(
    'kpiLiabilitySub',
    s.commencementPayments > 0
      ? `${fmt.money(s.commencementPayments)} paid on day one · ${s.numberOfPayments} payment${s.numberOfPayments === 1 ? '' : 's'}`
      : `PV of ${s.numberOfPayments} payment${s.numberOfPayments === 1 ? '' : 's'} at ${fmt.percent(s.annualRate)} p.a.`,
  );

  setText('kpiRou', fmt.money2(s.rouAsset));
  byId('kpiRou').title = fmt.money2(s.rouAsset);
  setText('kpiRouSub', `${fmt.money(s.monthlyDepreciation)} per month over ${s.depreciationMonths} months`);

  setText('kpiInterest', fmt.money2(s.totalInterest));
  byId('kpiInterest').title = fmt.money2(s.totalInterest);
  setText('kpiInterestSub', `${fmt.percent(s.interestShare * 100, 1)} of undiscounted payments`);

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
  const s = result.summary;
  const comp = s.rouComponents;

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

  // Exemption advisory
  const advisory = byId('advisory');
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
  const mode = state.group;
  const hasVat = result.summary.totalVat > 0.005;
  const table = byId('scheduleTable');
  const head = [];
  const body = [];
  let totals;

  if (mode === 'period') {
    head.push('#', 'Period end', 'Opening liability', 'Interest accrued', 'Payment');
    if (hasVat) head.push('VAT', 'Cash paid');
    head.push('Closing liability', 'Depreciation', 'ROU carrying amount');

    for (const row of result.rows) {
      const cells = [
        `<td class="muted">${row.kind === 'commencement' ? 'Day 1' : row.index}</td>`,
        `<td>${shortDate(row.date)}</td>`,
        numCell(fmt.money2(row.opening)),
        numCell(fmt.money2(row.interest)),
        numCell(row.payment ? fmt.money2(row.payment) : '—', row.payment ? '' : 'muted'),
      ];
      if (hasVat) {
        cells.push(numCell(row.vat ? fmt.money2(row.vat) : '—', row.vat ? '' : 'muted'));
        cells.push(numCell(row.cash ? fmt.money2(row.cash) : '—', row.cash ? '' : 'muted'));
      }
      cells.push(numCell(fmt.money2(row.closing), 'strong'));
      cells.push(numCell(row.depreciation ? fmt.money2(row.depreciation) : '—', row.depreciation ? '' : 'muted'));
      cells.push(numCell(fmt.money2(row.rouClosing)));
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
    head.push('Period', 'Dates', 'Opening liability', 'Interest', 'Payments');
    if (hasVat) head.push('VAT', 'Cash paid');
    head.push('Closing liability', 'Depreciation', 'ROU at end');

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
      cells.push(numCell(group.depreciation ? fmt.money2(group.depreciation) : '—', group.depreciation ? '' : 'muted'));
      cells.push(numCell(fmt.money2(group.rou)));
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
  foot.push(numCell(fmt.money2(totals.depreciation), 'strong'));
  foot.push('<td></td>');
  table.querySelector('tfoot').innerHTML = `<tr>${foot.join('')}</tr>`;

  setText(
    'scheduleCaption',
    `${result.summary.frequencyLabel} payments in ${result.summary.timing} · ` +
      `${result.summary.numberOfPayments} periods · ` +
      `${fmt.percent(result.summary.periodRatePercent, 3)} per period · ` +
      `${fmt.percent(result.summary.annualRate)} p.a.`,
  );

  setText(
    'scheduleNote',
    'Each row covers the period since the previous row: interest and depreciation accrue over ' +
      'that period, and the payment shown is the one made on the row date. ' +
      (result.summary.timing === 'advance'
        ? 'Payments in advance are made at the start of each period, so the Day 1 row shows the ' +
          'liability before the commencement payment and its closing balance is the liability ' +
          'measured under NFRS 16.'
        : 'Payments in arrears are made at the end of each period.') +
      ' Rows are rounded to two decimals for display; the totals are computed on unrounded ' +
      'amounts, so a column may differ from its total by a few paisa.',
  );
}

function groupSchedule(result, mode) {
  const map = new Map();
  const out = [];

  for (const row of result.rows) {
    let key;
    let label;

    const start = parseISO(row.periodStart);
    const elapsed = (start.y - result.commencement.y) * 12 + (start.m - result.commencement.m);
    const year = Math.floor(elapsed / 12) + 1;
    key = `Y${year}`;
    label = `Year ${year}`;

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

const AMOUNT = (entry, account, side) =>
  entry.lines
    .filter((line) => line.account === account)
    .reduce((sum, line) => sum + line[side], 0);

function renderJournal(result) {
  const dayOne = result.journal[0];
  const table = byId('journalDayOne');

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
  const matrix = byId('journalTable');
  matrix.querySelector('thead').innerHTML = `<tr>
      <th>Date</th>
      <th>Entry</th>
      <th class="num">Dr Finance cost</th>
      <th class="num">Dr Lease liability</th>
      <th class="num">Dr VAT</th>
      <th class="num">Cr Cash</th>
      <th class="num">Dr Depreciation</th>
      <th class="num">Cr Accum. dep.</th>
    </tr>`;

  const totals = { interest: 0, liability: 0, vat: 0, cash: 0, depreciation: 0, accumulated: 0 };

  matrix.querySelector('tbody').innerHTML = entries
    .map((entry) => {
      const interest = AMOUNT(entry, 'Finance cost — lease interest', 'debit');
      const liability = AMOUNT(entry, 'Lease liability', 'debit');
      const vat = AMOUNT(entry, 'Input VAT receivable', 'debit');
      const cash = AMOUNT(entry, 'Cash / bank', 'credit');
      const depreciation = AMOUNT(entry, 'Depreciation — right-of-use asset', 'debit');
      const accumulated = AMOUNT(entry, 'Accumulated depreciation — ROU', 'credit');

      totals.interest += interest;
      totals.liability += liability;
      totals.vat += vat;
      totals.cash += cash;
      totals.depreciation += depreciation;
      totals.accumulated += accumulated;

      return `<tr>
        <td>${shortDate(entry.date)}</td>
        <td class="muted">${escapeHtml(entry.label)}</td>
        ${moneyOrDash(interest)}${moneyOrDash(liability)}${moneyOrDash(vat)}${moneyOrDash(cash)}
        ${moneyOrDash(depreciation)}${moneyOrDash(accumulated)}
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
      ${moneyOrDash(totals.interest, 'strong')}${moneyOrDash(totals.liability, 'strong')}
      ${moneyOrDash(totals.vat, 'strong')}${moneyOrDash(totals.cash, 'strong')}
      ${moneyOrDash(totals.depreciation, 'strong')}${moneyOrDash(totals.accumulated, 'strong')}
    </tr>`;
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
  const table = byId('fiscalTable');
  table.querySelector('thead').innerHTML = `<tr>
      <th>Fiscal year</th>
      <th class="num">Interest</th>
      <th class="num">Depreciation</th>
      <th class="num">P&amp;L charge</th>
      <th class="num">Principal repaid</th>
      <th class="num">Cash paid</th>
      <th class="num">Closing liability</th>
      <th class="num">Closing ROU</th>
    </tr>`;

  const totals = result.fiscal.reduce(
    (acc, row) => ({
      interest: acc.interest + row.interest,
      depreciation: acc.depreciation + row.depreciation,
      pnl: acc.pnl + row.pnl,
      principal: acc.principal + row.netPayments,
      cash: acc.cash + row.cash,
    }),
    { interest: 0, depreciation: 0, pnl: 0, principal: 0, cash: 0 },
  );

  table.querySelector('tbody').innerHTML = result.fiscal
    .map(
      (row) => `<tr>
        <td class="strong">${escapeHtml(row.label)}</td>
        ${numCell(fmt.money2(row.interest))}
        ${numCell(fmt.money2(row.depreciation))}
        ${numCell(fmt.money2(row.pnl), 'strong')}
        ${numCell(row.netPayments ? fmt.money2(row.netPayments) : '—', row.netPayments ? '' : 'muted')}
        ${numCell(row.cash ? fmt.money2(row.cash) : '—', row.cash ? '' : 'muted')}
        ${numCell(fmt.money2(row.closingLiability))}
        ${numCell(fmt.money2(row.closingRou))}
      </tr>`,
    )
    .join('');

  table.querySelector('tfoot').innerHTML = `<tr>
      <td>Total</td>
      ${numCell(fmt.money2(totals.interest), 'strong')}
      ${numCell(fmt.money2(totals.depreciation), 'strong')}
      ${numCell(fmt.money2(totals.pnl), 'strong')}
      ${numCell(fmt.money2(totals.principal), 'strong')}
      ${numCell(fmt.money2(totals.cash), 'strong')}
      <td></td>
      <td></td>
    </tr>`;

  const fyLabel = `${result.input.fyStartDay} ${MONTH_NAMES[result.input.fyStartMonth - 1]}`;
  setText(
    'fiscalCaption',
    `Lease expense and cash flows by fiscal year, starting ${fyLabel}.`,
  );
  setText(
    'fiscalNote',
    'Interest and depreciation are spread across the months they accrue in, so annual or quarterly ' +
      'periods that straddle 1 Shrawan are split correctly. Cash flows sit in the year of payment. ' +
      `Amounts in ${result.input.currency}, rounded for display.`,
  );
}

/* ================================================================== *
 * Charts
 * ================================================================== */

function renderCharts(result) {
  const labels = result.rows.map((row) => {
    const dt = parseISO(row.date);
    return `${MONTH_NAMES[dt.m - 1].slice(0, 3)} ${String(dt.y).slice(2)}`;
  });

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

  renderBarChart(byId('chartPnl'), {
    groups: result.fiscal
      .filter((row) => row.pnl > 0)
      .map((row) => ({
        label: row.label.replace('FY ', ''),
        segments: [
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
  byId('downloadJournal').addEventListener('click', exportJournal);
  byId('downloadFiscal').addEventListener('click', exportFiscal);
  byId('shareBtn').addEventListener('click', share);
  byId('printBtn').addEventListener('click', () => window.print());

  $$('[role="tab"]').forEach((tab) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
    tab.addEventListener('keydown', onTabKeydown);
  });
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
}

/* ================================================================== *
 * Export
 * ================================================================== */

function exportSchedule() {
  const result = state.result;
  if (!result) return;
  const hasVat = result.summary.totalVat > 0.005;
  const rows = [];

  const header = ['Period', 'Payment date', 'Period start', 'Period end', 'Opening liability', 'Interest', 'Payment', 'VAT', 'Cash paid', 'Closing liability', 'Depreciation', 'ROU carrying amount'];
  rows.push(header);

  for (const row of result.rows) {
    const cells = [
      row.kind === 'commencement' ? 'Day 1' : row.index,
      row.date,
      row.periodStart,
      row.periodEnd,
      row.opening.toFixed(2),
      row.interest.toFixed(2),
      row.payment.toFixed(2),
    ];
    if (hasVat) cells.push(row.vat.toFixed(2), row.cash.toFixed(2));
    else cells.push(row.cash.toFixed(2));
    cells.push(row.closing.toFixed(2), row.depreciation.toFixed(2), row.rouClosing.toFixed(2));
    rows.push(cells);
  }

  rows.push([]);
  rows.push([
    'Total', '', '', '', '',
    result.summary.totalInterest.toFixed(2),
    result.summary.totalNetPayments.toFixed(2),
    result.summary.totalVat.toFixed(2),
    result.summary.totalCash.toFixed(2),
    '',
    result.summary.totalDepreciation.toFixed(2),
    '',
  ]);

  rows.push([]);
  rows.push(['Inputs']);
  for (const [key, value] of Object.entries(result.input)) {
    rows.push([key, String(value)]);
  }

  downloadCSV(`nfrs16-schedule-${result.input.commencementDate}.csv`, rows);
  toast('Schedule downloaded');
}

function exportJournal() {
  const result = state.result;
  if (!result) return;
  const rows = [['Date', 'Entry', 'Account', 'Debit', 'Credit']];
  for (const entry of result.journal) {
    for (const line of entry.lines) {
      rows.push([
        entry.date,
        entry.label,
        line.account,
        line.debit ? line.debit.toFixed(2) : '',
        line.credit ? line.credit.toFixed(2) : '',
      ]);
    }
  }
  downloadCSV(`nfrs16-journal-${result.input.commencementDate}.csv`, rows);
  toast('Journal entries downloaded');
}

function exportFiscal() {
  const result = state.result;
  if (!result) return;
  const rows = [
    ['Fiscal year', 'Start year', 'End year', 'Interest', 'Depreciation', 'P&L charge', 'Principal repaid', 'VAT', 'Cash paid', 'Closing liability', 'Closing ROU', 'Payments'],
  ];
  for (const row of result.fiscal) {
    rows.push([
      row.label,
      row.startYear,
      row.endYear,
      row.interest.toFixed(2),
      row.depreciation.toFixed(2),
      row.pnl.toFixed(2),
      row.netPayments.toFixed(2),
      row.vat.toFixed(2),
      row.cash.toFixed(2),
      row.closingLiability.toFixed(2),
      row.closingRou.toFixed(2),
      row.payments,
    ]);
  }
  downloadCSV(`nfrs16-fiscal-${result.input.commencementDate}.csv`, rows);
  toast('Fiscal-year report downloaded');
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
