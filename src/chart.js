/**
 * Dependency-free SVG charts: a two-series line chart and a stacked bar chart.
 * Both are drawn with a viewBox so they scale with their container and print
 * cleanly at A4.
 */

const esc = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

let uid = 0;

function axisScale(maxValue, divisions = 4) {
  if (!(maxValue > 0)) {
    return { max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
  }
  const rough = maxValue / divisions;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalised = rough / magnitude;
  const nice = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 2.5 ? 2.5 : normalised <= 5 ? 5 : 10;
  const step = nice * magnitude;
  const max = Math.ceil(maxValue / step) * step;
  const ticks = [];
  for (let v = 0; v <= max + step / 1000; v += step) ticks.push(v);
  return { max, ticks };
}

/**
 * Two-series line chart.
 * @param {HTMLElement} host
 * @param {{series: {name:string, color:string, values:number[]}[], labels: string[],
 *          formatAxis: (v:number)=>string, formatValue: (v:number)=>string,
 *          height?: number, axisLabel?: string}} config
 */
export function renderLineChart(host, config) {
  const { series = [], labels = [], formatAxis = String, formatValue = String, height = 252 } = config;
  const W = 780;
  const H = height;
  const pad = { top: 14, right: 12, bottom: 30, left: 66 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const n = labels.length;

  if (!n || !series.length) {
    host.innerHTML = emptyState(W, H, 'No periods to chart');
    return;
  }

  const all = series.flatMap((s) => s.values);
  const { max, ticks } = axisScale(Math.max(...all));
  const x = (i) => (n === 1 ? pad.left + plotW / 2 : pad.left + (i / (n - 1)) * plotW);
  const y = (v) => pad.top + plotH - (v / max) * plotH;

  const grid = ticks
    .map(
      (tick) =>
        `<line class="grid-line" x1="${pad.left}" y1="${y(tick).toFixed(1)}" x2="${
          pad.left + plotW
        }" y2="${y(tick).toFixed(1)}" />` +
        `<text x="${pad.left - 10}" y="${(y(tick) + 3.5).toFixed(1)}" text-anchor="end">${esc(
          formatAxis(tick),
        )}</text>`,
    )
    .join('');

  // Roughly six evenly spaced ticks, always including both ends.
  const tickCount = Math.min(6, n);
  const tickIndices = new Set([0, n - 1]);
  for (let i = 1; i < tickCount - 1; i += 1) {
    tickIndices.add(Math.round((i * (n - 1)) / (tickCount - 1)));
  }
  const xTicks = [...tickIndices]
    .sort((a, b) => a - b)
    .map((i) => {
      const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      return `<text class="axis-label" x="${x(i).toFixed(1)}" y="${
        pad.top + plotH + 18
      }" text-anchor="${anchor}">${esc(labels[i])}</text>`;
    })
    .join('');

  const gradientId = `area-${++uid}`;
  const first = series[0];
  const areaPath =
    `M ${x(0).toFixed(1)} ${y(first.values[0] || 0).toFixed(1)} ` +
    first.values.map((v, i) => `L ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ') +
    ` L ${x(n - 1).toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${x(0).toFixed(1)} ${(
      pad.top + plotH
    ).toFixed(1)} Z`;

  const lines = series
    .map((s) => {
      const path = s.values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
      return `<path class="series-line" d="${path}" stroke="${esc(s.color)}" />`;
    })
    .join('');

  const lastDots = series
    .map(
      (s) =>
        `<circle cx="${x(n - 1).toFixed(1)}" cy="${y(s.values[n - 1] || 0).toFixed(1)}" r="3" fill="${esc(
          s.color,
        )}" stroke="#fff" stroke-width="1.5" />`,
    )
    .join('');

  const hover = series
    .flatMap((s) =>
      s.values.map(
        (v, i) =>
          `<circle class="hover-target" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="8"><title>${esc(
            `${labels[i]} · ${s.name}: ${formatValue(v)}`,
          )}</title></circle>`,
      ),
    )
    .join('');

  host.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${esc(first.color)}" stop-opacity="0.14" />
          <stop offset="100%" stop-color="${esc(first.color)}" stop-opacity="0" />
        </linearGradient>
      </defs>
      ${grid}
      <line class="baseline" x1="${pad.left}" y1="${pad.top + plotH}" x2="${
        pad.left + plotW
      }" y2="${pad.top + plotH}" />
      <path d="${areaPath}" fill="url(#${gradientId})" />
      ${lines}
      ${lastDots}
      ${xTicks}
      ${hover}
    </svg>`;
}

/**
 * Stacked bar chart.
 * @param {HTMLElement} host
 * @param {{groups: {label:string, segments:{name:string, value:number, color:string}[]}[],
 *          formatAxis: (v:number)=>string, formatValue: (v:number)=>string, height?: number}} config
 */
export function renderBarChart(host, config) {
  const { groups = [], formatAxis = String, formatValue = String, height = 252 } = config;
  const W = 780;
  const H = height;
  const pad = { top: 18, right: 12, bottom: 30, left: 66 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  if (!groups.length) {
    host.innerHTML = emptyState(W, H, 'No fiscal periods to chart');
    return;
  }

  const totals = groups.map((g) => g.segments.reduce((s, seg) => s + Math.max(0, seg.value), 0));
  const { max, ticks } = axisScale(Math.max(...totals));

  const grid = ticks
    .map(
      (tick) =>
        `<line class="grid-line" x1="${pad.left}" y1="${(pad.top + plotH - (tick / max) * plotH).toFixed(
          1,
        )}" x2="${pad.left + plotW}" y2="${(pad.top + plotH - (tick / max) * plotH).toFixed(1)}" />` +
        `<text x="${pad.left - 10}" y="${(pad.top + plotH - (tick / max) * plotH + 3.5).toFixed(
          1,
        )}" text-anchor="end">${esc(formatAxis(tick))}</text>`,
    )
    .join('');

  const band = plotW / groups.length;
  const barW = Math.min(48, band * 0.52);

  const bars = groups
    .map((group, gi) => {
      const cx = pad.left + band * gi + band / 2;
      let cursor = pad.top + plotH;
      const segments = group.segments
        .map((seg) => {
          const value = Math.max(0, seg.value);
          const h = (value / max) * plotH;
          if (h <= 0) return '';
          const top = cursor - h;
          const rect = `<rect class="bar" x="${(cx - barW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barW.toFixed(
            1,
          )}" height="${h.toFixed(1)}" fill="${esc(seg.color)}" rx="2"><title>${esc(
            `${group.label} · ${seg.name}: ${formatValue(value)}`,
          )}</title></rect>`;
          cursor = top;
          return rect;
        })
        .join('');
      const totalText = totals[gi] > 0
        ? `<text x="${cx.toFixed(1)}" y="${(cursor - 7).toFixed(1)}" text-anchor="middle" class="axis-label">${esc(
            formatAxis(totals[gi]),
          )}</text>`
        : '';
      return `${segments}${totalText}`;
    })
    .join('');

  const labels = groups
    .map((group, gi) => {
      const cx = pad.left + band * gi + band / 2;
      return `<text class="axis-label" x="${cx.toFixed(1)}" y="${pad.top + plotH + 18}" text-anchor="middle">${esc(
        group.label,
      )}</text>`;
    })
    .join('');

  host.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      ${grid}
      <line class="baseline" x1="${pad.left}" y1="${pad.top + plotH}" x2="${
        pad.left + plotW
      }" y2="${pad.top + plotH}" />
      ${bars}
      ${labels}
    </svg>`;
}

function emptyState(W, H, message) {
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <rect x="0" y="0" width="${W}" height="${H}" fill="#fbf9f5" rx="10" />
    <text class="empty" x="${W / 2}" y="${H / 2}" text-anchor="middle">${esc(message)}</text>
  </svg>`;
}
