import { AdventureApiError } from './adventure-api.ts';
import type { MapChest } from './adventure-api.ts';
import type { AdventureService } from './adventure-controller.ts';
import {
  adventureReducer, claimAdventureEvent, decodeAdventureState, encodeAdventureState, initialAdventureState,
} from './adventure-state.ts';
import type { AdventureEvent, AdventureState } from './adventure-state.ts';
import { getWardrobeItem } from './wardrobe-state.ts';

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
const key = 'duoquest-practice-forest-v1';
const user = 'local-practice';
// A fixed sequence for emulator testing only. Never derive it from preview
// equipment, the order of the catalog or any account's cloud inventory.
const sequence = ['forest-head', 'forest-top', 'forest-bottom', 'forest-shoes', 'forest-back', 'forest-hand']
  .map((rewardItemId, i) => ({ id: 'f04e5700-0000-4000-8000-00000000000' + (i + 1), rewardItemId }));

export function createPracticeService(storage: Storage, now = Date.now): AdventureService {
  let active: AdventureEvent | null = null;
  async function read() {
    const raw = await storage.getItem(key).catch(() => { throw new AdventureApiError('PRACTICE_READ_FAILED'); });
    if (raw === null) return null;
    const state = decodeAdventureState(raw);
    if (!state || state.claims.some((r, i) =>
      r.eventId !== sequence[i]?.id || r.itemId !== sequence[i]?.rewardItemId)) {
      throw new AdventureApiError('PRACTICE_READ_FAILED');
    }
    return state;
  }
  async function getState() {
    const state = await read();
    if (!state) throw new AdventureApiError('PRACTICE_READ_FAILED');
    return state;
  }
  async function save(state: AdventureState) {
    const raw = encodeAdventureState(state);
    try { await storage.setItem(key, raw); }
    catch { throw new AdventureApiError('PRACTICE_WRITE_FAILED'); }
    return state;
  }
  return {
    practice: true,
    cachedUser: async () => await read() ? user : null,
    async startUser() {
      if (!await read()) await save(initialAdventureState);
      return user;
    },
    async endPractice() {
      try { await storage.removeItem(key); }
      catch { throw new AdventureApiError('PRACTICE_WRITE_FAILED'); }
      active = null;
    },
    api: {
      getState,
      async listNearby(fix): Promise<MapChest[]> {
        const index = (await getState()).claims.length;
        const next = sequence[index];
        if (!next) { active = null; return []; }
        // Keep the simulated anchor in memory only. The receipt stores just
        // the event, item and time. The map camera is never an input.
        const chest = {
          id: next.id, coordinate: [...fix.coordinate] as const, biome: 'forest',
          startsAt: 0, expiresAt: Number.MAX_SAFE_INTEGER,
        };
        active = { ...chest, rewardItemId: next.rewardItemId };
        return [{ ...chest, title: '森林宝箱 · ' + (index + 1) + '/' + sequence.length,
          safeLabel: '', claimed: false, isDevelopment: true, distanceMeters: 0 }];
      },
      async claimChest(id, fix) {
        const state = await getState();
        const previous = state.claims.find(receipt => receipt.eventId === id);
        if (previous) return { receipt: previous, alreadyOwned: false, idempotent: true };
        if (!active || active.id !== id || id !== sequence[state.claims.length]?.id) {
          throw new AdventureApiError('EVENT_NOT_AVAILABLE');
        }
        const result = claimAdventureEvent(state, active, fix, now(), { allowMocked: true });
        if (!result.receipt) throw new AdventureApiError('INVALID_LOCATION');
        await save(result.state);
        return { receipt: result.receipt, alreadyOwned: false, idempotent: false };
      },
      async equipCosmetic(slot, itemId) {
        const state = await getState();
        if (itemId !== null && getWardrobeItem(itemId)?.slot !== slot) throw new AdventureApiError('SLOT_MISMATCH');
        const next = adventureReducer(state, itemId === null ? { type: 'unequip', slot } : { type: 'equip', itemId });
        if (next.wardrobe.equipped[slot] !== itemId) throw new AdventureApiError('ITEM_NOT_OWNED');
        return save(next);
      },
      async equipOutfit(equipped) {
        const state = await getState();
        // Validate the complete outfit before committing any of its slots.
        const next = { ...state, wardrobe: { equipped } };
        try { return await save(next); }
        catch (error) {
          if (error instanceof TypeError) throw new AdventureApiError('INVALID_OUTFIT');
          throw error;
        }
      },
    },
  };
}
