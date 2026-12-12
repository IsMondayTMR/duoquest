import type { ImageSourcePropType } from 'react-native';
import { getActiveSetEffect } from './wardrobe-state';
import type { WardrobeState } from './wardrobe-state';

export const AVATAR_MAP_IMAGES = {
  'dq-body': require('../assets/avatar/base.png'),
  'dq-forest-head': require('../assets/avatar/forest/head.png'),
  'dq-forest-top': require('../assets/avatar/forest/top.png'),
  'dq-forest-bottom': require('../assets/avatar/forest/bottom.png'),
  'dq-forest-shoes': require('../assets/avatar/forest/shoes.png'),
  'dq-forest-back': require('../assets/avatar/forest/back.png'),
  'dq-forest-hand': require('../assets/avatar/forest/hand.png'),
  'dq-traveler-head': require('../assets/avatar/traveler/head.png'),
  'dq-cafe-hand': require('../assets/avatar/cafe/hand.png'),
  'dq-forest-effect': require('../assets/avatar/forest/effect.png'),
} satisfies Record<string, ImageSourcePropType>;

export type AvatarLayer = { slot: string; image: keyof typeof AVATAR_MAP_IMAGES; visible: boolean };

// All native symbol layers stay mounted in a fixed order. Equipping a back item
// later must not place it over the face simply because it was added last.
export function avatarLayers(state: WardrobeState): AvatarLayer[] {
  const item = (slot: keyof WardrobeState['equipped']): AvatarLayer => ({
    slot, image: state.equipped[slot] ? `dq-${state.equipped[slot]}` as keyof typeof AVATAR_MAP_IMAGES : 'dq-body',
    visible: state.equipped[slot] !== null,
  });
  return [
    item('back'), { slot: 'base', image: 'dq-body', visible: true },
    item('shoes'), item('bottom'), item('top'), item('head'), item('hand'),
    { slot: 'effect', image: 'dq-forest-effect', visible: getActiveSetEffect(state) !== null },
  ];
}
