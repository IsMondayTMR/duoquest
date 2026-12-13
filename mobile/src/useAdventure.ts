import { useEffect, useState, useSyncExternalStore } from 'react';
import { createAdventureApi } from './adventure-api';
import { createAdventureController } from './adventure-controller';
import type { PositionFix } from './location-controller';
import {
  ensureAdventureUser, getCachedAdventureUser, subscribeSupabaseLifecycle, supabase, supabaseConfiguration,
} from './supabase';

const service = supabase && {
  api: createAdventureApi(supabase), cachedUser: getCachedAdventureUser, startUser: ensureAdventureUser,
};

export function useAdventure(currentFix: () => PositionFix | null) {
  const [controller] = useState(() => createAdventureController(service, currentFix));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => {
    const stop = subscribeSupabaseLifecycle();
    const auth = supabase?.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') controller.sessionChanged(session?.user.id ?? null);
    });
    void controller.restore();
    return () => {
      auth?.data.subscription.unsubscribe();
      stop();
      controller.reset();
    };
  }, [controller]);

  const { inventory, chests, pending, syncError, reward } = snapshot;
  const claimed = new Set(inventory?.claims.map(r => r.eventId));
  if (reward) claimed.add(reward.receipt.eventId);
  return {
    ...snapshot, config: supabaseConfiguration.status, controller,
    chests: chests?.map(chest => claimed.has(chest.id) ? { ...chest, claimed: true } : chest) ?? null,
    cloud: inventory ? {
      state: inventory, dispatch: controller.equip, busy: !!pending, error: syncError, retry: controller.restore,
    } : undefined,
  };
}
