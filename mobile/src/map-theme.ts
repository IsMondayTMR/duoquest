export type CameraSnapshot = { centerCoordinate: [number, number]; zoomLevel: number; heading: number; pitch: number };
export const INITIAL_CAMERA: CameraSnapshot = { centerCoordinate: [-121.8863, 37.3382], zoomLevel: 14, heading: 0, pitch: 0 };
export const PREVIEW_REGIONS: { id: string; label: string; camera: CameraSnapshot }[] = [
  { id: 'city', label: '圣何塞', camera: { centerCoordinate: [-121.8863, 37.3382], zoomLevel: 14, heading: 0, pitch: 0 } },
  { id: 'park', label: '金门公园', camera: { centerCoordinate: [-122.4768, 37.7694], zoomLevel: 14, heading: 0, pitch: 0 } },
  { id: 'lake', label: '太浩湖', camera: { centerCoordinate: [-120.113, 39.094], zoomLevel: 11, heading: 0, pitch: 0 } },
];

// Native callbacks may arrive while a map is being replaced. Keep only usable
// geographic camera data; wrap longitude for maps panned across the date line.
export function cameraSnapshot(properties: { center: number[]; zoom: number; heading: number }): CameraSnapshot | null {
  const [longitude, latitude] = properties.center;
  if (![longitude, latitude, properties.zoom, properties.heading].every(Number.isFinite)) return null;
  return {
    centerCoordinate: [longitude >= -180 && longitude <= 180 ? longitude : ((longitude + 180) % 360 + 360) % 360 - 180, Math.max(-85.0511, Math.min(85.0511, latitude))],
    zoomLevel: Math.max(0, Math.min(22, properties.zoom)),
    heading: ((properties.heading % 360) + 360) % 360,
    pitch: 0,
  };
}
