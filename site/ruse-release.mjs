import { MAX_RELEASE_M3S, mountReleasePanel } from './release-panel.mjs?v=1';
import { simulateRuseRelease } from './ruse-release-model.mjs?v=2';

export async function mountRuseRelease(panel, hooks) {
  const response = await fetch(new URL('./data/ruse/release-route.json', import.meta.url));
  if (!response.ok) throw new Error('The mapped Danube reach could not be loaded.');
  const route = await response.json();
  const simulation = simulateRuseRelease({ releaseM3s: MAX_RELEASE_M3S, route });
  const { central, envelope, durationHours } = simulation;
  const lagRange = `${Math.round(envelope.minTravelHours)}–${Math.round(envelope.maxTravelHours)} hours`;
  return mountReleasePanel(panel, {
    key: 'ruse', riverName: 'Danube', localName: 'Ruse–Giurgiu', route, simulation,
    plotHours: central.travelHours + durationHours + central.storageHours * 3,
    credit: ['EAEMDR daily discharge fit', 'https://www.appd-bg.org/pages-en?id=opendata'],
    method: 'The model delays and spreads the added flow while conserving its volume. It was fitted to 2024 Novo Selo and Ruse daily discharge, checked on 2025 daily readings, and extended along the channel to Iron Gate II and Giurgiu. Individual gate releases and hourly arrival times remain unverified.',
    sources: [
      ['USACE Lag and K method', 'https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model'],
      ['Danube centreline · © OpenStreetMap contributors', 'https://www.openstreetmap.org/relation/89652'],
    ],
    extraResult: `Similar gauge fits give a travel-time range of ${lagRange}.`,
  }, hooks);
}
