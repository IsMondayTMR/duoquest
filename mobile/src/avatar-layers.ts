import { getActiveSetEffect } from './wardrobe-state.ts';
import type { WardrobeState } from './wardrobe-state.ts';
import type { Traveler } from './traveler-preference.ts';
import type { AVATAR_MAP_IMAGES } from './avatar-assets.ts';

export type AvatarLayer = { slot: string; image: keyof typeof AVATAR_MAP_IMAGES; visible: boolean };

// All native symbol layers stay mounted in a fixed order. Equipping a back item
// later must not place it over the face simply because it was added last.
export function avatarLayers(state: WardrobeState, traveler: Traveler = 'girl'): AvatarLayer[] {
  const complete = getActiveSetEffect(state) !== null;
  const base: AvatarLayer['image'] = complete ? `dq-${traveler}-forest-pose` : `dq-${traveler}-face`;
  const item = (slot: keyof WardrobeState['equipped'], starter?: AvatarLayer['image']): AvatarLayer => {
    const id = state.equipped[slot];
    const image = id ? `dq-${id}` as AvatarLayer['image'] : starter;
    return { slot, image: image ?? base, visible: !complete && !!image };
  };
  return [
    { slot: 'effect', image: 'dq-forest-effect', visible: complete },
    item('back'), item('shoes', 'dq-starter-shoes'), item('top', 'dq-starter-top'),
    item('bottom', 'dq-starter-bottom'), { slot: 'base', image: base, visible: true },
    item('head'), item('hand'),
  ];
}
