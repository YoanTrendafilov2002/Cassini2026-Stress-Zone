import { MAX_RELEASE_M3S, mountReleasePanel } from './release-panel.mjs?v=1';
import { measureReleaseRoute } from './release-route.mjs';
import { compareTagusPerturbations, HORIZON_HOURS, TAGUS_REACHES } from './tagus-engine.mjs';
import { loadTagusRiverRoute } from './tagus-river-route.mjs';

const START_DAM = 'cedillo';
const OUTLET = 'almourol';
const DURATION_HOURS = 24;
const ATTENUATION_HOURS = 2;
const downstreamReaches = TAGUS_REACHES.slice(TAGUS_REACHES.findIndex(({ from }) => from === START_DAM));
const travelHours = downstreamReaches.reduce((total, { delayHours }) => total + delayHours, 0);

export function buildTagusReleaseRoute(reaches) {
  const coordinates = [];
  for (const { from, to } of downstreamReaches) {
    const points = reaches.get(`${from}/${to}`);
    if (!points || points.length < 2) throw new Error('A downstream Tagus reach is missing.');
    const join = coordinates.at(-1);
    if (join && (join[0] !== points[0][0] || join[1] !== points[0][1])) {
      throw new Error('The downstream Tagus reaches do not form a continuous route.');
    }
    coordinates.push(...points.slice(join ? 1 : 0));
  }
  return {
    coordinates,
    start: { name: 'Cedillo', coordinates: coordinates[0] },
    end: { name: 'Almourol', coordinates: coordinates.at(-1) },
  };
}

export function simulateTagusRelease({ releaseM3s, route }) {
  if (!Number.isFinite(releaseM3s) || releaseM3s < 0) throw new RangeError('Enter a finite extra release.');
  const { distanceKm } = measureReleaseRoute(route);
  const { alternative, ledger } = compareTagusPerturbations([
    { damId: START_DAM, delta: releaseM3s, start: 0, duration: DURATION_HOURS },
  ], { kHours: ATTENUATION_HOURS });
  const hourlyOutflow = alternative.nodes[OUTLET].outflow;
  return {
    releaseM3s, distanceKm, ledger,
    central: {
      travelHours,
      peakM3s: Math.max(...hourlyOutflow),
      series: hourlyOutflow.map((dischargeM3s, hour) => ({ hour, dischargeM3s })),
    },
  };
}

export async function mountTagusRelease(panel, { reaches, showReach, showLocal }) {
  const route = buildTagusReleaseRoute(reaches ?? await loadTagusRiverRoute());
  const simulation = simulateTagusRelease({ releaseM3s: MAX_RELEASE_M3S, route });
  return mountReleasePanel(panel, {
    key: 'tagus', riverName: 'Tagus', localName: 'Tagus', route, simulation,
    plotHours: HORIZON_HOURS,
    credit: ['Illustrative Lag and K routing', 'https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model'],
    method: 'The model routes a prescribed increase along Cedillo, Fratel, Belver, Tramagal and Almourol. It delays and spreads the added flow, keeping any volume still in transit in the balance. It uses illustrative Tagus timing and assumes downstream dams pass the increase through. Gauge-based travel times and individual dam operations have not been validated.',
    sources: [
      ['Tagus release and flow records · APA', 'https://apambiente.pt/destaque2/esclarecimento-apa-sobre-os-caudais-do-rio-tejo'],
      ['Tagus centreline · © OpenStreetMap contributors', 'https://www.openstreetmap.org/relation/2127463'],
    ],
    extraResult: 'The chart shows the first 48 hours of this scenario.',
  }, { showReach, showLocal });
}
