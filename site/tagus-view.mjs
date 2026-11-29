import { DAY, HOUR, allowedRecords, chartPosition, formatAge, formatDay, formatTime, instant, observedFrameAt, validateArchive } from './tagus-archive.mjs';
import { escapeHtml as html, lineChart, numeric } from './tagus-charts.mjs';
import { mountTagusStory } from './tagus-story-view.mjs?v=case-boards-1';
import {
  compareTagus, compareTagusPerturbations, DAM_CONFIG, DAM_IDS, DEFAULT_EDITS, HORIZON_HOURS,
  MAX_CONTROLLED_RAMP, MAX_SPILL, SECONDS_PER_HOUR,
} from './tagus-engine.mjs?v=river-actions-2';
import {
  EVENT_START, EVENT_WARNING_HOUR, EVENT_ALMOUROL_HOUR, EVENT_PRESETS,
  eventFlowEvidence, eventHourLabel, eventHourStart,
} from './tagus-event-actions.mjs';

const VOLUME_SCALE = 1e6;
const IMPACT_THRESHOLD = 0.1;
const PLAYBACK_STEP_MS = 800;
const FULL_EVENT = '1–8 February 2026';
const SENSOR_OPTIONS = ['Sentinel-1', 'Sentinel-2', 'ICEYE', 'Copernicus EMS · Sentinel-1'];
const EVIDENCE_VIEWS = [['station', 'Station readings'], ['flows', 'Corridor flows'], ['satellite', 'Satellite evidence'],
  ['story', 'Sentinel-1 story'], ['events', 'Event log']];
const SCENARIO_MODES = [['compare', 'Compare'], ['base', 'Baseline'], ['alternative', 'Alternative'], ['change', 'Change']];
const EMPTY_SCENARIO = 'Select one or more dams, set the release changes, and run the comparison.';
const SIMULATION_CONTEXTS = [['training', 'Training'], ['event-action', 'February event actions']];
const scenarioFields = ['edits', 'kHours', 'result', 'changeView', 'resultMetric', 'scenarioHour'];
const METHOD_URLS = [
  ['Lower Tagus scenario study', 'https://nhess.copernicus.org/articles/24/609/2024/'],
  ['HEC‑ResSim operating rules', 'https://www.hec.usace.army.mil/confluence/ResSimDocs/rs4um/reservoir-operations/reservoir-operations-the-rules'],
  ['HEC‑HMS Lag and K', 'https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/channel-flow/lag-and-k-model'],
];

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.href : '';
  } catch {
    return '';
  }
}

function link(label, url) {
  const href = safeUrl(url);
  return href ? `<a href="${html(href)}" target="_blank" rel="noopener noreferrer">${html(label)}</a>` : html(label);
}

function sourceLink(archive, sourceId) {
  const source = archive.sources[sourceId];
  if (!source) return 'Source details unavailable';
  return link(source.name, source.url) +
    (source.attribution ? ' · ' + html(source.attribution) : '') +
    (source.termsUrl ? ' · ' + link('Reuse terms', source.termsUrl) : '');
}

function metrics(entries) {
  return `<dl class="kpis tagus-metrics">${entries.map(([label, value]) =>
    `<div><dt>${html(label)}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>`;
}

const cubic = value => numeric(value, 3) + ' Mm³';
const flow = value => numeric(value, 2) + ' m³/s';
const signed = (value, digits = 2) => (value > 0 ? '+' : '') + numeric(value, digits);
const signedRate = value => signed(Math.abs(value) < .005 ? 0 : value) + ' m³/s';
const localImage = image => typeof image === 'string' && /^data\/tagus\/[A-Za-z0-9_.-]+\.png$/.test(image) ? image : '';
const hourInterval = hour => `${hour}–${hour + 1}`;

function firstChangedHour(baseline, alternative) {
  const hour = alternative.findIndex((value, index) => Math.abs(value - baseline[index]) >= IMPACT_THRESHOLD);
  return hour === -1 ? null : hour;
}

function firstScenarioImpact(asset, baseline, alternative) {
  const firstInflowHour = firstChangedHour(baseline.inflow, alternative.inflow);
  const firstOutflowHour = firstChangedHour(baseline.outflow, alternative.outflow);
  const firstImpactHour = Math.min(firstInflowHour ?? Infinity, firstOutflowHour ?? Infinity);
  const impactQuantity = asset.kind === 'gauge' ? 'River discharge' :
    firstInflowHour === firstOutflowHour ? 'Inflow and outflow' :
    firstInflowHour === firstImpactHour ? 'Inflow' : 'Outflow';
  return { firstInflowHour, firstOutflowHour,
    firstImpactHour: Number.isFinite(firstImpactHour) ? firstImpactHour : null,
    impactQuantity: Number.isFinite(firstImpactHour) ? impactQuantity : null };
}

function eventTime(record) {
  return chartPosition(record.time) ?? Infinity;
}

function eventReadingLabel(reading) {
  if (!reading) return 'Archive · no sample at this hour';
  const kind = reading.precision === 'day' ? 'Daily mean' : reading.precision === 'spot' ? 'Reported spot' : 'Hourly sample';
  return `${kind} · ${numeric(reading.value)} ${reading.unit}`;
}

function mostRecent(points, cutoff, sourceClock) {
  if (sourceClock) return null;
  return points.reduce((latest, point) => {
    const time = chartPosition(point.time);
    return time !== null && time <= cutoff && (!latest || time >= chartPosition(latest.time)) ? point : latest;
  }, null);
}

export async function loadTagusArchive() {
  const response = await fetch(new URL('./data/tagus/archive.json', import.meta.url));
  if (!response.ok) throw new Error(`Archive request returned HTTP ${response.status}.`);
  return validateArchive(await response.json());
}

export function mountTagus(panel, archive, hooks = {}, detail = null) {
  const windowStart = instant(archive.start);
  const windowEnd = instant(archive.end);
  const windowSeconds = Math.round((windowEnd - windowStart) / 1000);
  const archiveMarks = Array.from({ length: Math.ceil((windowEnd - windowStart) / DAY) }, (_, index) => ({
    value: index * DAY / 1000, label: index % 2 === 0 ? formatDay(windowStart + index * DAY) : '',
  })).concat([{ value: (instant('2026-02-05T14:00:00Z') - windowStart) / 1000, event: true },
    { value: (instant('2026-02-06T01:00:00Z') - windowStart) / 1000, event: true }]);
  const scenarioMarks = Array.from({ length: HORIZON_HOURS / 6 }, (_, index) => ({
    value: index * 6, label: index % 2 === 0 ? `${index * 6} h` : '',
  }));
  const initialCutoff = instant(archive.defaultTime);
  const checkpoints = [
    [archive.start, 'Start of replay'],
    ['2026-02-05T14:00:00Z', 'ANEPC warning · 5 Feb'],
    ['2026-02-05T18:40:12Z', 'Belver archive · 5 Feb'],
    ['2026-02-06T01:00:00Z', 'Almourol peak · 6 Feb'],
    [archive.end, 'End of replay'],
  ];
  const state = {
    selected: 'cedillo',
    tab: 'replay',
    replayMode: 'archive',
    evidence: 'station',
    cutoff: initialCutoff,
    seriesByAsset: new Map(),
    sensor: 'Sentinel-1',
    imageryVisible: true,
    simulationContext: 'training',
    detailedSimulation: false,
    edits: new Map(),
    kHours: 2,
    result: null,
    changeView: 'compare',
    resultMetric: 'outflow',
    scenarioHour: 0,
  };
  const savedScenarios = new Map();
  const showingEvent = () => state.simulationContext === 'event-action';
  const byId = new Map(archive.assets.map(asset => [asset.id, asset]));
  const element = id => panel.querySelector('#' + id);
  let renderedFrame = null;
  let storyFrame = null;
  let frameRequested = false;
  let drawScenarioChart = null;
  let playbackTimer = null;
  const settlements = detail?.settlements ?? [];
  const initialPlace = settlements.find(place => place.id === 'abrantes') ?? settlements[0];
  let localRequest = 0;

  panel.innerHTML = `
    <header class="tagus-heading card site">
      <div class="tagus-case-head">
        <span class="tagus-eyebrow">Case · February 2026 flood</span>
        <button type="button" class="x" data-action="close" aria-label="Close Tagus view">×</button>
      </div>
      <h1 class="big">Tagus–Tejo</h1>
      <div class="note">Spain · Portugal · ${FULL_EVENT}</div>
      <div id="tagus-case-reading" hidden></div>
    </header>
    ${initialPlace ? `<section class="tagus-section card tagus-local-sites" aria-labelledby="tagus-local-title">
      <div class="tagus-section-head"><h2 id="tagus-local-title">3D map detail</h2></div>
      <div class="tagus-local-controls"><label for="tagus-local-place">Mapped town</label>
        <select id="tagus-local-place">${settlements.map(place =>
          `<option value="${html(place.id)}"${place.id === initialPlace.id ? ' selected' : ''}>${html(place.name)}${place.country ? ' · ' + html(place.country) : ''}</option>`).join('')}</select>
        <button type="button" id="tagus-local-focus" data-action="focus-local" disabled>View buildings</button>
      </div>
      <p class="tagus-caption" id="tagus-local-status" role="status">Select a town to see its terrain and buildings.</p>
      <details class="tagus-details"><summary>Map sources</summary>
        <p class="tagus-note">Mapped building footprints with source heights where available and estimated heights elsewhere. The terrain and buildings provide geographic context for the dated flood evidence.</p>
        <p class="tagus-note">${link(detail.source?.attribution || 'Overture Maps and OpenStreetMap contributors', detail.source?.attributionUrl || 'https://docs.overturemaps.org/attribution/')} ·
          ${link('Mapzen terrain tiles with Copernicus EU-DEM', 'https://registry.opendata.aws/terrain-tiles/')} ·
          ${link('Water occurrence · EC JRC/Google', 'https://global-surface-water.appspot.com/')}</p>
      </details>
    </section>` : ''}
    <section class="tagus-section card tagus-connected" aria-labelledby="tagus-connected-title">
      <div class="tagus-section-head"><h2 id="tagus-connected-title">Connected</h2>
        <button type="button" class="tagus-link-button" data-action="fit">Fit river on map</button></div>
      <div id="tagus-site"></div>
      <ol id="tagus-chain" class="tagus-chain" aria-label="River sites in the direction of flow"></ol>
    </section>
    <div id="tagus-replay">
      <nav class="card rep tagus-evidence-nav" aria-label="Replay evidence">
        <h3>Replay evidence</h3>
        <div class="seg">
          ${EVIDENCE_VIEWS.map(([id, label]) => `<button type="button" data-evidence="${id}" aria-pressed="${id === 'station'}" aria-controls="tagus-evidence-${id}">
            <span>${label}</span><small id="tagus-${id}-status"></small></button>`).join('')}
        </div>
      </nav>
      <section class="tagus-section card" id="tagus-replay-clock" aria-labelledby="tagus-event-title">
        <div class="tagus-section-head"><h2 id="tagus-event-title">February 2026 flood</h2><span class="tagus-date">${FULL_EVENT}</span></div>
        <div class="tagus-switch seg" aria-label="Replay evidence mode">
          <button type="button" data-mode="archive" aria-pressed="true">Retrospective</button>
          <button type="button" data-mode="known" aria-pressed="false">Known at the time</button>
        </div>
        <p id="tagus-mode-note" class="tagus-note"></p>
        <div class="tagus-slider">
          <div class="tagus-slider-head"><label for="tagus-clock">Replay time</label><output id="tagus-clock-out" for="tagus-clock"></output></div>
          <input type="range" id="tagus-clock" min="0" max="${windowSeconds}" step="1" value="${(initialCutoff - windowStart) / 1000}">
          <div class="tagus-slider-buttons">
            <button type="button" data-move="-1" aria-label="Move replay back one hour">−1 h</button>
            <button type="button" data-move="1" aria-label="Move replay forward one hour">+1 h</button>
            <label for="tagus-checkpoint">Jump to
              <select id="tagus-checkpoint"></select>
            </label>
          </div>
        </div>
      </section>
      <div id="tagus-evidence-station"><section class="tagus-section card tagus-evidence-panel" id="tagus-observations" aria-label="Station observations"></section></div>
      <section class="tagus-section card tagus-evidence-panel" id="tagus-evidence-flows" aria-labelledby="tagus-flow-readings-title" hidden>
        <div class="tagus-section-head"><h2 id="tagus-flow-readings-title">Archived releases and discharge</h2></div>
        <p class="tagus-note">Daily summaries appear on their reporting date. Hourly and spot readings appear at or before the cursor.</p>
        <div id="tagus-flow-readings"></div>
      </section>
      <section class="tagus-section card tagus-evidence-panel" id="tagus-evidence-satellite" aria-labelledby="tagus-imagery-title" hidden>
        <div class="tagus-section-head"><h2 id="tagus-imagery-title">Satellite evidence</h2>
          <label class="tagus-check"><input id="tagus-show-image" type="checkbox" checked> Map overlay</label>
        </div>
        <label class="tagus-field" for="tagus-sensor">Satellite product
          <select id="tagus-sensor">${[...new Set([...SENSOR_OPTIONS, ...archive.imagery.map(frame => frame.sensor)])]
            .filter(sensor => archive.imagery.some(frame => frame.sensor === sensor))
            .map(sensor => `<option value="${html(sensor)}">${html(sensor)}${sensor === 'Sentinel-1' ? ' · GFM' : ''}</option>`).join('')}</select>
        </label>
        <div id="tagus-imagery"></div>
        <button type="button" class="tagus-link-button" data-evidence="story" data-story-shortcut>Open the Sentinel-1 flood story →</button>
      </section>
      <section class="tagus-section card tagus-evidence-panel" id="tagus-evidence-story" aria-label="Sentinel-1 flood story" hidden></section>
      <div id="tagus-evidence-events" hidden>
        <section class="tagus-section card tagus-evidence-panel" id="tagus-timeline" aria-labelledby="tagus-timeline-title">
          <div class="tagus-section-head"><h2 id="tagus-timeline-title">Event log</h2><span class="tagus-date" id="tagus-event-count"></span></div>
          <div id="tagus-events"></div>
        </section>
      </div>
      <section class="tagus-section card tagus-review">
        <div class="tagus-section-head"><h2>Historical release comparison</h2><span class="badge">Needs review</span></div>
        <p>Event-matched total outflows, reservoir storage, operating limits, and lateral flows are incomplete. These records support replay and provenance checks. Release effects require calibrated routing and validation against a separate event.</p>
        <button type="button" class="tagus-link-button" data-open-event>Explore February event actions →</button>
      </section>
    </div>
    <div id="tagus-simulate" hidden>
      <section class="tagus-section card tagus-training" id="tagus-simulation-controls" hidden>
        <div class="tagus-section-head"><h2>Release changes</h2><span class="badge" id="tagus-simulation-badge">Synthetic training</span></div>
        <div class="tagus-switch seg" aria-label="Simulation context">${SIMULATION_CONTEXTS.map(([id, name]) =>
          `<button type="button" data-simulation="${id}" aria-pressed="${state.simulationContext === id}">${name}</button>`).join('')}</div>
        <div class="tagus-switch seg" aria-label="Level of detail">
          <button type="button" data-simulation-detail="basic" aria-pressed="true">Basic</button>
          <button type="button" data-simulation-detail="detailed" aria-pressed="false" aria-controls="tagus-advanced-controls">Detailed</button>
        </div>
        <p class="tagus-note" id="tagus-training-note">Use scenario hours and illustrative inputs. The run compares timing, river flow and reservoir storage under shared starting conditions.</p>
        <p class="tagus-note" id="tagus-event-action-note" hidden>Compare hypothetical release changes alongside the 5–6 February 2026 archive. The exercise applies illustrative travel times and attenuation, with pass-through at downstream dams. Historical operations require verified storage, releases, tributary inflows and operating limits.</p>
        <div class="tagus-selection" id="tagus-select-dams"></div>
        <div class="tagus-actions acts"><button type="button" data-action="preset">Load Cedillo + Fratel example</button>
          <button type="button" data-event-preset="simultaneous" hidden>Reduce together</button>
          <button type="button" data-event-preset="staggered" hidden>Stagger reductions</button>
          <button type="button" data-event-preset="increase" hidden>Increase together</button>
          <button type="button" data-action="clear-edits">Clear</button></div>
        <form id="tagus-run-form">
          <p id="tagus-basic-plan" class="tagus-caption"></p>
          <div id="tagus-advanced-controls" hidden>
            <div id="tagus-edits"></div>
            <label class="tagus-field" for="tagus-k">Reach attenuation time
              <select id="tagus-k"><option value="1">K = 1 h</option><option value="2" selected>K = 2 h</option><option value="4">K = 4 h</option></select>
            </label>
          </div>
          <button type="submit" id="tagus-run" class="btn pri tagus-run">Simulate releases</button>
          <p id="tagus-run-error" class="tagus-error" role="alert" hidden></p>
        </form>
      </section>
      <section class="tagus-section card tagus-scenario-cursor" id="tagus-release-summary" aria-labelledby="tagus-release-title" hidden>
        <div class="tagus-section-head"><h2 id="tagus-release-title">Releases along the river</h2><span class="badge" id="tagus-release-badge">Synthetic</span></div>
        <div class="tagus-switch seg" id="tagus-result-display" aria-label="Scenario display">${SCENARIO_MODES.map(([id, name]) =>
          `<button type="button" data-change="${id}" aria-pressed="${state.changeView === id}">${name}</button>`).join('')}</div>
        <div class="tagus-slider-head"><label for="tagus-scenario-hour" id="tagus-scenario-label">Scenario hour</label><output for="tagus-scenario-hour" id="tagus-scenario-out" aria-live="off"></output></div>
        <div class="tagus-scenario-playback">
          <button type="button" id="tagus-scenario-play" data-action="play-scenario" aria-label="Play scenario">Play</button>
          <input type="range" id="tagus-scenario-hour" min="0" max="${HORIZON_HOURS - 1}" step="1" value="0">
          <button type="button" class="tagus-scenario-show-map" data-action="watch-scenario">View map</button>
        </div>
        <div class="tagus-actions acts" id="tagus-action-jumps" hidden>
          <button type="button" data-scenario-hour="${EVENT_WARNING_HOUR}">5 Feb · ANEPC notice</button>
          <button type="button" data-scenario-hour="${EVENT_ALMOUROL_HOUR}">6 Feb · Almourol archive peak</button>
        </div>
        <p class="tagus-caption" id="tagus-release-caption"></p>
        <p class="tagus-caption" id="tagus-action-satellite" hidden></p>
        <ul id="tagus-release-sites" class="tagus-release-list" aria-label="Modelled flows in downstream order">
          ${archive.assets.map(asset => `<li><button type="button" data-asset="${html(asset.id)}" data-release-asset="${html(asset.id)}" aria-pressed="false">
            <span>${html(asset.name)}<span class="tagus-active-edit" hidden></span></span><strong></strong>
            <span class="tagus-release-comparison" hidden></span><span class="tagus-release-impact"></span></button></li>`).join('')}
        </ul>
      </section>
      <section class="tagus-section card" id="tagus-results" aria-label="Scenario results" aria-live="polite"></section>
      <details class="tagus-section card tagus-details" id="tagus-training-method">
        <summary>Model assumptions and references</summary>
        <p>Hourly water balance with a target-storage rule, explicit caps and separately modelled spill. Each reach delays the inflow and attenuates it through a linear storage cell. Reach queues and reservoir water stay in the ending inventory.</p>
        <p>The 48-hour exercise reports flow and volume. Its relative time, delays and capacities are synthetic.</p>
        <div class="tagus-table-wrap"><table class="tagus-table"><caption>Synthetic reservoir limits</caption>
          <thead><tr><th>Dam</th><th>Storage band (million m³)</th><th>Gate cap (m³/s)</th></tr></thead>
          <tbody>${DAM_IDS.map(id => {
            const config = DAM_CONFIG[id];
            return `<tr><th scope="row">${html(byId.get(id).name)}</th><td>${config.minimum / VOLUME_SCALE}–${config.maximum / VOLUME_SCALE}</td><td>${config.controlledCap}</td></tr>`;
          }).join('')}</tbody></table></div>
        <p>Each dam uses an hourly gate ramp of ${MAX_CONTROLLED_RAMP} m³/s and a spill capacity of ${MAX_SPILL} m³/s.</p>
        <ul>${METHOD_URLS.map(([name, url]) => '<li>' + link(name, url) + '</li>').join('')}</ul>
      </details>
      <details class="tagus-section card tagus-details" id="tagus-event-action-method" hidden>
        <summary>February action assumptions</summary>
        <p>Each dam edit adds a signed hourly discharge change to flow arriving from upstream. The five reaches translate and attenuate those changes with fixed illustrative parameters. The model assumes unchanged tributaries and passes upstream changes through downstream dams. Results are hypothetical flow differences. Reservoir storage, gate feasibility, real travel times, stage and flood extent require separate validation.</p>
        <p>Archived samples and daily means retain their original time grain and remain separate from the hypothetical changes. Use the replay to check verified public availability at the time of the flood.</p>
        <ul><li>${link(...METHOD_URLS[2])}</li><li>${link(...METHOD_URLS[0])}</li></ul>
      </details>
    </div>`;
  const simulationControls = element('tagus-simulation-controls');
  const connectionBoard = panel.querySelector('.tagus-connected');
  const townBoard = panel.querySelector('.tagus-local-sites');
  if (townBoard) element('tagus-replay').after(townBoard);
  element('tagus-replay').after(connectionBoard);
  connectionBoard.before(simulationControls);
  const caseReading = element('tagus-case-reading');
  const playbackButton = element('tagus-scenario-play');
  const releaseCards = new Map([...element('tagus-release-sites').querySelectorAll('[data-release-asset]')].map(button => [
    button.dataset.releaseAsset,
    { button, headline: button.querySelector('strong'), schedule: button.querySelector('.tagus-active-edit'),
      comparison: button.querySelector('.tagus-release-comparison'), impact: button.querySelector('.tagus-release-impact') },
  ]));
  const story = mountTagusStory(element('tagus-evidence-story'), {
    showFrame(frame) { storyFrame = frame; updateOverlay(); },
    fit: bounds => hooks.fitFrame?.(bounds),
    onTimeline: publishTimeline,
  });
  element('tagus-story-status').textContent = '38 radar scenes';

  function publishTimeline() {
    if (state.tab === 'simulate') {
      const result = state.result && state.result.signature === runSignature();
      const hour = result ? state.scenarioHour : 0;
      const label = !result ? 'Run a scenario to review changes by hour' :
        showingEvent() ? eventHourLabel(hour) : `Scenario hour ${hourInterval(hour)}`;
      hooks.showTimeline?.({ kind: 'scenario', min: 0, max: result ? HORIZON_HOURS - 1 : 0, value: hour, label,
        marks: result ? scenarioMarks : [], canPlay: Boolean(result), playing: playbackTimer !== null });
    } else if (state.evidence === 'story') hooks.showTimeline?.(story.timelineState());
    else hooks.showTimeline?.({ kind: 'archive', min: 0, max: windowSeconds, value: Math.round((state.cutoff - windowStart) / 1000),
      label: formatTime(state.cutoff), marks: archiveMarks, canPlay: false, playing: false });
  }

  function setTimeline(value, kind) {
    if (kind === 'story' && state.tab === 'replay' && state.evidence === 'story') story.seek(value);
    else if (kind === 'archive' && state.tab === 'replay') moveCutoff(windowStart + value * 1000);
    else if (kind === 'scenario' && state.tab === 'simulate') {
      pauseScenario();
      setScenarioHour(value);
    }
  }

  function toggleTimeline(kind) {
    if (kind === 'story') story.togglePlayback();
    else if (kind === 'scenario') toggleScenarioPlayback();
  }

  function openEvidence(view, product) {
    if (product && archive.imagery.some(frame => frame.sensor === product)) {
      state.sensor = product;
      element('tagus-sensor').value = product;
    }
    switchEvidence(view);
    switchTab('replay');
    panel.querySelector(`.tagus-evidence-nav [data-evidence="${view}"]`)?.focus();
  }

  function openCheckpoint(date) {
    openEvidence('station');
    moveCutoff(instant(date));
    element('tagus-clock')?.focus();
  }

  function openEventActions() {
    switchTab('simulate');
    setSimulationContext('event-action');
    panel.querySelector('[data-simulation="event-action"]')?.focus();
  }

  function setDetailReady() {
    const button = element('tagus-local-focus');
    if (button) button.disabled = false;
  }

  async function focusLocalPlace() {
    const button = element('tagus-local-focus');
    if (!button || button.disabled) return;
    const place = settlements.find(item => item.id === element('tagus-local-place').value);
    if (!place) return;
    const request = ++localRequest;
    const status = element('tagus-local-status');
    status.textContent = `Loading 3D detail for ${place.name}…`;
    try {
      const result = await hooks.focusLocalPlace?.(place);
      if (request !== localRequest) return;
      status.textContent = result ? `${place.name} · ${numeric(result.buildingCount, 0)} mapped buildings · ${numeric(place.estimatedHeightCount, 0)} estimated heights${result.terrain ? '' : ' · Europe terrain'}` :
        'Could not open the detail view. Try again.';
    } catch {
      if (request === localRequest) status.textContent = `Could not load buildings for ${place.name}. Try again.`;
    }
  }

  function renderChain() {
    const selected = byId.get(state.selected);
    const ordered = archive.assets;
    const index = ordered.indexOf(selected);
    element('tagus-chain').innerHTML = ordered.map((asset, assetIndex) => {
      const relation = assetIndex === index ? 'selected' : assetIndex < index ? 'upstream' : 'downstream';
      const crossesBorder = assetIndex > 0 && asset.country !== ordered[assetIndex - 1].country;
      return `<li class="${crossesBorder ? 'tagus-border-node' : ''}">
        <button type="button" data-asset="${html(asset.id)}" aria-pressed="${asset.id === selected.id}"
          data-relation="${relation}" title="${html(asset.name + ' · ' + relation + ' · ' + asset.country + ' · ' + asset.operator)}">
          <span class="tagus-node-symbol ${asset.kind === 'gauge' ? 'tagus-gauge-symbol' : ''}"></span>
          <span>${html(asset.name)}</span><small>${html(asset.country)}</small>
        </button>
      </li>`;
    }).join('');
    const neighbor = (relation, asset, more) => `<div class="tagus-neighbor" data-relation="${relation}">
      <dt>${relation === 'upstream' ? 'Upstream' : 'Downstream'}</dt>
      <dd>${asset ? `<button type="button" data-asset="${html(asset.id)}" class="tagus-link-button">${html(asset.name)}</button>` :
        'None in this corridor'}${more > 0 ? ` <small>+${more} ${more === 1 ? 'site' : 'sites'}</small>` : ''}</dd></div>`;
    const branch = ['fratel', 'belver'].includes(selected.id) ? 'Ocreza joins the Tagus between Fratel and Belver.' :
      selected.id === 'almourol' ? 'Zêzere joins between Tramagal and this gauge.' : '';
    const include = state.tab === 'simulate' && selected.kind === 'dam' ?
      `<button type="button" class="tagus-link-button" data-action="toggle-selected-dam" aria-pressed="${state.edits.has(selected.id)}">Include ${html(selected.name)} in scenario</button>` : '';
    element('tagus-site').innerHTML = `<div class="big">${html(selected.name)}</div><div class="note">
      ${html(selected.kind === 'dam' ? 'Dam · ' + selected.operator : 'River gauge · ' + selected.operator)}${selected.stationId ? ' · ' + html(selected.stationId) : ''}</div>
      <dl id="tagus-neighbors" class="dam-flow tagus-neighbors" aria-label="Immediately connected sites">
        ${neighbor('upstream', ordered[index - 1], index - 1)}${neighbor('downstream', ordered[index + 1], ordered.length - index - 2)}
      </dl>
      ${branch ? `<p class="tagus-note">${html(branch)}</p>` : ''}${include}`;
    hooks.selectAsset?.(selected.id);
  }

  function pointsAtCutoff(series) {
    return allowedRecords(series.points, state.replayMode, state.cutoff).filter(point =>
      state.replayMode === 'archive' || (instant(point.time) ?? Infinity) <= state.cutoff);
  }

  function showObservedFlows() {
    const readingsBySite = {};
    const nodes = [];
    for (const asset of archive.assets) {
      const series = archive.series.filter(item => item.assetId === asset.id && item.precision !== 'archive-clock');
      const candidates = [...series.filter(item => item.precision === 'hour'), ...series.filter(item => item.precision === 'day')];
      const readings = new Map();
      for (const item of candidates) {
        if (readings.has(item.quantity)) continue;
        const reading = mostRecent(pointsAtCutoff(item), state.cutoff, false);
        if (reading) readings.set(item.quantity, { id: asset.id, name: item.name, quantity: item.quantity, value: reading.value,
          unit: item.unit, time: reading.time, availableAt: reading.availableAt, quality: reading.quality,
          sourceId: item.sourceId, precision: item.kind === 'context' ? 'spot' : item.precision });
      }
      readingsBySite[asset.id] = [...readings.values()];
      const flowReading = readings.get(asset.kind === 'dam' ? 'outflow' : 'flow');
      if (flowReading) nodes.push(flowReading);
    }
    const byAsset = new Map(nodes.map(node => [node.id, node]));
    element('tagus-flows-status').textContent = `${nodes.length} of ${archive.assets.length} sites`;
    element('tagus-flow-readings').innerHTML = `<ul class="tagus-release-list">${archive.assets.map(asset => {
      const reading = byAsset.get(asset.id);
      const kind = reading?.precision === 'day' ? 'Daily mean' : reading?.precision === 'spot' ? 'Spot reading' : 'Hourly sample';
      const details = reading ? `${kind} · ${formatTime(reading.time)}` : 'No eligible reading';
      return `<li><button type="button" data-asset="${html(asset.id)}" data-observed-asset="${html(asset.id)}" aria-pressed="${asset.id === state.selected}">
        <span>${html(asset.name)}</span><strong>${reading ? `${numeric(reading.value)} ${html(reading.unit)}` : '—'}</strong>
        <span>${html(details)}${reading && state.replayMode === 'known' ? `<br>Public by ${html(formatTime(reading.availableAt))}` : ''}</span>
      </button></li>`;
    }).join('')}</ul>`;
    hooks.showObserved?.({ nodes, readingsBySite, mode: state.replayMode, cutoff: state.cutoff, story: state.evidence === 'story' });
  }

  function syncCaseReading() {
    const readingView = state.evidence === 'station' || state.evidence === 'flows';
    caseReading.hidden = state.tab !== 'replay' || !readingView || !caseReading.childElementCount;
  }

  function renderObservations() {
    const host = element('tagus-observations');
    const sourceOpen = host.querySelector('details')?.open;
    const asset = byId.get(state.selected);
    const choices = archive.series.filter(series => series.assetId === asset.id);
    if (!choices.length) {
      caseReading.replaceChildren();
      syncCaseReading();
      element('tagus-station-status').textContent = 'Data gap';
      host.innerHTML = `<h2>${html(asset.name)} observations</h2><p class="tagus-empty">No verified readings for ${FULL_EVENT}.</p>`;
      return;
    }
    const readings = choices.map(series => {
      const points = pointsAtCutoff(series);
      const separateClock = series.precision === 'archive-clock';
      const latest = mostRecent(points, state.cutoff, separateClock);
      return { series, points, latest, separateClock };
    });
    const available = readings.filter(reading => reading.latest || reading.separateClock && reading.points.length).length;
    element('tagus-station-status').textContent = available ? `${available} series available` : 'No readings by cursor';
    const remembered = state.seriesByAsset.get(asset.id);
    const ranked = readings.find(({ series }) => series.quantity === (asset.kind === 'dam' ? 'outflow' : 'flow') &&
      series.precision !== 'archive-clock');
    const { series, points, latest, separateClock } = readings.find(item => item.series.id === remembered) || ranked || readings[0];
    const timing = separateClock ? 'Source chart clock · offset unresolved' : series.precision === 'day'
      ? 'Source day · reporting boundary unresolved' : series.kind === 'context' ? 'Spot reading · UTC' : 'Observation time · UTC';
    const recordTime = latest ? instant(latest.time) : null;
    const age = recordTime === null ? '' : formatAge(state.cutoff - recordTime);
    const definition = series.name.replace(asset.name + ' ', '');
    const observationLabel = series.precision === 'day' ? 'Reporting date' : 'Observed';
    const previous = latest ? mostRecent(points, chartPosition(latest.time) - 1, separateClock) : null;
    const delta = previous ? signed(latest.value - previous.value) + ' ' + series.unit : '';
    caseReading.innerHTML = latest ? metrics([
      [`${asset.name} · ${definition}`, `${numeric(latest.value)} ${series.unit}`],
      ...(previous ? [['Change from prior record', delta]] : []),
    ]) + `<div class="note">${observationLabel} · ${html(formatTime(latest.time))}</div>` : '';
    syncCaseReading();
    const chart = lineChart([{ points: points.map(point => ({ x: chartPosition(point.time) ?? NaN, y: point.value })) }], {
      title: series.name + ' (' + series.unit + ') · ' + timing,
      start: windowStart, end: windowEnd, cursor: separateClock || series.precision === 'day' ? null : state.cutoff,
      activePoint: latest ? { x: chartPosition(latest.time), y: latest.value } : null,
      gap: series.precision === 'day' ? DAY * 1.15 : HOUR * 1.15, xLabel: formatDay,
    });
    const release = asset.kind === 'dam' && series.quantity === 'outflow';
    const primary = latest ? `<div class="srcm tagus-reading${release ? ' tagus-reading-release' : ''}">
      <div class="sl"><b class="tagus-reading-type">${html(definition)}</b></div>
      <div class="tagus-value"><b>${html(numeric(latest.value))}</b> ${html(series.unit)}</div>
      <div class="pass"><div><span>${observationLabel}</span><b>${html(formatTime(latest.time))}</b>${age ? `<em>${html(age)} before cursor</em>` : ''}</div>
        <div><span>Public evidence</span><b>${latest.availableAt ? html(formatTime(latest.availableAt)) : 'Time unverified'}</b></div></div></div>
      ${previous ? `<div class="row tagus-reading-change"><span>Since previous record <small>${html(formatTime(previous.time))}</small></span><b>${html(delta)}</b></div>` : ''}` :
      `<p class="tagus-empty">${separateClock && points.length ? 'Chart-derived estimates use an unresolved source clock.' : state.replayMode === 'known' ?
        'No records in this series have verified public availability by the selected time.' : 'No reading in this series at or before the cursor.'}</p>`;
    host.innerHTML = `<div class="tagus-section-head"><h2>${html(asset.name)} observations</h2><span class="tagus-date">${points.length} records</span></div>
      ${primary}
      ${readings.length > 1 ? `<div class="tagus-series-grid" role="group" aria-label="Station quantities">${readings.map(item => {
        const label = item.series.name.replace(asset.name + ' ', '');
        const preview = item.latest ? `${numeric(item.latest.value)} ${item.series.unit}` :
          item.separateClock && item.points.length ? 'Chart-derived estimates' : 'No reading by cursor';
        return `<button type="button" data-series="${html(item.series.id)}" aria-pressed="${item.series.id === series.id}">
          <span>${html(label)}</span><strong>${html(preview)}</strong></button>`;
      }).join('')}</div>` : ''}
      ${chart ? `${chart}<p class="tagus-caption">${html(timing)} · ${html(series.unit)}</p>` : ''}
      <details class="tagus-details tagus-source-files"${sourceOpen ? ' open' : ''}><summary>Source and timing</summary><p class="tagus-note">${html(series.note)}
        ${latest?.quality !== undefined ? 'Provider quality code ' + html(latest.quality) + '. ' : ''}${sourceLink(archive, series.sourceId)}</p></details>`;
  }

  function renderImagery() {
    const host = element('tagus-imagery');
    const sourceOpen = host.querySelector('details')?.open;
    const frame = observedFrameAt(archive.imagery, state.replayMode, state.cutoff, state.sensor);
    const optical = state.sensor === 'Sentinel-2';
    const sensorFrames = allowedRecords(archive.imagery, state.replayMode, state.cutoff)
      .filter(item => item.sensor === state.sensor && (instant(item.acquiredTo) ?? Infinity) <= state.cutoff);
    const previewPath = frame && localImage(frame.image);
    element('tagus-satellite-status').textContent = previewPath ? `${state.sensor} · ${formatDay(instant(frame.acquiredTo))}` :
      optical && sensorFrames.length ? 'Sentinel-2 catalogue' : 'No map by cursor';
    element('tagus-show-image').disabled = !previewPath;
    const opticalItems = optical && sensorFrames.length ? `<ul class="tagus-image-list">${sensorFrames.map(item => `<li>
      <b>${html(item.granuleId || item.name)}</b> · acquired ${html(formatTime(item.acquiredFrom))}
      ${Number.isFinite(item.cloudCover) ? `<span>Tile cloud ${html(numeric(item.cloudCover, 1))}%</span>` : ''}
      ${item.timeProxyAt ? `<span>Catalogue created ${html(formatTime(item.timeProxyAt))} · public release unverified</span>` : ''}
      <p class="tagus-note">${html(item.note)} ${sourceLink(archive, item.sourceId)}</p>
      </li>`).join('')}</ul>` : '';
    const gap = state.sensor === 'Sentinel-1' && state.replayMode === 'archive'
      ? '<p class="tagus-note">The lower Tagus GFM archive has no Sentinel‑1 frame for 3–6 February.</p>' : '';
    if (frame && previewPath) {
      const publication = frame.availableAt ? 'Public product ' + formatTime(frame.availableAt) :
        frame.timeProxyAt ? 'Catalogue created ' + formatTime(frame.timeProxyAt) + ' · public release unverified' : 'Public release time unverified';
      const acquired = instant(frame.acquiredTo);
      const imageAge = acquired === null ? '' : formatAge(state.cutoff - acquired);
      const previousScene = acquired !== null && state.cutoff - acquired >= DAY;
      const acquisition = formatTime(frame.acquiredFrom) +
        (frame.acquiredFrom === frame.acquiredTo ? '' : ' to ' + formatTime(frame.acquiredTo));
      const sourceFiles = frame.sourceAssets?.map((url, index) => link(frame.tiles?.[index] || 'Source product package', url)) || [];
      host.innerHTML = `<figure class="tagus-frame"><img src="${html(previewPath)}" alt="Observed flood-water extent for ${html(frame.name)}">
        <figcaption>${previousScene ? '<span class="tagus-scene-age">Earlier scene</span>' : ''}<b>${html(frame.name)}</b><span>Acquired ${html(acquisition)}${imageAge ? ' · ' + html(imageAge) + ' before cursor' : ''}</span>
        <span>${html(publication)}</span></figcaption></figure>
        <button type="button" class="tagus-link-button" data-action="fit-frame">Fit mapped area</button>
        ${metrics([[frame.sensor === 'Sentinel-1' ? 'Grid with a tile value' : 'Mapped coverage', numeric(frame.coverage, 1) + '%'],
          ['Mapped floodwater', numeric(frame.area, 1) + ' km²']])}
        <p class="tagus-note">${html(frame.note)} ${frame.sensor === 'Sentinel-1' ?
          'The gray class includes reference water and exclusions. ' : ''}The map overlay displays only the detected flood class. ${sourceLink(archive, frame.sourceId)}</p>
        ${sourceFiles.length ? `<details class="tagus-details tagus-source-files"${sourceOpen ? ' open' : ''}><summary>Source product files</summary><ul>${sourceFiles.map(file => `<li>${file}</li>`).join('')}</ul></details>` : ''}${gap}`;
    } else {
      host.innerHTML = opticalItems || (state.replayMode === 'known' ?
        '<p class="tagus-empty">No image in the selected archive has verified public availability by this time.</p>' :
        '<p class="tagus-empty">No image in the selected archive has been acquired by this time.</p>');
      host.innerHTML += gap;
    }
    renderedFrame = frame && previewPath ? frame : null;
    updateOverlay();
  }

  function updateOverlay() {
    const note = element('tagus-action-satellite');
    const event = state.tab === 'simulate' && showingEvent();
    note.hidden = !event;
    if (state.tab === 'replay' && state.evidence === 'story') {
      hooks.showFrame?.(storyFrame);
    } else if (event) {
      const time = eventHourStart(state.scenarioHour);
      const latest = observedFrameAt(archive.imagery, 'archive', time);
      const frame = latest && time - instant(latest.acquiredTo) <= DAY ? latest : null;
      note.innerHTML = frame ? `Observed Sentinel‑1 flood footprint · ${html(formatTime(frame.acquiredTo))}. The footprint shows surface water at acquisition. ${sourceLink(archive, frame.sourceId)}` :
        'No Sentinel‑1 mapped flood footprint acquired within the previous 24 hours. Open Replay to inspect the dated scenes around the flood.';
      hooks.showFrame?.(state.imageryVisible ? frame : null);
    } else {
      hooks.showFrame?.(state.tab === 'replay' && state.imageryVisible ? renderedFrame : null);
    }
  }

  function renderEvents() {
    const events = allowedRecords(archive.events, state.replayMode, state.cutoff)
      .filter(event => eventTime(event) <= state.cutoff)
      .sort((a, b) => eventTime(b) - eventTime(a));
    const count = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;
    element('tagus-event-count').textContent = count;
    element('tagus-events-status').textContent = count + ' by cursor';
    element('tagus-events').innerHTML = events.length ? `<ol class="tagus-event-list">${events.map(event => {
      const eventLabel = formatTime(event.time);
      const proven = event.availableAt ? 'Publicly evidenced by ' + formatTime(event.availableAt) : 'Public availability unresolved';
      const exactTime = instant(event.time);
      const publicTime = instant(event.availableAt);
      const jump = (time, label) => `<button type="button" class="tagus-link-button" data-jump="${time}" data-event-id="${html(event.id)}">${html(label)}</button>`;
      return `<li><div><b>${html(event.title)}</b>
        ${state.replayMode === 'archive' && exactTime !== null ? jump(exactTime, eventLabel) : `<span>${html(eventLabel)}</span>`}
        </div><p>${html(event.note)}</p><small>${state.replayMode === 'known' && publicTime !== null ? jump(publicTime, proven) : html(proven)}
        · ${sourceLink(archive, event.sourceId)}</small></li>`;
    }).join('')}</ol>` : '<p class="tagus-note">No event records meet the selected time and availability.</p>';
  }

  function switchEvidence(id) {
    if (!EVIDENCE_VIEWS.some(([key]) => key === id)) return;
    const changesStory = (state.evidence === 'story') !== (id === 'story');
    state.evidence = id;
    syncCaseReading();
    for (const [key] of EVIDENCE_VIEWS) {
      element('tagus-evidence-' + key).hidden = key !== id;
      panel.querySelector('.tagus-evidence-nav [data-evidence="' + key + '"]').setAttribute('aria-pressed', String(key === id));
    }
    element('tagus-replay-clock').hidden = id === 'story';
    if (changesStory) showObservedFlows();
    story.setActive(id === 'story' && state.tab === 'replay');
    updateOverlay();
    publishTimeline();
  }

  function renderReplay() {
    element('tagus-clock-out').textContent = formatTime(state.cutoff);
    element('tagus-clock').value = String(Math.round((state.cutoff - windowStart) / 1000));
    element('tagus-clock').setAttribute('aria-valuetext', formatTime(state.cutoff));
    element('tagus-mode-note').textContent = state.replayMode === 'known'
      ? 'Shows records once the archive establishes public availability. Later and unresolved publications stay out.'
      : 'Charts show the full archived series. The cursor selects readings, scenes and events.';
    const checkpoint = element('tagus-checkpoint');
    if (checkpoint.dataset.mode !== state.replayMode) {
      checkpoint.innerHTML = '<option value="">Choose checkpoint</option>' + checkpoints.map(([date, label]) =>
        `<option value="${html(date)}">${html(state.replayMode === 'known' ? formatTime(date) : label)}</option>`).join('');
      checkpoint.dataset.mode = state.replayMode;
    }
    panel.querySelectorAll('[data-mode]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.mode === state.replayMode)));
    renderObservations();
    renderImagery();
    renderEvents();
    showObservedFlows();
  }

  function moveCutoff(value) {
    state.cutoff = Math.max(windowStart, Math.min(windowEnd, value));
    element('tagus-clock-out').textContent = formatTime(state.cutoff);
    publishTimeline();
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(() => {
      frameRequested = false;
      renderReplay();
    });
  }

  function renderEdits() {
    element('tagus-select-dams').innerHTML = DAM_IDS.map(id => `<label class="tagus-check tagus-dam-toggle">
      <input type="checkbox" data-include="${id}"${state.edits.has(id) ? ' checked' : ''}> ${html(byId.get(id).name)}
    </label>`).join('');
    const fieldValue = value => Number.isFinite(value) ? value : '';
    element('tagus-edits').innerHTML = DAM_IDS.filter(id => state.edits.has(id)).map(id => {
      const edit = state.edits.get(id);
      return `<fieldset class="tagus-edit"><legend>${html(byId.get(id).name)}</legend>
        <label for="tagus-${id}-delta">Release change (m³/s)<input required id="tagus-${id}-delta" data-dam="${id}" data-edit="delta" type="number" step="any" value="${fieldValue(edit.delta)}"></label>
        <label for="tagus-${id}-start">Start hour<input required id="tagus-${id}-start" data-dam="${id}" data-edit="start" type="number" min="0" max="${HORIZON_HOURS - 1}" step="1" value="${fieldValue(edit.start)}">
          ${showingEvent() ? `<small id="tagus-${id}-start-time">${html(editStartLabel(edit.start))}</small>` : ''}</label>
        <label for="tagus-${id}-duration">Duration (h)<input required id="tagus-${id}-duration" data-dam="${id}" data-edit="duration" type="number" min="1" max="${HORIZON_HOURS}" step="1" value="${fieldValue(edit.duration)}"></label>
      </fieldset>`;
    }).join('');
    element('tagus-run').disabled = state.edits.size === 0;
    renderBasicPlan();
  }

  function renderBasicPlan() {
    const scheduled = [...state.edits.values()].filter(edit => Number.isFinite(edit.delta) && edit.delta !== 0);
    element('tagus-basic-plan').textContent = scheduled.length ? scheduled.map(({ damId, delta, start, duration }) => {
      const begins = showingEvent() ? editStartLabel(start) : Number.isInteger(start) ? `hour ${start}` : '';
      return `${byId.get(damId).name} ${signedRate(delta)}${begins ? ' from ' + begins : ''}${Number.isInteger(duration) ? ' for ' + duration + ' h' : ''}`;
    }).join(' · ') : 'Choose an example or set a custom release change in Detailed.';
  }

  function editStartLabel(hour) {
    return Number.isInteger(hour) && hour >= 0 && hour < HORIZON_HOURS
      ? formatTime(eventHourStart(hour)).replace(/:00 UTC$/, ' UTC') : '';
  }

  function defaultEdit(id) {
    return { damId: id, delta: 0, start: showingEvent() ? EVENT_WARNING_HOUR : 9, duration: 4 };
  }

  function renderSimulationContext() {
    const event = showingEvent();
    const detailed = state.detailedSimulation;
    hooks.simulationContextChanged?.(state.simulationContext);
    for (const button of panel.querySelectorAll('[data-simulation]')) {
      button.setAttribute('aria-pressed', String(button.dataset.simulation === state.simulationContext));
    }
    for (const button of panel.querySelectorAll('[data-simulation-detail]')) {
      button.setAttribute('aria-pressed', String((button.dataset.simulationDetail === 'detailed') === detailed));
    }
    element('tagus-advanced-controls').hidden = !detailed;
    element('tagus-basic-plan').hidden = detailed;
    element('tagus-run-form').noValidate = !detailed;
    element('tagus-simulation-badge').textContent = event ? 'Sensitivity exercise' : 'Synthetic training';
    element('tagus-training-note').hidden = event;
    element('tagus-event-action-note').hidden = !event;
    panel.querySelector('[data-action="preset"]').hidden = event;
    for (const button of panel.querySelectorAll('[data-event-preset]')) button.hidden = !event;
    element('tagus-k').value = String(state.kHours);
    element('tagus-run').textContent = event ? 'Simulate event actions' : 'Simulate releases';
    element('tagus-release-title').textContent = event ? 'Flow changes along the river' : 'Releases along the river';
    element('tagus-release-badge').textContent = event ? 'Hypothetical change' : 'Synthetic';
    element('tagus-result-display').hidden = event;
    element('tagus-scenario-label').textContent = event ? 'Event time' : 'Scenario hour';
    element('tagus-action-jumps').hidden = !event;
    element('tagus-release-sites').setAttribute('aria-label', event ? 'Modelled flow changes in downstream order' : 'Modelled flows in downstream order');
    element('tagus-release-caption').textContent = event ?
      `Hypothetical hourly changes. First change marks at least ${IMPACT_THRESHOLD} m³/s. Archive readings retain their original time grain.` :
      `Hourly mean outflow and river discharge. First change marks a difference of at least ${IMPACT_THRESHOLD} m³/s from the baseline.`;
    element('tagus-training-method').hidden = event || !detailed;
    element('tagus-event-action-method').hidden = !event || !detailed;
  }

  function setSimulationContext(context) {
    if (context === state.simulationContext || !SIMULATION_CONTEXTS.some(([id]) => id === context)) return;
    pauseScenario();
    savedScenarios.set(state.simulationContext, Object.fromEntries(scenarioFields.map(key => [key, state[key]])));
    state.simulationContext = context;
    Object.assign(state, savedScenarios.get(context) ?? {
      edits: new Map(), kHours: 2, result: null, changeView: 'change', resultMetric: 'outflow', scenarioHour: EVENT_WARNING_HOUR,
    });
    if (!state.edits.size && !savedScenarios.has(context) && DAM_IDS.includes(state.selected)) {
      state.edits.set(state.selected, defaultEdit(state.selected));
    }
    setRunError('');
    renderSimulationContext();
    renderEdits();
    renderResults();
    renderChain();
    updateOverlay();
  }

  function runSignature() {
    return JSON.stringify([state.kHours, DAM_IDS.map(id => state.edits.get(id) || null)]);
  }

  function pauseScenario() {
    if (playbackTimer === null) return;
    clearInterval(playbackTimer);
    playbackTimer = null;
    playbackButton.textContent = 'Play';
    playbackButton.setAttribute('aria-label', 'Play scenario');
    hooks.scenarioPlaybackChanged?.(false);
    publishTimeline();
  }

  function setScenarioHour(hour) {
    if (!drawScenarioChart || !Number.isInteger(hour)) return;
    state.scenarioHour = Math.max(0, Math.min(HORIZON_HOURS - 1, hour));
    drawScenarioChart();
    renderReleaseSummary(state.result);
    if (showingEvent()) updateOverlay();
  }

  function toggleScenarioPlayback() {
    if (playbackTimer !== null) {
      pauseScenario();
      return;
    }
    if (state.tab !== 'simulate' || !drawScenarioChart) return;
    if (state.scenarioHour === HORIZON_HOURS - 1) setScenarioHour(0);
    playbackButton.textContent = 'Pause';
    playbackButton.setAttribute('aria-label', 'Pause scenario');
    hooks.scenarioPlaybackChanged?.(true);
    playbackTimer = setInterval(() => {
      setScenarioHour(state.scenarioHour + 1);
      if (state.scenarioHour === HORIZON_HOURS - 1) pauseScenario();
    }, PLAYBACK_STEP_MS);
    publishTimeline();
  }

  function renderReleaseSummary(result) {
    const section = element('tagus-release-summary');
    section.hidden = !result;
    if (!result) {
      pauseScenario();
      hooks.showScenario?.(null);
      publishTimeline();
      return;
    }
    const hour = state.scenarioHour;
    const event = showingEvent();
    const label = event ? eventHourLabel(hour) : `Hour ${hourInterval(hour)}`;
    element('tagus-scenario-out').textContent = label;
    element('tagus-scenario-hour').value = String(hour);
    element('tagus-scenario-hour').setAttribute('aria-valuetext', label);
    const mode = state.changeView;
    const archiveReadings = event ? eventFlowEvidence(archive, hour) : {};
    const nodes = archive.assets.map(({ id }) => {
      const baseline = result.baseline.nodes[id];
      const alternative = result.alternative.nodes[id];
      return { id, base: baseline.outflow[hour], alternative: alternative.outflow[hour],
        delta: alternative.outflow[hour] - baseline.outflow[hour], baselineInflow: baseline.inflow[hour],
        alternativeInflow: alternative.inflow[hour], arrivalDelta: alternative.inflow[hour] - baseline.inflow[hour],
        controlled: alternative.controlled?.[hour], spill: alternative.spill?.[hour],
        storage: alternative.storage?.[hour + 1], baseStorage: baseline.storage?.[hour + 1],
        ...(event ? { observed: archiveReadings[id] } : {}),
        ...result.impactBySite[id] };
    });
    const edits = [...state.edits.values()];
    const activeEdits = edits.filter(edit => edit.delta !== 0 && edit.start <= hour && hour < edit.start + edit.duration);
    const activeByDam = new Map(activeEdits.map(edit => [edit.damId, edit]));
    for (const node of nodes) {
      const { button, headline, schedule, comparison, impact } = releaseCards.get(node.id);
      const edit = activeByDam.get(node.id);
      const onset = hour === node.firstImpactHour;
      const changed = Math.max(Math.abs(node.delta), Math.abs(node.arrivalDelta)) >= IMPACT_THRESHOLD;
      button.setAttribute('aria-pressed', String(node.id === state.selected));
      if (mode === 'base' || !changed) delete button.dataset.impact;
      else button.dataset.impact = onset ? 'onset' : 'ongoing';
      headline.textContent = mode === 'change' ? signedRate(node.delta) : flow(mode === 'base' ? node.base : node.alternative);
      schedule.hidden = !edit || mode === 'base';
      schedule.textContent = schedule.hidden ? '' : `${signedRate(edit.delta)} scheduled edit`;
      comparison.hidden = !event && mode !== 'compare';
      comparison.textContent = event ? eventReadingLabel(node.observed) :
        comparison.hidden ? '' : `Baseline ${flow(node.base)} · change ${signedRate(node.delta)}`;
      impact.hidden = mode === 'base';
      impact.textContent = node.firstImpactHour === null ? `No change ≥${IMPACT_THRESHOLD} m³/s` :
        `First change ${event ? eventHourLabel(node.firstImpactHour) : 'h' + hourInterval(node.firstImpactHour)} · ${node.impactQuantity}${onset ? ' · Now' : ''}`;
    }
    panel.querySelectorAll('[data-change]').forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.change === mode)));
    hooks.showScenario?.({ mode, nodes, edits, hour, impactThreshold: IMPACT_THRESHOLD,
      ...(event ? { context: 'event-action', eventStart: EVENT_START, timeLabel: label } : {}) });
    publishTimeline();
  }

  function chartScenario(a, b, metric, label, style) {
    const scale = metric === 'storage' ? VOLUME_SCALE : 1;
    const convert = values => values.map((value, index) => ({ x: index, y: value / scale }));
    const all = style === 'change' ? [{ style: 'change', points: convert(a.map((value, index) => value - b[index])) }] :
      style === 'base' ? [{ style: 'base', points: convert(b) }] :
      style === 'alternative' ? [{ style: 'alternative', points: convert(a) }] :
      [{ style: 'base', points: convert(b) }, { style: 'alternative', points: convert(a) }];
    return lineChart(all, { title: label + ' by training hour', start: 0, end: HORIZON_HOURS,
      cursor: state.scenarioHour, xLabel: value => Math.round(value) + ' h', symmetric: style === 'change' });
  }

  function renderEventActionResults(host, result) {
    const asset = byId.get(state.selected);
    const node = result.alternative.nodes[asset.id];
    const shape = asset.kind === 'dam' ? 'outflow' : 'river discharge';
    const maxHour = node.outflow.reduce((max, value, hour) => Math.abs(value) > Math.abs(node.outflow[max]) ? hour : max, 0);
    const crest = eventFlowEvidence(archive, EVENT_ALMOUROL_HOUR).almourol;
    const notice = archive.events.find(item => item.id === 'flood-notice');
    const archiveSeries = archive.series.find(series => series.assetId === asset.id && series.kind !== 'context' &&
      series.precision === 'hour' && series.quantity === (asset.kind === 'dam' ? 'outflow' : 'flow'));
    const eventArchivePoints = (archiveSeries?.points ?? []).map(point => ({ x: (instant(point.time) - eventHourStart(0)) / HOUR, y: point.value }))
      .filter(point => point.x >= 0 && point.x < HORIZON_HOURS);
    const xLabel = hour => formatTime(eventHourStart(hour)).replace(/:00 UTC$/, '');
    host.innerHTML = `<div class="tagus-section-head"><h2>${html(asset.name)} · February event actions</h2><span class="tagus-date">K = ${state.kHours} h</span></div>
      ${metrics([['Largest modelled ' + shape + ' change', signedRate(node.outflow[maxHour])],
        ['When', node.outflow[maxHour] === 0 ? 'No change over this window' : eventHourLabel(maxHour)],
        ['Modelled Almourol change at archive crest', signedRate(result.alternative.nodes.almourol.outflow[EVENT_ALMOUROL_HOUR])]])}
      <p class="tagus-caption">Event benchmarks ${notice ? `${link('ANEPC notice', archive.sources[notice.sourceId]?.url)} at 5 Feb 14:00 UTC.` : 'include the 5 Feb notice.'}
        ${crest ? `${link('APA/SNIRH archive', archive.sources[crest.sourceId]?.url)} records ${html(flow(crest.value))} at Almourol on 6 Feb 01:00 UTC.` : ''}</p>
      <section aria-label="Hypothetical flow change"><h3>Modelled ${html(shape)} change</h3><div id="tagus-scenario-chart"></div>
        <p class="tagus-caption">Signed hourly mean change in m³/s. Axes use UTC.</p></section>
      <section class="tagus-event-archive" aria-label="Separate archive observations"><h3>Archived ${html(shape)}</h3><div id="tagus-action-archive-chart"></div>
        <div id="tagus-action-reading"></div></section>
      <details class="tagus-details tagus-result-details"${state.detailedSimulation ? '' : ' hidden'}><summary>Attenuation sensitivity at Almourol</summary>
        <div class="tagus-table-wrap"><table class="tagus-table"><caption>Hypothetical change at the archive crest (m³/s)</caption>
          <thead><tr><th scope="col">Attenuation</th><th scope="col">Change at 6 Feb 01:00 UTC</th></tr></thead>
          <tbody>${result.sensitivity.map(item => `<tr><th scope="row">K = ${item.kHours} h</th>
            <td>${signed(item.alternative.outflow[EVENT_ALMOUROL_HOUR])}</td></tr>`).join('')}</tbody></table></div>
        <p class="tagus-caption">This range compares three illustrative parameters. Calibration would require independent event measurements.</p>
      </details>`;
    drawScenarioChart = () => {
      const hour = state.scenarioHour;
      const axis = { start: 0, end: HORIZON_HOURS, cursor: hour, xLabel };
      element('tagus-scenario-chart').innerHTML = lineChart([{ style: 'change', points: node.outflow.map((value, x) => ({ x, y: value })) }],
        { ...axis, title: `Modelled ${asset.name} ${shape} change by event hour`, symmetric: true });
      element('tagus-action-archive-chart').innerHTML = lineChart([{ style: 'observation', points: eventArchivePoints }],
        { ...axis, title: `Archived hourly ${asset.name} ${shape} samples`, gap: 1 });
      const reading = eventFlowEvidence(archive, hour)[asset.id];
      element('tagus-action-reading').innerHTML = reading
        ? `<p class="tagus-caption"><strong>${html(eventReadingLabel(reading))}</strong> · ${html(formatTime(reading.time))} · ${sourceLink(archive, reading.sourceId)}</p>`
        : `<p class="tagus-caption">${html(eventReadingLabel(reading))}.</p>`;
    };
    drawScenarioChart();
    renderReleaseSummary(result);
  }

  function renderResults() {
    drawScenarioChart = null;
    const host = element('tagus-results');
    const result = state.result;
    if (!result) {
      renderReleaseSummary(null);
      host.innerHTML = `<h2>Scenario results</h2><p class="tagus-note">${EMPTY_SCENARIO}</p>`;
      return;
    }
    if (result.signature !== runSignature()) {
      renderReleaseSummary(null);
      host.innerHTML = '<h2>Scenario results</h2><p class="tagus-note">Inputs changed. Run the scenario again to see the new result.</p>';
      return;
    }
    if (showingEvent()) {
      renderEventActionResults(host, result);
      return;
    }
    const { baseline, alternative, sensitivity } = result;
    const selected = byId.get(state.selected);
    const a = alternative.nodes[selected.id];
    const b = baseline.nodes[selected.id];
    const hasStorage = Boolean(a.storage);
    const metric = hasStorage && state.detailedSimulation ? state.resultMetric : 'outflow';
    const quantities = hasStorage
      ? [['outflow', 'Total outflow'], ['inflow', 'Inflow'], ['storage', 'Storage'], ['requested', 'Requested controlled release'],
        ['controlled', 'Modelled controlled release'], ['requestGap', 'Requested minus modelled release'], ['spill', 'Spill']]
      : [['outflow', 'River discharge']];
    const quantity = node => metric === 'requestGap'
      ? node.requested.map((request, hour) => request - node.controlled[hour])
      : node[metric];
    const aValues = quantity(a);
    const bValues = quantity(b);
    const quantityLabel = quantities.find(([id]) => id === metric)?.[1] || 'Values';
    const aVolume = a.outflow.reduce((sum, value) => sum + value * SECONDS_PER_HOUR, 0);
    const bVolume = b.outflow.reduce((sum, value) => sum + value * SECONDS_PER_HOUR, 0);
    const warnings = alternative.warnings;
    const tableRows = archive.assets.map(asset => {
      const alternativeNode = alternative.nodes[asset.id], baseNode = baseline.nodes[asset.id];
      return `<tr><th scope="row"><button type="button" data-asset="${asset.id}" class="tagus-link-button">${html(asset.name)}</button></th>
         <td>${numeric(baseNode.peakFlow)}</td><td>${numeric(alternativeNode.peakFlow)} · h${alternativeNode.peakHour}</td>
         <td>${signed(alternativeNode.peakFlow - baseNode.peakFlow)}</td>
         <td>${alternativeNode.storage ? cubic(alternativeNode.endStorage / VOLUME_SCALE) : '—'}</td></tr>`;
    }).join('');
    const seriesRows = aValues.map((value, hour) => `<tr><th scope="row">${hour}</th>
      <td>${numeric(bValues[hour] / (metric === 'storage' ? VOLUME_SCALE : 1), 3)}</td>
      <td>${numeric(value / (metric === 'storage' ? VOLUME_SCALE : 1), 3)}</td>
      <td>${signed((value - bValues[hour]) / (metric === 'storage' ? VOLUME_SCALE : 1), 3)}</td></tr>`).join('');
    host.innerHTML = `<div class="tagus-section-head"><h2>${html(selected.name)} · scenario results</h2><span class="tagus-date">K = ${state.kHours} h</span></div>
      ${metrics([['Baseline peak · hour ' + b.peakHour, flow(b.peakFlow)], ['Alternative peak · hour ' + a.peakHour, flow(a.peakFlow)],
        ['Change in peak', signed(a.peakFlow - b.peakFlow) + ' m³/s'],
        [hasStorage ? 'Alternative outflow volume' : 'Alternative river volume', cubic(aVolume / VOLUME_SCALE)],
        [hasStorage ? 'Change in released volume' : 'Change in river volume', signed((aVolume - bVolume) / VOLUME_SCALE, 3) + ' Mm³'],
        ...(hasStorage ? [['Alternative ending storage', cubic(a.endStorage / VOLUME_SCALE)],
          ['Change in ending storage', signed((a.endStorage - b.endStorage) / VOLUME_SCALE, 3) + ' Mm³'],
          ['Minimum alternative headroom', cubic((DAM_CONFIG[selected.id].maximum - Math.max(...a.storage)) / VOLUME_SCALE)]] : [])])}
      <label class="tagus-field" for="tagus-result-metric"${state.detailedSimulation ? '' : ' hidden'}>Result quantity<select id="tagus-result-metric">${quantities.map(([id, name]) =>
        `<option value="${id}"${id === metric ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
      <div id="tagus-scenario-chart"></div>
      <p class="tagus-caption">${metric === 'storage' ? 'Million m³ at hour boundaries' : 'Mean m³/s during each scenario hour'}${state.changeView === 'compare' ? ' · dashed baseline · solid alternative' : ''}</p>
      <div class="tagus-table-wrap"><table class="tagus-table"><caption>Peak flow by site (m³/s)</caption>
        <thead><tr><th>Site</th><th>Base</th><th>Alternative</th><th>Δ peak</th><th>End storage</th></tr></thead>
        <tbody>${tableRows}</tbody></table></div>
      <details class="tagus-details tagus-result-details"${state.detailedSimulation ? '' : ' hidden'}><summary>Hourly values for ${html(selected.name)}</summary>
        <div class="tagus-table-wrap"><table class="tagus-table"><caption>${html(quantityLabel)} (${metric === 'storage' ? 'million m³' : 'm³/s'})</caption>
          <thead><tr><th>Hour</th><th>Baseline</th><th>Alternative</th><th>Change</th></tr></thead><tbody>${seriesRows}</tbody></table></div>
      </details>
      ${warnings.length ? `<details class="tagus-details tagus-result-details" open><summary>${warnings.length} model constraint ${warnings.length === 1 ? 'flag' : 'flags'}</summary>
        <ul class="tagus-warning-list">${warnings.map(item => `<li>${html(byId.get(item.damId)?.name || item.damId)} · hour ${item.hour} · ${html(item.message)}</li>`).join('')}</ul></details>` : ''}
      <details class="tagus-details tagus-result-details"${state.detailedSimulation ? '' : ' hidden'}><summary>Attenuation sensitivity and water balance</summary>
        ${metrics([['Alternative water in reaches at hour 48', cubic(alternative.ledger.finalReachStorage / VOLUME_SCALE)],
          ['Change in water in reaches at hour 48', signed((alternative.ledger.finalReachStorage - baseline.ledger.finalReachStorage) / VOLUME_SCALE, 3) + ' Mm³'],
          ['Alternative mass residual', numeric(alternative.ledger.residual, 6) + ' m³'], ['Baseline mass residual', numeric(baseline.ledger.residual, 6) + ' m³']])}
        <div class="tagus-table-wrap"><table class="tagus-table"><caption>Tested attenuation settings · Almourol peak (m³/s)</caption>
          <thead><tr><th>Assumption</th><th>Baseline</th><th>Alternative</th><th>Peak hour</th></tr></thead>
          <tbody>${sensitivity.map(item => `<tr><th scope="row">K = ${item.kHours} h</th><td>${numeric(item.baseline.peakFlow)}</td>
            <td>${numeric(item.alternative.peakFlow)}</td><td>${item.alternative.peakHour}</td></tr>`).join('')}</tbody></table></div>
      </details>`;
    drawScenarioChart = () => {
      element('tagus-scenario-chart').innerHTML = chartScenario(aValues, bValues, metric, quantityLabel, state.changeView);
    };
    drawScenarioChart();
    renderReleaseSummary(result);
  }

  function switchTab(tab) {
    if (tab !== 'replay' && tab !== 'simulate') return;
    if (tab === 'replay') pauseScenario();
    state.tab = tab;
    syncCaseReading();
    story.setActive(tab === 'replay' && state.evidence === 'story');
    hooks.changeTab?.(tab);
    element('tagus-replay').hidden = tab !== 'replay';
    element('tagus-simulate').hidden = tab !== 'simulate';
    simulationControls.hidden = tab !== 'simulate';
    if (tab === 'simulate') {
      hooks.showObserved?.(null);
      if (!state.edits.size && DAM_IDS.includes(state.selected)) {
        state.edits.set(state.selected, defaultEdit(state.selected));
      }
      renderSimulationContext();
      renderEdits();
      renderResults();
    } else {
      hooks.showScenario?.(null);
      renderReplay();
    }
    renderChain();
    updateOverlay();
    publishTimeline();
  }

  function selectAsset(id) {
    if (!byId.has(id)) return;
    state.selected = id;
    renderChain();
    if (state.tab === 'replay') {
      renderObservations();
      showObservedFlows();
    }
    else renderResults();
  }

  function setRunError(message) {
    const target = element('tagus-run-error');
    target.textContent = message;
    target.hidden = !message;
  }

  function toggleDamEdit(id, included) {
    if (included) state.edits.set(id, defaultEdit(id));
    else state.edits.delete(id);
    setRunError('');
    renderEdits();
    renderChain();
    renderResults();
  }

  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const target = button.dataset;
    if (target.asset) {
      const chainFocus = element('tagus-site').contains(button) || element('tagus-chain').contains(button);
      const summaryFocus = element('tagus-release-sites').contains(button);
      const observedFocus = element('tagus-flow-readings').contains(button);
      selectAsset(target.asset);
      if (chainFocus) element('tagus-chain').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      if (summaryFocus) element('tagus-release-sites').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      if (observedFocus) element('tagus-flow-readings').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    } else if (target.openEvent !== undefined) openEventActions();
    else if (target.simulation) setSimulationContext(target.simulation);
    else if (target.simulationDetail) {
      state.detailedSimulation = target.simulationDetail === 'detailed';
      renderSimulationContext();
      renderResults();
    }
    else if (target.tab) switchTab(target.tab);
    else if (target.evidence) {
      switchEvidence(target.evidence);
      if (target.storyShortcut !== undefined) panel.querySelector('.tagus-evidence-nav [data-evidence="story"]').focus();
    }
    else if (target.series) {
      state.seriesByAsset.set(state.selected, target.series);
      renderObservations();
      element('tagus-observations').querySelector('[data-series][aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    else if (target.mode) {
      state.replayMode = target.mode;
      renderReplay();
    } else if (target.move) moveCutoff(state.cutoff + Number(target.move) * HOUR);
    else if (target.jump) {
      moveCutoff(Number(target.jump));
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body && document.activeElement !== button) return;
        Array.from(element('tagus-events').querySelectorAll('[data-event-id]'))
          .find(item => item.dataset.eventId === target.eventId)?.focus({ preventScroll: true });
      });
    }
    else if (target.change) {
      state.changeView = target.change;
      renderResults();
      panel.querySelector('[data-change="' + state.changeView + '"]')?.focus();
    } else if (target.scenarioHour !== undefined) {
      pauseScenario();
      setScenarioHour(Number(target.scenarioHour));
    } else if (target.action === 'play-scenario') toggleScenarioPlayback();
    else if (target.action === 'watch-scenario') hooks.watchScenario?.();
    else if (target.action === 'focus-local') focusLocalPlace();
    else if (target.action === 'close') hooks.close?.();
    else if (target.action === 'fit') hooks.fit?.();
    else if (target.action === 'fit-frame' && renderedFrame) {
      state.imageryVisible = true;
      element('tagus-show-image').checked = true;
      updateOverlay();
      hooks.fitFrame?.(renderedFrame.bounds);
    } else if (target.action === 'toggle-selected-dam') {
      toggleDamEdit(state.selected, !state.edits.has(state.selected));
      panel.querySelector('[data-action="toggle-selected-dam"]')?.focus();
    } else if (target.action === 'preset' || target.action === 'clear-edits' || target.eventPreset) {
      const edits = target.action === 'preset' ? DEFAULT_EDITS : EVENT_PRESETS[target.eventPreset] ?? [];
      state.edits = new Map(edits.map(edit => [edit.damId, { ...edit }]));
      setRunError('');
      renderEdits();
      renderChain();
      renderResults();
    }
  });

  panel.addEventListener('input', event => {
    if (event.target.id === 'tagus-clock') moveCutoff(windowStart + event.target.valueAsNumber * 1000);
    if (event.target.id === 'tagus-scenario-hour') {
      pauseScenario();
      setScenarioHour(event.target.valueAsNumber);
    }
    const { dam, edit } = event.target.dataset;
    if (dam && edit && state.edits.has(dam)) {
      state.edits.get(dam)[edit] = event.target.valueAsNumber;
      if (edit === 'start' && showingEvent()) element(`tagus-${dam}-start-time`).textContent = editStartLabel(event.target.valueAsNumber);
      renderBasicPlan();
      setRunError('');
      renderResults();
    }
  });

  panel.addEventListener('change', event => {
    const input = event.target;
    if (input.id === 'tagus-local-place') focusLocalPlace();
    if (input.id === 'tagus-checkpoint' && input.value) {
      const time = instant(input.value);
      if (time !== null) moveCutoff(time);
      input.value = '';
    } else if (input.id === 'tagus-sensor') {
      state.sensor = input.value;
      renderImagery();
    } else if (input.id === 'tagus-show-image') {
      state.imageryVisible = input.checked;
      updateOverlay();
    } else if (input.id === 'tagus-k') {
      state.kHours = Number(input.value);
      setRunError('');
      renderResults();
    } else if (input.id === 'tagus-result-metric') {
      state.resultMetric = input.value;
      renderResults();
      element('tagus-result-metric')?.focus();
    } else if (input.dataset.include) {
      const id = input.dataset.include;
      toggleDamEdit(id, input.checked);
      panel.querySelector('[data-include="' + id + '"]')?.focus();
    }
  });

  element('tagus-run-form').addEventListener('submit', event => {
    event.preventDefault();
    pauseScenario();
    if (!state.edits.size) return;
    try {
      const compare = showingEvent() ? compareTagusPerturbations : compareTagus;
      const trials = [1, 2, 4].map(kHours => ({ kHours, ...compare([...state.edits.values()], { kHours }) }));
      const selected = trials.find(trial => trial.kHours === state.kHours);
      state.result = {
        ...selected,
        signature: runSignature(),
        impactBySite: Object.fromEntries(archive.assets.map(asset => [
          asset.id, firstScenarioImpact(asset, selected.baseline.nodes[asset.id], selected.alternative.nodes[asset.id]),
        ])),
        sensitivity: trials.map(trial => ({
          kHours: trial.kHours, baseline: trial.baseline.nodes.almourol, alternative: trial.alternative.nodes.almourol,
        })),
      };
      state.changeView = showingEvent() ? 'change' : 'compare';
      state.resultMetric = 'outflow';
      const editedHours = [...state.edits.values()].filter(edit => edit.delta !== 0).map(edit => edit.start);
      state.scenarioHour = editedHours.length ? Math.min(...editedHours) : showingEvent() ? EVENT_WARNING_HOUR : 0;
      setRunError('');
      selectAsset('almourol');
      updateOverlay();
    } catch (error) {
      state.result = null;
      renderResults();
      setRunError(error.message);
    }
  });

  renderChain();
  renderSimulationContext();
  renderEdits();
  renderReplay();
  renderResults();
  return { selectAsset, switchTab, showOverlay: updateOverlay, pauseScenario, pauseStory: story.pause, toggleScenarioPlayback,
    publishTimeline, setTimeline, toggleTimeline, openEvidence, openCheckpoint, openEventActions,
    settlements, setDetailReady, focusLocalPlace, archive };
}
