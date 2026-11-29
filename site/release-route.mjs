const EARTH_RADIUS_KM = 6371.0088;
const DEGREES_TO_RADIANS = Math.PI / 180;

function validCoordinate(point) {
  return Array.isArray(point) && point.length === 2 &&
    Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
    Number.isFinite(point[1]) && Math.abs(point[1]) <= 90;
}

function segmentLengthKm([lon0, lat0], [lon1, lat1]) {
  const halfLatitude = (lat1 - lat0) * DEGREES_TO_RADIANS / 2;
  const halfLongitude = (lon1 - lon0) * DEGREES_TO_RADIANS / 2;
  const haversine = Math.sin(halfLatitude) ** 2 + Math.sin(halfLongitude) ** 2 *
    Math.cos(lat0 * DEGREES_TO_RADIANS) * Math.cos(lat1 * DEGREES_TO_RADIANS);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function measureReleaseRoute(route) {
  const coordinates = route?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2 || !coordinates.every(validCoordinate)) {
    throw new TypeError('The release route needs a river centerline in longitude and latitude.');
  }
  const distancesKm = [0];
  for (let index = 1; index < coordinates.length; index++) {
    const lengthKm = segmentLengthKm(coordinates[index - 1], coordinates[index]);
    distancesKm.push(distancesKm[index - 1] + lengthKm);
  }
  const distanceKm = distancesKm.at(-1);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    throw new RangeError('The release route must have a positive channel length.');
  }
  return { distanceKm, distancesKm };
}
