import { AdventureApiError } from './adventure-api.ts';
import type { ChestClaim, MapChest, createAdventureApi } from './adventure-api.ts';
import { adventureReducer, DEFAULT_CLAIM_RULES, getPublicClaimEligibility } from './adventure-state.ts';
import type { AdventureState } from './adventure-state.ts';
import type { PositionFix } from './location-controller.ts';
import { getWardrobeItem } from './wardrobe-state.ts';
import type { WardrobeAction } from './wardrobe-state.ts';

type Service = {
  api: ReturnType<typeof createAdventureApi>;
  cachedUser: () => Promise<string | null>;
  startUser: () => Promise<string>;
};
type Operation = 'restore' | 'start' | 'search' | 'claim' | 'equip';
type Snapshot = {
  inventory: AdventureState | null;
  chests: readonly MapChest[] | null;
  reward: ChestClaim | null;
  pending: Operation | null;
  error: string | null;
  syncError: string | null;
};
const empty: Snapshot = {
  inventory: null, chests: null, reward: null, pending: null, error: null, syncError: null,
};

export function canSearch(fix: PositionFix | null, now: number): boolean {
  return !!fix && !fix.mocked && fix.timestamp <= now && now - fix.timestamp <= DEFAULT_CLAIM_RULES.maxFixAgeMs;
}

// Serialize requests so late reads cannot roll back newer equipment or claims.
// A session change invalidates outstanding responses, even during a write.
export function createAdventureController(service: Service | null, currentFix: () => PositionFix | null, now = Date.now) {
  let snapshot = empty;
  let generation = 0;
  let user: string | null = null;
  const listeners = new Set<() => void>();
  function update(patch: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach(listener => listener());
  }
  function reset() {
    generation++;
    user = null;
    update(empty);
  }
  async function run(operation: Operation, task: (service: Service, current: () => boolean) => Promise<Partial<Snapshot>>) {
    if (!service || snapshot.pending) return;
    const version = generation;
    const current = () => version === generation;
    update({ pending: operation, error: null });
    try {
      const changes = await task(service, current);
      if (current()) update({ ...changes, pending: null });
    } catch (error) {
      if (!current()) return;
      const safe = error instanceof AdventureApiError ? error : new AdventureApiError('NETWORK_ERROR');
      if (safe.code === 'AUTH_REQUIRED') reset();
      const failedSync = snapshot.inventory && (operation === 'equip' || operation === 'restore' ||
        (operation === 'claim' && snapshot.reward));
      update({ pending: null, ...(failedSync ? { syncError: safe.message } : { error: safe.message }) });
    }
  }

  function connect(start: boolean) {
    return run(start ? 'start' : 'restore', async ({ cachedUser, startUser, api }, current) => {
      const id = await (start ? startUser() : cachedUser());
      if (!current()) return {};
      if (user !== id) update({ ...empty, pending: snapshot.pending });
      user = id;
      if (!id) return empty;
      return { inventory: await api.getState(), syncError: null };
    });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    reset,
    sessionChanged(id: string | null) {
      if (!id || (user && id !== user)) reset();
    },
    restore: () => connect(false),
    start: () => connect(true),
    search() {
      return run('search', async ({ api }) => {
        if (!snapshot.inventory || snapshot.syncError) return {};
        const fix = currentFix();
        if (!fix || !canSearch(fix, now())) throw new AdventureApiError('INVALID_LOCATION');
        const chests = await api.listNearby(fix);
        return { chests, reward: null };
      });
    },
    claim(id: string) {
      return run('claim', async ({ api }, current) => {
        const chest = snapshot.chests?.find(item => item.id === id);
        if (!snapshot.inventory || snapshot.syncError || !chest || chest.claimed ||
            snapshot.inventory.claims.some(r => r.eventId === id)) return {};
        const fix = currentFix();
        if (!fix || !getPublicClaimEligibility(chest, fix, now()).eligible) {
          throw new AdventureApiError('INVALID_LOCATION');
        }
        update({ reward: null });
        const reward = await api.claimChest(id, fix);
        if (!current()) return {};
        // Keep the confirmed receipt even if the subsequent inventory read fails.
        // A sync retry only re-reads state, never submits the claim again.
        update({ reward });
        const inventory = await api.getState();
        if (!inventory.claims.some(r => r.eventId === id && r.itemId === reward.receipt.itemId)) {
          throw new AdventureApiError('INVALID_RESPONSE');
        }
        return { inventory };
      });
    },
    equip(action: WardrobeAction) {
      return run('equip', async ({ api }) => {
        const state = snapshot.inventory;
        if (!state || snapshot.syncError) return {};
        const next = adventureReducer(state, action);
        if (next === state) return {};
        const slot = action.type === 'equip' ? getWardrobeItem(action.itemId)?.slot :
          action.type === 'unequip' ? action.slot : null;
        const inventory = slot ? await api.equipCosmetic(slot, next.wardrobe.equipped[slot]) :
          await api.equipOutfit(next.wardrobe.equipped);
        return { inventory };
      });
    },
  };
}
