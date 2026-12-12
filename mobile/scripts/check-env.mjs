import fs from 'node:fs';
import { publicMapboxToken } from '../src/map-state.ts';

let value = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (!value && fs.existsSync('.env')) {
  const line = fs.readFileSync('.env', 'utf8').match(/^\s*EXPO_PUBLIC_MAPBOX_TOKEN\s*=\s*(.*?)\s*$/m);
  value = line?.[1]?.replace(/^(['"])(.*)\1$/, '$2');
}
if (!publicMapboxToken(value)) {
  console.error('Mapbox public token is missing or invalid. Set EXPO_PUBLIC_MAPBOX_TOKEN in mobile/.env (pk. only).');
  process.exitCode = 1;
} else {
  console.log('Mapbox public token configured. Token value is not displayed.');
}
