export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

export const numeric = (value, digits = 2) => Number.isFinite(value)
  ? value.toLocaleString('en-GB', { maximumFractionDigits: digits })
  : '—';

const SAFETY_COLORS = { observation: '#7bddd5', base: '#9badc3', alternative: '#60e0ce', change: '#ffbf7a' };
const W = 480;
const H = 165;
const LEFT = 56;
const RIGHT = 16;
const TOP = 12;
const BOTTOM = 28;

function buildPath(points, x, y, gap) {
  let last;
  return points.map(point => {
    const prefix = last !== undefined && point.x - last <= gap ? 'L' : 'M';
    last = point.x;
    return prefix + x(point.x).toFixed(2) + ' ' + y(point.y).toFixed(2);
  }).join(' ');
}

export function lineChart(series, { title, start, end, cursor, activePoint, xLabel, gap = Infinity, symmetric = false }) {
  const present = series.map(line => ({
    ...line,
    points: line.points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y)),
  })).filter(line => line.points.length);
  if (!present.length || !(end > start)) return '';
  const values = present.flatMap(line => line.points.map(point => point.y));
  let maximum = Math.max(...values);
  let minimum = Math.min(...values);
  if (symmetric) {
    maximum = Math.max(0.5, ...values.map(Math.abs));
    minimum = -maximum;
  } else {
    const padding = (maximum - minimum) * 0.06 || Math.max(Math.abs(maximum) * 0.08, 0.5);
    maximum += padding;
    minimum -= padding;
  }
  const x = value => LEFT + (value - start) / (end - start) * (W - LEFT - RIGHT);
  const y = value => TOP + (maximum - value) / (maximum - minimum) * (H - TOP - BOTTOM);
  const ticks = [0, 1 / 3, 2 / 3, 1];
  const paths = present.map(line => {
    const color = SAFETY_COLORS[line.style] || SAFETY_COLORS.observation;
    const dots = line.points.length < 20 ? line.points.map(point =>
      `<circle cx="${x(point.x)}" cy="${y(point.y)}" r="3" fill="${color}"/>`).join('') : '';
    return `<path d="${buildPath(line.points, x, y, gap)}" fill="none" stroke="${color}" stroke-width="2.1"
      vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"${line.style === 'base' ? ' stroke-dasharray="4 3"' : ''}/>${dots}`;
  }).join('');
  const crossing = Number.isFinite(cursor) && cursor >= start && cursor <= end
    ? `<line class="tagus-chart-cursor" x1="${x(cursor)}" x2="${x(cursor)}" y1="${TOP}" y2="${H - BOTTOM}"/>` : '';
  const marker = Number.isFinite(activePoint?.x) && Number.isFinite(activePoint?.y)
    ? `<circle class="tagus-chart-active-point" cx="${x(activePoint.x)}" cy="${y(activePoint.y)}" r="4.5"/>` : '';
  return `<svg class="tagus-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(title)}">
    <title>${escapeHtml(title)}</title>
    ${ticks.map(fraction => {
      const value = minimum + fraction * (maximum - minimum);
      return `<line class="tagus-chart-grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(value)}" y2="${y(value)}"/>
        <text x="${LEFT - 8}" y="${y(value) + 4}" text-anchor="end">${numeric(value, 1)}</text>`;
    }).join('')}
    ${ticks.map((fraction, index) => {
      const value = start + fraction * (end - start);
      return `<text x="${x(value)}" y="${H - 8}" text-anchor="${index === 0 ? 'start' : index === 3 ? 'end' : 'middle'}">${escapeHtml(xLabel(value))}</text>`;
    }).join('')}
    ${crossing}${paths}${marker}
  </svg>`;
}
