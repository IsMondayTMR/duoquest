import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { createAdventureController } from './adventure-controller';
import type { AdventureService } from './adventure-controller';
import type { PositionFix } from './location-controller';

export type AdventureBackend = AdventureService | 'missing' | 'invalid';

export function useAdventure(backend: AdventureBackend, currentFix: () => PositionFix | null) {
  const service = typeof backend === 'string' ? null : backend;
  const practice = service?.practice === true;
  const [controller] = useState(() => createAdventureController(service, currentFix, Date.now,
    () => AppState.currentState === 'active'));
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
  useEffect(() => {
    if (practice || !chests?.length) return;
    // The map remains visible after the sheet closes. Wake only for the next
    // cutoff, and recheck on resume in case background timers were suspended.
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      clearTimeout(timer);
      const delay = controller.expireChests();
      if (delay !== null) timer = setTimeout(schedule, Math.min(delay, 2_147_483_647));
    }
    schedule();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') schedule();
    });
    return () => {
      clearTimeout(timer);
      listener.remove();
    };
  }, [controller, chests, practice]);
  const claimed = new Set(inventory?.claims.map(r => r.eventId));
  if (reward) claimed.add(reward.receipt.eventId);
  return {
    ...snapshot, config: typeof backend === 'string' ? backend : 'configured', practice, controller,
    signupWaitSeconds: service && !service.practice ? service.signupWaitSeconds : undefined,
    verification: service && !service.practice ? service.verification : undefined,
    chests: chests?.map(chest => claimed.has(chest.id) ? { ...chest, claimed: true } : chest) ?? null,
    cloud: inventory ? {
      state: inventory, practice, dispatch: controller.equip, busy: !!pending, error: syncError, retry: controller.restore,
    } : undefined,
  };
}
