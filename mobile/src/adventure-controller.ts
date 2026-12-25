import { AdventureApiError, isAdventureId } from './adventure-api.ts';
import type { ChestClaim, MapChest, createAdventureApi } from './adventure-api.ts';
import { adventureReducer, DEFAULT_CLAIM_RULES, getPublicClaimEligibility } from './adventure-state.ts';
import type { AdventureState } from './adventure-state.ts';
import type { PositionFix } from './location-controller.ts';
import { getWardrobeItem } from './wardrobe-state.ts';
import type { WardrobeAction } from './wardrobe-state.ts';
import type { SignupVerification } from './signup-verification.ts';

type Api = ReturnType<typeof createAdventureApi>;
export type AdventureService = {
  api: Omit<Api, 'listNearby'> & { listNearby: (fix: PositionFix) => Promise<MapChest[]> };
  cachedUser: () => Promise<string | null>;
  startUser: (canSignUp: () => boolean) => Promise<string | null>;
} & (
  | { practice: true; endPractice: () => Promise<void> }
  | { practice?: false; subscribe?: (changed: (id: string | null) => void) => () => void;
      signupWaitSeconds?: () => number; verification?: SignupVerification }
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
export function createAdventureController(service: AdventureService | null, currentFix: () => PositionFix | null,
  now = Date.now, isForeground = () => true) {
  let snapshot = empty;
  let generation = 0;
  let signupGeneration = 0;
  let user: string | null = null;
  let signedInId: string | null = null;
  const listeners = new Set<() => void>();
  function update(patch: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach(listener => listener());
  }
  function cancelSignup() {
    if (!service || service.practice) return;
    signupGeneration++;
    service.verification?.cancel();
  }
  function reset() {
    cancelSignup();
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
    // Reopening or resuming must not reauthorize an earlier button press.
    const attempt = signupGeneration;
    return run(start ? 'start' : 'restore', async ({ cachedUser, startUser, api }, current) => {
      const id = await (start ? startUser(() => attempt === signupGeneration && isForeground()) : cachedUser());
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

  // Remove only the marker and card. Earned receipts and any pending
  // confirmation stay available even after discovery access ends.
  function removeChest(id: string) {
    const chests = snapshot.chests;
    if (chests?.some(chest => chest.id === id)) update({ chests: chests.filter(chest => chest.id !== id) });
  }

  function expireChests(): number | null {
    const chests = snapshot.chests;
    if (service?.practice || !chests?.length) return null;
    const time = now();
    const active = chests.filter(chest => chest.expiresAt > time);
    if (active.length !== chests.length) update({ chests: active });
    return active.length ? Math.min(...active.map(chest => chest.expiresAt)) - time : null;
  }

  return {
    getSnapshot: () => snapshot,
    // A pilot invite targets one authenticated user. Don't persist the ID in
    // inventory, expose a pending identity, or treat it as an access grant.
    pilotUserId() {
      if (!service || service.practice || !snapshot.inventory || snapshot.syncError ||
          snapshot.pending || !isForeground() || !isAdventureId(user)) return null;
      return user;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    reset,
    cancelSignup,
    expireChests,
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
        const nearby = await api.listNearby(fix);
        const time = now();
        const chests = nearby.filter(chest => chest.expiresAt > time);
        return { chests, reward: null };
      });
    },
    claim(id: string) {
      return run('claim', async ({ api, practice }, current) => {
        const chest = snapshot.chests?.find(item => item.id === id);
        if (!snapshot.inventory || snapshot.syncError || !chest || chest.claimed ||
            snapshot.inventory.claims.some(r => r.eventId === id)) return {};
        const fix = currentFix();
        const time = now();
        if (chest.expiresAt <= time) {
          removeChest(id);
          throw new AdventureApiError('EVENT_NOT_AVAILABLE');
        }
        if (!fix || !getPublicClaimEligibility(chest, fix, time, { allowMocked: practice }).eligible) {
          throw new AdventureApiError('INVALID_LOCATION');
        }
        update({ reward: null });
        let reward: ChestClaim;
        try {
          reward = await api.claimChest(id, fix);
        } catch (error) {
          if (current() && error instanceof AdventureApiError) {
            if (error.code === 'CLAIMS_DISABLED') update({ chests: [] });
            if (error.code === 'EVENT_NOT_AVAILABLE' || error.code === 'REWARD_POOL_EMPTY') removeChest(id);
          }
          throw error;
        }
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
