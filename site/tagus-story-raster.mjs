const DAY = 86400000;
const VIEW_PHASE_START = Date.UTC(2023, 0, 1);
const STORY_PNG = /^data\/tagus\/story\/(?:[\w-]+\/)*[\w-]+\.png$/;
const CHANGE_DB = 3;

function dateTime(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const value = Date.parse(date);
  return Number.isFinite(value) && new Date(value).toISOString().startsWith(date + 'T') ? value : NaN;
}

function validBounds(bounds) {
  return Array.isArray(bounds) && bounds.length === 4 && bounds.every(Number.isFinite) &&
    bounds[0] >= -180 && bounds[2] <= 180 && bounds[1] >= -90 && bounds[3] <= 90 &&
    bounds[0] < bounds[2] && bounds[1] < bounds[3];
}

export async function loadTagusStory() {
  const response = await fetch(new URL('./data/tagus/story/manifest.json', import.meta.url));
  if (!response.ok) throw new Error(`Satellite story request returned HTTP ${response.status}.`);
  const story = await response.json();
  if (story?.schemaVersion !== 1 || typeof story.title !== 'string' || !Number.isFinite(dateTime(story.event)) ||
      !validBounds(story.ext) || !Number.isFinite(story.g0) || !(story.gstep > 0) || !Number.isFinite(story.gstep) ||
      !Array.isArray(story.layers) || !story.layers.length || !Array.isArray(story.landmarks) || !story.case) {
    throw new Error('Invalid satellite story metadata.');
  }
  for (const layer of story.layers) {
    if (typeof layer?.name !== 'string' || !validBounds(layer.geo) || !Number.isFinite(layer.cell) || layer.cell <= 0 ||
        !Number.isInteger(layer.width) || layer.width < 1 || !Number.isInteger(layer.height) || layer.height < 1 ||
        (layer.mask != null && !STORY_PNG.test(layer.mask)) || !Array.isArray(layer.scenes) || !layer.scenes.length) {
      throw new Error('Invalid satellite story layer.');
    }
    for (const [index, scene] of layer.scenes.entries()) {
      if (!Number.isFinite(dateTime(scene?.d)) || !Number.isFinite(scene.thr) || !Number.isFinite(scene.auto) ||
          !STORY_PNG.test(scene.png) || (index > 0 && scene.d <= layer.scenes[index - 1].d)) {
        throw new Error('Invalid satellite story scene.');
      }
    }
  }
  return story;
}

export function decodeStoryRaster(imagePath) {
  if (!STORY_PNG.test(imagePath)) return Promise.reject(new Error('Invalid satellite raster path.'));
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const { naturalWidth: width, naturalHeight: height } = image;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, width, height);
        const pixels = new Uint8Array(width * height);
        for (let index = 0; index < pixels.length; index++) pixels[index] = data[index * 4];
        resolve({ width, height, pixels });
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error('The satellite raster could not be loaded.'));
    image.src = new URL(imagePath, import.meta.url).href;
  });
}

export function storySceneDates(story) {
  return [...new Set(story.layers.flatMap(layer => layer.scenes.map(scene => scene.d)))].sort();
}

export function storySceneIndex(layer, date) {
  const target = dateTime(date);
  if (!Number.isFinite(target)) return -1;
  let closest = -1;
  let distance = Infinity;
  for (const [index, scene] of layer.scenes.entries()) {
    const dayDistance = Math.abs(dateTime(scene.d) - target);
    if (dayDistance < distance) {
      closest = index;
      distance = dayDistance;
    }
  }
  return closest;
}

function datePhase(date) {
  return Math.round((dateTime(date) - VIEW_PHASE_START) / DAY) % 12;
}

export function storyReferenceIndex(layer, index, stormDate, manualDate) {
  const current = layer.scenes[index];
  if (!current || index < 1) return -1;
  if (manualDate && manualDate !== 'auto') {
    return layer.scenes.findLastIndex(scene => scene.d <= manualDate && scene.d < current.d);
  }
  const limit = stormDate < current.d ? stormDate : current.d;
  const phase = datePhase(current.d);
  const similar = layer.scenes.findLastIndex(scene => scene.d < limit && datePhase(scene.d) === phase);
  return similar >= 0 ? similar : layer.scenes.findLastIndex(scene => scene.d < limit);
}

const waterCache = new WeakMap();

function classifyWater(raster, occurrence, threshold, g0, gstep) {
  const saved = waterCache.get(raster);
  if (saved && saved.occurrence === occurrence && saved.threshold === threshold && saved.g0 === g0 && saved.gstep === gstep) {
    return saved.water;
  }
  const { width, pixels } = raster;
  const cutoff = Math.round((-threshold - g0) / gstep) + 1;
  const water = new Uint8Array(pixels.length);
  for (let index = 0; index < pixels.length; index++) {
    water[index] = pixels[index] > 0 && pixels[index] >= cutoff && (!occurrence || occurrence[index] > 0) ? 1 : 0;
  }
  // Preserve the attachment's flattened-array cleanup so its saved and edited
  // thresholds use the same mask. This includes its legacy row-edge behavior.
  const filtered = new Uint8Array(water);
  for (let index = width + 1; index < water.length - width - 1; index++) {
    if (!water[index]) continue;
    const neighbors = water[index - 1] + water[index + 1] + water[index - width] + water[index + width] +
      water[index - width - 1] + water[index - width + 1] + water[index + width - 1] + water[index + width + 1];
    if (neighbors < 4) filtered[index] = 0;
  }
  waterCache.set(raster, { occurrence, threshold, g0, gstep, water: filtered });
  return filtered;
}

function comparePair(layer, current, reference, mask, { currentThreshold, referenceThreshold, g0, gstep }, colors) {
  if (!Number.isFinite(currentThreshold) || !Number.isFinite(g0) || !(gstep > 0) || !Number.isFinite(gstep) ||
      (reference && !Number.isFinite(referenceThreshold))) throw new Error('Invalid satellite story threshold.');
  if ([current, reference, mask].some(raster => raster && (raster.width !== layer.width || raster.height !== layer.height ||
      raster.pixels.length !== layer.width * layer.height))) throw new Error('Satellite story rasters have different grid sizes.');
  const occurrence = mask?.pixels;
  const { pixels } = current;
  const referencePixels = reference?.pixels;
  const currentWet = classifyWater(current, occurrence, currentThreshold, g0, gstep);
  const referenceWet = reference ? classifyWater(reference, occurrence, referenceThreshold, g0, gstep) : null;
  const change = colors && reference ? new Uint8Array(pixels.length) : null;
  const cutoff = Math.ceil(CHANGE_DB / gstep - 1e-9);
  let domain = 0, valid = 0, referenceValid = 0, paired = 0;
  let wet = 0, before = 0, added = 0, lost = 0;
  for (let index = 0; index < pixels.length; index++) {
    if (occurrence && !occurrence[index]) continue;
    domain++;
    const sample = pixels[index];
    if (sample) valid++;
    wet += currentWet[index];
    if (!referencePixels) continue;
    const previous = referencePixels[index];
    if (previous) referenceValid++;
    before += referenceWet[index];
    if (!sample || !previous) continue;
    paired++;
    if (currentWet[index] && !referenceWet[index] && sample - previous >= cutoff) {
      added++;
      if (change) change[index] = 1;
    } else if (!currentWet[index] && referenceWet[index] && previous - sample >= cutoff) {
      lost++;
      if (change) change[index] = 2;
    }
  }
  const cell = layer.cell;
  const stats = {
    now: wet * cell,
    reference: reference ? before * cell : null,
    new: reference ? added * cell : null,
    lost: reference ? lost * cell : null,
    noData: (domain - valid) * cell,
    referenceNoData: reference ? (domain - referenceValid) * cell : null,
    pairedCoverage: reference && domain ? paired / domain * 100 : null,
    validArea: valid * cell,
    domainArea: domain * cell,
  };
  return { stats, currentWet, referenceWet, change };
}

export function storyPairStats(layer, currentRaster, referenceRaster, maskRaster, options) {
  return comparePair(layer, currentRaster, referenceRaster, maskRaster, options, false).stats;
}

function radarGray(g0, gstep) {
  return Uint8Array.from({ length: 256 }, (_, value) => {
    const db = -(g0 + (value - 1) * gstep);
    return Math.round(Math.min(1, Math.max(0, (db + 27) / 25)) * 215 + 25);
  });
}

function paint(raster, water, change, { g0, gstep, showWater, showShoreline }) {
  const { width, height, pixels } = raster;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  const { data } = image;
  const gray = radarGray(g0, gstep);
  for (let index = 0; index < pixels.length; index++) {
    if (pixels[index] === 0) continue;
    const intensity = gray[pixels[index]];
    let red = intensity, green = intensity, blue = intensity;
    if (water[index] && showWater) {
      red = intensity * .45 + 40 * .55;
      green = intensity * .45 + 130 * .55;
      blue = intensity * .45 + 255 * .55;
    }
    if (water[index] && showShoreline && (index % width === 0 || index % width === width - 1 ||
        index < width || index + width >= pixels.length || !water[index - 1] || !water[index + 1] ||
        !water[index - width] || !water[index + width])) {
      red = 255;
      green = 235;
      blue = 0;
    }
    if (change?.[index] === 1) {
      red = 255;
      green = 154;
      blue = 31;
    } else if (change?.[index] === 2) {
      red = 255;
      green = 74;
      blue = 51;
    }
    const offset = index * 4;
    data[offset] = red;
    data[offset + 1] = green;
    data[offset + 2] = blue;
    data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

export function renderStoryPair(layer, currentRaster, referenceRaster, maskRaster, options) {
  const { stats, currentWet, referenceWet, change } = comparePair(
    layer, currentRaster, referenceRaster, maskRaster, options, options.showChange,
  );
  return {
    currentCanvas: paint(currentRaster, currentWet, change, options),
    referenceCanvas: referenceRaster ? paint(referenceRaster, referenceWet, null, options) : null,
    stats,
  };
}

const WATER_NOW = [64, 230, 204];
const WATER_GAINED = [158, 255, 237];
const WATER_LOST = [42, 143, 138];
const WATER_BEFORE = [26, 92, 94];

export function renderStoryMap(layer, current, reference, mask, options) {
  const { g0, gstep, showRadar = false, showWater = true, canvas = document.createElement('canvas') } = options;
  const { width, height, pixels } = current;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  const { data } = image;
  const water = showWater ? comparePair(layer, current, reference, mask, options, true) : null;
  const gray = showRadar ? radarGray(g0, gstep) : null;
  for (let index = 0; index < pixels.length; index++) {
    const sample = pixels[index];
    if (!sample) continue;
    const offset = index * 4;
    if (gray) {
      data[offset] = data[offset + 1] = data[offset + 2] = gray[sample];
      data[offset + 3] = 255;
    }
    if (!water) continue;
    const change = water.change?.[index];
    let color;
    if (change === 1) color = WATER_GAINED;
    else if (change === 2) color = WATER_LOST;
    else if (water.currentWet[index]) color = WATER_NOW;
    else if (water.referenceWet?.[index]) color = WATER_BEFORE;
    if (color) {
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}
