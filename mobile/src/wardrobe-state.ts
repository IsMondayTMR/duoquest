export const WARDROBE_SLOTS = ['head', 'top', 'bottom', 'shoes', 'back', 'hand'] as const;
export type WardrobeSlot = typeof WARDROBE_SLOTS[number];
export type WardrobeEquipment = Readonly<Record<WardrobeSlot, string | null>>;
export type WardrobeState = Readonly<{ equipped: WardrobeEquipment }>;
export type WardrobeRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type WardrobeItem = Readonly<{
  id: string;
  name: string;
  slot: WardrobeSlot;
  setId: keyof typeof SET_LABELS;
  rarity: WardrobeRarity;
  previewOnly: true;
}>;
export type WardrobeAction =
  | { type: 'equip'; itemId: string }
  | { type: 'unequip'; slot: WardrobeSlot }
  | { type: 'clear' }
  | { type: 'wear-set'; setId: string };

export const SLOT_LABELS: Readonly<Record<WardrobeSlot, string>> = Object.freeze({
  head: '头饰', top: '上衣', bottom: '下装', shoes: '鞋子', back: '背饰', hand: '手持物',
});
export const FOREST_SET_ID = 'forest';
export const SET_LABELS = Object.freeze({
  [FOREST_SET_ID]: '森之精灵', traveler: '初心旅人', cafe: '咖啡旅人',
});
export const RARITY_LABELS: Readonly<Record<WardrobeRarity, string>> = Object.freeze({
  common: '普通', uncommon: '优秀', rare: '稀有', epic: '史诗', legendary: '传说',
});
export const WARDROBE_SAVE_VERSION = 1;

// M2 samples are a development preview, not collected or granted inventory.
export const WARDROBE_ITEMS: readonly WardrobeItem[] = Object.freeze([
  { id: 'forest-head', name: '花叶头环', slot: 'head', setId: FOREST_SET_ID, rarity: 'rare', previewOnly: true },
  { id: 'forest-top', name: '森灵上衣', slot: 'top', setId: FOREST_SET_ID, rarity: 'rare', previewOnly: true },
  { id: 'forest-bottom', name: '藤叶下装', slot: 'bottom', setId: FOREST_SET_ID, rarity: 'rare', previewOnly: true },
  { id: 'forest-shoes', name: '林间靴', slot: 'shoes', setId: FOREST_SET_ID, rarity: 'rare', previewOnly: true },
  { id: 'forest-back', name: '绿叶斗篷', slot: 'back', setId: FOREST_SET_ID, rarity: 'rare', previewOnly: true },
  { id: 'forest-hand', name: '蘑菇法杖', slot: 'hand', setId: FOREST_SET_ID, rarity: 'rare', previewOnly: true },
  { id: 'traveler-head', name: '旅行帽', slot: 'head', setId: 'traveler', rarity: 'common', previewOnly: true },
  { id: 'cafe-hand', name: '咖啡杯', slot: 'hand', setId: 'cafe', rarity: 'uncommon', previewOnly: true },
].map(item => Object.freeze(item) as WardrobeItem));

const itemById = new Map(WARDROBE_ITEMS.map(item => [item.id, item]));
const FOREST_EFFECT = Object.freeze({ setId: FOREST_SET_ID, name: SET_LABELS[FOREST_SET_ID], effect: 'leaves' as const });

export function formatChestAcquisition(obtainedAt: number, practice: boolean): string {
  const source = practice ? '练习宝箱' : '探索宝箱';
  const date = new Date(obtainedAt);
  if (!Number.isFinite(date.getTime())) return source;
  // Show the calendar day in the player's local time zone.
  return `${source} · ${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function makeState(equipped: Record<WardrobeSlot, string | null>): WardrobeState {
  return Object.freeze({ equipped: Object.freeze(equipped) });
}

export const initialWardrobeState: WardrobeState = makeState({
  head: null, top: null, bottom: null, shoes: null, back: null, hand: null,
});

export function getWardrobeItem(itemId: string | null): WardrobeItem | null {
  return itemId === null ? null : itemById.get(itemId) ?? null;
}

export function getEquippedItems(state: WardrobeState): Readonly<Record<WardrobeSlot, WardrobeItem | null>> {
  return Object.fromEntries(WARDROBE_SLOTS.map(slot => {
    const item = getWardrobeItem(state.equipped[slot]);
    return [slot, item?.slot === slot ? item : null];
  })) as Record<WardrobeSlot, WardrobeItem | null>;
}

export function getSetEquippedCount(state: WardrobeState, setId = FOREST_SET_ID): number {
  return Object.values(getEquippedItems(state)).filter(item => item?.setId === setId).length;
}

export function getActiveSetEffect(state: WardrobeState): typeof FOREST_EFFECT | null {
  return getSetEquippedCount(state, FOREST_SET_ID) === WARDROBE_SLOTS.length ? FOREST_EFFECT : null;
}

export function wardrobeReducer(state: WardrobeState, action: WardrobeAction): WardrobeState {
  switch (action.type) {
    case 'equip': {
      const item = getWardrobeItem(action.itemId);
      if (!item || state.equipped[item.slot] === item.id) return state;
      return makeState({ ...state.equipped, [item.slot]: item.id });
    }
    case 'unequip': {
      if (!WARDROBE_SLOTS.includes(action.slot) || state.equipped[action.slot] === null) return state;
      return makeState({ ...state.equipped, [action.slot]: null });
    }
    case 'clear':
      return WARDROBE_SLOTS.every(slot => state.equipped[slot] === null) ? state : initialWardrobeState;
    case 'wear-set': {
      // Only the complete six-piece forest set exists in this prototype.
      if (action.setId !== FOREST_SET_ID) return state;
      if (getActiveSetEffect(state)) return state;
      const equipped = { ...initialWardrobeState.equipped };
      for (const item of WARDROBE_ITEMS) {
        if (item.setId === FOREST_SET_ID) equipped[item.slot] = item.id;
      }
      return makeState(equipped);
    }
    default: return state;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function equipmentFromUnknown(value: unknown): Record<WardrobeSlot, string | null> | null {
  if (!isRecord(value) || Object.keys(value).length !== WARDROBE_SLOTS.length ||
      !WARDROBE_SLOTS.every(slot => Object.hasOwn(value, slot))) return null;
  const equipped = { ...initialWardrobeState.equipped };
  for (const slot of WARDROBE_SLOTS) {
    const itemId = value[slot];
    if (itemId === null) { equipped[slot] = null; continue; }
    if (typeof itemId !== 'string') return null;
    const item = getWardrobeItem(itemId);
    if (!item || item.slot !== slot) return null;
    equipped[slot] = item.id;
  }
  return equipped;
}

export function encodeWardrobeState(state: WardrobeState): string {
  const equipped = equipmentFromUnknown(state?.equipped);
  if (!equipped) throw new TypeError('Cannot save invalid wardrobe equipment');
  return JSON.stringify({ version: WARDROBE_SAVE_VERSION, equipped });
}

export function decodeWardrobeState(raw: string | null): WardrobeState | null {
  if (typeof raw !== 'string') return null;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!isRecord(saved) || Object.keys(saved).length !== 2 ||
        saved.version !== WARDROBE_SAVE_VERSION || !Object.hasOwn(saved, 'equipped')) return null;
    const equipped = equipmentFromUnknown(saved.equipped);
    return equipped ? makeState(equipped) : null;
  } catch { return null; }
}
