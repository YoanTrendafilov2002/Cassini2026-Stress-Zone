import { escapeHtml as html, lineChart, numeric } from './tagus-charts.mjs';
import {
  decodeStoryRaster, loadTagusStory, renderStoryPair, storyPairStats, storyReferenceIndex, storySceneIndex,
} from './tagus-story-raster.mjs';

const dateText = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const tickText = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateLabel = date => date ? dateText.format(Date.parse(date)) : 'No earlier scene';
const area = value => Number.isFinite(value) ? `${numeric(value, 1)} km²` : '—';
const thresholdLabel = value => `${value.toFixed(1)} dB`;
const DEFAULT_DATE = '2026-02-08';

function valueCards(rows) {
  return `<dl class="tagus-metrics">${rows.map(([label, value]) =>
    `<div><dt>${html(label)}</dt><dd>${html(value)}</dd></div>`).join('')}</dl>`;
}

export function mountTagusStory(host, { showFrame, fit, onTimeline }) {
  let data;
  let loading;
  let active = false;
  let layerIndex = 1;
  let sceneIndex = 0;
  let pair = null;
  let sequence = 0;
  let playing = null;
  let scheduledRender = null;
  let overlay = true;
  let swipeMode = 'compare';
  let split = 50;
  let referenceDate = '';
  const adjustments = new Map();
  const rasters = new Map();
  const find = id => host.querySelector(`#tagus-story-${id}`);
  const layer = () => data.layers[layerIndex];
  const currentScene = () => layer().scenes[sceneIndex];
  const threshold = scene => adjustments.get(scene.png) ?? scene.thr;

  function timelineState() {
    const ready = active && Boolean(data);
    return { kind: 'story', label: ready ? dateLabel(currentScene().d) : 'Choose a Sentinel-1 acquisition', min: 0,
      max: ready ? layer().scenes.length - 1 : 0, value: ready ? sceneIndex : 0,
      marks: ready ? layer().scenes.map((scene, index) => ({ value: index,
        label: index % 5 === 0 ? tickText.format(Date.parse(scene.d)) : '' })) : [], canPlay: ready, playing: playing !== null };
  }

  function raster(path) {
    if (!path) return Promise.resolve(null);
    if (!rasters.has(path)) {
      rasters.set(path, decodeStoryRaster(path).catch(error => {
        rasters.delete(path);
        throw error;
      }));
    }
    return rasters.get(path);
  }

  function options(current, reference) {
    return { g0: data.g0, gstep: data.gstep, currentThreshold: threshold(current),
      referenceThreshold: reference ? threshold(reference) : null, showWater: find('water').checked,
      showShoreline: find('shoreline').checked, showChange: find('change').checked };
  }

  function install() {
    host.innerHTML = `<div class="tagus-section-head"><h2>Sentinel-1 flood story</h2><span class="tagus-state">Retrospective</span></div>
      <p class="tagus-note">38 radar scenes across the Spanish reservoir cascade and Portuguese floodplain, from November 2025 to March 2026. The attachment supplies acquisition dates. Exact times, product IDs and public availability are unverified.</p>
      <div class="tagus-story-pickers">
        <label class="tagus-field" for="tagus-story-area">Area<select id="tagus-story-area">${data.layers.map((item, index) =>
          `<option value="${index}">${item.id === 'reservoir' ? 'Spanish reservoirs' : 'Portuguese floodplain'}</option>`).join('')}</select></label>
        <label class="tagus-field" for="tagus-story-reference">Compare with<select id="tagus-story-reference"></select></label>
      </div>
      <div class="tagus-slider-head"><label for="tagus-story-date">Acquisition date</label><output id="tagus-story-date-label" for="tagus-story-date"></output></div>
      <div class="tagus-story-date"><button type="button" id="tagus-story-play" data-story-action="play" aria-label="Play radar scenes">Play</button>
        <input type="range" id="tagus-story-date" min="0" step="1"></div>
      <div class="tagus-story-toolbar" aria-label="Radar map settings">
        <label class="tagus-check"><input type="checkbox" id="tagus-story-overlay" checked> Map overlay</label>
        <button type="button" class="tagus-link-button" data-story-action="fit">Fit image</button>
        <label class="tagus-field" for="tagus-story-fit">Fit a region<select id="tagus-story-fit"><option value="">Choose a region</option>${data.case.btn.map((name, index) =>
          `<option value="${index}">${html(name)}</option>`).join('')}</select></label>
      </div>
      <p id="tagus-story-loading" class="tagus-note" role="status" hidden></p>
      <figure id="tagus-story-figure" class="tagus-story-figure" hidden>
        <div class="tagus-story-image" id="tagus-story-image"><canvas id="tagus-story-canvas" role="img" aria-label="Sentinel-1 image"></canvas>
          <div id="tagus-story-places" class="tagus-story-places" aria-hidden="true"></div><span id="tagus-story-divider" class="tagus-story-divider" aria-hidden="true"></span>
        </div>
        <figcaption id="tagus-story-pair-label"></figcaption>
      </figure>
      <div class="tagus-switch" aria-label="Before and after">${[['before', 'Before'], ['compare', 'Swipe'], ['after', 'After']].map(([mode, label]) =>
        `<button type="button" data-story-view="${mode}" aria-pressed="${mode === swipeMode}">${label}</button>`).join('')}</div>
      <label id="tagus-story-swipe-label" class="tagus-field" for="tagus-story-swipe">Before/after divider
        <input type="range" id="tagus-story-swipe" min="0" max="100" value="50"></label>
      <div class="tagus-story-layers" aria-label="Radar layers">
        <label class="tagus-check"><input type="checkbox" id="tagus-story-water" checked> Water</label>
        <label class="tagus-check"><input type="checkbox" id="tagus-story-shoreline" checked> Shoreline</label>
        <label class="tagus-check"><input type="checkbox" id="tagus-story-change" checked> Change</label>
        <label class="tagus-check"><input type="checkbox" id="tagus-story-labels" checked> Places</label>
        <button type="button" data-story-action="raw" aria-pressed="false">Radar only</button>
      </div>
      <div id="tagus-story-key" class="tagus-story-key"><span>Water</span><span>Shoreline</span><span>New water</span><span>Water lost</span></div>
      <div id="tagus-story-readings"></div>
      <details class="tagus-details tagus-story-details"><summary>Thresholds and export</summary>
        <div class="tagus-slider-head"><label for="tagus-story-threshold">Current scene threshold</label><output for="tagus-story-threshold" id="tagus-story-threshold-value"></output></div>
        <input type="range" id="tagus-story-threshold" min="-26" max="-10" step="0.5" value="-17">
        <p id="tagus-story-threshold-source" class="tagus-caption"></p>
        <div class="tagus-story-layers">
          <button type="button" data-story-action="saved">Restore saved</button><button type="button" data-story-action="auto">Use automatic value</button>
          <button type="button" data-story-action="apply">Apply to this area</button><button type="button" data-story-action="export">Download thresholds CSV</button>
          <label class="tagus-field" for="tagus-story-import">Import thresholds CSV<input type="file" id="tagus-story-import" accept=".csv,text/csv"></label>
        </div><p class="tagus-note" id="tagus-story-file-note" role="status"></p>
      </details>
      <section class="tagus-story-details" aria-label="Story acquisition series"><h3>Across all acquisitions</h3>
        <div id="tagus-story-charts"></div>
        <details class="tagus-details"><summary>Scene catalogue and original rasters</summary><div class="tagus-table-wrap" id="tagus-story-table"></div></details>
      </section>
      <details class="tagus-details tagus-story-details"><summary>Event context, places and method</summary>
        <div id="tagus-story-context"></div></details>`;
    find('area').value = String(layerIndex);
    sceneIndex = storySceneIndex(layer(), DEFAULT_DATE);
    const image = find('image');
    const moveDivider = event => {
      const bounds = image.getBoundingClientRect();
      split = Math.max(0, Math.min(100, Math.round((event.clientX - bounds.left) / bounds.width * 100)));
      find('swipe').value = split;
      paint();
    };
    image.addEventListener('pointerdown', event => {
      if (!pair?.reference || swipeMode !== 'compare' || event.button !== 0) return;
      image.setPointerCapture(event.pointerId);
      moveDivider(event);
    });
    image.addEventListener('pointermove', event => {
      if (image.hasPointerCapture(event.pointerId)) moveDivider(event);
    });
    renderCatalogue();
    renderContext();
  }

  function renderContext() {
    const story = data.case;
    const eventMarks = (story.marks ?? []).map(([date, label]) => `<li>${html(dateLabel(date))} · ${html(label)}</li>`).join('');
    const flowNotes = (story.flow ?? []).map(([label, lon, lat]) =>
      `<li>${html(label)} <small>(${html(lon)}, ${html(lat)})</small></li>`).join('');
    find('context').innerHTML = `<p class="tagus-note">${html(dateLabel(data.event))} · The source marks the start of the storm sequence.</p>
      <ul class="tagus-story-context-list">${eventMarks}${flowNotes}</ul>
      <p class="tagus-note">${html(story.noteRes)}</p>
      <p class="tagus-note">${html(story.foot)}</p>
      <p class="tagus-note">${html(story.lowerNote.replace(/^\s*·\s*/, ''))}</p>
      <p class="tagus-note">The attachment’s reported Almourol peak uses a different source from the APA hourly discharge in Replay. Radar area, gauge discharge and modelled actions retain their own units and source labels.</p>
      <p class="tagus-note">Scene cadence in the attachment is ${html(story.cadence)}. Classification uses each occurrence mask, its per-scene threshold, at least four neighboring water pixels, and a 3 dB change between paired valid pixels. Automatic comparisons infer similar viewing passes from the 12-day date phase.</p>
      <h3>Places in the attachment</h3><ul class="tagus-story-context-list">${data.landmarks.map((item, index) =>
        `<li><button type="button" class="tagus-link-button" data-story-place="${index}">${html(item.n)}</button> <small>(${numeric(item.lat, 3)}°, ${numeric(item.lon, 3)}°)</small></li>`).join('')}</ul>
      <a href="data/tagus/story/manifest.json" download>Download source manifest</a>`;
  }

  function renderCatalogue() {
    find('table').innerHTML = `<table class="tagus-table tagus-story-table"><caption>38 acquisitions · source-saved thresholds and default comparison</caption>
      <thead><tr><th scope="col">Area and date</th><th scope="col">Saved</th><th scope="col">Auto</th><th scope="col">Earlier scene</th><th scope="col">Water</th><th scope="col">New</th><th scope="col">Lost</th><th scope="col">Raster</th></tr></thead>
      <tbody>${data.layers.flatMap((item, index) => item.scenes.map((scene, sceneNumber) => `<tr>
        <th scope="row"><button type="button" class="tagus-link-button" data-story-scene="${index}/${sceneNumber}">${html(item.name)} · ${html(dateLabel(scene.d))}</button></th>
        <td>${thresholdLabel(scene.thr)}</td><td>${thresholdLabel(scene.auto)}</td><td>${html(dateLabel(scene.stats.referenceDate))}</td>
        <td>${area(scene.stats.waterAreaKm2)}</td><td>${area(scene.stats.newWaterKm2)}</td><td>${area(scene.stats.lostWaterKm2)}</td>
        <td><a href="${html(scene.png)}" download>Raw PNG</a></td></tr>`)).join('')}</tbody></table>
      <p class="tagus-caption">${data.layers.map(item => `<a href="${html(item.mask)}" download>${html(item.name)} occurrence mask</a> · ${numeric(item.cell, 4)} km²/cell`).join(' · ')}</p>`;
  }

  function renderCharts() {
    const start = Date.parse(data.layers[1].scenes[0].d);
    const end = Date.parse(data.layers[0].scenes.at(-1).d);
    const cursor = Date.parse(currentScene().d);
    find('charts').innerHTML = `<p class="tagus-caption">Series use the source-saved thresholds. Selected-scene cards reflect any edits above.</p>${data.layers.map(item => {
      const reservoir = item.id === 'reservoir';
      const key = reservoir ? 'waterAreaKm2' : 'newWaterKm2';
      const title = reservoir ? 'Reservoir radar-visible water area (km²)' : 'Downstream newly detected water area (km²)';
      const points = item.scenes.map(scene => ({ x: Date.parse(scene.d), y: scene.stats[key] }));
      return `<h4>${title}</h4>${lineChart([{ style: reservoir ? 'observation' : 'change', points }], { title, start, end, cursor,
        xLabel: value => tickText.format(value), activePoint: points.find(point => point.x === cursor) })}`;
    }).join('')}`;
  }

  function refreshPlaces() {
    const [west, south, east, north] = layer().geo;
    const places = find('places');
    places.hidden = !find('labels').checked;
    places.innerHTML = data.landmarks.filter(item => item.lon >= west && item.lon <= east && item.lat >= south && item.lat <= north)
      .map(item => `<span class="tagus-story-place-${html(item.k)}" style="left:${(item.lon - west) / (east - west) * 100}%;top:${(north - item.lat) / (north - south) * 100}%">${html(item.n)}</span>`).join('');
  }

  function paint() {
    if (!active || !pair) return;
    const { currentCanvas, referenceCanvas, current, reference, selectedLayer } = pair;
    const canvas = find('canvas');
    if (canvas.width !== currentCanvas.width) canvas.width = currentCanvas.width;
    if (canvas.height !== currentCanvas.height) canvas.height = currentCanvas.height;
    const context = canvas.getContext('2d');
    const divider = !referenceCanvas || swipeMode === 'after' ? 0 : swipeMode === 'before' ? 100 : split;
    const beforeWidth = Math.round(canvas.width * divider / 100);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (beforeWidth) context.drawImage(referenceCanvas, 0, 0, beforeWidth, canvas.height, 0, 0, beforeWidth, canvas.height);
    const afterWidth = canvas.width - beforeWidth;
    if (afterWidth) context.drawImage(currentCanvas, beforeWidth, 0, afterWidth, canvas.height, beforeWidth, 0, afterWidth, canvas.height);
    const comparing = reference && swipeMode === 'compare';
    find('divider').style.left = `${divider}%`;
    find('divider').hidden = !comparing || divider === 0 || divider === 100;
    find('swipe-label').hidden = !comparing;
    const dates = `${reference && divider > 0 ? `Before · ${dateLabel(reference.d)}` : ''}${divider > 0 && divider < 100 ? ' | ' : ''}${divider < 100 ? `After · ${dateLabel(current.d)}` : ''}`;
    find('pair-label').textContent = `${dates} · Sentinel-1 VV · dates only`;
    canvas.setAttribute('aria-label', `${selectedLayer.name} radar imagery. ${dates}`);
    host.querySelectorAll('[data-story-view]').forEach(button => {
      button.disabled = !reference && button.dataset.storyView !== 'after';
      button.setAttribute('aria-pressed', String(button.dataset.storyView === (reference ? swipeMode : 'after')));
    });
    const raw = ['water', 'shoreline', 'change'].every(id => !find(id).checked);
    host.querySelector('[data-story-action="raw"]').setAttribute('aria-pressed', String(raw));
    find('key').hidden = raw;
    showFrame(overlay ? { id: `story-${selectedLayer.id}`, bounds: selectedLayer.geo, canvas,
      storyLabel: `Sentinel-1 story · ${dates}` } : null);
  }

  async function renderPair() {
    if (!active || !data) return;
    const selectedLayer = layer();
    const current = currentScene();
    const currentSequence = ++sequence;
    const referenceControl = find('reference');
    const earlier = selectedLayer.scenes.filter(scene => scene.d < current.d);
    if (referenceDate && !earlier.some(scene => scene.d === referenceDate)) referenceDate = '';
    referenceControl.innerHTML = '<option value="">Automatic earlier scene</option>' + earlier.map(scene =>
      `<option value="${html(scene.d)}">${html(dateLabel(scene.d))}</option>`).join('');
    referenceControl.value = referenceDate;
    referenceControl.disabled = !earlier.length;
    const reference = selectedLayer.scenes[storyReferenceIndex(selectedLayer, sceneIndex, data.event, referenceDate)];
    find('date').max = selectedLayer.scenes.length - 1;
    find('date').value = sceneIndex;
    find('date').setAttribute('aria-valuetext', dateLabel(current.d));
    find('date-label').textContent = dateLabel(current.d);
    onTimeline?.();
    find('threshold').value = threshold(current);
    find('threshold-value').textContent = thresholdLabel(threshold(current));
    find('threshold-source').textContent = `Saved ${thresholdLabel(current.thr)} · supplied automatic value ${thresholdLabel(current.auto)}`;
    if (!pair || pair.current !== current || pair.reference !== reference) {
      find('loading').textContent = 'Loading selected radar scenes…';
      find('loading').hidden = false;
      find('figure').hidden = true;
      find('readings').textContent = '';
      pair = null;
      showFrame(null);
    }
    const settings = options(current, reference);
    try {
      const [now, before, mask] = await Promise.all([raster(current.png), raster(reference?.png), raster(selectedLayer.mask)]);
      if (!active || currentSequence !== sequence) return;
      pair = { ...renderStoryPair(selectedLayer, now, before, mask, settings), current, reference, selectedLayer };
      const { stats } = pair;
      const reservoir = selectedLayer.id === 'reservoir';
      const earlierAreas = selectedLayer.scenes.filter(scene => scene.d < data.event).map(scene => scene.stats.waterAreaKm2);
      find('readings').innerHTML = `<h3>${html(reservoir ? data.case.resTitle : data.case.downTitle)}</h3>
        ${valueCards([['Radar-visible water', area(stats.now)], ['Earlier radar-visible water', area(stats.reference)],
          ['Newly detected water', area(stats.new)], ['Water lost', area(stats.lost)],
          ['Paired coverage of analysis mask', Number.isFinite(stats.pairedCoverage) ? `${numeric(stats.pairedCoverage, 1)}%` : '—'], ['Area with missing samples', area(stats.noData)]])}
        <p class="tagus-note">${html(reservoir ? data.case.resQ : data.case.downQ)}. Wind, rain, missing pixels and narrow reaches affect these area estimates.</p>`;
      find('readings').insertAdjacentHTML('beforeend', `<p class="tagus-caption">Source-saved pre-storm water area ranged from
        ${area(Math.min(...earlierAreas))} to ${area(Math.max(...earlierAreas))}.</p>`);
      find('loading').hidden = true;
      find('figure').hidden = false;
      refreshPlaces();
      renderCharts();
      paint();
    } catch (error) {
      if (currentSequence !== sequence || !active) return;
      find('loading').textContent = 'The selected radar image could not be read. Try another date or reopen the story.';
      find('loading').hidden = false;
    }
  }

  function queuePair() {
    if (scheduledRender !== null) return;
    scheduledRender = requestAnimationFrame(() => {
      scheduledRender = null;
      renderPair();
    });
  }

  function pause() {
    if (playing === null) return;
    clearInterval(playing);
    playing = null;
    find('play').textContent = 'Play';
    find('play').setAttribute('aria-label', 'Play radar scenes');
    onTimeline?.();
  }

  function togglePlayback() {
    if (!data || !active) return;
    if (playing !== null) { pause(); return; }
    if (sceneIndex === layer().scenes.length - 1) { sceneIndex = 0; renderPair(); }
    find('play').textContent = 'Pause';
    find('play').setAttribute('aria-label', 'Pause radar scenes');
    playing = setInterval(() => {
      sceneIndex++;
      renderPair();
      if (sceneIndex === layer().scenes.length - 1) pause();
    }, 950);
    onTimeline?.();
  }

  function chooseScene(nextLayer, nextScene) {
    pause();
    layerIndex = nextLayer;
    sceneIndex = nextScene;
    find('area').value = String(layerIndex);
    renderPair();
  }

  async function exportCsv(button) {
    const note = find('file-note');
    button.disabled = true;
    note.textContent = 'Preparing scene thresholds…';
    try {
      const rows = ['layer,date,threshold_db,water_km2'];
      for (const item of data.layers) for (const scene of item.scenes) {
        let water = scene.stats.waterAreaKm2;
        if (threshold(scene) !== scene.thr) {
          const [now, mask] = await Promise.all([raster(scene.png), raster(item.mask)]);
          water = storyPairStats(item, now, null, mask, { g0: data.g0, gstep: data.gstep, currentThreshold: threshold(scene) }).now;
        }
        rows.push(`${item.name},${scene.d},${threshold(scene)},${water.toFixed(2)}`);
      }
      const url = URL.createObjectURL(new Blob([rows.join('\n') + '\n'], { type: 'text/csv' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = 'tagus-sentinel1-thresholds.csv';
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      note.textContent = 'All 38 scene thresholds included.';
    } catch {
      note.textContent = 'A raster could not be read for the export.';
    } finally {
      button.disabled = false;
    }
  }

  host.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { storyAction: action, storyView: view, storyPlace: place, storyScene: scene } = button.dataset;
    if (action === 'retry') {
      setActive(true);
      return;
    }
    if (!data || !active) return;
    if (view) { swipeMode = view; paint(); }
    else if (place !== undefined) {
      const { lon, lat } = data.landmarks[Number(place)];
      fit([lon - .12, lat - .07, lon + .12, lat + .07]);
    } else if (scene) {
      chooseScene(...scene.split('/').map(Number));
      find('date').focus();
    } else if (action === 'fit') {
      find('overlay').checked = overlay = true;
      paint();
      fit(layer().geo);
    } else if (action === 'raw') {
      const restore = button.getAttribute('aria-pressed') === 'true';
      for (const id of ['water', 'shoreline', 'change']) find(id).checked = restore;
      queuePair();
    } else if (action === 'saved' || action === 'auto' || action === 'apply') {
      const current = currentScene();
      if (action === 'saved') adjustments.delete(current.png);
      else if (action === 'auto') adjustments.set(current.png, current.auto);
      else for (const item of layer().scenes) adjustments.set(item.png, threshold(current));
      queuePair();
    } else if (action === 'export') exportCsv(button);
    else if (action === 'play') togglePlayback();
  });

  host.addEventListener('input', event => {
    if (event.target === find('date')) chooseScene(layerIndex, event.target.valueAsNumber);
    else if (event.target === find('swipe')) { split = event.target.valueAsNumber; paint(); }
    else if (event.target === find('threshold')) {
      adjustments.set(currentScene().png, event.target.valueAsNumber);
      queuePair();
    }
  });

  host.addEventListener('change', async event => {
    const input = event.target;
    if (input === find('area')) {
      const index = Number(input.value);
      chooseScene(index, storySceneIndex(data.layers[index], currentScene().d));
    } else if (input === find('reference')) {
      referenceDate = input.value;
      renderPair();
    } else if (input === find('overlay')) { overlay = input.checked; paint(); }
    else if (input === find('labels')) refreshPlaces();
    else if (['water', 'shoreline', 'change'].some(id => input === find(id))) queuePair();
    else if (input === find('fit') && input.value) {
      fit([data.ext, data.layers[0].geo, data.case.view, data.layers[1].geo][Number(input.value)]);
      input.value = '';
    } else if (input === find('import') && input.files[0]) {
      try {
        const lines = (await input.files[0].text()).trim().split(/\r?\n/);
        let count = 0;
        for (const row of lines.slice(1)) {
          const [name, date, db] = row.split(',');
          const scene = data.layers.find(item => item.name === name)?.scenes.find(item => item.d === date);
          const value = Number(db);
          if (scene && db?.trim() && value >= -26 && value <= -10) { adjustments.set(scene.png, value); count++; }
        }
        find('file-note').textContent = `${count} matching thresholds loaded.`;
        queuePair();
      } catch { find('file-note').textContent = 'The CSV could not be read.'; }
      input.value = '';
    }
  });

  function setActive(enabled) {
    active = enabled;
    if (!active) { pause(); sequence++; return; }
    if (data) { renderPair(); return; }
    if (loading) return;
    host.innerHTML = '<h2>Sentinel-1 flood story</h2><p class="tagus-note" role="status">Loading the scene catalogue…</p>';
    loading = loadTagusStory().then(manifest => {
      data = manifest;
      install();
      renderPair();
    }).catch(() => {
      data = undefined;
      host.innerHTML = '<h2>Sentinel-1 flood story</h2><p class="tagus-note">The scene catalogue could not be loaded.</p><button type="button" data-story-action="retry">Retry</button>';
    }).finally(() => { loading = null; });
  }

  return { setActive, pause, timelineState, togglePlayback, seek(index) {
    if (data && active) chooseScene(layerIndex, Math.max(0, Math.min(layer().scenes.length - 1, Math.round(index))));
  } };
}
