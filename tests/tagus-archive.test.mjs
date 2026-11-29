import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { allowedRecords, chartPosition, instant, observedFrameAt, validateArchive } from '../site/tagus-archive.mjs';

const archive = validateArchive(JSON.parse(await readFile(new URL('../site/data/tagus/archive.json', import.meta.url), 'utf8')));

test('validates the six connected sites and rejects a reversed reach', () => {
  const invalid = structuredClone(archive);
  [invalid.connections[1].from, invalid.connections[1].to] = [invalid.connections[1].to, invalid.connections[1].from];
  assert.throws(() => validateArchive(invalid), /downstream connection order/);
});

test('never treats date-only or unknown chart clocks as verified instants', () => {
  assert.equal(instant('2026-02-05T13:00'), null);
  assert.equal(instant('2026-02-05'), null);
  assert.ok(Number.isFinite(chartPosition('2026-02-05T13:00')));
  assert.equal(instant('2026-02-05T14:00+01:00'), instant('2026-02-05T13:00Z'));
});

test('the Belver capture cut admits all 48 records only at the known-by time', () => {
  const belver = archive.series.find(series => series.id === 'belver-outflow-hourly');
  const cutoff = instant('2026-02-05T18:40:12Z');
  assert.equal(allowedRecords(belver.points, 'known', cutoff - 1).length, 0);
  assert.equal(allowedRecords(belver.points, 'known', cutoff).length, 48);
  assert.equal(allowedRecords(belver.points, 'archive', cutoff - 1).length, 48);
});

test('the official checkpoint excludes records with unresolved original delivery', () => {
  const cutoff = instant('2026-02-05T14:00:00Z');
  const events = allowedRecords(archive.events, 'known', cutoff);
  assert.ok(events.some(event => event.availableAt === '2026-02-05T14:00:00Z' && event.kind === 'warning'));
  assert.equal(events.some(event => event.id.includes('belver')), false);
  for (const id of ['almourol-stage-hourly', 'almourol-flow-hourly', 'cedillo-outflow-chart']) {
    const series = archive.series.find(series => series.id === id);
    assert.equal(allowedRecords(series.points, 'known', cutoff).length, 0);
  }
});

test('GFM creation proxies stay retrospective and preserve the Sentinel-1 gap', () => {
  const cutoff = instant('2026-02-06T01:00:00Z');
  assert.equal(observedFrameAt(archive.imagery, 'known', cutoff), null);
  assert.equal(observedFrameAt(archive.imagery, 'archive', cutoff)?.id, 'gfm-2026-02-02-pm');
  const createdOnly = archive.imagery.filter(frame => frame.sensor === 'Sentinel-1');
  assert.equal(createdOnly.length, 7);
  assert.ok(createdOnly.every(frame => frame.timeProxyAt && !frame.availableAt));
  assert.ok(createdOnly.every(frame => !['03', '04', '05', '06'].includes(frame.acquiredFrom.slice(8, 10))));
});

test('the independently delivered Copernicus image is eligible only from delivery', () => {
  const product = archive.imagery.find(frame => frame.sensor === 'ICEYE');
  const cutoff = instant(product.availableAt);
  assert.equal(observedFrameAt(archive.imagery, 'known', cutoff - 1, 'ICEYE'), null);
  assert.equal(observedFrameAt(archive.imagery, 'known', cutoff, 'ICEYE'), product);
});
