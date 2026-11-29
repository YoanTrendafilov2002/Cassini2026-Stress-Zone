const SECONDS_PER_HOUR = 3600;
const EARTH_RADIUS_KM = 6371.0088;
const DEGREES_TO_RADIANS = Math.PI / 180;

export const RUSE_RELEASE_ASSUMPTIONS = Object.freeze({
  durationHours: 24,
  referenceDistanceKm: 338,
  referenceLagHours: 42,
  referenceStorageHours: 30,
  referenceMinLagHours: 36,
  referenceMaxLagHours: 48,
});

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

export function measureRuseReleaseRoute(route) {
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

export function simulateRuseRelease({ releaseM3s, route }) {
  const { durationHours, referenceDistanceKm, referenceLagHours, referenceStorageHours,
    referenceMinLagHours, referenceMaxLagHours } =
    RUSE_RELEASE_ASSUMPTIONS;
  const pulseSeconds = durationHours * SECONDS_PER_HOUR;
  if (!Number.isFinite(releaseM3s) || Math.abs(releaseM3s) > Number.MAX_SAFE_INTEGER / pulseSeconds) {
    throw new RangeError('Enter a finite release change with a representable 24-hour volume.');
  }

  const { distanceKm, distancesKm } = measureRuseReleaseRoute(route);
  const distanceRatio = distanceKm / referenceDistanceKm;
  const travelHours = referenceLagHours * distanceRatio;
  const storageHours = referenceStorageHours * distanceRatio;
  const celerityMps = referenceDistanceKm * 1000 / (referenceLagHours * SECONDS_PER_HOUR);
  const minTravelHours = referenceMinLagHours * distanceRatio;
  const maxTravelHours = referenceMaxLagHours * distanceRatio;
  const horizonHours = Math.ceil(maxTravelHours + durationHours + 7 * storageHours);
  const volumePerHour = releaseM3s * SECONDS_PER_HOUR;

  function balanceAt(hour) {
    const elapsed = Math.max(0, hour - travelHours);
    const fedHours = Math.min(elapsed, durationHours);
    // The translated pulse feeds a linear store, dS/dt = Qin − S/K.
    const filled = -Math.expm1(-fedHours / storageHours);
    const decay = Math.exp(-Math.max(0, elapsed - durationHours) / storageHours);
    const storageEquivalentHours = Math.min(fedHours, storageHours * filled * decay);
    return {
      imposedM3: Math.min(hour, durationHours) * volumePerHour,
      inTransitM3: (Math.min(hour, durationHours) - fedHours) * volumePerHour,
      storageM3: storageEquivalentHours * volumePerHour,
      deliveredM3: (fedHours - storageEquivalentHours) * volumePerHour,
    };
  }

  let previousDelivered = 0;
  const series = Array.from({ length: horizonHours }, (_, hour) => {
    const { deliveredM3 } = balanceAt(hour + 1);
    const dischargeM3s = (deliveredM3 - previousDelivered) / SECONDS_PER_HOUR;
    previousDelivered = deliveredM3;
    return { hour, dischargeM3s };
  });

  return {
    releaseM3s, distanceKm, distancesKm, durationHours, horizonHours,
    central: {
      celerityMps, travelHours, storageHours,
      peakM3s: -Math.expm1(-durationHours / storageHours) * releaseM3s,
      peakHour: releaseM3s ? travelHours + durationHours : null,
      series,
      ledger: balanceAt(horizonHours),
    },
    envelope: {
      minTravelHours, maxTravelHours,
      minPeakHours: releaseM3s ? minTravelHours + durationHours : null,
      maxPeakHours: releaseM3s ? maxTravelHours + durationHours : null,
    },
  };
}
