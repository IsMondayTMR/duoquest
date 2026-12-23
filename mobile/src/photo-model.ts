export type PhotoPlace = Readonly<{ name: string; latitude: number; longitude: number }>;
export type PhotoRecord = Readonly<{ id: string; place: PhotoPlace; visitedAt: number }>;
export type VisitPhoto = PhotoRecord & Readonly<{ uri: string; thumbnail: string }>;

export function isPhotoId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}

function validCoords(lon: number, lat: number) {
  return Number.isFinite(lon) && Math.abs(lon) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90;
}

export function isPhotoRecord(value: unknown): value is PhotoRecord {
  if (!value || typeof value !== 'object') return false;
  const { id, visitedAt, place } = value as PhotoRecord;
  return isPhotoId(id) && Number.isSafeInteger(visitedAt) && visitedAt > 0 && visitedAt < 8640000000000000 &&
    !!place && validCoords(place.longitude, place.latitude) &&
    typeof place.name === 'string' && place.name.trim().length > 0 && place.name.length <= 80;
}

// Only a point picked by the player or an actual location fix can create a
// visit. The map viewport and the camera's center are never substitutes.
export function photoPlace(name: string, coordinates: readonly number[]): PhotoPlace | null {
  const [longitude, latitude] = coordinates;
  if (!validCoords(longitude, latitude)) return null;
  return { name: name.trim().slice(0, 80) || '地图标记', latitude, longitude };
}

// Keep the original coordinates for storage, and coalesce repeat visits at
// the same small map pin even when the user changes the display name.
export function placeKey(place: Pick<PhotoPlace, 'longitude' | 'latitude'>) {
  return Math.round(place.longitude * 10000) + '/' + Math.round(place.latitude * 10000);
}

export type PhotoPin = { photo: VisitPhoto; count: number };

// Use the album's existing grouping so a slightly different GPS fix still
// finds the same place. Only the exploration marker follows the traveler.
export function photoAtTraveler(pins: readonly PhotoPin[], coordinate?: readonly number[]) {
  if (!coordinate) return;
  const [longitude, latitude] = coordinate;
  const key = placeKey({ longitude, latitude });
  return pins.find(pin => placeKey(pin.photo.place) === key);
}

// A chosen visit temporarily overrides its place's cover, without reordering
// the cards or changing which photo is newest in the album.
export function photoPins(photos: readonly VisitPhoto[], selectedId?: string) {
  const pins = new Map<string, PhotoPin>();
  for (const photo of photos) {
    const key = placeKey(photo.place);
    const existing = pins.get(key);
    if (!existing) pins.set(key, { photo, count: 1 });
    else {
      existing.count++;
      if (photo.id === selectedId ||
          (existing.photo.id !== selectedId && existing.photo.visitedAt < photo.visitedAt)) {
        existing.photo = photo;
      }
    }
  }
  return [...pins.values()];
}
