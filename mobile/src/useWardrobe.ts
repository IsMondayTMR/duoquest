import { useEffect, useRef, useState } from 'react';
import { File, Paths } from 'expo-file-system';
import { initialWardrobeState, wardrobeReducer } from './wardrobe-state';
import type { WardrobeAction, WardrobeState } from './wardrobe-state';
import { loadWardrobe, saveWardrobe } from './wardrobe-persistence';
import type { WardrobeStorage } from './wardrobe-persistence';

export type WardrobeSaveStatus = 'loading' | 'idle' | 'saved' | 'recovered' | 'load-error' | 'save-error';

const storage: WardrobeStorage = {
  read(key) {
    const file = new File(Paths.document, key);
    return !file.exists ? null : file.size > 20_000 ? '' : file.textSync();
  },
  write(key, raw) { new File(Paths.document, key).write(raw); },
};

// Only local preview equipment is stored here; this is not an owned-item inventory.
export function useWardrobe() {
  const [state, setState] = useState(initialWardrobeState);
  const current = useRef<WardrobeState>(initialWardrobeState);
  const ready = useRef(false);
  const [saveStatus, setSaveStatus] = useState<WardrobeSaveStatus>('loading');

  useEffect(() => {
    const restored = loadWardrobe(storage);
    current.current = restored.state;
    setState(restored.state);
    setSaveStatus(restored.status === 'empty' ? 'idle' : restored.status === 'invalid' ? 'load-error' : restored.status);
    ready.current = true;
  }, []);

  function save(next: WardrobeState) {
    try {
      // Synchronous small writes preserve tap order. Keep the preceding valid
      // record in a separate backup in case the primary is only partly written.
      saveWardrobe(storage, next);
      setSaveStatus('saved');
    } catch {
      setSaveStatus('save-error');
    }
  }

  function dispatch(action: WardrobeAction) {
    if (!ready.current) return;
    const next = wardrobeReducer(current.current, action);
    current.current = next;
    setState(next);
    save(next);
  }

  return { state, dispatch, saveStatus, ready: saveStatus !== 'loading', retrySave: () => { if (ready.current) save(current.current); } };
}
