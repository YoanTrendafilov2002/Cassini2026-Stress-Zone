const VIEW_PADDING = 16;
const POINT_EPSILON = .001;

export async function loadTagusRiverRoute() {
  const response = await fetch(new URL('./data/tagus/river-route.geojson', import.meta.url));
  if (!response.ok) throw new Error(`River trace request returned HTTP ${response.status}.`);
  const data = await response.json();
  if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error('Invalid river trace.');
  const reaches = new Map();
  for (const feature of data.features) {
    const { from, to } = feature.properties;
    const { type, coordinates } = feature.geometry;
    if (type !== 'LineString' || typeof from !== 'string' || typeof to !== 'string' || coordinates.length < 2 ||
        coordinates.some(point => point.length !== 2 || !point.every(Number.isFinite))) throw new Error('Invalid river reach.');
    reaches.set(`${from}/${to}`, coordinates);
  }
  return reaches;
}

function clipSegment(start, end, width, height) {
  let first = 0;
  let last = 1;
  for (const [axis, limit] of [[0, width], [1, height]]) {
    const a = start[axis];
    const step = end[axis] - a;
    if (step === 0) {
      if (a < -VIEW_PADDING || a > limit + VIEW_PADDING) return null;
      continue;
    }
    const left = (-VIEW_PADDING - a) / step;
    const right = (limit + VIEW_PADDING - a) / step;
    first = Math.max(first, Math.min(left, right));
    last = Math.min(last, Math.max(left, right));
    if (first >= last) return null;
  }
  const pointAt = fraction => [start[0] + (end[0] - start[0]) * fraction, start[1] + (end[1] - start[1]) * fraction];
  return [pointAt(first), pointAt(last)];
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function projectRiverTracks(coordinates, project, width, height) {
  const tracks = [];
  let previous;
  let track;
  for (const [lon, lat] of coordinates) {
    const point = project(lon, lat);
    const visibleDepth = point.every(Number.isFinite) && point[2] >= -1 && point[2] <= 1;
    const startOfSegment = visibleDepth ? previous : undefined;
    const segment = startOfSegment ? clipSegment(startOfSegment, point, width, height) : null;
    previous = visibleDepth ? point : undefined;
    if (!segment) {
      track = undefined;
      continue;
    }
    const [start, end] = segment;
    const span = distance(start, end);
    if (span < POINT_EPSILON) continue;
    if (!track || distance(track.points.at(-1), start) >= POINT_EPSILON) {
      track = { points: [start], distances: [0], length: 0 };
      tracks.push(track);
    }
    track.length += span;
    track.points.push(end);
    track.distances.push(track.length);
  }
  return tracks;
}

function pointAtDistance(track, position) {
  let left = 0;
  let right = track.distances.length - 1;
  while (right - left > 1) {
    const mid = (left + right) >> 1;
    if (track.distances[mid] <= position) left = mid;
    else right = mid;
  }
  const [x, y] = track.points[left];
  const [nextX, nextY] = track.points[right];
  const fraction = (position - track.distances[left]) / (track.distances[right] - track.distances[left]);
  return [x + (nextX - x) * fraction, y + (nextY - y) * fraction];
}

export function riverMarkerTransform(track, position) {
  const [x, y] = pointAtDistance(track, position);
  const start = pointAtDistance(track, Math.max(0, position - 2));
  const end = pointAtDistance(track, Math.min(track.length, position + 2));
  const angle = Math.atan2(end[1] - start[1], end[0] - start[0]) * 180 / Math.PI;
  return `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle.toFixed(1)})`;
}
