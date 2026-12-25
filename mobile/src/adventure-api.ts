import { ADVENTURE_SAVE_VERSION, decodeAdventureState } from './adventure-state.ts';
import type { AdventureEvent, AdventureState, ItemReceipt } from './adventure-state.ts';
import { getWardrobeItem, WARDROBE_SLOTS } from './wardrobe-state.ts';
import type { WardrobeEquipment, WardrobeSlot } from './wardrobe-state.ts';
import type { PositionFix } from './location-controller.ts';

export type AdventureRpcClient = {
  rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};
export type MapChest = Omit<AdventureEvent, 'rewardItemId'> & Readonly<{
  title: string; safeLabel: string; isDevelopment: boolean; claimed: boolean; distanceMeters: number;
}>;
export type ChestClaim = Readonly<{ receipt: ItemReceipt; alreadyOwned: boolean; idempotent: boolean }>;

const SAFE_ERRORS: Record<string, string> = {
  AUTH_REQUIRED: '请先开始冒险，再领取装扮。',
  INVALID_LOCATION: '当前位置信息无效，请重新定位。',
  LOCATION_STALE: '位置已过期，请等待新的定位。',
  LOCATION_INACCURATE: '定位精度不足，请稍后重试。',
  LOCATION_TOO_FAR: '还没有到达宝箱附近。',
  EVENT_NOT_AVAILABLE: '这个宝箱当前不可领取。',
  CLAIMS_DISABLED: '当前区域尚未开放领取。',
  REWARD_POOL_EMPTY: '这个宝箱暂时没有可领取的装扮。',
  INVALID_SLOT: '这个装扮部位无效。',
  ITEM_NOT_OWNED: '获得这件装扮后才能穿戴。',
  SLOT_MISMATCH: '装扮与当前部位不匹配。',
  INVALID_OUTFIT: '当前穿戴组合无效，请重新选择。',
  INVALID_RESPONSE: '冒险数据暂时无法读取，请重试。',
  INVALID_REQUEST: '操作数据无效，请重新选择。',
  NETWORK_ERROR: '暂时无法连接冒险服务，请检查网络后重试。',
  RPC_ERROR: '冒险服务暂时无法完成操作，请重试。',
  AUTH_ERROR: '暂时无法恢复冒险身份，请检查网络后重试。',
  AUTH_UNAVAILABLE: '暂时无法开始冒险，请稍后重试。',
  AUTH_RATE_LIMITED: '登录请求过于频繁，请稍后再试。仍可浏览地图和自由试穿。',
  AUTH_CAPTCHA_FAILED: '人机验证未通过，请稍后重试。仍可浏览地图和自由试穿。',
  AUTH_VERIFICATION_CANCELLED: '已取消人机验证，未创建新身份。',
  AUTH_VERIFICATION_CONFIG: '人机验证页面配置有误。仍可恢复已有身份、浏览地图和自由试穿。',
  ANONYMOUS_DISABLED: '冒险服务尚未开启匿名登录，可继续浏览地图和自由试穿。',
  CONFIG_REQUIRED: '请先配置冒险服务连接。',
  PRACTICE_READ_FAILED: '无法读取本机练习记录，请重试。',
  PRACTICE_WRITE_FAILED: '本机练习记录未能保存，请重试。',
};

export class AdventureApiError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(SAFE_ERRORS[code] ?? SAFE_ERRORS.RPC_ERROR);
    this.name = 'AdventureApiError';
    this.code = Object.hasOwn(SAFE_ERRORS, code) ? code : 'RPC_ERROR';
  }
}
const fail = (code: string): never => { throw new AdventureApiError(code); };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
export { isId as isAdventureId };
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const coordinate = (value: unknown): value is readonly [number, number] => Array.isArray(value) && value.length === 2 &&
  finite(value[0]) && value[0] >= -180 && value[0] <= 180 && finite(value[1]) && value[1] >= -90 && value[1] <= 90;

function timestamp(value: unknown): number {
  if (typeof value !== 'string') return fail('INVALID_RESPONSE');
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return fail('INVALID_RESPONSE');
  const [, year, month, day, hour, minute, second, offset] = match;
  const days = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  if (Number(year) < 1970 || Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > days ||
      Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 ||
      (offset !== 'Z' && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(4)) > 59))) return fail('INVALID_RESPONSE');
  const parsed = Date.parse(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return fail('INVALID_RESPONSE');
  return parsed;
}

function receipt(value: unknown): ItemReceipt {
  if (!record(value) || !isId(value.event_id) || typeof value.item_id !== 'string' || !getWardrobeItem(value.item_id)) return fail('INVALID_RESPONSE');
  return { eventId: value.event_id.toLowerCase(), itemId: value.item_id, obtainedAt: timestamp(value.acquired_at) };
}

export function normalizeAdventureState(value: unknown): AdventureState {
  if (!record(value) || !Array.isArray(value.owned) || !Array.isArray(value.receipts) || !record(value.equipped)) return fail('INVALID_RESPONSE');
  if (value.server_time !== undefined) timestamp(value.server_time);
  const owned = value.owned.map(receipt);
  const claims = value.receipts.map(raw => {
    if (!record(raw) || typeof raw.already_owned !== 'boolean') return fail('INVALID_RESPONSE');
    const normalized = receipt(raw);
    const first = owned.find(item => item.itemId === normalized.itemId);
    if (!first || raw.already_owned === (first.eventId === normalized.eventId)) return fail('INVALID_RESPONSE');
    return normalized;
  });
  // SQL timestamp precision exceeds JS milliseconds. Place each authoritative
  // first acquisition before its duplicate-item receipts even when times tie.
  const firstEvents = new Set(owned.map(item => item.eventId));
  const orderedClaims = [...claims.filter(item => firstEvents.has(item.eventId)), ...claims.filter(item => !firstEvents.has(item.eventId))];
  const state = decodeAdventureState(JSON.stringify({
    version: ADVENTURE_SAVE_VERSION, owned, claims: orderedClaims, wardrobe: { equipped: value.equipped },
  }));
  if (!state) return fail('INVALID_RESPONSE');
  return state;
}

function normalizeNearby(value: unknown): MapChest[] {
  if (!Array.isArray(value) || value.length > 100) return fail('INVALID_RESPONSE');
  const ids = new Set<string>();
  return value.map(raw => {
    if (!record(raw) || !isId(raw.id) || !coordinate([raw.longitude, raw.latitude]) ||
        typeof raw.biome !== 'string' || !/^[a-z0-9_-]{1,40}$/i.test(raw.biome) ||
        typeof raw.title !== 'string' || raw.title.trim().length === 0 || raw.title.length > 200 ||
        typeof raw.safe_label !== 'string' || raw.safe_label.length > 500 ||
        typeof raw.claimed !== 'boolean' || typeof raw.is_development !== 'boolean' ||
        !finite(raw.distance_m) || raw.distance_m < 0) return fail('INVALID_RESPONSE');
    const id = raw.id.toLowerCase();
    if (ids.has(id)) return fail('INVALID_RESPONSE');
    ids.add(id);
    const startsAt = timestamp(raw.starts_at), expiresAt = timestamp(raw.ends_at);
    if (expiresAt <= startsAt) return fail('INVALID_RESPONSE');
    return {
      id, coordinate: [raw.longitude as number, raw.latitude as number] as const,
      startsAt, expiresAt, biome: raw.biome, title: raw.title, safeLabel: raw.safe_label,
      claimed: raw.claimed, isDevelopment: raw.is_development, distanceMeters: raw.distance_m,
    };
  });
}

function normalizeClaim(value: unknown, eventId: string): ChestClaim {
  if (!record(value) || typeof value.already_owned !== 'boolean' || typeof value.idempotent !== 'boolean') return fail('INVALID_RESPONSE');
  const normalized = receipt(value);
  if (normalized.eventId !== eventId.toLowerCase()) return fail('INVALID_RESPONSE');
  return { receipt: normalized, alreadyOwned: value.already_owned, idempotent: value.idempotent };
}

function publicKey(value: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(value)) return true;
  const parts = value.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return false;
  try {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let bits = 0, count = 0, decoded = '';
    for (const character of parts[1].replace(/-/g, '+').replace(/_/g, '/')) {
      bits = (bits << 6) | alphabet.indexOf(character);
      count += 6;
      if (count >= 8) { count -= 8; decoded += String.fromCharCode((bits >> count) & 255); }
    }
    return JSON.parse(decoded)?.role === 'anon';
  } catch { return false; }
}

export type PublicSupabaseConfiguration = Readonly<{ url: string; publishableKey: string; host: string; namespace: string }>;
export function parseSupabaseConfiguration(rawUrl: string | undefined, rawKey: string | undefined): PublicSupabaseConfiguration | null {
  const key = rawKey?.trim();
  if (!rawUrl?.trim() || !key || key.length > 8000 || !publicKey(key)) return null;
  try {
    const url = new URL(rawUrl.trim());
    const local = ['localhost', '127.0.0.1', '[::1]', '10.0.2.2'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash || !url.hostname || url.pathname !== '/') return null;
    const normalized = url.origin;
    let hash = 2166136261;
    for (const character of normalized) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
    return Object.freeze({ url: normalized, publishableKey: key, host: url.host,
      namespace: `${url.host.replace(/[^a-z0-9-]/gi, '-')}-${hash.toString(16).padStart(8, '0')}` });
  } catch { return null; }
}

export function createAdventureApi(client: AdventureRpcClient) {
  async function call(name: string, args?: Record<string, unknown>): Promise<unknown> {
    let result: { data: unknown; error: unknown };
    try { result = await client.rpc(name, args); } catch { return fail('NETWORK_ERROR'); }
    if (!record(result)) return fail('INVALID_RESPONSE');
    if (result.error !== null && result.error !== undefined) {
      const error = result.error;
      if (record(error) && typeof error.message === 'string' && Object.hasOwn(SAFE_ERRORS, error.message)) return fail(error.message);
      if (record(error) && ['PGRST301', 'PGRST302', 'PGRST303'].includes(String(error.code))) return fail('AUTH_REQUIRED');
      return fail('RPC_ERROR');
    }
    return result.data;
  }
  return {
    async getState(): Promise<AdventureState> { return normalizeAdventureState(await call('get_adventure_state')); },
    async listNearby(origin: readonly [number, number] | Pick<PositionFix, 'coordinate'>, radiusMeters = 1000): Promise<MapChest[]> {
      const center = Array.isArray(origin) ? origin : (origin as Pick<PositionFix, 'coordinate'>)?.coordinate;
      if (!coordinate(center) || !finite(radiusMeters) || radiusMeters <= 0 || radiusMeters > 10000) return fail('INVALID_REQUEST');
      return normalizeNearby(await call('get_nearby_events', { p_latitude: center[1], p_longitude: center[0], p_radius_m: radiusMeters }));
    },
    async claimChest(eventId: string, fix: PositionFix): Promise<ChestClaim> {
      if (!isId(eventId) || !fix || fix.mocked !== false || !coordinate(fix.coordinate) || !finite(fix.accuracy) || fix.accuracy <= 0 ||
          !Number.isSafeInteger(fix.timestamp) || fix.timestamp < 0 || fix.timestamp > 8_640_000_000_000_000) return fail('INVALID_REQUEST');
      return normalizeClaim(await call('claim_chest', {
        p_event_id: eventId.toLowerCase(), p_latitude: fix.coordinate[1], p_longitude: fix.coordinate[0],
        p_accuracy_m: fix.accuracy, p_fix_captured_at: new Date(fix.timestamp).toISOString(),
      }), eventId);
    },
    async equipCosmetic(slot: WardrobeSlot, itemId: string | null): Promise<AdventureState> {
      if (!WARDROBE_SLOTS.includes(slot) || (itemId !== null && getWardrobeItem(itemId)?.slot !== slot)) return fail('INVALID_REQUEST');
      return normalizeAdventureState(await call('equip_cosmetic', { p_slot: slot, p_item_id: itemId }));
    },
    async equipOutfit(equipped: WardrobeEquipment): Promise<AdventureState> {
      if (!record(equipped) || Object.keys(equipped).length !== WARDROBE_SLOTS.length || WARDROBE_SLOTS.some(slot =>
        !Object.hasOwn(equipped, slot) || (equipped[slot] !== null && (typeof equipped[slot] !== 'string' || getWardrobeItem(equipped[slot])?.slot !== slot)))) return fail('INVALID_REQUEST');
      return normalizeAdventureState(await call('equip_outfit', { p_equipped: { ...equipped } }));
    },
  };
}
