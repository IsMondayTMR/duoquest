import {
  decodeWardrobeState, getWardrobeItem, initialWardrobeState, wardrobeReducer,
  WARDROBE_ITEMS, WARDROBE_SAVE_VERSION, WARDROBE_SLOTS,
} from './wardrobe-state.ts';
import type { WardrobeAction, WardrobeState } from './wardrobe-state.ts';
import type { PositionFix } from './location-controller.ts';

export type AdventureEvent = Readonly<{
  id: string;
  coordinate: readonly [number, number];
  startsAt: number;
  expiresAt: number;
  rewardItemId: string;
  biome: string;
}>;
export type PublicAdventureEvent = Omit<AdventureEvent, 'rewardItemId'>;
export type ItemReceipt = Readonly<{ itemId: string; eventId: string; obtainedAt: number }>;
export type AdventureState = Readonly<{
  owned: readonly ItemReceipt[];
  claims: readonly ItemReceipt[];
  wardrobe: WardrobeState;
}>;
export type AdventureAction = WardrobeAction;
export const ADVENTURE_SAVE_VERSION = 1;

// Development interaction gates, not the final game's reward or distance rules.
export const DEFAULT_CLAIM_RULES = Object.freeze({
  maxDistanceMeters: 60, maxAccuracyMeters: 50, maxFixAgeMs: 30_000,
});
export type ClaimOptions = Readonly<{ allowMocked?: boolean }>;
export type ClaimRejectionReason = 'invalid-event' | 'invalid-time' | 'location-unavailable' |
  'invalid-fix' | 'stale-fix' | 'accuracy-unavailable' | 'inaccurate-fix' |
  'mocked-fix' | 'not-started' | 'expired' | 'too-far';
export type ClaimEligibility = {
  eligible: boolean;
  reason: ClaimRejectionReason | null;
  distanceMeters: number | null;
};
export type AdventureClaimResult = {
  state: AdventureState;
  status: 'claimed' | 'already-claimed' | 'rejected';
  reason: ClaimRejectionReason | null;
  receipt: ItemReceipt | null;
};
export type ReceiptImportResult = {
  state: AdventureState;
  status: 'imported' | 'unchanged' | 'rejected';
  reason: 'invalid-receipt' | 'receipt-conflict' | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isEventId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function exactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function coordinates(value: unknown): value is readonly [number, number] {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && value[0] >= -180 && value[0] <= 180 &&
    Number.isFinite(value[1]) && value[1] >= -90 && value[1] <= 90;
}
function makeState(owned: readonly ItemReceipt[], claims: readonly ItemReceipt[], wardrobe: WardrobeState): AdventureState {
  return Object.freeze({
    owned: Object.freeze(owned.map(receipt => Object.freeze({ ...receipt }))),
    claims: Object.freeze(claims.map(receipt => Object.freeze({ ...receipt }))),
    wardrobe,
  });
}
export const initialAdventureState: AdventureState = makeState([], [], initialWardrobeState);

export function hasOwnedItem(state: AdventureState, itemId: string): boolean {
  return state.owned.some(receipt => receipt.itemId === itemId);
}
export function getOwnedSetCount(state: AdventureState, setId = 'forest'): number {
  return state.owned.filter(receipt => getWardrobeItem(receipt.itemId)?.setId === setId).length;
}
export function adventureReducer(state: AdventureState, action: AdventureAction): AdventureState {
  if (action.type === 'equip' && !hasOwnedItem(state, action.itemId)) return state;
  if (action.type === 'wear-set') {
    const pieces = WARDROBE_ITEMS.filter(item => item.setId === action.setId);
    if (pieces.length !== WARDROBE_SLOTS.length || pieces.some(item => !hasOwnedItem(state, item.id))) return state;
  }
  const wardrobe = wardrobeReducer(state.wardrobe, action);
  return wardrobe === state.wardrobe ? state : makeState(state.owned, state.claims, wardrobe);
}

function isPublicAdventureEvent(value: unknown): value is PublicAdventureEvent {
  return isRecord(value) && isEventId(value.id) && coordinates(value.coordinate) &&
    isTime(value.startsAt) && isTime(value.expiresAt) && value.expiresAt > value.startsAt &&
    typeof value.biome === 'string' && /^[a-z0-9_-]{1,40}$/i.test(value.biome);
}

export function isAdventureEvent(value: unknown): value is AdventureEvent {
  if (!isPublicAdventureEvent(value)) return false;
  const rewardItemId = (value as PublicAdventureEvent & { rewardItemId?: unknown }).rewardItemId;
  return typeof rewardItemId === 'string' && getWardrobeItem(rewardItemId) !== null;
}

export function distanceMeters(a: readonly [number, number], b: readonly [number, number]): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLatitude = radians(b[1] - a[1]);
  const dLongitude = radians(b[0] - a[0]);
  const h = Math.sin(dLatitude / 2) ** 2 +
    Math.cos(radians(a[1])) * Math.cos(radians(b[1])) * Math.sin(dLongitude / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

export function getClaimEligibility(
  event: AdventureEvent, fix: PositionFix | null, now: number, options: ClaimOptions = {},
): ClaimEligibility {
  if (!isAdventureEvent(event)) return { eligible: false, reason: 'invalid-event', distanceMeters: null };
  return getLocationClaimEligibility(event, fix, now, options);
}

// Cloud map events deliberately omit rewards. This only describes the local
// location gate; the authenticated server still decides and settles a claim.
export function getPublicClaimEligibility(
  event: PublicAdventureEvent, fix: PositionFix | null, now: number, options: ClaimOptions = {},
): ClaimEligibility {
  if (!isPublicAdventureEvent(event)) return { eligible: false, reason: 'invalid-event', distanceMeters: null };
  return getLocationClaimEligibility(event, fix, now, options);
}

function getLocationClaimEligibility(
  event: PublicAdventureEvent, fix: PositionFix | null, now: number, options: ClaimOptions,
): ClaimEligibility {
  let distance: number | null = null;
  const reject = (reason: ClaimRejectionReason): ClaimEligibility => ({ eligible: false, reason, distanceMeters: distance });
  if (!isTime(now)) return reject('invalid-time');
  if (fix && coordinates(fix.coordinate)) distance = distanceMeters(event.coordinate, fix.coordinate);
  if (now < event.startsAt) return reject('not-started');
  if (now >= event.expiresAt) return reject('expired');
  if (!fix) return reject('location-unavailable');
  if (!coordinates(fix.coordinate) || !isTime(fix.timestamp) || typeof fix.mocked !== 'boolean') return reject('invalid-fix');
  if (fix.timestamp > now || now - fix.timestamp > DEFAULT_CLAIM_RULES.maxFixAgeMs) return reject('stale-fix');
  if (fix.accuracy === null) return reject('accuracy-unavailable');
  if (typeof fix.accuracy !== 'number' || !Number.isFinite(fix.accuracy) || fix.accuracy <= 0) return reject('invalid-fix');
  if (fix.accuracy > DEFAULT_CLAIM_RULES.maxAccuracyMeters) return reject('inaccurate-fix');
  if (fix.mocked && options.allowMocked !== true) return reject('mocked-fix');
  if (distance === null || distance > DEFAULT_CLAIM_RULES.maxDistanceMeters) return reject('too-far');
  return { eligible: true, reason: null, distanceMeters: distance };
}

// The UI must reserve this path for explicit local development mode. Production
// claims are committed by the API, then ingested using importServerReceipts.
export function claimAdventureEvent(
  state: AdventureState, event: AdventureEvent, fix: PositionFix | null, now: number, options: ClaimOptions = {},
): AdventureClaimResult {
  if (isEventId(event?.id)) {
    const existing = state.claims.find(receipt => receipt.eventId === event.id.toLowerCase());
    if (existing) return { state, status: 'already-claimed', reason: null, receipt: existing };
  }
  const eligibility = getClaimEligibility(event, fix, now, options);
  if (!eligibility.eligible) return { state, status: 'rejected', reason: eligibility.reason, receipt: null };
  const receipt = Object.freeze({ itemId: event.rewardItemId, eventId: event.id.toLowerCase(), obtainedAt: now });
  const owned = hasOwnedItem(state, receipt.itemId) ? state.owned : [...state.owned, receipt];
  return {
    state: makeState(owned, [...state.claims, receipt], state.wardrobe),
    status: 'claimed', reason: null, receipt,
  };
}

function parseReceipt(value: unknown): ItemReceipt | null {
  if (!isRecord(value) || !exactKeys(value, ['itemId', 'eventId', 'obtainedAt']) ||
      typeof value.itemId !== 'string' || !getWardrobeItem(value.itemId) ||
      !isEventId(value.eventId) || !isTime(value.obtainedAt)) return null;
  return { itemId: value.itemId, eventId: value.eventId.toLowerCase(), obtainedAt: value.obtainedAt };
}
function sameReceipt(a: ItemReceipt, b: ItemReceipt) {
  return a.itemId === b.itemId && a.eventId === b.eventId && a.obtainedAt === b.obtainedAt;
}

// Validates a complete API response before changing anything. The caller owns
// authentication and server trust; this function does not establish authority.
export function importServerReceipts(state: AdventureState, receipts: readonly unknown[]): ReceiptImportResult {
  if (!Array.isArray(receipts)) return { state, status: 'rejected', reason: 'invalid-receipt' };
  const claims = [...state.claims];
  const owned = [...state.owned];
  const eventReceipts = new Map(claims.map(receipt => [receipt.eventId, receipt]));
  const itemIds = new Set(owned.map(receipt => receipt.itemId));
  for (const value of receipts) {
    const receipt = parseReceipt(value);
    if (!receipt) return { state, status: 'rejected', reason: 'invalid-receipt' };
    const existing = eventReceipts.get(receipt.eventId);
    if (existing) {
      if (!sameReceipt(existing, receipt)) return { state, status: 'rejected', reason: 'receipt-conflict' };
      continue;
    }
    eventReceipts.set(receipt.eventId, receipt);
    claims.push(receipt);
    if (!itemIds.has(receipt.itemId)) { itemIds.add(receipt.itemId); owned.push(receipt); }
  }
  return claims.length === state.claims.length
    ? { state, status: 'unchanged', reason: null }
    : { state: makeState(owned, claims, state.wardrobe), status: 'imported', reason: null };
}

function parseState(value: unknown): AdventureState | null {
  if (!isRecord(value) || !exactKeys(value, ['owned', 'claims', 'wardrobe']) ||
      !Array.isArray(value.owned) || !Array.isArray(value.claims) ||
      !isRecord(value.wardrobe) || !exactKeys(value.wardrobe, ['equipped'])) return null;
  const owned: ItemReceipt[] = [];
  const claims: ItemReceipt[] = [];
  const firstItemReceipt = new Map<string, ItemReceipt>();
  const eventIds = new Set<string>();
  for (const raw of value.claims) {
    const receipt = parseReceipt(raw);
    if (!receipt || eventIds.has(receipt.eventId)) return null;
    eventIds.add(receipt.eventId);
    claims.push(receipt);
    if (!firstItemReceipt.has(receipt.itemId)) firstItemReceipt.set(receipt.itemId, receipt);
  }
  const itemIds = new Set<string>();
  for (const raw of value.owned) {
    const receipt = parseReceipt(raw);
    if (!receipt || itemIds.has(receipt.itemId)) return null;
    const first = firstItemReceipt.get(receipt.itemId);
    if (!first || !sameReceipt(first, receipt)) return null;
    itemIds.add(receipt.itemId);
    owned.push(receipt);
  }
  if (itemIds.size !== firstItemReceipt.size) return null;
  const wardrobe = decodeWardrobeState(JSON.stringify({
    version: WARDROBE_SAVE_VERSION, equipped: value.wardrobe.equipped,
  }));
  if (!wardrobe || Object.values(wardrobe.equipped).some(itemId => itemId !== null && !itemIds.has(itemId))) return null;
  return makeState(owned, claims, wardrobe);
}

export function encodeAdventureState(state: AdventureState): string {
  const validated = parseState(state);
  if (!validated) throw new TypeError('Cannot save invalid adventure state');
  return JSON.stringify({ version: ADVENTURE_SAVE_VERSION, ...validated });
}
export function decodeAdventureState(raw: string | null): AdventureState | null {
  if (typeof raw !== 'string') return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!isRecord(saved) || !exactKeys(saved, ['version', 'owned', 'claims', 'wardrobe']) ||
        saved.version !== ADVENTURE_SAVE_VERSION) return null;
    return parseState({ owned: saved.owned, claims: saved.claims, wardrobe: saved.wardrobe });
  } catch { return null; }
}
