export type Traveler = 'girl' | 'boy';
type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
type Snapshot = {
  traveler: Traveler;
  status: 'loading' | 'ready' | 'read-error' | 'save-error';
};

// This on-device choice is shared by preview and collection. It holds no outfit,
// receipt or account data and a failed read never writes back the default.
const key = 'duoquest-traveler-v1';
export function createTravelerPreference(storage: Storage) {
  let snapshot: Snapshot = { traveler: 'girl', status: 'loading' };
  const listeners = new Set<() => void>();
  let pending = Promise.resolve();
  function update(next: Snapshot) {
    snapshot = next;
    listeners.forEach(listener => listener());
  }
  async function restore() {
    if (snapshot.status === 'read-error') update({ ...snapshot, status: 'loading' });
    if (snapshot.status !== 'loading') return;
    let saved: string | null;
    try { saved = await storage.getItem(key); }
    catch { saved = ''; }
    if (snapshot.status !== 'loading') return;
    if (saved === null || saved === 'girl' || saved === 'boy') {
      update({ traveler: saved ?? 'girl', status: 'ready' });
    } else {
      update({ ...snapshot, status: 'read-error' });
    }
  }
  function selectTraveler(traveler: Traveler) {
    if (snapshot.status === 'loading' || (traveler === snapshot.traveler && snapshot.status === 'ready')) return;
    // Apply taps immediately, but serialize writes and only report failures
    // against the latest selection, even when it cycles back to the same ID.
    const choice: Snapshot = { traveler, status: 'ready' };
    update(choice);
    pending = pending.then(() => storage.setItem(key, traveler)).catch(() => {
      if (snapshot === choice) update({ traveler, status: 'save-error' });
    });
    return pending;
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    restore, selectTraveler,
  };
}
