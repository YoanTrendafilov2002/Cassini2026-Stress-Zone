import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { measureRuseReleaseRoute, RUSE_RELEASE_ASSUMPTIONS, simulateRuseRelease } from '../site/ruse-release-model.mjs';

const route = { coordinates: [[22.56, 44.31], [23.12, 44.07], [24.03, 43.71], [25.96, 43.89]] };
const near = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be near ${expected}`);
const { durationHours, referenceDistanceKm, referenceLagHours, referenceStorageHours,
  referenceMinLagHours, referenceMaxLagHours } =
  RUSE_RELEASE_ASSUMPTIONS;

test('travel length follows the river vertices rather than the endpoint chord', () => {
  const { distancesKm, distanceKm } = measureRuseReleaseRoute(route);
  const chord = measureRuseReleaseRoute({ coordinates: [route.coordinates[0], route.coordinates.at(-1)] });
  assert.equal(distancesKm[0], 0);
  assert.equal(distancesKm.length, route.coordinates.length);
  assert.ok(distancesKm.every((distance, index) => !index || distance > distancesKm[index - 1]));
  assert.equal(distancesKm.at(-1), distanceKm);
  assert.ok(distanceKm > chord.distanceKm + 8);
});

test('a release has a causal fractional-hour arrival and a lagged, attenuated peak', () => {
  const releaseM3s = 500;
  const run = simulateRuseRelease({ route, releaseM3s });
  const { travelHours, storageHours, peakHour, peakM3s, series } = run.central;
  const firstArrival = series.find(({ dischargeM3s }) => dischargeM3s > 0);
  assert.equal(firstArrival.hour, Math.floor(travelHours));
  assert.ok(series.slice(0, firstArrival.hour).every(({ dischargeM3s }) => dischargeM3s === 0));
  near(peakHour, travelHours + durationHours);
  near(peakM3s, releaseM3s * (1 - Math.exp(-durationHours / storageHours)));
  assert.ok(Math.max(...series.map(sample => sample.dischargeM3s)) < peakM3s);
  assert.ok(series.at(-1).dischargeM3s < releaseM3s * 0.001);
});

test('all added or reduced water is accounted for by discharge, transit and channel storage', () => {
  for (const releaseM3s of [500, -300]) {
    const run = simulateRuseRelease({ route, releaseM3s });
    const { series, ledger } = run.central;
    near(ledger.imposedM3, releaseM3s * run.durationHours * 3600);
    near(ledger.imposedM3, ledger.inTransitM3 + ledger.storageM3 + ledger.deliveredM3);
    near(ledger.deliveredM3, series.reduce((sum, sample) => sum + sample.dischargeM3s * 3600, 0), 1e-6);
    assert.equal(Math.abs(ledger.inTransitM3), 0);
    assert.equal(Math.sign(ledger.storageM3), Math.sign(releaseM3s));
    assert.ok(series.every(sample => sample.dischargeM3s * releaseM3s >= 0));
  }
});

test('scales the fitted reach and preserves the no-release baseline', () => {
  const { central, durationHours, envelope, distanceKm } = simulateRuseRelease({ route, releaseM3s: 0 });
  near(central.travelHours * central.celerityMps * 3.6, distanceKm);
  near(central.travelHours, referenceLagHours * distanceKm / referenceDistanceKm);
  near(central.storageHours, referenceStorageHours * distanceKm / referenceDistanceKm);
  near(envelope.minTravelHours, referenceMinLagHours * distanceKm / referenceDistanceKm);
  near(envelope.maxTravelHours, referenceMaxLagHours * distanceKm / referenceDistanceKm);
  assert.ok(envelope.minTravelHours < central.travelHours && central.travelHours < envelope.maxTravelHours);
  assert.equal(central.peakHour, null);
  assert.equal(central.peakM3s, 0);
  assert.ok(central.series.every(sample => sample.dischargeM3s === 0));
  assert.equal(central.ledger.imposedM3, 0);

  const nonzero = simulateRuseRelease({ route, releaseM3s: 1 });
  near(nonzero.envelope.minPeakHours, envelope.minTravelHours + durationHours);
  near(nonzero.envelope.maxPeakHours, envelope.maxTravelHours + durationHours);
});

test('the bundled Danube route preserves station order and its measured channel length', () => {
  const river = JSON.parse(readFileSync(new URL('../site/data/ruse/release-route.json', import.meta.url), 'utf8'));
  const run = simulateRuseRelease({ route: river, releaseM3s: 500 });
  near(run.distanceKm, river.distanceKm, 0.001);
  assert.deepEqual(river.coordinates[0], river.start.coordinates);
  assert.deepEqual(river.coordinates.at(-1), river.end.coordinates);
  assert.ok(river.start.riverKm > river.stations[0].riverKm && river.stations[0].riverKm > river.end.riverKm);
  assert.ok(river.stations[0].distanceKm < run.distanceKm && river.stations[0].distanceKm > 0);
  assert.ok(run.central.peakM3s > 250 && run.central.peakM3s < 270);
});

test('rejects unreliable coordinates, zero reach length and unrepresentable releases', () => {
  for (const badRoute of [null, {}, { coordinates: [] }, { coordinates: [[0, 0], [181, 0]] },
    { coordinates: [[0, 0], [0, '1']] }, { coordinates: [[0, 0], [0, NaN]] }]) {
    assert.throws(() => simulateRuseRelease({ route: badRoute, releaseM3s: 100 }), TypeError);
  }
  assert.throws(() => measureRuseReleaseRoute({ coordinates: [[0, 0], [0, 0]] }), RangeError);
  for (const releaseM3s of ['500', Infinity, -Infinity, NaN, 1e308]) {
    assert.throws(() => simulateRuseRelease({ route, releaseM3s }), RangeError);
  }
});
