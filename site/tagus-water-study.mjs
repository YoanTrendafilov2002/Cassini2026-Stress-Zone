import { decodeStoryRaster, loadTagusStory, renderStoryMap } from './tagus-story-raster.mjs?v=water-study-1';

const DEFAULT_DATES = ['2026-01-15', '2026-02-08'];
const MAX_CACHED_SCENES = 4;
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function createTagusWaterStudy({ onSelection, onFrame }) {
  let story;
  let layer;
  let manifestRequest;
  let maskRequest;
  let canvas;
  let active = false;
  let revision = 0;
  let status = 'idle';
  let mapStatus = 'idle';
  let dates = [];
  let areas = [];
  let selected = [];
  let radar = false;
  let water = true;
  const sceneCache = new Map();

  function emitSelection() {
    onSelection?.({
      dates, areas, selected, radar, water, status, mapStatus,
      gridSpacingMetres: layer ? Math.round(Math.sqrt(layer.cell) * 1000) : null,
    });
  }

  function readScene(path) {
    let request = sceneCache.get(path);
    sceneCache.delete(path);
    if (!request) {
      request = decodeStoryRaster(path).catch(error => {
        if (sceneCache.get(path) === request) sceneCache.delete(path);
        throw error;
      });
    }
    sceneCache.set(path, request);
    if (sceneCache.size > MAX_CACHED_SCENES) sceneCache.delete(sceneCache.keys().next().value);
    return request;
  }

  function readMask() {
    if (!layer.mask) return Promise.resolve(null);
    maskRequest ??= decodeStoryRaster(layer.mask).catch(error => {
      maskRequest = null;
      throw error;
    });
    return maskRequest;
  }

  async function refreshMap() {
    const requestRevision = ++revision;
    const current = layer?.scenes[selected.at(-1)];
    const reference = selected.length > 1 ? layer.scenes[selected[0]] : null;
    const draw = active && current && (radar || water);
    mapStatus = draw ? 'loading' : 'idle';
    onFrame?.(null);
    emitSelection();
    if (!draw) return;

    const showRadar = radar;
    const showWater = water;
    try {
      const [currentRaster, referenceRaster, maskRaster] = await Promise.all([
        readScene(current.png), showWater && reference ? readScene(reference.png) : null, showWater ? readMask() : null,
      ]);
      if (requestRevision !== revision) return;
      canvas = renderStoryMap(layer, currentRaster, referenceRaster, maskRaster, {
        g0: story.g0, gstep: story.gstep, currentThreshold: current.thr, referenceThreshold: reference?.thr,
        showRadar, showWater, canvas,
      });
    } catch {
      if (requestRevision !== revision) return;
      mapStatus = 'error';
      emitSelection();
      return;
    }

    mapStatus = 'ready';
    const label = showWater && reference ? `${reference.d} to ${current.d}` : current.d;
    onFrame?.({ id: 'tagus-water-study-downstream', bounds: layer.geo, canvas, storyLabel: `Sentinel-1 VV · ${label}` });
    emitSelection();
  }

  async function activate() {
    if (active && layer && mapStatus !== 'error') return;
    active = true;
    if (layer) return refreshMap();
    status = 'loading';
    emitSelection();
    try {
      manifestRequest ??= loadTagusStory().finally(() => { manifestRequest = null; });
      const manifest = await manifestRequest;
      if (!active || layer) return;
      const downstream = manifest.layers.find(item => item.id === 'downstream');
      const sceneDates = downstream?.scenes.map(scene => scene.d) ?? [];
      const defaultSelection = DEFAULT_DATES.map(date => sceneDates.indexOf(date));
      if (defaultSelection.includes(-1) || downstream.scenes.some(scene => !Number.isFinite(scene.stats?.waterAreaKm2))) {
        throw new Error('The lower Tagus water-area archive is incomplete.');
      }
      story = manifest;
      layer = downstream;
      dates = sceneDates;
      areas = layer.scenes.map(scene => scene.stats.waterAreaKm2);
      selected = defaultSelection;
      status = 'ready';
    } catch {
      if (!active) return;
      status = 'error';
      emitSelection();
      return;
    }
    return refreshMap();
  }

  function deactivate() {
    if (!active) return;
    active = false;
    revision++;
    mapStatus = 'idle';
    onFrame?.(null);
  }

  function select(index, additive = false) {
    if (!active || !Number.isInteger(index) || index < 0 || index >= dates.length) return;
    if (!additive) selected = [index];
    else if (selected.includes(index)) {
      if (selected.length === 1) return;
      selected = selected.filter(scene => scene !== index);
    } else selected = [...selected, index].sort((first, last) => first - last);
    return refreshMap();
  }

  function selectAll() {
    if (!active || !layer) return;
    selected = dates.map((_, index) => index);
    return refreshMap();
  }

  function setRadar(visible) {
    if (radar === Boolean(visible)) return;
    radar = Boolean(visible);
    if (active && layer) return refreshMap();
  }

  function setWater(visible) {
    if (water === Boolean(visible)) return;
    water = Boolean(visible);
    if (active && layer) return refreshMap();
  }

  function timelineState() {
    if (!active || !layer) return null;
    const value = selected.at(-1);
    return { kind: 'story', label: dates[value], min: 0, max: dates.length - 1, value,
      marks: dates.map((date, index) => ({ value: index, label: index % 4 === 0 ? shortDate.format(Date.parse(date)) : '' })),
      canPlay: false, playing: false };
  }

  return { activate, deactivate, select, selectAll, setRadar, setWater, timelineState };
}
