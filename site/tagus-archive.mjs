const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WITH_OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/;
const SOURCE_CLOCK = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;

export function instant(value) {
  if (typeof value !== 'string' || !WITH_OFFSET.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

// Give retrospective charts a numeric x-axis without promoting an unspecified
// chart clock or an aggregated date to an observed UTC instant.
export function chartPosition(value) {
  const utc = instant(value);
  if (utc !== null) return utc;
  if (typeof value !== 'string' || !SOURCE_CLOCK.test(value)) return null;
  const time = Date.parse((value.length === 10 ? value + 'T00:00:00' : value.replace(' ', 'T')) + 'Z');
  return Number.isFinite(time) ? time : null;
}

export function available(record, cutoff) {
  const time = instant(record.availableAt);
  return time !== null && time <= cutoff;
}

export function allowedRecords(records, mode, cutoff) {
  return mode === 'known' ? records.filter(record => available(record, cutoff)) : records;
}

export function observedFrameAt(frames, mode, cutoff, sensor = 'Sentinel-1') {
  return allowedRecords(frames, mode, cutoff)
    .filter(frame => frame.sensor === sensor && frame.image && (instant(frame.acquiredTo) ?? Infinity) <= cutoff)
    .sort((a, b) => instant(b.acquiredTo) - instant(a.acquiredTo))[0] ?? null;
}

export function validateArchive(data) {
  const expected = ['alcantara', 'cedillo', 'fratel', 'belver', 'tramagal', 'almourol'];
  if (!Array.isArray(data?.assets) || !Array.isArray(data.series) || !Array.isArray(data.events) ||
      !Array.isArray(data.imagery) || !Array.isArray(data.connections) || !data.sources ||
      data.assets.map(asset => asset.id).join() !== expected.join()) {
    throw new Error('The Tagus archive is missing its required records.');
  }
  if (data.connections.length !== expected.length - 1 ||
      data.connections.some((edge, index) => edge.from !== expected[index] || edge.to !== expected[index + 1])) {
    throw new Error('The Tagus archive does not contain the verified downstream connection order.');
  }
  const start = instant(data.start);
  const end = instant(data.end);
  const selected = instant(data.defaultTime);
  if (start === null || end === null || selected === null || selected < start || selected > end) {
    throw new Error('The Tagus archive has an invalid replay window.');
  }
  return data;
}

const dayLabel = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const timeLabel = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

export function formatTime(value) {
  const time = typeof value === 'number' ? value : instant(value);
  if (time !== null && Number.isFinite(time)) return timeLabel.format(time) + ' UTC';
  if (typeof value === 'string' && SOURCE_CLOCK.test(value)) {
    const date = chartPosition(value);
    if (date === null) return 'Time unresolved';
    const day = dayLabel.format(date);
    return value.length === 10 ? day + ' · date only' : day + ' ' + value.slice(11, 16) + ' · source clock';
  }
  return 'Time unresolved';
}

export function formatDay(value) {
  return dayLabel.format(value);
}

export function formatAge(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '';
  const hours = Math.floor(milliseconds / HOUR);
  const minutes = Math.floor((milliseconds % HOUR) / MINUTE);
  const days = Math.floor(hours / 24);
  if (days > 0) return days + ' d ' + hours % 24 + ' h';
  if (hours > 0) return hours + ' h ' + minutes + ' min';
  return Math.max(0, minutes) + ' min';
}

export { DAY, HOUR };
