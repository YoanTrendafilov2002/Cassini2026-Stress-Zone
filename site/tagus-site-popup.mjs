import { formatTime } from './tagus-archive.mjs';
import { escapeHtml as html, numeric } from './tagus-charts.mjs';
import { eventHourLabel } from './tagus-event-actions.mjs';

const OBSERVATION_LABELS = { day: 'Daily mean', hour: 'Hourly sample', spot: 'Spot reading', 'archive-clock': 'Chart-derived estimate' };
const PRIORITY = ['outflow', 'flow', 'inflow', 'stage', 'level', 'elevation', 'storage', 'volume'];
const RESOLUTION = ['hour', 'spot', 'day', 'archive-clock'];
const M3 = 1e6;

const finite = value => Number.isFinite(value);
const flow = value => numeric(value, 2) + ' m³/s';
const volume = value => numeric(value / M3, 3) + ' million m³';
const interval = hour => 'Hour ' + hour + '–' + (hour + 1);

function signedFlow(value) {
  const rounded = Math.abs(value) < .005 ? 0 : value;
  return (rounded > 0 ? '+' : '') + flow(rounded);
}

function terms(rows, className) {
  const entries = rows.filter(([, value]) => value !== null);
  return entries.length ? '<dl class="' + className + '">' + entries.map(([term, value]) =>
    '<div><dt>' + html(term) + '</dt><dd>' + html(value) + '</dd></div>').join('') + '</dl>' : '';
}

function sourceLink(source) {
  if (!source?.name || !source.url) return '';
  try {
    const url = new URL(source.url);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return '<a data-site-popup-source href="' + html(url.href) +
      '" target="_blank" rel="noopener noreferrer">' + html(source.name) + '</a>';
  } catch {
    return '';
  }
}

function firstChange({ asset, scenario, node }, labelHour) {
  const threshold = finite(scenario.impactThreshold) ? flow(scenario.impactThreshold) : null;
  if (!finite(node.firstImpactHour) || !node.impactQuantity) {
    return threshold ? '<p class="tagus-popup-muted">No flow change reaches ' + html(threshold) + ' in this run.</p>' : '';
  }
  const impact = labelHour(node.firstImpactHour) + ' · ' + node.impactQuantity;
  const distinct = asset.kind === 'dam' && node.firstInflowHour !== node.firstOutflowHour;
  const later = distinct && finite(node.firstInflowHour) && node.firstInflowHour > node.firstImpactHour ?
    'Inflow · ' + labelHour(node.firstInflowHour) :
    distinct && finite(node.firstOutflowHour) && node.firstOutflowHour > node.firstImpactHour ?
      'Outflow · ' + labelHour(node.firstOutflowHour) : null;
  return '<section class="tagus-popup-onset"><h3>First modelled change</h3><p>' + html(impact) +
    (threshold ? ' · ≥' + html(threshold) : '') + '</p>' + (later ? '<p>' + html(later) + '</p>' : '') + '</section>';
}

function scenarioBody({ asset, scenario, node }) {
  if (!scenario || !node) {
    return '<p class="tagus-popup-muted">Run the training scenario to see flow, storage and arrival at this site.</p>';
  }
  const measure = asset.kind === 'gauge' ? 'River discharge' : 'Dam outflow';
  const showAlternative = scenario.mode !== 'base' && scenario.mode !== 'baseline';
  const dam = asset.kind === 'dam';
  const storageHour = scenario.hour + 1;
  const edit = showAlternative ? scenario.edits?.find(item => item.damId === asset.id &&
    item.start <= scenario.hour && scenario.hour < item.start + item.duration) : null;
  const main = [
    ['Baseline', finite(node.base) ? flow(node.base) : null],
    ['Alternative', showAlternative && finite(node.alternative) ? flow(node.alternative) : null],
    ['Change', showAlternative && finite(node.delta) ? signedFlow(node.delta) : null],
  ];
  const inputs = [
    ['Baseline inflow', dam && finite(node.baselineInflow) ? flow(node.baselineInflow) : null],
    ['Baseline storage · end at hour ' + storageHour, finite(node.baseStorage) ? volume(node.baseStorage) : null],
    ['Alternative inflow', showAlternative && dam && finite(node.alternativeInflow) ? flow(node.alternativeInflow) : null],
    ['Change in inflow', showAlternative && dam && finite(node.arrivalDelta) ? signedFlow(node.arrivalDelta) : null],
    ['Alternative storage · end at hour ' + storageHour, showAlternative && finite(node.storage) ? volume(node.storage) : null],
    ['Scheduled edit this hour', finite(edit?.delta) && edit.delta !== 0 ? signedFlow(edit.delta) : null],
    ['Alternative controlled release', showAlternative && finite(node.controlled) ? flow(node.controlled) : null],
    ['Alternative spill', showAlternative && finite(node.spill) ? flow(node.spill) : null],
  ];
  const onset = showAlternative ? firstChange({ asset, scenario, node }, interval) : '';
  const rateClass = showAlternative ? 'tagus-popup-primary' : 'tagus-popup-primary tagus-popup-baseline';
  return '<h3>' + measure + '</h3>' + terms(main, rateClass) + onset + terms(inputs, 'tagus-popup-metrics');
}

function selectReadings(readings) {
  const sorted = readings.filter(reading => finite(reading.value)).sort((a, b) => {
    const rank = (order, value) => order.includes(value) ? order.indexOf(value) : order.length;
    return rank(PRIORITY, a.quantity) - rank(PRIORITY, b.quantity) ||
      rank(RESOLUTION, a.precision) - rank(RESOLUTION, b.precision);
  });
  return sorted.filter((reading, index) => sorted.findIndex(other =>
    (other.quantity ?? other.name ?? other.id) === (reading.quantity ?? reading.name ?? reading.id)) === index).slice(0, 3);
}

function observationBody({ asset, observationMode, readings }) {
  if (!readings.length) {
    return '<p class="tagus-popup-muted">' + (observationMode === 'known'
      ? 'No eligible reading by the selected replay time.'
      : 'No archived reading for this site at the selected replay time.') + '</p>';
  }
  return '<ul class="tagus-popup-observations">' + readings.map(reading => {
    const precision = OBSERVATION_LABELS[reading.precision] || 'Archived reading';
    const name = reading.name || (asset.kind === 'gauge' ? 'River discharge' : 'Dam outflow');
    const publication = reading.availableAt ? 'Public by ' + formatTime(reading.availableAt) : 'Public availability unverified';
    const quality = reading.quality !== undefined && reading.quality !== null ?
      '<span>Provider quality flag ' + html(reading.quality) + '</span>' : '';
    return '<li><h3>' + html(name) + '</h3><strong>' + html(numeric(reading.value, 2) + ' ' + (reading.unit || '')) +
      '</strong><span>' + html(precision + ' · ' + formatTime(reading.time)) +
      '</span><span>' + html(publication) + '</span>' + quality + sourceLink(reading.source) + '</li>';
  }).join('') + '</ul>';
}

function eventActionBody(snapshot) {
  const { asset, node, readings } = snapshot;
  const dam = asset.kind === 'dam';
  const changes = [
    [dam ? 'Change in outflow' : 'Change in river discharge', signedFlow(node.delta)],
    ['Change arriving at dam', dam ? signedFlow(node.arrivalDelta) : null],
  ];
  return '<h3>Hypothetical changes</h3>' + terms(changes, 'tagus-popup-primary tagus-popup-event') +
    firstChange(snapshot, eventHourLabel) + '<h3 class="tagus-popup-history-title">February archive</h3>' +
    observationBody({ ...snapshot, readings: selectReadings(readings) });
}

export function createTagusSitePopup(layer, toolbar, getViewport) {
  const styles = document.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = new URL('./tagus-site-popup.css?v=native-shell-2', import.meta.url);
  document.head.append(styles);

  const popup = document.createElement('section');
  popup.id = 'tagus-site-popup';
  popup.className = 'tagus-site-popup';
  popup.hidden = true;
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-labelledby', 'tagus-site-popup-title');
  popup.setAttribute('aria-modal', 'false');
  popup.innerHTML = '<header><div><p data-site-popup-context></p><h2 id="tagus-site-popup-title"></h2></div>' +
    '<button type="button" data-site-popup-close aria-label="Close site details">×</button></header>' +
    '<div class="tagus-popup-body" tabindex="0" aria-label="Site data"></div>';
  layer.append(popup);

  const closeButton = popup.querySelector('[data-site-popup-close]');
  const title = popup.querySelector('h2');
  const contextLine = popup.querySelector('[data-site-popup-context]');
  const body = popup.querySelector('.tagus-popup-body');
  let trigger = null;
  let assetId = null;
  let lastContent = '';

  function position() {
    if (popup.hidden || !trigger) return;
    const host = layer.getBoundingClientRect();
    if (!host.width || !host.height) return;
    const viewport = getViewport?.() ?? { left: 0, top: 0, right: host.width, bottom: host.height };
    const anchor = trigger.getBoundingClientRect();
    const narrow = viewport.right - viewport.left < 530 || viewport.bottom - viewport.top < 400;
    const inset = 9;
    const gap = 8;
    const toolbarBottom = toolbar?.getBoundingClientRect().bottom || host.top;
    const safeLeft = viewport.left + inset;
    const safeTop = Math.max(viewport.top, toolbarBottom - host.top) + inset;
    const availableHeight = viewport.bottom - safeTop - inset;
    const maxHeight = Math.max(65, Math.min(narrow ? availableHeight * .83 : 390, availableHeight));
    popup.style.maxHeight = Math.floor(maxHeight) + 'px';
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const rightLimit = Math.max(safeLeft, viewport.right - width - inset);
    const bottomLimit = Math.max(safeTop, viewport.bottom - height - inset);
    const left = anchor.left - host.left;
    const top = anchor.top - host.top;
    const centerX = left + anchor.width / 2;
    const centerY = top + anchor.height / 2;
    const sides = [
      [left + anchor.width + gap, centerY - height / 2],
      [left - width - gap, centerY - height / 2],
    ];
    const vertical = [
      [centerX - width / 2, top - height - gap],
      [centerX - width / 2, top + anchor.height + gap],
    ];
    const candidates = !anchor.width || !anchor.height ? [[safeLeft, bottomLimit]] :
      narrow ? [...vertical, ...sides] : [...sides, ...vertical];
    const overflow = ([x, y]) => Math.max(0, safeLeft - x, x - rightLimit) + Math.max(0, safeTop - y, y - bottomLimit);
    const [x, y] = candidates.reduce((a, b) => overflow(a) <= overflow(b) ? a : b);
    const clampedX = Math.max(safeLeft, Math.min(rightLimit, x));
    const clampedY = Math.max(safeTop, Math.min(bottomLimit, y));
    popup.style.transform = 'translate(' + Math.round(clampedX) + 'px,' + Math.round(clampedY) + 'px)';
  }

  function refresh(snapshot) {
    if (popup.hidden || !snapshot || snapshot.asset.id !== assetId) return;
    const { asset, upstream, downstream, tab, scenario, simulationContext, observationMode } = snapshot;
    const baseline = scenario?.mode === 'base' || scenario?.mode === 'baseline';
    const eventAction = tab === 'simulate' && simulationContext === 'event-action';
    const nextContext = eventAction ? 'February actions' + (scenario?.timeLabel ? ' · ' + scenario.timeLabel : '') :
      tab === 'simulate' ? 'Synthetic training' +
      (scenario ? (baseline ? ' · Baseline · ' : ' · ') + interval(scenario.hour) : '') :
      observationMode === 'known' ? 'Archived evidence · Known at the time' : 'Archived evidence · Retrospective';
    if (contextLine.textContent !== nextContext) contextLine.textContent = nextContext;
    const identity = [asset.kind === 'gauge' ? 'Gauge' : 'Dam', asset.country, asset.operator, asset.stationId].filter(Boolean);
    const readings = eventAction ? (snapshot.node ? eventActionBody(snapshot) :
      '<p class="tagus-popup-muted">Run an event action to see a dated flow comparison at this site.</p>') :
      tab === 'simulate' ? scenarioBody(snapshot) :
      observationBody({ ...snapshot, readings: selectReadings(snapshot.readings) });
    const content = readings + '<p class="tagus-popup-identity">' + html(identity.join(' · ')) + '</p>' +
      terms([['Upstream', upstream?.name || 'None in this corridor'],
        ['Downstream', downstream?.name || 'None in this corridor']], 'tagus-popup-neighbors');
    if (content !== lastContent) {
      const scroll = body.scrollTop;
      body.innerHTML = content;
      body.scrollTop = scroll;
      lastContent = content;
    }
    position();
  }

  function close(restoreFocus = false) {
    if (popup.hidden) return;
    popup.hidden = true;
    const previous = trigger;
    trigger = null;
    assetId = null;
    previous?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && previous && !previous.hidden) previous.focus({ preventScroll: true });
  }

  function open(snapshot, button) {
    if (!snapshot) return;
    if (trigger !== button) close();
    trigger = button;
    assetId = snapshot.asset.id;
    title.textContent = snapshot.asset.name;
    trigger.setAttribute('aria-expanded', 'true');
    popup.hidden = false;
    body.scrollTop = 0;
    refresh(snapshot);
    closeButton.focus({ preventScroll: true });
  }

  closeButton.addEventListener('click', () => close(true));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || popup.hidden) return;
    const workedInside = popup.contains(document.activeElement) || document.activeElement === trigger;
    if (workedInside) event.preventDefault();
    close(workedInside);
  });
  layer.parentElement.addEventListener('pointerdown', event => {
    if (!popup.hidden && !popup.contains(event.target) && !trigger?.contains(event.target) &&
      !event.target.closest('.tagus-flow-legend')) close();
  });
  new ResizeObserver(position).observe(layer);

  return { open, close, refresh, position, get assetId() { return assetId; } };
}
