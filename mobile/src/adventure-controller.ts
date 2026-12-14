import { AdventureApiError } from './adventure-api.ts';
import type { ChestClaim, MapChest, createAdventureApi } from './adventure-api.ts';
import { adventureReducer, DEFAULT_CLAIM_RULES, getPublicClaimEligibility } from './adventure-state.ts';
import type { AdventureState } from './adventure-state.ts';
import type { PositionFix } from './location-controller.ts';
import { getWardrobeItem } from './wardrobe-state.ts';
import type { WardrobeAction } from './wardrobe-state.ts';

type Api = ReturnType<typeof createAdventureApi>;
export type AdventureService = {
  api: Omit<Api, 'listNearby'> & { listNearby: (fix: PositionFix) => Promise<MapChest[]> };
  cachedUser: () => Promise<string | null>;
  startUser: () => Promise<string>;
} & (
  | { practice: true; endPractice: () => Promise<void> }
  | { practice?: false; subscribe?: (changed: (id: string | null) => void) => () => void }
);
type Operation = 'restore' | 'start' | 'search' | 'claim' | 'equip' | 'endPractice';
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

export function canSearch(fix: PositionFix | null, now: number, practice = false): boolean {
  return !!fix && (!fix.mocked || practice) && fix.timestamp <= now && now - fix.timestamp <= DEFAULT_CLAIM_RULES.maxFixAgeMs;
}

// A valid but stale inventory response cannot clear a confirmed reward's sync warning.
function verifyReward(inventory: AdventureState, reward: ChestClaim | null) {
  const receipt = reward?.receipt;
  if (receipt && !inventory.claims.some(r => r.eventId === receipt.eventId &&
      r.itemId === receipt.itemId && r.obtainedAt === receipt.obtainedAt)) {
    throw new AdventureApiError('INVALID_RESPONSE');
  }
  return inventory;
}

// Serialize requests so late reads cannot roll back newer equipment or claims.
// A session change invalidates outstanding responses, even during a write.
export function createAdventureController(service: AdventureService | null, currentFix: () => PositionFix | null, now = Date.now) {
  let snapshot = empty;
  let generation = 0;
  let user: string | null = null;
  let signedInId: string | null = null;
  const listeners = new Set<() => void>();
  function update(patch: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach(listener => listener());
  }
  function reset() {
    generation++;
    user = null;
    signedInId = null;
    update(empty);
  }
  async function run(operation: Operation, task: (service: AdventureService, current: () => boolean) => Promise<Partial<Snapshot>>) {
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
      // SIGNED_IN can precede the first getSession() or sign-in result.
      // Only accept that result if it belongs to the latest observed session.
      if (signedInId && id !== signedInId) {
        user = null;
        return empty;
      }
      if (user !== id) update({ ...empty, pending: snapshot.pending });
      user = id;
      if (!id) return empty;
      const reward = snapshot.reward;
      return { inventory: verifyReward(await api.getState(), reward), syncError: null };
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
      signedInId = id;
    },
    restore: () => connect(false),
    start: () => connect(true),
    endPractice() {
      if (!service?.practice || !snapshot.inventory) return;
      return run('endPractice', async (_, current) => {
        await service.endPractice();
        if (current()) user = null;
        return empty;
      });
    },
    search() {
      return run('search', async ({ api, practice }) => {
        if (!snapshot.inventory || snapshot.syncError) return {};
        const fix = currentFix();
        if (!fix || !canSearch(fix, now(), practice)) throw new AdventureApiError('INVALID_LOCATION');
        const chests = await api.listNearby(fix);
        return { chests, reward: null };
      });
    },
    claim(id: string) {
      return run('claim', async ({ api, practice }, current) => {
        const chest = snapshot.chests?.find(item => item.id === id);
        if (!snapshot.inventory || snapshot.syncError || !chest || chest.claimed ||
            snapshot.inventory.claims.some(r => r.eventId === id)) return {};
        const fix = currentFix();
        if (!fix || !getPublicClaimEligibility(chest, fix, now(), { allowMocked: practice }).eligible) {
          throw new AdventureApiError('INVALID_LOCATION');
        }
        update({ reward: null });
        const reward = await api.claimChest(id, fix);
        if (!current()) return {};
        if (reward.receipt.eventId !== id) throw new AdventureApiError('INVALID_RESPONSE');
        // Keep the confirmed receipt even if the subsequent inventory read fails.
        // A sync retry only re-reads state, never submits the claim again.
        update({ reward });
        return { inventory: verifyReward(await api.getState(), reward) };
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
