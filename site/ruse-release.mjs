import { simulateRuseRelease } from './ruse-release-model.mjs?v=1';

const MAX_RELEASE_M3S = 500;
const format = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const withUnit = (value, unit) => `${format.format(value)} ${unit}`;

export async function mountRuseRelease(panel, { showReach, showLocal }) {
  const response = await fetch(new URL('./data/ruse/release-route.json', import.meta.url));
  if (!response.ok) throw new Error('The mapped Danube reach could not be loaded.');
  const route = await response.json();
  const heading = panel.querySelector('h3');
  const status = panel.querySelector('[role="status"]');
  heading.insertAdjacentHTML('afterend', `
    <label for="ruse-release-rate" class="ruse-release-label">
      <span>Extra release at Iron Gate II</span>
      <output for="ruse-release-rate"></output>
    </label>
    <input id="ruse-release-rate" type="range" min="0" max="${MAX_RELEASE_M3S}" step="25" value="250">
    <p class="note ruse-release-note">Hold the extra flow for one day.</p>
    <figure class="ruse-release-chart">
      <figcaption>Modelled extra flow at Giurgiu</figcaption>
      <svg viewBox="0 0 280 64" role="img" aria-label="Routed increase in flow">
        <path class="ruse-plot-grid" d="M2 52H278 M2 29H278"></path>
        <path class="ruse-plot-lag" d=""></path>
        <path class="ruse-plot-flow" d=""></path>
      </svg>
      <div class="ruse-chart-axis" aria-hidden="true"><span>Release starts</span><span>Flow recedes</span></div>
      <a class="note ruse-fit-credit" href="https://www.appd-bg.org/pages-en?id=opendata" target="_blank" rel="noopener">EAEMDR daily discharge fit</a>
    </figure>
    <div class="ctl"><button type="button" id="ruse-release-map" aria-pressed="false">Show river reach</button></div>
    <details class="ruse-release-method">
      <summary>Routing and sources</summary>
      <p class="note" id="ruse-release-result"></p>
      <p class="note">The model delays and spreads the added flow while conserving its volume. It was fitted to 2024 Novo Selo and Ruse daily discharge, checked on 2025 daily readings, and extended along the channel to Iron Gate II and Giurgiu. Individual gate releases and hourly arrival times remain unverified.</p>
      <ul class="note">
        <li><a href="https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model" target="_blank" rel="noopener">USACE Lag and K method</a></li>
        <li><a href="https://www.openstreetmap.org/relation/89652" target="_blank" rel="noopener">Danube centreline · © OpenStreetMap contributors</a></li>
      </ul>
    </details>`);
  const input = panel.querySelector('#ruse-release-rate');
  const amount = panel.querySelector('output');
  const graph = panel.querySelector('svg');
  const trace = panel.querySelector('.ruse-plot-flow');
  const arrival = panel.querySelector('.ruse-plot-lag');
  const note = panel.querySelector('#ruse-release-result');
  const map = panel.querySelector('#ruse-release-map');
  let viewingReach = false;

  function draw() {
    const result = simulateRuseRelease({ releaseM3s: input.valueAsNumber, route });
    const { central, envelope, durationHours, distanceKm, releaseM3s } = result;
    const plotHours = central.travelHours + durationHours + central.storageHours * 3;
    const x = hour => 2 + hour / plotHours * 276;
    const y = flow => 52 - flow / MAX_RELEASE_M3S * 47;
    const peak = withUnit(central.peakM3s, 'm³/s');
    amount.textContent = withUnit(releaseM3s, 'm³/s');
    input.setAttribute('aria-valuetext', `${amount.textContent} of extra release`);

    const arrivalX = x(central.travelHours).toFixed(2);
    const points = central.series.filter(({ hour }) => hour + .5 >= central.travelHours && hour + .5 < plotHours);
    trace.setAttribute('d', `M2 52L${arrivalX} 52` + points.map(({ hour, dischargeM3s }) =>
      `L${x(hour + .5).toFixed(2)} ${y(dischargeM3s).toFixed(2)}`).join(''));
    arrival.setAttribute('d', releaseM3s ? `M${arrivalX} 5V52` : '');

    const arrivalHours = withUnit(central.travelHours, 'hours');
    const routeLength = withUnit(distanceKm, 'km');
    const summary = releaseM3s
      ? `Over ${routeLength}, the modelled increase begins after about ${arrivalHours} and peaks at about ${peak}. These are scenario estimates.`
      : `The extra release is zero. This model follows ${routeLength} of the Danube to Giurgiu.`;
    graph.setAttribute('aria-label', summary);
    const lagRange = `${format.format(envelope.minTravelHours)}–${format.format(envelope.maxTravelHours)} hours`;
    note.textContent = releaseM3s ? `${summary} Similar gauge fits give a travel-time range of ${lagRange}.` : summary;
  }

  function updateMapButton() {
    map.textContent = viewingReach ? 'Return to Ruse–Giurgiu' : 'Show river reach';
    map.setAttribute('aria-pressed', String(viewingReach));
  }

  input.addEventListener('input', draw);
  map.addEventListener('click', () => {
    viewingReach = !viewingReach;
    if (viewingReach) showReach(route);
    else showLocal();
    updateMapButton();
  });
  draw();
  status.remove();

  return {
    resetMapButton() {
      viewingReach = false;
      updateMapButton();
    },
  };
}
