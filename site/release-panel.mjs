import { escapeHtml as html } from './tagus-charts.mjs';

export const MAX_RELEASE_M3S = 500;
const format = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const withUnit = (number, unit) => `${format.format(number)} ${unit}`;
const link = ([label, url]) => `<a href="${html(url)}" target="_blank" rel="noopener">${html(label)}</a>`;

export function mountReleasePanel(panel, {
  key, riverName, localName, route, simulation, plotHours, credit, method, sources, extraResult = '',
}, { showReach, showLocal }) {
  const id = `${key}-release`;
  const heading = panel.querySelector('h3');
  const status = panel.querySelector('[role="status"]');
  const { central, distanceKm } = simulation;
  panel.classList.add('release-panel', 'site');
  heading.insertAdjacentHTML('afterend', `
    <label for="${id}-rate" class="release-label">
      <span id="${id}-label">Extra release at ${html(route.start.name)}</span>
      <output for="${id}-rate"></output>
    </label>
    <input id="${id}-rate" type="range" min="0" max="${MAX_RELEASE_M3S}" step="25" value="250" aria-labelledby="${id}-label">
    <p class="note release-note">Hold the extra flow for one day.</p>
    <figure class="release-chart">
      <figcaption>Modelled extra flow at ${html(route.end.name)}</figcaption>
      <svg viewBox="0 0 280 64" role="img" aria-label="Routed increase in flow">
        <path class="release-plot-grid" d="M2 52H278 M2 29H278"></path>
        <path class="release-plot-lag" d=""></path>
        <path class="release-plot-flow" d=""></path>
      </svg>
      <div class="release-chart-axis" aria-hidden="true"><span>Release starts</span><span>Flow recedes</span></div>
      <p class="note release-fit-credit">${link(credit)}</p>
    </figure>
    <div class="ctl"><button type="button" id="${id}-map" aria-pressed="false">Show river reach</button></div>
    <details class="release-method">
      <summary>Routing and sources</summary>
      <p class="note" id="${id}-result"></p>
      <p class="note">${html(method)}</p>
      <ul class="note">${sources.map(source => `<li>${link(source)}</li>`).join('')}</ul>
    </details>`);
  const input = panel.querySelector(`#${id}-rate`);
  const amount = panel.querySelector('output');
  const graph = panel.querySelector('svg');
  const trace = panel.querySelector('.release-plot-flow');
  const arrival = panel.querySelector('.release-plot-lag');
  const note = panel.querySelector(`#${id}-result`);
  const map = panel.querySelector(`#${id}-map`);
  const x = hour => 2 + hour / plotHours * 276;
  const arrivalX = x(central.travelHours).toFixed(2);
  const points = central.series.filter(({ hour }) => hour + .5 >= central.travelHours && hour + .5 < plotHours)
    .map(({ hour, dischargeM3s }) => [x(hour + .5).toFixed(2), dischargeM3s / simulation.releaseM3s]);
  let viewingReach = false;

  function draw() {
    const releaseM3s = input.valueAsNumber;
    const peak = withUnit(central.peakM3s * releaseM3s / simulation.releaseM3s, 'm³/s');
    amount.textContent = withUnit(releaseM3s, 'm³/s');
    input.setAttribute('aria-valuetext', `${amount.textContent} of extra release`);
    const heightScale = releaseM3s * 47 / MAX_RELEASE_M3S;
    trace.setAttribute('d', `M2 52L${arrivalX} 52` + points.map(([x, flow]) =>
      `L${x} ${(52 - flow * heightScale).toFixed(2)}`).join(''));
    arrival.setAttribute('d', releaseM3s ? `M${arrivalX} 5V52` : '');

    const arrivalHours = withUnit(central.travelHours, 'hours');
    const routeLength = withUnit(distanceKm, 'km');
    const summary = releaseM3s
      ? `Over ${routeLength}, the modelled increase begins after about ${arrivalHours} and peaks at about ${peak}. These are scenario estimates.`
      : `The extra release is zero. This model follows ${routeLength} of the ${riverName} to ${route.end.name}.`;
    graph.setAttribute('aria-label', summary);
    note.textContent = releaseM3s && extraResult ? `${summary} ${extraResult}` : summary;
  }

  function updateMapButton() {
    map.textContent = viewingReach ? `Return to ${localName}` : 'Show river reach';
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
  status?.remove();

  return {
    resetMapButton() {
      viewingReach = false;
      updateMapButton();
    },
  };
}
