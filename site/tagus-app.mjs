import { formatTime } from './tagus-archive.mjs';
import { numeric } from './tagus-charts.mjs';
import { loadTagusDetail } from './tagus-detail.mjs';
import { loadTagusRiverRoute, projectRiverTracks, riverMarkerTransform } from './tagus-river-route.mjs';
import { createTagusSitePopup } from './tagus-site-popup.mjs?v=case-boards-1';
import { loadTagusArchive, mountTagus } from './tagus-view.mjs?v=case-boards-1';
import { mountTagusNativeTimeline } from './tagus-native-timeline.mjs?v=native-shell-2';
import { createTagusWaterStudy } from './tagus-water-study.mjs?v=1';

const mapStyles = document.createElement('link');
mapStyles.rel = 'stylesheet';
mapStyles.href = new URL('./tagus-map.css?v=case-boards-1', import.meta.url);
document.head.append(mapStyles);

const app = document.querySelector('#app');
const stage = document.querySelector('#stage');
const panel = document.querySelector('#tagus');
const leftBoards = document.querySelector('#tagus-left');
const waterBoards = document.querySelector('#tagus-water-boards');
const waterSite = document.querySelector('#tagus-water-site');
const waterChanges = document.querySelector('#tagus-water-changes');
const sensors = document.querySelector('#sens');
const entry = document.querySelector('#bTagus');
const nativeTimeline = mountTagusNativeTimeline(document.querySelector('#tagus-native-timeline'), {
  onInput(value, kind) {
    if (waterOverview) waterStudy.select(value);
    else mounted?.setTimeline(value, kind);
  },
  onPlay(kind) { mounted?.toggleTimeline(kind); },
});

let active = false;
let mounted = null;
let loading = null;
let previousHash = '';
let waterOverview = false;
let monitorWorkspace = false;
let selectedAsset = 'cedillo';
let displayedFrame = null;
let pins = [];
let links = [];
let corridorExtent = [];
let overlayFrame = null;
let mapReady = false;
let priorModes = null;
let caseTab = 'replay';
let simulationContext = 'training';
let mapScenario = null;
let mapObserved = null;
let lastPlacement = null;
let returnFocus = false;
let originalSensors = null;
let simpleRelease = null;
const releasePanel = document.createElement('section');
releasePanel.className = 'card site';
releasePanel.id = 'tagus-release';
releasePanel.setAttribute('aria-labelledby', 'tagus-release-title');
releasePanel.innerHTML = `<h3 id="tagus-release-title">Dam release scenario</h3><p class="note" role="status">Loading the mapped Tagus reach…</p>`;
const caseModes = [
  { button: document.querySelector('#bMon'), tab: 'replay', label: 'Monitor' },
  { button: document.querySelector('#bOp'), tab: 'simulate', label: 'Dam operator' },
].filter(({ button }) => button);

const pinLayer = document.createElement('div');
pinLayer.id = 'tagus-pins';
pinLayer.hidden = true;
pinLayer.setAttribute('role', 'group');
pinLayer.setAttribute('aria-label', 'Tagus assets and flow direction');
stage.prepend(pinLayer);
const sitePopup = createTagusSitePopup(pinLayer, document.querySelector('.bar'), () => window.tagusMap?.viewport());

const evidenceLinks = [
  ['story', '', 'Sentinel-1 flood story'], ['satellite', 'Sentinel-1', 'Sentinel-1 · GFM'],
  ['satellite', 'Sentinel-2', 'Sentinel-2 catalogue'], ['satellite', 'ICEYE', 'ICEYE flood extent'],
  ['flows', '', 'Dam and gauge readings'],
];
const nativeLink = (view, product, label) =>
  `<button type="button" data-tagus-open="${view}" data-tagus-product="${product}">${label}</button>`;

function showNativeBoards() {
  leftBoards.innerHTML = `<section class="card src" id="tagus-sources"></section>
    <section class="card key" id="tagus-key"><h3><span>Map key</span><button class="x" type="button" data-hide="tagus-key" aria-label="Hide map key">–</button></h3>
    <div class="lg"><div>◇ Dam</div><div>● River gauge</div><div>→ Downstream</div>
    <div><i class="ramp" style="width:40px;display:inline-block"></i> Water occurrence</div></div></section>`;
  leftBoards.prepend(releasePanel);
  leftBoards.hidden = false;
  window.dispatchEvent(new Event('tagus-boards-changed'));
}

const waterStudy = createTagusWaterStudy({
  onSelection: renderWaterBoards,
  onFrame(frame) { if (waterOverview) showMapFrame(frame); },
});
const waterLegend = [['Water now', '#40e6cc'], ['New water (≥3 dB)', '#9effed'],
  ['Water lost (≥3 dB)', '#2a8f8a'], ['Wet before', '#1a5c5e']];
let waterBoardKey = '';

function renderWaterBoards(snapshot) {
  if (!active || !waterOverview) return;
  const { dates = [], areas = [], selected = [], radar, water, status, mapStatus, gridSpacingMetres } = snapshot;
  const { renderSite, renderChanges, renderSources } = window.caseWaterBoards;
  const key = JSON.stringify([dates.length, selected, radar, water, status]);
  if (key !== waterBoardKey) {
    waterBoardKey = key;
    const fields = { dates, areas, selected };
    const ready = dates.length > 0;
    renderSite(waterSite, {
      ...fields,
      id: waterSite.id, title: 'Site · real Sentinel-1', name: 'Lower Tagus', nameHeading: true,
      chartId: 'tagus-water-chart', chartLabel: 'Sentinel-1 water area on the lower Tagus over time',
      onClose: closeTagus, onDate: waterStudy.select,
      note: ready ? undefined : status === 'error' ? 'The Sentinel-1 catalogue could not be loaded.' : 'Loading archived radar scenes…',
      controls: ready ? [
        { id: 'tagus-water-radar', label: 'Radar', pressed: radar, onClick: () => waterStudy.setRadar(!radar) },
        { id: 'tagus-water-mask', label: 'Water', pressed: water, onClick: () => waterStudy.setWater(!water) },
        { id: 'tagus-water-all', label: `All ${dates.length} dates`, onClick: waterStudy.selectAll },
      ] : status === 'error' ? [{ id: 'tagus-water-retry', label: 'Retry', onClick: waterStudy.activate }] : [],
      legend: ready && water ? waterLegend : [],
      extra: `<p class="note" id="tagus-water-map-status" role="status" hidden></p>
        <div class="seg"><button type="button" id="tagus-water-replay" ${mounted ? '' : 'disabled'}>Flood replay</button></div>`,
    });
    renderChanges(waterChanges, {
      ...fields, id: waterChanges.id, title: 'Changes · Tagus', sensor: 'Sentinel-1',
      extra: ready ? '<p class="note tagus-water-footprint">Areas cover the archived lower Tagus footprint.</p>' : '',
    });
    renderSources(document.querySelector('#tagus-sources'), {
      ...fields, id: 'tagus-sources', title: 'Data · Tagus', sensor: 'Sentinel-1', product: 'radar',
      description: ready ? `${dates.length} archived VV scenes · ${gridSpacingMetres} m mapped grid` : 'Archived Sentinel-1 VV scenes',
      details: `<dl><dt>Archive</dt><dd><a href="data/tagus/story/manifest.json" target="_blank" rel="noopener">Scene dates, thresholds and water areas</a></dd>
        <dt>Scene timing</dt><dd>Acquisition dates. Public availability unverified.</dd>
        <dt>Water changes</dt><dd>Mapped gains and losses require a backscatter change of at least 3 dB.</dd>
        <dt>Buildings</dt><dd>Overture Maps</dd><dt>Gauges and releases</dt><dd>CHT, APA and +ATLANTIC archives</dd>
        <dt>Other satellite sources</dt><dd>Sentinel-2 catalogue, Copernicus GFM and ICEYE flood mapping</dd></dl>`,
      extra: `<div class="seg">${nativeLink('story', '', 'Radar story')}${nativeLink('flows', '', 'Station flows')}</div>`,
    });
    nativeTimeline.set(waterStudy.timelineState());
  }
  const statusLabel = waterSite.querySelector('#tagus-water-map-status');
  statusLabel.textContent = mapStatus === 'error' ? 'This radar image could not be loaded. Select another date to retry.' : '';
  statusLabel.hidden = !statusLabel.textContent;
}

function showCaseSensors() {
  if (originalSensors !== null) return;
  originalSensors = sensors.innerHTML;
  sensors.innerHTML = `<div class="seg tagus-case-sensors">${evidenceLinks.map(args => nativeLink(...args)).join('')}</div>`;
}

function handleCaseShortcut(event) {
  const button = event.target.closest('button');
  if (!button || !mounted) return;
  const { tagusOpen: view, tagusProduct: product } = button.dataset;
  if (!view) return;
  openReplayEvidence(view, product);
  sensors.closest('.menu').classList.remove('open');
  document.querySelector('#smT').setAttribute('aria-expanded', 'false');
}

leftBoards.addEventListener('click', handleCaseShortcut);
sensors.addEventListener('click', handleCaseShortcut);
waterSite.addEventListener('click', event => {
  if (event.target.id === 'tagus-water-replay') openReplayEvidence('station');
});

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgNode(tag, attributes = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

const flowOverlay = svgNode('svg', { class: 'tagus-flow-overlay', 'aria-hidden': 'true' });
const reachLayer = svgNode('g');
const leaderLayer = svgNode('g');
const anchorLayer = svgNode('g');
flowOverlay.append(reachLayer, leaderLayer, anchorLayer);

const flowLegend = document.createElement('section');
flowLegend.className = 'tagus-flow-legend';
flowLegend.setAttribute('aria-label', 'Tagus map legend');
flowLegend.hidden = true;
flowLegend.innerHTML = `<div class="tagus-flow-legend-head"><strong>Flow direction</strong>
    <div class="tagus-flow-legend-actions">
      <button type="button" class="tagus-flow-fit">Fit case</button>
      <button type="button" class="tagus-flow-detail" hidden>3D detail</button>
    </div></div>
  <ul>
    <li><span class="tagus-flow-sample tagus-flow-upstream" aria-hidden="true"></span>Upstream</li>
    <li><span class="tagus-flow-sample tagus-flow-selected" aria-hidden="true"></span>Selected</li>
    <li><span class="tagus-flow-sample tagus-flow-downstream" aria-hidden="true"></span>Downstream</li>
  </ul>
  <p class="tagus-flow-route-label">Downstream arrows · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></p>
  <div class="tagus-flow-legend-context">
    <p class="tagus-flow-context" hidden></p>
    <button type="button" id="tagus-map-scenario-play" aria-controls="tagus-scenario-hour" aria-label="Play scenario on map" hidden>Play run</button>
  </div>
  <p class="tagus-flow-change-key" hidden>Routed changes · Amber rises · Yellow-green falls</p>`;
flowLegend.querySelector('.tagus-flow-fit').addEventListener('click', fitMap);
const detailButton = flowLegend.querySelector('.tagus-flow-detail');
detailButton.addEventListener('click', () => mounted?.focusLocalPlace());
const flowContext = flowLegend.querySelector('.tagus-flow-context');
const flowChangeKey = flowLegend.querySelector('.tagus-flow-change-key');
const mapPlaybackButton = flowLegend.querySelector('#tagus-map-scenario-play');
mapPlaybackButton.addEventListener('click', () => mounted?.toggleScenarioPlayback?.());
pinLayer.append(flowOverlay, flowLegend);

function openTagusRoute() {
  previousHash = location.hash === '#tagus' ? '' : location.hash;
  history.pushState(history.state, '', '#tagus');
  showTagus();
}

function closeTagus() {
  returnFocus = true;
  const url = new URL(location.href);
  url.hash = previousHash;
  history.replaceState(history.state, '', url);
  hideTagus();
}

function showMapFrame(frame) {
  const contextualChange = displayedFrame?.storyLabel !== frame?.storyLabel;
  displayedFrame = frame;
  if (contextualChange) updateFlowDisplay();
  if (active && mapReady) window.tagusMap.showFrame(frame);
}

function setWaterOverview(enabled) {
  if (waterOverview === enabled) return;
  waterOverview = enabled;
  waterBoards.hidden = !enabled;
  panel.hidden = enabled;
  if (enabled) {
    waterBoardKey = '';
    mounted?.pauseStory();
    waterStudy.activate();
  } else {
    waterStudy.deactivate();
    nativeTimeline.hide();
  }
  showMapFrame(null);
  refreshPinPlacement();
}

function openReplayEvidence(view, product) {
  if (!active) return;
  const fromOverview = waterOverview;
  monitorWorkspace = true;
  setWaterOverview(false);
  mounted?.openEvidence(view, product);
  if (fromOverview) fitMap();
}

function openWaterOverview() {
  monitorWorkspace = false;
  setWaterOverview(true);
  if (mounted) mounted.switchTab('replay');
  else changeTab('replay');
  mounted?.pauseStory();
  fitMap();
}

function focusCaseViewport() {
  if (matchMedia('(max-width: 1000px)').matches) {
    requestAnimationFrame(() => {
      if (active) scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
  }
}

function popupSnapshot(id) {
  const index = pins.findIndex(({ asset }) => asset.id === id);
  if (index < 0) return null;
  const sources = mounted?.archive.sources;
  const scenario = caseTab === 'simulate' ? mapScenario : null;
  const node = scenario?.nodes.find(node => node.id === id);
  const readings = scenario?.context === 'event-action' ? (Array.isArray(node?.observed) ? node.observed :
    node?.observed ? [node.observed] : []) :
    mapObserved?.readingsBySite?.[id] ?? mapObserved?.nodes?.filter(item => item.id === id) ?? [];
  return {
    asset: pins[index].asset,
    upstream: pins[index - 1]?.asset,
    downstream: pins[index + 1]?.asset,
    tab: caseTab,
    simulationContext,
    scenario,
    node,
    observationMode: mapObserved?.mode,
    readings: readings.map(reading => ({ ...reading, source: sources?.[reading.sourceId] })),
  };
}

function refreshSitePopup() {
  if (sitePopup.assetId) sitePopup.refresh(popupSnapshot(sitePopup.assetId));
}

function updatePinSelection(id) {
  if (sitePopup.assetId && sitePopup.assetId !== id) sitePopup.close();
  selectedAsset = id;
  const selectedIndex = pins.findIndex(({ asset }) => asset.id === id);
  if (selectedIndex < 0) return;
  const selectedName = pins[selectedIndex].asset.name;
  pins.forEach(({ button, anchor, leader }, index) => {
    const relation = index < selectedIndex ? 'upstream' : index > selectedIndex ? 'downstream' : 'selected';
    const description = relation === 'selected' ? 'Selected site' :
      `${relation === 'upstream' ? 'Upstream' : 'Downstream'} of ${selectedName}`;
    button.dataset.relation = relation;
    button.setAttribute('aria-pressed', String(relation === 'selected'));
    button.dataset.relationDescription = description;
    anchor.dataset.relation = relation;
    anchor.setAttribute('r', relation === 'selected' ? '5' : '3.5');
    leader.dataset.relation = relation;
  });
  links.forEach(({ group }, index) => {
    group.dataset.relation = index < selectedIndex ? 'upstream' : 'downstream';
  });
  updateFlowDisplay();
}

function createPins({ assets, connections }, riverRoute) {
  pins = assets.map(asset => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tagus-map-pin';
    button.dataset.asset = asset.id;
    button.setAttribute('aria-label', `Select ${asset.name} on map`);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'tagus-site-popup');
    button.hidden = true;
    const symbol = document.createElement('i');
    symbol.className = 'tagus-node-symbol' + (asset.kind === 'gauge' ? ' tagus-gauge-symbol' : '');
    symbol.setAttribute('aria-hidden', 'true');
    const labels = document.createElement('span');
    labels.className = 'tagus-pin-labels';
    const readout = document.createElement('span');
    readout.className = 'tagus-pin-flow';
    readout.hidden = true;
    const onsetLabel = document.createElement('span');
    onsetLabel.className = 'tagus-pin-onset';
    onsetLabel.hidden = true;
    labels.append(asset.name, readout, onsetLabel);
    button.append(symbol, labels);
    button.addEventListener('click', () => {
      mounted?.selectAsset(asset.id);
      sitePopup.open(popupSnapshot(asset.id), button);
    });
    pinLayer.append(button);
    const anchor = svgNode('circle', { class: 'tagus-flow-anchor', display: 'none' });
    const leader = svgNode('path', { class: 'tagus-flow-leader', display: 'none' });
    anchorLayer.append(anchor);
    leaderLayer.append(leader);
    return { asset, button, anchor, leader, readout, onsetLabel };
  });
  links = connections.map(({ from, to }) => {
    const group = svgNode('g', { 'data-from': from, 'data-to': to, display: 'none' });
    const shadow = svgNode('path', { class: 'tagus-flow-shadow' });
    const signal = svgNode('path', { class: 'tagus-flow-signal' });
    const line = svgNode('path', { class: 'tagus-flow-line' });
    const arrow = svgNode('path', { class: 'tagus-flow-arrow', d: 'M -5 -4 L 5 0 L -5 4 Z' });
    group.append(shadow, signal, line, arrow);
    reachLayer.append(group);
    return { from, to, coordinates: riverRoute.get(`${from}/${to}`) ?? [], group, shadow, signal, line, arrow,
      tracks: [] };
  });
  const sectionPoints = links.flatMap(link => link.coordinates);
  corridorExtent = [...assets];
  if (sectionPoints.length) {
    const [firstLon, firstLat] = sectionPoints[0];
    const bounds = sectionPoints.reduce(([west, south, east, north], [lon, lat]) =>
      [Math.min(west, lon), Math.min(south, lat), Math.max(east, lon), Math.max(north, lat)],
    [firstLon, firstLat, firstLon, firstLat]);
    corridorExtent.push({ lon: bounds[0], lat: bounds[1] }, { lon: bounds[2], lat: bounds[3] });
  }
  if (links.some(link => !link.coordinates.length)) {
    flowLegend.querySelector('.tagus-flow-route-label').textContent = 'River trace unavailable for some reaches';
  }
  flowLegend.hidden = false;
  updatePinSelection(selectedAsset);
}

const scenarioLabels = { base: 'Baseline', alternative: 'Alternative', change: 'Change', compare: 'Compare' };
const observationTypes = { day: 'daily mean', hour: 'hourly observation', spot: 'spot reading' };
const onsetLabels = { Inflow: 'Inflow changed', Outflow: 'Outflow changed',
  'Inflow and outflow': 'Inflow + outflow changed', 'River discharge': 'Flow changed' };

function formatChange(value) {
  const visibleValue = Math.abs(value) < 0.05 ? 0 : value;
  return visibleValue > 0 ? '+' + numeric(visibleValue, 1) : numeric(visibleValue, 1);
}

function updateFlowDisplay() {
  refreshPinPlacement();
  const scenario = caseTab === 'simulate' ? mapScenario : null;
  const eventAction = scenario?.context === 'event-action';
  const storyLabel = caseTab === 'replay' ? displayedFrame?.storyLabel : null;
  const observation = caseTab === 'replay' && !mapObserved?.story ?
    mapObserved?.nodes.find(node => node.id === selectedAsset && Number.isFinite(node.value)) : null;
  const mode = scenario?.mode === 'baseline' ? 'base' : scenario?.mode;
  const observationType = observationTypes[observation?.precision] ?? 'observation';
  const values = new Map(scenario?.nodes.map(node => [node.id, node]) ?? []);
  const interval = scenario ? `${scenario.hour}–${scenario.hour + 1}` : '';
  if (mode) pinLayer.dataset.flowMode = mode;
  else if (observation) pinLayer.dataset.flowMode = 'observed';
  else delete pinLayer.dataset.flowMode;

  for (const { asset, button, anchor, readout, onsetLabel } of pins) {
    const node = values.get(asset.id);
    const request = scenario && mode !== 'base' && scenario.edits.find(edit => edit.damId === asset.id &&
      edit.delta !== 0 && scenario.hour >= edit.start && scenario.hour < edit.start + edit.duration);
    const onset = node && mode !== 'base' && scenario.hour === node.firstImpactHour;
    const onsetText = onset ? (onsetLabels[node.impactQuantity] ?? 'Flow changed') : '';
    let text = '';
    let details = '';
    if (node) {
      if (mode === 'compare') text = `${numeric(node.base, 1)} → ${numeric(node.alternative, 1)} m³/s`;
      else if (mode === 'change') text = `${formatChange(node.delta)} m³/s`;
      else text = `${numeric(node[mode === 'base' ? 'base' : 'alternative'], 1)} m³/s`;
      const measure = asset.kind === 'gauge' ? 'river discharge' : 'dam outflow';
      const quantity = mode === 'compare' ? 'baseline to alternative ' + measure :
        mode === 'change' ? 'change in ' + measure : scenarioLabels[mode].toLowerCase() + ' ' + measure;
      details = eventAction ? `${scenario.timeLabel}, hypothetical ${quantity} ${text}` :
        `Synthetic hour ${interval}, ${quantity} ${text}`;
      if (eventAction) text = `Δ ${text}`;
      if (mode !== 'base' && Number.isFinite(node.controlled) && Number.isFinite(node.spill)) {
        details += `, alternative controlled ${numeric(node.controlled, 1)} m³/s, spill ${numeric(node.spill, 1)} m³/s`;
      }
      if (request) details += `, active release edit ${formatChange(request.delta)} m³/s`;
      if (onset) details += `. ${onsetText.replace(' + ', ' and ')} from baseline for the first time in the model.`;
    } else if (observation?.id === asset.id) {
      text = `${numeric(observation.value, 1)} ${observation.unit}`;
      details = `Archived ${observationType} ${text}, ${formatTime(observation.time)}`;
      if (mapObserved.mode === 'known' && observation.availableAt) {
        details += `. Public by ${formatTime(observation.availableAt)}`;
      }
    }
    readout.textContent = text;
    readout.hidden = !text;
    onsetLabel.textContent = onsetText;
    onsetLabel.hidden = !onset;
    if (onset) {
      button.dataset.impact = 'onset';
      anchor.dataset.impact = 'onset';
    } else {
      delete button.dataset.impact;
      delete anchor.dataset.impact;
    }
    button.toggleAttribute('data-active-edit', Boolean(request));
    const description = button.dataset.relationDescription;
    const descriptionWithFlow = details ? `${description}. ${details}` : description;
    if (descriptionWithFlow) {
      button.title = descriptionWithFlow;
      button.setAttribute('aria-description', descriptionWithFlow);
    }
  }

  for (const { from, to, group } of links) {
    const node = values.get(from);
    const change = values.get(to)?.arrivalDelta;
    const discharge = mode === 'change' ? Math.abs(change) : node?.[mode === 'base' ? 'base' : 'alternative'];
    if (Number.isFinite(discharge)) {
      group.style.setProperty('--tagus-flow-width', (2.1 + Math.min(2.5, discharge / 100)) + 'px');
    } else group.style.removeProperty('--tagus-flow-width');
    if (mode && mode !== 'base' && Number.isFinite(change)) {
      group.dataset.flowDelta = String(change);
    } else delete group.dataset.flowDelta;
    const changed = mode && mode !== 'base' && Math.abs(change) >= scenario.impactThreshold;
    if (changed) {
      group.dataset.flowChange = change > 0 ? 'increase' : 'decrease';
      group.style.setProperty('--tagus-flow-signal-width', (5 + Math.min(3, Math.abs(change) / 16)) + 'px');
    } else {
      delete group.dataset.flowChange;
      group.style.removeProperty('--tagus-flow-signal-width');
    }
  }

  flowContext.hidden = !scenario && !observation && !storyLabel;
  flowChangeKey.hidden = !scenario || mode === 'base';
  mapPlaybackButton.hidden = !scenario;
  if (scenario) {
    flowContext.textContent = eventAction ? `${scenario.timeLabel} · What-if` : `Synthetic hour ${interval} · ${scenarioLabels[mode]}`;
  } else if (storyLabel) {
    flowContext.textContent = storyLabel;
  } else if (observation) {
    flowContext.textContent = `Archived ${observationType} · ${formatTime(observation.time)}`;
  }
}

function updateCaseModes() {
  for (const { button, tab, label } of caseModes) {
    button.textContent = label;
    button.setAttribute('aria-pressed', String(tab === caseTab));
  }
}

function changeTab(tab) {
  const changed = tab !== caseTab;
  caseTab = tab;
  if (!active) return;
  updateCaseModes();
  updateFlowDisplay();
  refreshSitePopup();
  if (changed && tab === 'simulate') fitMap();
  else if (changed) focusCaseViewport();
}

function scenarioPlaybackChanged(playing) {
  mapPlaybackButton.textContent = playing ? 'Pause run' : 'Play run';
  mapPlaybackButton.setAttribute('aria-label', playing ? 'Pause scenario on map' : 'Play scenario on map');
  refreshPinPlacement();
}

function watchScenario() {
  app.scrollIntoView({ block: 'start' });
  mapPlaybackButton.focus({ preventScroll: true });
}

function showScenario(summary) {
  const entering = summary && !mapScenario;
  mapScenario = summary;
  updateFlowDisplay();
  refreshSitePopup();
  if (entering && caseTab === 'simulate') fitMap();
}

function showObserved(summary) {
  mapObserved = summary;
  updateFlowDisplay();
  refreshSitePopup();
}

function fitMap() {
  if (active && mounted && mapReady) {
    resetReleaseReach();
    const waterfront = waterOverview ? mounted.settlements.find(({ id }) => id === 'abrantes') : null;
    if (waterfront) window.tagusMap.fitWaterfront(waterfront);
    else window.tagusMap.fit(corridorExtent);
    focusCaseViewport();
  }
}

function resetReleaseReach() {
  simpleRelease?.resetMapButton();
  if (mapReady) window.tagusMap.clearReleaseReach();
}

function prepareSimpleRelease(reaches) {
  import('./tagus-release.mjs?v=1').then(({ mountTagusRelease }) => mountTagusRelease(releasePanel, {
    reaches,
    showReach(route) {
      if (!active || !mapReady) return;
      window.tagusMap.fitReleaseReach(route);
      focusCaseViewport();
    },
    showLocal: fitMap,
  })).then(release => { simpleRelease = release; }).catch(error => {
    releasePanel.querySelector('[role="status"]').textContent = error.message;
  });
}

function afterMapReady() {
  const map = window.tagusMap;
  if (!active || !mounted || !map || mapReady) return;
  mapReady = true;
  showCaseSensors();
  map.enter(corridorExtent);
  if (waterOverview) fitMap();
  mounted.setDetailReady();
  detailButton.hidden = mounted.settlements.length === 0;
  map.showFrame(displayedFrame);
  refreshPinPlacement();
}

function placeLinks(map, width, height) {
  for (const link of links) {
    const { coordinates, group, shadow, signal, line, arrow } = link;
    link.tracks = projectRiverTracks(coordinates, map.project, width, height);
    if (!link.tracks.length) {
      group.setAttribute('display', 'none');
      continue;
    }
    group.removeAttribute('display');
    const path = link.tracks.map(({ points }) => 'M ' +
      points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L ')).join(' ');
    shadow.setAttribute('d', path);
    signal.setAttribute('d', path);
    line.setAttribute('d', path);
    const mainTrack = link.tracks.reduce((a, b) => a.length >= b.length ? a : b);
    arrow.setAttribute('transform', riverMarkerTransform(mainTrack, mainTrack.length / 2));
    if (mainTrack.length < 10) arrow.setAttribute('display', 'none');
    else arrow.removeAttribute('display');
  }
}

function placeLegend(points, usable) {
  const inset = 12;
  const legendWidth = flowLegend.offsetWidth;
  const legendHeight = flowLegend.offsetHeight;
  const left = usable.left + inset;
  const top = usable.top + inset;
  const right = Math.max(left, usable.right - legendWidth - inset);
  const bottom = Math.max(top, usable.bottom - legendHeight - inset);
  const anchors = [...points.values()].filter(point => point.inBounds);
  const samples = links.flatMap(({ tracks }) => tracks.flatMap(({ points: track }) => {
    const stride = Math.max(1, Math.floor(track.length / 8));
    return track.filter((_, index) => index % stride === 0);
  }));

  let best;
  const corners = [[left, bottom], [right, bottom], [left, top], [right, top]];
  for (const [left, y] of corners) {
    const box = { left, top: y, right: left + legendWidth, bottom: y + legendHeight };
    const inside = ([x, y]) => x >= box.left - 6 && x <= box.right + 6 && y >= box.top - 6 && y <= box.bottom + 6;
    const overlap = anchors.filter(({ x, y }) => inside([x, y])).length * 10 + samples.filter(inside).length;
    if (!best || overlap < best.overlap) best = { ...box, overlap };
    if (!overlap) break;
  }
  flowLegend.style.left = best.left + 'px';
  flowLegend.style.top = best.top + 'px';
  flowLegend.style.bottom = 'auto';
  return best;
}

function schedulePinPlacement() {
  if (active && overlayFrame === null) overlayFrame = requestAnimationFrame(placePins);
}

function refreshPinPlacement() {
  lastPlacement = null;
  schedulePinPlacement();
}

function placePins() {
  overlayFrame = null;
  if (!active || app.dataset.releaseReach === 'tagus') return;
  const map = window.tagusMap;
  if (map && mapReady) {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const usable = map.viewport();
    const points = new Map(pins.map(({ asset }) => {
      const [projectedX, projectedY, z] = map.project(asset.lon, asset.lat);
      const x = Math.round(projectedX);
      const y = Math.round(projectedY);
      const inBounds = z >= -1 && z <= 1 && x > usable.left + 4 && x < usable.right - 4 && y > usable.top + 5 && y < usable.bottom - 5;
      return [asset.id, { x, y, inBounds }];
    }));
    const placement = [width, height, usable.left, usable.right, usable.top, usable.bottom];
    for (const { x, y, inBounds } of points.values()) placement.push(x, y, inBounds);
    const placementKey = placement.join(',');
    if (placementKey === lastPlacement) return;
    lastPlacement = placementKey;
    pinLayer.style.setProperty('--tagus-map-width', `${usable.right - usable.left}px`);
    placeLinks(map, width, height);

    const occupied = [placeLegend(points, usable)];
    const priority = pins.slice().sort((a, b) => Number(b.asset.id === selectedAsset) - Number(a.asset.id === selectedAsset));
    for (const { asset, button, anchor, leader } of priority) {
      const { x, y, inBounds } = points.get(asset.id);
      button.hidden = !inBounds;
      if (!inBounds) {
        anchor.setAttribute('display', 'none');
        leader.setAttribute('display', 'none');
        continue;
      }
      anchor.removeAttribute('display');
      anchor.setAttribute('cx', x);
      anchor.setAttribute('cy', y);

      const boxWidth = button.offsetWidth;
      const boxHeight = button.offsetHeight;
      const gap = 6;
      const rowHeight = boxHeight + 4;
      const clampLeft = left => Math.max(usable.left + 4, Math.min(usable.right - boxWidth - 4, Math.round(left)));
      const near = [x - boxWidth / 2, x + gap, x - boxWidth - gap].map(clampLeft);
      const fallback = [usable.left + 4, (usable.left + usable.right - boxWidth) / 2, usable.right - boxWidth - 4].map(clampLeft);
      const available = (left, top) => top >= usable.top + 4 && top <= usable.bottom - boxHeight - 4 &&
        !occupied.some(box => left < box.right + 3 && left + boxWidth > box.left - 3 &&
          top < box.bottom + 3 && top + boxHeight > box.top - 3);
      let position;
      for (const columns of [near, fallback]) {
        for (let row = 0; row < pins.length && !position; row++) {
          const above = y - boxHeight - gap - row * rowHeight;
          const below = y + gap + row * rowHeight;
          for (const left of columns) {
            if (available(left, above)) { position = { left, top: above }; break; }
            if (available(left, below)) { position = { left, top: below }; break; }
          }
        }
        if (position) break;
      }
      if (!position) {
        button.hidden = true;
        leader.setAttribute('display', 'none');
        continue;
      }
      const { left, top } = position;
      occupied.push({ left, right: left + boxWidth, top, bottom: top + boxHeight });
      button.style.transform = `translate(${left}px,${top}px)`;
      leader.removeAttribute('display');
      const labelX = Math.max(left + 3, Math.min(left + boxWidth - 3, x));
      const labelY = top < y ? top + boxHeight : top;
      leader.setAttribute('d', `M ${x} ${y} L ${labelX} ${labelY}`);
    }
    sitePopup.position();
  }
}

async function showTagus() {
  const entering = !active;
  if (entering) {
    priorModes = caseModes.map(({ button }) => ({
      label: button.textContent, pressed: button.getAttribute('aria-pressed'),
    }));
  }
  active = true;
  app.classList.add('tagus-active');
  if (entering) {
    showNativeBoards();
    openWaterOverview();
  }
  updateCaseModes();
  panel.hidden = waterOverview;
  entry.setAttribute('aria-pressed', 'true');
  pinLayer.hidden = false;
  schedulePinPlacement();
  if (entering) focusCaseViewport();
  if (!mounted && !loading) {
    panel.textContent = 'Loading Tagus archive…';
    loading = Promise.all([
      loadTagusArchive(), loadTagusRiverRoute().catch(() => new Map()), loadTagusDetail().catch(() => null),
    ]).then(([archive, riverRoute, detail]) => {
      const requestedTab = caseTab;
      mounted = mountTagus(panel, archive, {
        selectAsset: updatePinSelection,
        changeTab,
        showScenario,
        scenarioPlaybackChanged,
        showTimeline: state => { if (active && !waterOverview) nativeTimeline.set(state); },
        simulationContextChanged(context) {
          simulationContext = context;
          refreshSitePopup();
        },
        watchScenario,
        showObserved,
        focusLocalPlace(place) {
          resetReleaseReach();
          const result = window.tagusMap.focusSettlement(place);
          focusCaseViewport();
          return result;
        },
        showFrame(frame) { if (!waterOverview) showMapFrame(frame); },
        fit: fitMap,
        fitFrame(bounds) {
          if (active && mapReady) {
            resetReleaseReach();
            window.tagusMap.fitFrame(bounds);
            focusCaseViewport();
          }
        },
        close: closeTagus,
      }, detail);
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn';
      back.id = 'tagus-back-to-imagery';
      back.textContent = 'Back to imagery';
      back.addEventListener('click', () => {
        openWaterOverview();
        waterSite.querySelector('#tagus-water-replay')?.focus({ preventScroll: true });
      });
      panel.prepend(back);
      createPins(archive, riverRoute);
      prepareSimpleRelease(riverRoute);
      if (requestedTab === 'simulate') mounted.switchTab(requestedTab);
      if (waterSite.querySelector('#tagus-water-replay')) waterSite.querySelector('#tagus-water-replay').disabled = false;
      afterMapReady();
    }).catch(error => {
      panel.textContent = 'Could not load the Tagus archive. ' + error.message;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.addEventListener('click', showTagus);
      panel.append(retry);
      if (waterSite.querySelector('#tagus-water-replay')) waterSite.querySelector('#tagus-water-replay').disabled = false;
    }).finally(() => { loading = null; });
  } else {
    mounted?.publishTimeline();
    afterMapReady();
  }
}

function hideTagus() {
  if (!active) return;
  mounted?.pauseScenario?.();
  mounted?.pauseStory?.();
  waterStudy.deactivate();
  waterOverview = false;
  waterBoards.hidden = true;
  active = false;
  app.classList.remove('tagus-active');
  panel.hidden = true;
  leftBoards.hidden = true;
  nativeTimeline.hide();
  if (originalSensors !== null) {
    sensors.innerHTML = originalSensors;
    originalSensors = null;
  }
  window.dispatchEvent(new Event('tagus-boards-changed'));
  pinLayer.hidden = true;
  sitePopup.close();
  entry.setAttribute('aria-pressed', 'false');
  caseModes.forEach(({ button }, index) => {
    button.textContent = priorModes[index].label;
    button.setAttribute('aria-pressed', priorModes[index].pressed || 'false');
  });
  if (overlayFrame !== null) cancelAnimationFrame(overlayFrame);
  overlayFrame = null;
  lastPlacement = null;
  resetReleaseReach();
  if (mapReady) window.tagusMap.leave();
  mapReady = false;
  if (returnFocus) (entry.getClientRects().length ? entry : document.querySelector('#caseMenuButton')).focus({ preventScroll: true });
  returnFocus = false;
}

function syncRoute() {
  if (location.hash !== '#tagus') {
    hideTagus();
  } else if (!active) {
    const url = new URL(location.href);
    url.hash = '';
    history.replaceState(history.state, '', url);
  }
}

entry.addEventListener('click', () => active ? closeTagus() : openTagusRoute());
for (const { button, tab } of caseModes) {
  button.addEventListener('click', event => {
    if (!active) return;
    event.stopImmediatePropagation();
    if (tab === 'replay' && !monitorWorkspace) openWaterOverview();
    else {
      setWaterOverview(false);
      if (mounted) mounted.switchTab(tab);
      else changeTab(tab);
    }
  }, { capture: true });
}
window.addEventListener('hashchange', syncRoute);
window.addEventListener('popstate', syncRoute);
window.addEventListener('pageshow', () => {
  if (active) focusCaseViewport();
}, { once: true });
window.addEventListener('tagus-map-ready', afterMapReady);
window.addEventListener('tagus-terrain-ready', refreshPinPlacement);
window.addEventListener('tagus-boards-changed', refreshPinPlacement);
window.addEventListener('map-layout-changed', refreshPinPlacement);
window.addEventListener('map-frame-rendered', schedulePinPlacement);
window.addEventListener('tagus-exit-request', () => { if (active) closeTagus(); });
window.addEventListener('tagus-fit-case', fitMap);
syncRoute();
