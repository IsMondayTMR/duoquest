import type { ImageSourcePropType } from 'react-native';
export { avatarLayers } from './avatar-layers';

export const AVATAR_MAP_IMAGES = {
  'dq-girl-face': require('../assets/avatar/traveler-v2/girl-face.png'),
  'dq-boy-face': require('../assets/avatar/traveler-v2/boy-face.png'),
  'dq-girl-forest-pose': require('../assets/avatar/traveler-v2/girl-forest-pose.png'),
  'dq-boy-forest-pose': require('../assets/avatar/traveler-v2/boy-forest-pose.png'),
  'dq-starter-top': require('../assets/avatar/traveler-v2/starter-top.png'),
  'dq-starter-bottom': require('../assets/avatar/traveler-v2/starter-bottom.png'),
  'dq-starter-shoes': require('../assets/avatar/traveler-v2/starter-shoes.png'),
  'dq-forest-head': require('../assets/avatar/traveler-v2/forest-head.png'),
  'dq-forest-top': require('../assets/avatar/traveler-v2/forest-top.png'),
  'dq-forest-bottom': require('../assets/avatar/traveler-v2/forest-bottom.png'),
  'dq-forest-shoes': require('../assets/avatar/traveler-v2/forest-shoes.png'),
  'dq-forest-back': require('../assets/avatar/traveler-v2/forest-back.png'),
  'dq-forest-hand': require('../assets/avatar/traveler-v2/forest-hand.png'),
  'dq-traveler-head': require('../assets/avatar/traveler-v2/traveler-head.png'),
  'dq-cafe-hand': require('../assets/avatar/traveler-v2/cafe-hand.png'),
  'dq-forest-effect': require('../assets/avatar/traveler-v2/forest-effect.png'),
} satisfies Record<string, ImageSourcePropType>;
