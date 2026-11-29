import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildTagusReleaseRoute, simulateTagusRelease } from '../site/tagus-release.mjs';

const geometry = JSON.parse(await readFile(new URL('../site/data/tagus/river-route.geojson', import.meta.url), 'utf8'));
const reaches = new Map(geometry.features.map(({ properties, geometry }) => [
  `${properties.from}/${properties.to}`, geometry.coordinates,
]));
const route = buildTagusReleaseRoute(reaches);

test('the basic Tagus scenario follows the connected Cedillo to Almourol main stem', () => {
  assert.deepEqual(route.start.coordinates, reaches.get('cedillo/fratel')[0]);
  assert.deepEqual(route.end.coordinates, reaches.get('tramagal/almourol').at(-1));
  for (const pair of ['cedillo/fratel', 'fratel/belver', 'belver/tramagal']) {
    const endpoint = reaches.get(pair).at(-1);
    assert.equal(route.coordinates.filter(([lon, lat]) => lon === endpoint[0] && lat === endpoint[1]).length, 1);
  }
  const broken = new Map(reaches);
  broken.delete('fratel/belver');
  assert.throws(() => buildTagusReleaseRoute(broken), /missing/);
  broken.set('fratel/belver', reaches.get('fratel/belver').slice().reverse());
  assert.throws(() => buildTagusReleaseRoute(broken), /continuous/);
});

test('the one-day increase has the configured Tagus lag and conserves the volume', () => {
  const full = simulateTagusRelease({ releaseM3s: 500, route });
  const half = simulateTagusRelease({ releaseM3s: 250, route });
  const zero = simulateTagusRelease({ releaseM3s: 0, route });
  assert.equal(full.central.travelHours, 10);
  assert.ok(Math.abs(full.distanceKm - 95) < .1);
  assert.equal(full.central.series.find(({ dischargeM3s }) => dischargeM3s > 0).hour, 10);
  assert.ok(full.central.peakM3s > 490 && full.central.peakM3s < 500);
  assert.equal(full.central.peakM3s, half.central.peakM3s * 2);
  assert.ok(zero.central.series.every(({ dischargeM3s }) => dischargeM3s === 0));
  assert.equal(full.ledger.imposedVolume, 500 * 24 * 3600);
  assert.ok(Math.abs(full.ledger.residual) < .00001);
});
