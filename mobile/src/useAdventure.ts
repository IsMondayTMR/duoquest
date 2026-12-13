import { useEffect, useState, useSyncExternalStore } from 'react';
import { createAdventureController } from './adventure-controller';
import type { AdventureService } from './adventure-controller';
import type { PositionFix } from './location-controller';

export type AdventureBackend = AdventureService | 'missing' | 'invalid';

export function useAdventure(backend: AdventureBackend, currentFix: () => PositionFix | null) {
  const service = typeof backend === 'string' ? null : backend;
  const practice = service?.practice === true;
  const [controller] = useState(() => createAdventureController(service, currentFix));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  useEffect(() => {
    const stop = service && !service.practice && service.subscribe?.(controller.sessionChanged);
    void controller.restore();
    return () => {
      if (stop) stop();
      controller.reset();
    };
  }, [controller, service]);

  const { inventory, chests, pending, syncError, reward } = snapshot;
  const claimed = new Set(inventory?.claims.map(r => r.eventId));
  if (reward) claimed.add(reward.receipt.eventId);
  return {
    ...snapshot, config: typeof backend === 'string' ? backend : 'configured', practice, controller,
    chests: chests?.map(chest => claimed.has(chest.id) ? { ...chest, claimed: true } : chest) ?? null,
    cloud: inventory ? {
      state: inventory, practice, dispatch: controller.equip, busy: !!pending, error: syncError, retry: controller.restore,
    } : undefined,
  };
}
