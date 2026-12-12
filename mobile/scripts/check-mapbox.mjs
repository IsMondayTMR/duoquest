import fs from 'node:fs';
import { publicMapboxToken } from '../src/map-state.ts';

try {
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  const token = publicMapboxToken(process.env.EXPO_PUBLIC_MAPBOX_TOKEN);
  if (!token) {
    console.error('Mapbox public token missing or invalid. Token value is not displayed.');
    process.exitCode = 1;
  } else {
    const endpoints = [
      ['streets-v8 TileJSON', 'https://api.mapbox.com/v4/mapbox.mapbox-streets-v8.json'],
      ['terrain-v2 TileJSON', 'https://api.mapbox.com/v4/mapbox.mapbox-terrain-v2.json'],
      ['regular font glyphs', 'https://api.mapbox.com/fonts/v1/mapbox/Open%20Sans%20Regular,Arial%20Unicode%20MS%20Regular/0-255.pbf'],
      ['bold font glyphs', 'https://api.mapbox.com/fonts/v1/mapbox/Open%20Sans%20Bold,Arial%20Unicode%20MS%20Regular/0-255.pbf'],
    ];
    const results = await Promise.all(endpoints.map(async ([name, endpoint]) => {
      try {
        const url = new URL(endpoint);
        url.searchParams.set('access_token', token);
        const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
        // Consume the response without logging URLs, headers or response bodies.
        await response.arrayBuffer();
        return { endpoint: name, status: response.status, ok: response.ok };
      } catch {
        return { endpoint: name, status: 'network_error', ok: false };
      }
    }));
    console.log(JSON.stringify({ checks: results, tokenDisplayed: false }));
    if (results.some(result => !result.ok)) process.exitCode = 1;
  }
} catch {
  console.error('Could not verify Mapbox configuration. No credentials were displayed.');
  process.exitCode = 1;
}
