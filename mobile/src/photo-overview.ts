import type { VisitPhoto } from './photo-model';

type Coordinate = [number, number];
const RAD = Math.PI / 180;
const MAX_LATITUDE = 85.0511287798066;

// Project latitude to the same scale as longitude on the flat Mercator map.
function project(latitude: number) {
  const clamped = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude));
  return Math.asinh(Math.tan(clamped * RAD)) / RAD;
}
function unproject(y: number) {
  return Math.atan(Math.sinh(Math.max(-180, Math.min(180, y)) * RAD)) / RAD;
}
function wrap(x: number) {
  return x > 180 ? x - 360 : x < -180 ? x + 360 : x;
}

// Width and height exclude the caller's marker margins and overlay padding.
export function photoOverview(photos: readonly VisitPhoto[], width: number, height: number):
  { centerCoordinate: Coordinate; zoomLevel: number } | null {
  if (![width, height].every(n => Number.isFinite(n) && n > 0)) return null;
  const longitudes: number[] = [];
  let south = Infinity, north = -Infinity;
  for (const { place: { longitude, latitude } } of photos) {
    if (!Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
        !Number.isFinite(latitude) || Math.abs(latitude) > 90) continue;
    longitudes.push(longitude);
    const y = project(latitude);
    south = Math.min(south, y);
    north = Math.max(north, y);
  }
  if (!longitudes.length) return null;

  // The shortest interval containing all markers omits the largest empty gap.
  longitudes.sort((a, b) => a - b);
  let west = longitudes[0], east = longitudes[longitudes.length - 1];
  let largestGap = 360 - (east - west);
  for (let i = 1; i < longitudes.length; i++) {
    const gap = longitudes[i] - longitudes[i - 1];
    if (gap > largestGap) {
      largestGap = gap;
      west = longitudes[i];
      east = longitudes[i - 1] + 360;
    }
  }
  const degreesPerPixel = Math.max((east - west) / width, (north - south) / height);
  const zoom = degreesPerPixel ? Math.log2(360 / (512 * degreesPerPixel)) : 16;
  return {
    centerCoordinate: [wrap((west + east) / 2), unproject((south + north) / 2)],
    zoomLevel: Math.max(0, Math.min(16, zoom)),
  };
}
