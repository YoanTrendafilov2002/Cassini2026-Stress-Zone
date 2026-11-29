import { HOUR, instant, formatDay } from './tagus-archive.mjs';

export const EVENT_START = '2026-02-05T00:00:00Z';
export const EVENT_WARNING_HOUR = 14;
export const EVENT_ALMOUROL_HOUR = 25;

export const EVENT_PRESETS = {
  simultaneous: [
    { damId: 'cedillo', delta: -100, start: 14, duration: 4 },
    { damId: 'fratel', delta: -100, start: 14, duration: 4 },
  ],
  staggered: [
    { damId: 'cedillo', delta: -100, start: 14, duration: 4 },
    { damId: 'fratel', delta: -100, start: 17, duration: 4 },
  ],
  increase: [
    { damId: 'cedillo', delta: 100, start: 14, duration: 4 },
    { damId: 'fratel', delta: 100, start: 14, duration: 4 },
  ],
};

const start = instant(EVENT_START);
const clock = value => new Date(value).toISOString().slice(11, 16);

export function eventHourStart(hour) {
  return start + hour * HOUR;
}

export function eventHourLabel(hour) {
  const from = eventHourStart(hour);
  const to = eventHourStart(hour + 1);
  const fromDay = formatDay(from);
  const toDay = formatDay(to);
  return `${fromDay}, ${clock(from)}–${fromDay === toDay ? '' : toDay + ', '}${clock(to)} UTC`;
}

export function eventFlowEvidence(archive, hour) {
  const time = eventHourStart(hour);
  const date = new Date(time).toISOString().slice(0, 10);
  const readings = {};
  for (const series of archive.series) {
    // Date-only means retain their source reporting date. Unresolved chart
    // clocks and daily volumes cannot be aligned with this hourly flow exercise.
    if (!['outflow', 'flow'].includes(series.quantity) || !['hour', 'day'].includes(series.precision)) continue;
    const point = series.points.find(item => series.precision === 'hour' ? instant(item.time) === time : item.time === date);
    if (!point || !Number.isFinite(point.value)) continue;
    const { assetId, sourceId, name, quantity, precision, unit } = series;
    const reading = { ...point, id: assetId, sourceId, name, quantity, precision: series.kind === 'context' ? 'spot' : precision, unit };
    if (!readings[assetId] || precision === 'hour') readings[assetId] = reading;
  }
  return readings;
}
