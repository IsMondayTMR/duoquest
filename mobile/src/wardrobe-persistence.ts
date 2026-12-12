import { decodeWardrobeState, encodeWardrobeState, initialWardrobeState } from './wardrobe-state.ts';
import type { WardrobeState } from './wardrobe-state.ts';

export const WARDROBE_PRIMARY_KEY = 'duoquest-wardrobe-v1.json';
export const WARDROBE_BACKUP_KEY = 'duoquest-wardrobe-backup-v1.json';

export type WardrobeStorage = {
  read(key: string): string | null;
  write(key: string, raw: string): void;
};
export type WardrobeLoadResult = {
  state: WardrobeState;
  status: 'empty' | 'saved' | 'recovered' | 'invalid';
};

function readRecord(storage: WardrobeStorage, key: string) {
  try {
    const raw = storage.read(key);
    return { raw, state: decodeWardrobeState(raw), failed: false };
  } catch {
    return { raw: null, state: null, failed: true };
  }
}

// Loading never rewrites either record: a read error must not erase recovery data.
export function loadWardrobe(storage: WardrobeStorage): WardrobeLoadResult {
  const primary = readRecord(storage, WARDROBE_PRIMARY_KEY);
  if (primary.state) return { state: primary.state, status: 'saved' };
  const backup = readRecord(storage, WARDROBE_BACKUP_KEY);
  if (backup.state) return { state: backup.state, status: 'recovered' };
  const empty = !primary.failed && !backup.failed && primary.raw === null && backup.raw === null;
  return { state: initialWardrobeState, status: empty ? 'empty' : 'invalid' };
}

// A failed/partial primary write leaves a validated previous state available.
// If preserving that previous state fails, the primary is never touched.
export function saveWardrobe(storage: WardrobeStorage, state: WardrobeState): void {
  const encoded = encodeWardrobeState(state);
  const primary = readRecord(storage, WARDROBE_PRIMARY_KEY);
  if (primary.state) {
    storage.write(WARDROBE_BACKUP_KEY, encodeWardrobeState(primary.state));
  } else {
    const backup = readRecord(storage, WARDROBE_BACKUP_KEY);
    if (backup.failed) {
      // Its contents are unknown, so replacing it with an empty state is unsafe.
      throw new Error('Cannot verify wardrobe backup before saving');
    }
    if (!backup.state) {
      storage.write(WARDROBE_BACKUP_KEY, encodeWardrobeState(initialWardrobeState));
    }
  }
  storage.write(WARDROBE_PRIMARY_KEY, encoded);
}
