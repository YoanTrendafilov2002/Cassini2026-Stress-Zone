import assert from 'node:assert/strict';
import test from 'node:test';
import { renderStoryMap, storyPairStats, storyReferenceIndex, storySceneDates, storySceneIndex } from '../site/tagus-story-raster.mjs';

const sceneLayer = dates => ({ scenes: dates.map(d => ({ d })) });
const reservoir = sceneLayer(['2026-01-04', '2026-01-10', '2026-01-16', '2026-01-22', '2026-01-28', '2026-02-03']);
const downstream = sceneLayer(['2026-01-03', '2026-01-09', '2026-01-15', '2026-01-21', '2026-01-27', '2026-02-02']);

test('scene dates retain separate passes and a tied nearest date picks the earlier scene', () => {
  assert.equal(storySceneDates({ layers: [reservoir, downstream] }).length, 12);
  assert.equal(storySceneIndex(reservoir, '2026-02-02'), 5);
  assert.equal(storySceneIndex(downstream, '2026-01-24'), 3);
  assert.equal(storySceneIndex(downstream, '2026-02-30'), -1);
});

test('reference dates prefer a matching date phase before the storm and always precede the scene', () => {
  const storm = '2026-01-25';
  assert.equal(storyReferenceIndex(reservoir, 0, storm), -1);
  assert.equal(storyReferenceIndex(reservoir, 1, storm), 0);
  assert.equal(storyReferenceIndex(reservoir, 5, storm), 3);
  assert.equal(storyReferenceIndex(downstream, 5, storm, '2026-01-16'), 2);
  assert.equal(storyReferenceIndex(downstream, 1, storm, '2026-02-03'), 0);
  assert.equal(storyReferenceIndex(downstream, 3, storm, '2025-12-01'), -1);
});

const raster = (width, height, values) => ({ width, height, pixels: Uint8Array.from(values) });
const options = { g0: 8, gstep: .5, currentThreshold: -17, referenceThreshold: -17 };

test('water change requires valid paired samples, the analysis mask and at least three dB', () => {
  const layer = { width: 6, height: 1, cell: .01 };
  const current = raster(6, 1, [21, 21, 15, 0, 50, 20]);
  const reference = raster(6, 1, [15, 16, 21, 40, 0, 0]);
  const mask = raster(6, 1, [1, 1, 1, 1, 0, 1]);
  assert.deepEqual(storyPairStats(layer, current, reference, mask, options), {
    now: .03,
    reference: .02,
    new: .01,
    lost: .01,
    noData: .01,
    referenceNoData: .01,
    pairedCoverage: 60,
    validArea: .04,
    domainArea: .05,
  });
});

test('isolated interior water is removed and a missing reference leaves comparisons unavailable', () => {
  const current = raster(3, 3, [20, 10, 10, 10, 21, 10, 10, 10, 0]);
  const layer = { width: 3, height: 3, cell: .01 };
  assert.deepEqual(storyPairStats(layer, current, null, null, options), {
    now: .01,
    reference: null,
    new: null,
    lost: null,
    noData: .01,
    referenceNoData: null,
    pairedCoverage: null,
    validArea: .08,
    domainArea: .09,
  });
  assert.equal(storyPairStats(layer, current, null, null, { ...options, currentThreshold: -25 }).now, 0);
  assert.equal(storyPairStats(layer, current, null, null, options).now, .01);
});

test('Tagus map colors qualifying changes and keeps dry and missing water-layer pixels transparent', () => {
  let output;
  const canvas = { getContext: () => ({
    createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: image => { output = image.data; },
  }) };
  const current = raster(8, 1, [21, 21, 15, 0, 50, 20, 16, 15]);
  const reference = raster(8, 1, [15, 16, 21, 40, 0, 0, 20, 15]);
  const mask = raster(8, 1, [1, 1, 1, 1, 0, 1, 1, 1]);
  const layer = { width: 8, height: 1, cell: .01 };
  assert.equal(renderStoryMap(layer, current, reference, mask, { ...options, canvas }), canvas);
  assert.deepEqual([...output], [
    158, 255, 237, 255, 64, 230, 204, 255, 42, 143, 138, 255, 0, 0, 0, 0,
    0, 0, 0, 0, 64, 230, 204, 255, 26, 92, 94, 255, 0, 0, 0, 0,
  ]);
  renderStoryMap(layer, current, null, null, { ...options, canvas, showRadar: true, showWater: false });
  assert.equal(output[0], output[1]);
  assert.equal(output[1], output[2]);
  assert.equal(output[15], 0);
  assert.equal(output[31], 255);
});
