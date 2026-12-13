import React, { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createTravelerPreference } from './traveler-preference';

const TravelerContext = createContext<ReturnType<typeof createTravelerPreference> | null>(null);

export function TravelerProvider({ children }: React.PropsWithChildren) {
  const [preference] = useState(() => createTravelerPreference(AsyncStorage));
  useEffect(() => { void preference.restore(); }, [preference]);
  return <TravelerContext.Provider value={preference}>{children}</TravelerContext.Provider>;
}

export function useTraveler() {
  const preference = useContext(TravelerContext);
  if (!preference) throw new Error('TravelerProvider is required');
  const snapshot = useSyncExternalStore(preference.subscribe, preference.getSnapshot);
  return { ...snapshot, selectTraveler: preference.selectTraveler, restore: preference.restore };
}
