import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAM_CONFIG,
  DAM_IDS,
  DEFAULT_EDITS,
  HORIZON_HOURS,
  MAX_CONTROLLED_RAMP,
  MAX_SPILL,
  NODE_IDS,
  SECONDS_PER_HOUR,
  TAGUS_REACHES,
  compareTagus,
  simulateTagus,
} from '../site/tagus-engine.mjs';

const tolerance = 1e-8;

function nearlyEqual(actual, expected, epsilon = tolerance) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${expected} ± ${epsilon}, received ${actual}`);
}

function assertMassBalance(run) {
  nearlyEqual(run.ledger.residual, 0, 1);
  for (const edge of run.ledger.edges) {
    nearlyEqual(edge.residual, 0, 1);
    nearlyEqual(edge.initialStorage, edge.initialQueue + edge.initialCell, 1);
    nearlyEqual(edge.finalStorage, edge.finalQueue + edge.finalCell, 1);
    for (const quantity of ['initialStorage', 'finalStorage', 'inflow', 'outflow']) {
      assert.ok(edge[quantity] >= 0);
    }
  }
  for (const id of DAM_IDS) {
    const node = run.nodes[id];
    for (let hour = 0; hour < HORIZON_HOURS; hour++) {
      const net = (node.inflow[hour] - node.outflow[hour]) * SECONDS_PER_HOUR;
      nearlyEqual(node.storage[hour + 1] - node.storage[hour], net, 1);
      nearlyEqual(node.outflow[hour], node.controlled[hour] + node.spill[hour]);
    }
  }
}

test('benchmark maintains the configured reference and exposes the two-edit peak', () => {
  const { baseline, alternative } = compareTagus();

  assert.deepEqual(Object.keys(baseline.nodes), NODE_IDS);
  for (const { nodes, warnings } of [baseline, alternative]) {
    assert.deepEqual(warnings, []);
    for (const id of NODE_IDS) {
      assert.equal(nodes[id].inflow.length, HORIZON_HOURS);
      assert.equal(nodes[id].outflow.length, HORIZON_HOURS);
    }
    for (const id of DAM_IDS) {
      assert.equal(nodes[id].storage.length, HORIZON_HOURS + 1);
      assert.equal(nodes[id].storage[0], DAM_CONFIG[id].target);
      assert.equal(nodes[id].storage.at(-1), nodes[id].endStorage);
    }
  }

  assert.equal(baseline.nodes.tramagal.peakFlow, 180);
  assert.equal(baseline.nodes.almourol.peakFlow, 300);
  assert.equal(baseline.nodes.almourol.peakHour, 25);
  assert.deepEqual(baseline.nodes.almourol.outflow.slice(22, 29), [220, 240, 270, 300, 270, 240, 220]);
  for (const id of DAM_IDS) {
    assert.ok(baseline.nodes[id].storage.every((value) => value === DAM_CONFIG[id].target));
    assert.ok(baseline.nodes[id].outflow.every((value) => value === DAM_CONFIG[id].base));
  }

  nearlyEqual(alternative.nodes.tramagal.peakFlow, 190.33112894704564);
  assert.equal(alternative.nodes.tramagal.peakHour, 25);
  nearlyEqual(alternative.nodes.almourol.peakFlow, 305.08926396028573);
  assert.equal(alternative.nodes.almourol.peakHour, 25);

  assert.equal(baseline.ledger.externalInflow, alternative.ledger.externalInflow);
  assert.equal(baseline.ledger.initialStorage, alternative.ledger.initialStorage);
  nearlyEqual(
    alternative.ledger.outflow - baseline.ledger.outflow,
    baseline.ledger.finalStorage - alternative.ledger.finalStorage,
    1,
  );
  assertMassBalance(baseline);
  assertMassBalance(alternative);
});

test('known routed peaks change with reach smoothing without dropping volume', () => {
  const expected = new Map([[1, 310.81054523985165], [4, 301.41987555585814]]);
  for (const [kHours, expectedPeak] of expected) {
    const { baseline, alternative } = compareTagus(DEFAULT_EDITS, { kHours });
    assert.equal(baseline.nodes.almourol.peakFlow, 300);
    nearlyEqual(alternative.nodes.almourol.peakFlow, expectedPeak);
    for (const [index, edge] of alternative.ledger.edges.entries()) {
      const reach = TAGUS_REACHES[index];
      assert.equal(edge.initialQueue, reach.base * reach.delayHours * SECONDS_PER_HOUR);
      assert.equal(edge.initialCell, reach.base * kHours * SECONDS_PER_HOUR);
    }
    assertMassBalance(baseline);
    assertMassBalance(alternative);
  }
});

test('empty and zero edits reproduce the baseline without mutating the fixture', () => {
  const { baseline, alternative } = compareTagus([]);
  assert.deepEqual(baseline, alternative);
  const explicitZero = simulateTagus([{ damId: 'cedillo', delta: 0, start: 9, duration: 4 }]);
  assert.deepEqual(baseline, explicitZero);
  assert.deepEqual(compareTagus(DEFAULT_EDITS), compareTagus());
});

test('an upstream-only edit reaches connected nodes in order and respects lag', () => {
  const { baseline, alternative } = compareTagus([{ damId: 'alcantara', delta: 60, start: 5, duration: 4 }]);
  const arrivalAt = { cedillo: 6, fratel: 9, belver: 13, tramagal: 16, almourol: 19 };
  assert.deepEqual(baseline.nodes.alcantara.inflow, alternative.nodes.alcantara.inflow);
  for (const [id, hour] of Object.entries(arrivalAt)) {
    assert.deepEqual(baseline.nodes[id].inflow.slice(0, hour), alternative.nodes[id].inflow.slice(0, hour));
    assert.ok(alternative.nodes[id].inflow[hour] > baseline.nodes[id].inflow[hour]);
  }
  assertMassBalance(alternative);
});

test('a Belver release leaves upstream nodes identical and attenuates the first Tramagal interval', () => {
  const { baseline, alternative } = compareTagus([{ damId: 'belver', delta: 30, start: 7, duration: 1 }]);
  for (const id of ['alcantara', 'cedillo', 'fratel']) {
    assert.deepEqual(alternative.nodes[id], baseline.nodes[id]);
  }
  const base = baseline.nodes.tramagal.outflow;
  const proposed = alternative.nodes.tramagal.outflow;
  assert.deepEqual(proposed.slice(0, 9), base.slice(0, 9));
  const expectedFirstIntervalMean = 30 * (1 - 2 * (1 - Math.exp(-0.5)));
  assert.ok(expectedFirstIntervalMean > 0 && expectedFirstIntervalMean < 30);
  nearlyEqual(proposed[9] - base[9], expectedFirstIntervalMean);
  assertMassBalance(alternative);
});

test('a last-interval upstream change remains in the reach queue at the horizon', () => {
  const { baseline, alternative } = compareTagus([{ damId: 'alcantara', delta: 30, start: 47, duration: 1 }]);
  assert.deepEqual(baseline.nodes.cedillo.inflow, alternative.nodes.cedillo.inflow);
  assert.deepEqual(baseline.nodes.almourol.outflow, alternative.nodes.almourol.outflow);
  const heldVolume = 30 * SECONDS_PER_HOUR;
  assert.equal(alternative.ledger.edges[0].finalQueue - baseline.ledger.edges[0].finalQueue, heldVolume);
  assert.equal(baseline.nodes.alcantara.endStorage - alternative.nodes.alcantara.endStorage, heldVolume);
  assertMassBalance(alternative);
});

test('reserve takes priority when the ramp conflicts with available water', () => {
  const run = simulateTagus([{ damId: 'fratel', delta: 500, start: 0, duration: HORIZON_HOURS }]);
  const node = run.nodes.fratel;
  const conflict = run.warnings.find(({ code, damId }) => code === 'ramp_reserve_conflict' && damId === 'fratel');
  assert.ok(conflict);
  assert.ok(node.controlled[conflict.hour - 1] - node.controlled[conflict.hour] > MAX_CONTROLLED_RAMP);
  assert.ok(node.controlled.every((flow) => flow >= 0 && flow <= DAM_CONFIG.fratel.controlledCap));
  assert.ok(node.storage.every((volume) => volume >= DAM_CONFIG.fratel.minimum - tolerance));
  assert.ok(run.warnings.some(({ code }) => code === 'ramp_limit'));
  assert.ok(run.warnings.some(({ code }) => code === 'controlled_limit'));
  assertMassBalance(run);
});

test('spill capacity is explicit and excess storage stays in the balance', () => {
  const run = simulateTagus([
    { damId: 'cedillo', delta: 1000, start: 0, duration: HORIZON_HOURS },
    { damId: 'fratel', delta: -500, start: 0, duration: HORIZON_HOURS },
  ]);
  const overflow = run.warnings.find(({ code, damId }) => code === 'spill_cap' && damId === 'fratel');
  assert.ok(overflow);
  const { hour } = overflow;
  const { spill, storage } = run.nodes.fratel;
  assert.equal(overflow.severity, 'error');
  assert.equal(spill[hour], MAX_SPILL);
  assert.ok(storage[hour + 1] > DAM_CONFIG.fratel.maximum);
  assertMassBalance(run);
});

test('invalid scenario parameters are rejected instead of imputed', () => {
  for (const edit of [
    { damId: 'unlinked', delta: 20, start: 0, duration: 1 },
    { damId: 'cedillo', delta: NaN, start: 0, duration: 1 },
    { damId: 'cedillo', delta: 20, start: 1.25, duration: 1 },
    { damId: 'cedillo', delta: 20, start: 47, duration: 2 },
    { damId: 'cedillo', delta: 20, start: 0, duration: 0 },
  ]) {
    assert.throws(() => simulateTagus([edit]), RangeError);
  }
  assert.throws(() => simulateTagus(null), TypeError);
  assert.throws(() => simulateTagus([], { kHours: 0 }), RangeError);
  assert.throws(() => simulateTagus([], { kHours: Infinity }), RangeError);
});

test('numeric bounds reject finite values that exceed volume precision', () => {
  for (const kHours of [1e300, 1e303]) {
    assert.throws(() => simulateTagus([], { kHours }), /K exceeds numeric precision/);
  }
  for (const delta of [-1.79e308, 1.79e308]) {
    const edit = { damId: 'cedillo', delta, start: 9, duration: 1 };
    assert.throws(() => simulateTagus([edit]), /adjustment exceeds numeric precision/);
  }
  const edit = { damId: 'cedillo', delta: 2e12, start: 9, duration: 1 };
  assert.throws(() => simulateTagus([edit, edit]), /Combined release adjustment exceeds numeric precision/);
});

test('other representable attenuation settings retain the configurable engine API', () => {
  for (const kHours of [0.5, 12]) {
    const { baseline, alternative } = compareTagus(DEFAULT_EDITS, { kHours });
    assert.equal(baseline.nodes.almourol.peakFlow, 300);
    assert.ok(Number.isFinite(alternative.nodes.almourol.peakFlow));
    assertMassBalance(baseline);
    assertMassBalance(alternative);
  }
});
