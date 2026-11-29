const GEOMETRY_PATH = /^data\/tagus\/detail\/[a-z0-9_./-]+\.json$/i;

export async function loadTagusDetail() {
  const response = await fetch(new URL('./data/tagus/detail/manifest.json', import.meta.url));
  if (!response.ok) throw new Error(`The settlement catalogue returned HTTP ${response.status}.`);
  const catalogue = await response.json();
  if (!Array.isArray(catalogue.settlements) || !catalogue.settlements.length) throw new Error('The settlement catalogue is empty.');
  for (const place of catalogue.settlements) {
    if (typeof place.id !== 'string' || typeof place.name !== 'string' || !GEOMETRY_PATH.test(place.buildingPath) ||
        place.buildingPath.includes('..') || !Array.isArray(place.bounds) || place.bounds.length !== 4 ||
        !place.bounds.every(Number.isFinite) || !Array.isArray(place.center) || place.center.length !== 2 ||
        !place.center.every(Number.isFinite) || !Number.isInteger(place.buildingCount) || place.buildingCount < 1 ||
        !Number.isInteger(place.estimatedHeightCount) || place.estimatedHeightCount < 0 ||
        place.estimatedHeightCount > place.buildingCount) throw new Error('The settlement catalogue has an invalid entry.');
  }
  return catalogue;
}
