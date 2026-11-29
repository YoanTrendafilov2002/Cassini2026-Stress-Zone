export const HORIZON_HOURS = 48;
export const SECONDS_PER_HOUR = 3600;
const CUBIC_METRES_PER_MILLION = 1e6;
const STORAGE_CORRECTION_SECONDS = 12 * SECONDS_PER_HOUR;
const MAX_HOURLY_RELEASE_ADJUSTMENT = Number.MAX_SAFE_INTEGER / SECONDS_PER_HOUR;

export const DAM_IDS = Object.freeze(['alcantara', 'cedillo', 'fratel', 'belver']);
export const NODE_IDS = Object.freeze([...DAM_IDS, 'tramagal', 'almourol']);
export const DEFAULT_EDITS = Object.freeze([
  Object.freeze({ damId: 'cedillo', delta: 60, start: 9, duration: 4 }),
  Object.freeze({ damId: 'fratel', delta: 55, start: 11, duration: 4 }),
]);

export const DAM_CONFIG = Object.freeze({
  alcantara: Object.freeze({ base: 100, target: 12e6, minimum: 2e6, maximum: 14e6, controlledCap: 220 }),
  cedillo: Object.freeze({ base: 120, target: 9e6, minimum: 2e6, maximum: 11e6, controlledCap: 240 }),
  fratel: Object.freeze({ base: 140, target: 8e6, minimum: 2e6, maximum: 10e6, controlledCap: 260 }),
  belver: Object.freeze({ base: 160, target: 6e6, minimum: 1e6, maximum: 8e6, controlledCap: 280 }),
});
export const MAX_CONTROLLED_RAMP = 80;
export const MAX_SPILL = 200;

export const TAGUS_REACHES = Object.freeze([
  Object.freeze({ from: 'alcantara', to: 'cedillo', delayHours: 1, base: 100 }),
  Object.freeze({ from: 'cedillo', to: 'fratel', delayHours: 2, base: 120 }),
  Object.freeze({ from: 'fratel', to: 'belver', delayHours: 3, base: 140 }),
  Object.freeze({ from: 'belver', to: 'tramagal', delayHours: 2, base: 160 }),
  Object.freeze({ from: 'tramagal', to: 'almourol', delayHours: 3, base: 180 }),
]);

const LOCAL_INFLOW = [100, 20, 20, 20, 20, 40];
const ALMOUROL_PULSE_START = 23;
const ALMOUROL_PULSE = [20, 50, 80, 50, 20];
const sum = (values) => values.reduce((total, value) => total + value, 0);
const WARM_REACH_FLOW = sum(TAGUS_REACHES.map((reach) => reach.base));
// Reserve integer precision across repeated hourly reach updates in the ledger.
const REACH_STORAGE_PRECISION_LIMIT = Number.MAX_SAFE_INTEGER / (HORIZON_HOURS * TAGUS_REACHES.length);

function hourlyEdits(edits) {
  if (!Array.isArray(edits)) throw new TypeError('Release edits must be an array.');
  const byDam = Object.fromEntries(DAM_IDS.map((id) => [id, Array(HORIZON_HOURS).fill(0)]));

  for (const edit of edits) {
    if (!edit || !DAM_IDS.includes(edit.damId)) {
      throw new RangeError('Choose a dam in the Tagus scenario.');
    }
    const { damId, delta, start, duration } = edit;
    if (!Number.isFinite(delta) || !Number.isInteger(start) || !Number.isInteger(duration) ||
        start < 0 || duration < 1 || start + duration > HORIZON_HOURS) {
      throw new RangeError('An edit requires a finite rate and a whole-hour window within hours 0–47.');
    }

    if (Math.abs(delta) > MAX_HOURLY_RELEASE_ADJUSTMENT) {
      throw new RangeError('Release adjustment exceeds numeric precision for an hourly volume.');
    }
    for (let hour = start; hour < start + duration; hour++) {
      const adjustment = byDam[damId][hour] + delta;
      if (Math.abs(adjustment) > MAX_HOURLY_RELEASE_ADJUSTMENT) {
        throw new RangeError('Combined release adjustment exceeds numeric precision for an hourly volume.');
      }
      byDam[damId][hour] = adjustment;
    }
  }
  return byDam;
}

function spillAndRelease(damId, hour, storage, inflow, previous, delta, warn) {
  const { base, target, minimum, maximum, controlledCap } = DAM_CONFIG[damId];
  const requested = base + (storage - target) / STORAGE_CORRECTION_SECONDS + delta;
  const available = storage + inflow * SECONDS_PER_HOUR;
  const reserveLimit = Math.max(0, (available - minimum) / SECONDS_PER_HOUR);
  const rampLower = Math.max(0, previous - MAX_CONTROLLED_RAMP);
  const rampUpper = previous + MAX_CONTROLLED_RAMP;
  const physicalMax = Math.min(controlledCap, reserveLimit);
  const controlled = Math.min(physicalMax, Math.max(rampLower, Math.min(rampUpper, requested)));

  if (requested > controlledCap || requested < 0) {
    warn(damId, hour, 'controlled_limit', 'Requested controlled outflow is outside the exercise bounds.');
  }
  if (requested > rampUpper || requested < rampLower) {
    warn(damId, hour, 'ramp_limit', 'Requested change exceeds the hourly controlled-release ramp.');
  }
  if (physicalMax < rampLower) {
    warn(damId, hour, 'ramp_reserve_conflict', 'Reserve takes priority over the minimum allowed by the ramp.', 'error');
  } else if (reserveLimit < Math.min(controlledCap, Math.max(rampLower, Math.min(rampUpper, requested)))) {
    warn(damId, hour, 'reserve_limit', 'Controlled outflow is limited by the minimum storage reserve.');
  }

  const afterControlled = available - controlled * SECONDS_PER_HOUR;
  const requiredSpill = Math.max(0, (afterControlled - maximum) / SECONDS_PER_HOUR);
  const spill = Math.min(MAX_SPILL, requiredSpill);
  const endStorage = afterControlled - spill * SECONDS_PER_HOUR;
  if (spill > 0) {
    warn(damId, hour, 'spill_active', 'Exercise spillway is passing water above the storage ceiling.');
  }
  if (requiredSpill > MAX_SPILL) {
    warn(damId, hour, 'spill_cap', 'Spill capacity is exhausted. Storage remains above the exercise ceiling.', 'error');
  }
  if (endStorage < minimum - 1e-7) {
    const remaining = (endStorage / CUBIC_METRES_PER_MILLION).toFixed(3);
    warn(damId, hour, 'reserve_breach', 'Storage falls below reserve at ' + remaining + ' million m³.', 'error');
  }

  return { requested, controlled, spill, endStorage };
}

function makeReach(reach, kSeconds) {
  const queue = Array(reach.delayHours).fill(reach.base * SECONDS_PER_HOUR);
  const cell = reach.base * kSeconds;
  return {
    reach,
    queue,
    cell,
    initialQueue: sum(queue),
    initialCell: cell,
    inflowVolume: 0,
    outflowVolume: 0,
  };
}

function routeInterval(state, discharge, kSeconds, fraction) {
  const inflowVolume = discharge * SECONDS_PER_HOUR;
  const arrivingVolume = state.queue.shift();
  state.queue.push(inflowVolume);

  // Integrate dS/dt = I − S/K exactly over an hour of constant mean inflow.
  const targetStorage = (arrivingVolume / SECONDS_PER_HOUR) * kSeconds;
  const change = fraction * (targetStorage - state.cell);
  state.cell += change;
  const outflowVolume = arrivingVolume - change;
  state.inflowVolume += inflowVolume;
  state.outflowVolume += outflowVolume;
  return outflowVolume / SECONDS_PER_HOUR;
}

function reachLedger(state) {
  const finalQueue = sum(state.queue);
  const finalCell = state.cell;
  const initialStorage = state.initialQueue + state.initialCell;
  const finalStorage = finalQueue + finalCell;
  return {
    from: state.reach.from,
    to: state.reach.to,
    initialQueue: state.initialQueue,
    initialCell: state.initialCell,
    finalQueue,
    finalCell,
    initialStorage,
    finalStorage,
    inflow: state.inflowVolume,
    outflow: state.outflowVolume,
    residual: initialStorage + state.inflowVolume - finalStorage - state.outflowVolume,
  };
}

function makeNode(id) {
  const node = { inflow: [], outflow: [], peakFlow: -Infinity, peakHour: 0 };
  if (DAM_IDS.includes(id)) {
    node.storage = [DAM_CONFIG[id].target];
    node.requested = [];
    node.controlled = [];
    node.spill = [];
  }
  return node;
}

export function simulateTagus(edits = [], { kHours = 2 } = {}) {
  const kSeconds = kHours * SECONDS_PER_HOUR;
  if (!Number.isFinite(kHours) || !Number.isFinite(kSeconds) || kHours <= 0) {
    throw new RangeError('Reach attenuation K must be finite and positive.');
  }
  if (kSeconds * WARM_REACH_FLOW > REACH_STORAGE_PRECISION_LIMIT) {
    throw new RangeError('Reach attenuation K exceeds numeric precision for the water balance.');
  }
  const controls = hourlyEdits(edits);
  const fraction = -Math.expm1(-SECONDS_PER_HOUR / kSeconds);
  const nodes = Object.fromEntries(NODE_IDS.map((id) => [id, makeNode(id)]));
  const reaches = TAGUS_REACHES.map((reach) => makeReach(reach, kSeconds));
  const warnings = [];
  const warn = (damId, hour, code, message, severity = 'warning') => {
    warnings.push({ damId, hour, code, message, severity });
  };

  let externalInflow = 0;
  let outflowVolume = 0;

  for (let hour = 0; hour < HORIZON_HOURS; hour++) {
    let routed = 0;

    for (let index = 0; index < NODE_IDS.length; index++) {
      const id = NODE_IDS[index];
      const node = nodes[id];
      const pulse = id === 'almourol' ? (ALMOUROL_PULSE[hour - ALMOUROL_PULSE_START] ?? 0) : 0;
      const local = LOCAL_INFLOW[index] + pulse;
      const inflow = routed + local;
      externalInflow += local * SECONDS_PER_HOUR;

      let outflow = inflow;
      if (node.storage) {
        const previous = hour === 0 ? DAM_CONFIG[id].base : node.controlled[hour - 1];
        const result = spillAndRelease(id, hour, node.storage[hour], inflow, previous, controls[id][hour], warn);
        node.requested.push(result.requested);
        node.controlled.push(result.controlled);
        node.spill.push(result.spill);
        node.storage.push(result.endStorage);
        outflow = result.controlled + result.spill;
      }

      node.inflow.push(inflow);
      node.outflow.push(outflow);
      if (outflow > node.peakFlow) {
        node.peakFlow = outflow;
        node.peakHour = hour;
      }

      if (index < reaches.length) {
        routed = routeInterval(reaches[index], outflow, kSeconds, fraction);
      } else {
        outflowVolume += outflow * SECONDS_PER_HOUR;
      }
    }
  }

  for (const id of DAM_IDS) {
    nodes[id].endStorage = nodes[id].storage[HORIZON_HOURS];
  }

  const initialReservoirStorage = sum(DAM_IDS.map((id) => nodes[id].storage[0]));
  const finalReservoirStorage = sum(DAM_IDS.map((id) => nodes[id].endStorage));
  const edges = reaches.map(reachLedger);
  const initialReachStorage = sum(edges.map((edge) => edge.initialStorage));
  const finalReachStorage = sum(edges.map((edge) => edge.finalStorage));
  const initialStorage = initialReservoirStorage + initialReachStorage;
  const finalStorage = finalReservoirStorage + finalReachStorage;
  return {
    nodes,
    warnings,
    ledger: {
      initialStorage,
      finalStorage,
      initialReservoirStorage,
      finalReservoirStorage,
      initialReachStorage,
      finalReachStorage,
      externalInflow,
      outflow: outflowVolume,
      residual: initialStorage + externalInflow - finalStorage - outflowVolume,
      edges,
    },
  };
}

export function compareTagus(edits = DEFAULT_EDITS, options) {
  return {
    baseline: simulateTagus([], options),
    alternative: simulateTagus(edits, options),
  };
}

export function compareTagusPerturbations(edits, { kHours = 2 } = {}) {
  if (![1, 2, 4].includes(kHours)) throw new RangeError('Choose a reach attenuation of 1, 2 or 4 hours.');
  const controls = hourlyEdits(edits);
  const kSeconds = kHours * SECONDS_PER_HOUR;
  const maxImposedVolume = sum(Object.values(controls).flat().map(value => Math.abs(value) * SECONDS_PER_HOUR));
  if (maxImposedVolume > REACH_STORAGE_PRECISION_LIMIT) {
    throw new RangeError('Combined changes exceed numeric precision for the reach balance.');
  }
  const fraction = -Math.expm1(-SECONDS_PER_HOUR / kSeconds);
  const reaches = TAGUS_REACHES.map(reach => makeReach({ ...reach, base: 0 }, kSeconds));
  const baseline = { nodes: Object.fromEntries(NODE_IDS.map(id => [id, {
    inflow: Array(HORIZON_HOURS).fill(0), outflow: Array(HORIZON_HOURS).fill(0),
  }])) };
  const alternative = { nodes: Object.fromEntries(NODE_IDS.map(id => [id, { inflow: [], outflow: [] }])) };
  let imposedVolume = 0;
  let downstreamVolume = 0;

  // Only signed changes enter here. Dams pass through the routed changes from
  // upstream and add their own edits. Their actual controls and storage are unknown.
  for (let hour = 0; hour < HORIZON_HOURS; hour++) {
    let arrival = 0;
    for (const [index, id] of NODE_IDS.entries()) {
      const local = controls[id]?.[hour] ?? 0;
      const departure = arrival + local;
      const node = alternative.nodes[id];
      node.inflow.push(arrival);
      node.outflow.push(departure);
      imposedVolume += local * SECONDS_PER_HOUR;
      if (index < reaches.length) arrival = routeInterval(reaches[index], departure, kSeconds, fraction);
      else downstreamVolume += departure * SECONDS_PER_HOUR;
    }
  }

  const reachesVolume = sum(reaches.map(state => reachLedger(state).finalStorage));
  return { baseline, alternative, ledger: { imposedVolume, downstreamVolume, reachesVolume,
    residual: imposedVolume - downstreamVolume - reachesVolume } };
}
