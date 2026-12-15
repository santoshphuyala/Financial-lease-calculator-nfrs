/**
 * Presentation helpers: money, percentages and CSV.
 * Nepali (lakh/crore) grouping is used for "en-IN", international for "en-US".
 */

const SYMBOLS = { NPR: 'Rs', INR: '₹', USD: '$', EUR: '€', AED: 'AED' };

export function currencySymbol(currency) {
  return SYMBOLS[String(currency || 'NPR').toUpperCase()] || String(currency || 'NPR');
}

export function createFormatter({ locale = 'en-IN', currency = 'NPR' } = {}) {
  const intlLocale = locale === 'en-US' ? 'en-US' : 'en-IN';
  const symbol = currencySymbol(currency);

  const plain = (value, decimals) =>
    new Intl.NumberFormat(intlLocale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number.isFinite(value) ? value : 0);

  /** Money with 0 or 2 decimals, symbol first, true minus sign. */
  const money = (value, { decimals = 0, sign = false } = {}) => {
    const raw = Number(value) || 0;
    // Collapse sub-cent noise (and negative zero) so a balanced row reads 0.00.
    const n = Math.abs(raw) < 0.005 ? 0 : raw;
    const body = plain(Math.abs(n), decimals);
    const prefix = n < 0 ? '\u2212' : sign && n > 0 ? '+' : '';
    return `${prefix}${symbol} ${body}`;
  };

  const money2 = (value) => money(value, { decimals: 2 });

  /** Compact money for chart axes: Rs 32.5L / $1.2M */
  const compact = (value) => {
    const n = Number(value) || 0;
    const abs = Math.abs(n);
    const neg = n < 0 ? '\u2212' : '';
    if (abs >= 1e7) return `${neg}${symbol} ${trim(abs / 1e7)}Cr`;
    if (locale !== 'en-US' && abs >= 1e5) return `${neg}${symbol} ${trim(abs / 1e5)}L`;
    if (abs >= 1e6) return `${neg}${symbol} ${trim(abs / 1e6)}M`;
    if (abs >= 1e3) return `${neg}${symbol} ${trim(abs / 1e3)}K`;
    return `${neg}${symbol} ${trim(abs)}`;
  };

  const number = (value, decimals = 0) => plain(Number(value) || 0, decimals);

  const percent = (value, decimals = 2) => {
    const n = Number(value) || 0;
    const text = new Intl.NumberFormat(intlLocale, {
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    }).format(n);
    return `${text}%`;
  };

  return { money, money2, compact, number, percent, symbol, locale: intlLocale };
}

function trim(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
}

/** "01 Jan 2026" */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(iso, { withYear = true } = {}) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const month = MONTHS[(m || 1) - 1];
  if (!withYear) return `${String(d).padStart(2, '0')} ${month}`;
  return `${String(d).padStart(2, '0')} ${month} ${y}`;
}

export function rangeLabel(startISO, endISO) {
  if (!startISO || !endISO) return '—';
  if (startISO === endISO) return shortDate(startISO);
  const [sy, sm, sd] = startISO.split('-').map(Number);
  const [ey, em, ed] = endISO.split('-').map(Number);
  const start = `${String(sd).padStart(2, '0')} ${MONTHS[sm - 1]}`;
  const end = `${String(ed).padStart(2, '0')} ${MONTHS[em - 1]} ${ey}`;
  return sy === ey ? `${start} – ${end}` : `${start} ${sy} – ${end}`;
}

/** CSV building: proper quoting, CRLF, BOM added by the download helper. */
export function toCSV(rows) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          if (cell === null || cell === undefined) return '';
          const text = String(typeof cell === 'object' ? cell.value ?? '' : cell);
          return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(','),
    )
    .join('\r\n');
}

export function downloadCSV(filename, rows) {
  const csv = `\uFEFF${toCSV(rows)}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
