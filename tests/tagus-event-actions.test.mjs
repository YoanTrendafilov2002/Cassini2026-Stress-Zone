import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareTagusPerturbations } from '../site/tagus-engine.mjs';
import { EVENT_ALMOUROL_HOUR, EVENT_PRESETS, eventFlowEvidence, eventHourLabel } from '../site/tagus-event-actions.mjs';

const archive = JSON.parse(readFileSync(new URL('../site/data/tagus/archive.json', import.meta.url), 'utf8'));

test('signed edits are local until the next reach delay elapses and conserve change volume', () => {
  const edit = { damId: 'cedillo', delta: -100, start: 14, duration: 4 };
  const { baseline, alternative, ledger } = compareTagusPerturbations([edit]);
  assert.equal(baseline.nodes.cedillo.outflow[14], 0);
  assert.equal(alternative.nodes.alcantara.outflow[14], 0);
  assert.equal(alternative.nodes.cedillo.outflow[14], -100);
  assert.equal(alternative.nodes.fratel.inflow[15], 0);
  assert.ok(alternative.nodes.fratel.inflow[16] < 0);
  assert.equal(alternative.nodes.fratel.inflow[16], alternative.nodes.fratel.outflow[16]);
  assert.equal(alternative.nodes.fratel.storage, undefined);
  assert.equal(ledger.imposedVolume, -1_440_000);
  assert.ok(Math.abs(ledger.residual) < 1e-7);
});

test('action timing changes the modelled perturbation at the archived crest', () => {
  const compareAtCrest = name => compareTagusPerturbations(EVENT_PRESETS[name]).alternative.nodes.almourol.outflow[EVENT_ALMOUROL_HOUR];
  assert.equal(compareAtCrest('simultaneous').toFixed(2), '-27.23');
  assert.equal(compareAtCrest('staggered').toFixed(2), '-2.37');
  assert.equal(compareAtCrest('increase'), -compareAtCrest('simultaneous'));
  const late = compareTagusPerturbations([{ damId: 'cedillo', delta: 100, start: 47, duration: 1 }]);
  assert.equal(late.ledger.downstreamVolume, 0);
  assert.equal(late.ledger.reachesVolume, 360_000);
});

test('event evidence keeps exact archive samples, spot reports, and daily means distinct', () => {
  assert.equal(eventHourLabel(EVENT_ALMOUROL_HOUR), '6 Feb, 01:00–02:00 UTC');
  assert.equal(eventHourLabel(47), '6 Feb, 23:00–7 Feb, 00:00 UTC');
  const crest = eventFlowEvidence(archive, EVENT_ALMOUROL_HOUR);
  assert.equal(crest.almourol.value, 8104.6226);
  assert.equal(crest.almourol.availableAt, null);
  assert.equal(crest.cedillo.precision, 'day');
  assert.equal(crest.belver, undefined);
  assert.equal(crest.tramagal, undefined);
  assert.equal(eventFlowEvidence(archive, 13).fratel.precision, 'spot');
  assert.equal(eventFlowEvidence(archive, 14).fratel, undefined);
});
