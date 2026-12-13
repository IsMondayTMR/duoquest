import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from './art-renderer.mjs';

const source = fileURLToPath(new URL('../art/atlas/', import.meta.url));
const output = fileURLToPath(new URL('../assets/map/atlas/', import.meta.url));
const landmarks = [
  ['castle', 'tavern', 'camp', 'ruins'],
  ['village', 'windmill', 'guild', 'cafe'],
  ['grove', 'pines', 'cherry', 'mountain'],
];
const textures = [['grass', 'forest', 'water'], ['sand', 'snow', 'farmland']];

async function packLandmarks() {
  const image = sharp(source + 'map.png');
  const columns = [0, 388, 765, 1147, 1536];
  const rows = [0, 326, 675, 1024];
  const size = 320, padding = 4;
  await mkdir(output + 'landmarks', { recursive: true });
  for (const [row, names] of landmarks.entries()) {
    for (const [col, name] of names.entries()) {
      const left = columns[col], top = rows[row];
      const width = columns[col + 1] - left, height = rows[row + 1] - top;
      const raw = { width, height, channels: 4 };
      const data = await image.clone().extract({ left, top, width, height }).ensureAlpha().raw().toBuffer();
      // Ignore trace alpha in the sheet gutters when finding the painted bounds.
      for (let a = 3; a < data.length; a += 4) if (data[a] < 5) data[a] = 0;
      const inner = size - padding * 2;
      const sprite = await sharp(data, { raw }).trim({ threshold: 1, background: '#0000' })
        .resize(inner, inner, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
      await sharp({ create: { width: size, height: size, channels: 4, background: '#0000' } })
        .composite([{ input: sprite.data, left: Math.floor((size - sprite.info.width) / 2),
          top: size - padding - sprite.info.height }])
        .png().toFile(output + 'landmarks/' + name + '.png');
    }
  }
}

// Oversample a 10% gutter, then fold it over the opposite edge. The two
// independent weights also blend all four samples at the repeating corner.
function wrapTexture(pixels, size, overlap) {
  const stride = size + overlap;
  const result = Buffer.alloc(size * size * 3);
  const weights = Array.from({ length: size }, (_, i) => {
    const t = Math.min(1, i / (overlap - 1));
    return t * t * (3 - 2 * t);
  });
  const blend = (a, b, t) => a + t * (b - a);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const right = x < overlap ? x + size : x;
      const bottom = y < overlap ? y + size : y;
      for (let c = 0; c < 3; c++) {
        const sample = (u, v) => pixels[(v * stride + u) * 3 + c];
        const upper = blend(sample(right, y), sample(x, y), weights[x]);
        const lower = blend(sample(right, bottom), sample(x, bottom), weights[x]);
        result[(y * size + x) * 3 + c] = Math.round(blend(lower, upper, weights[y]));
      }
    }
  }
  return result;
}

async function packTextures() {
  const image = sharp(source + 'terrain.png');
  const cell = 512, margin = 4, size = 256, overlap = 26;
  const span = cell - 2 * margin;
  await mkdir(output + 'terrain', { recursive: true });
  const canopy = await sharp(source + 'canopy.png').removeAlpha().resize(576, 576).raw().toBuffer();
  await sharp(wrapTexture(canopy, 512, 64), {raw: {width: 512, height: 512, channels: 3}})
    .png().toFile(output + 'terrain/canopy.png');
  for (const [row, names] of textures.entries()) {
    for (const [col, name] of names.entries()) {
      const pixels = await image.clone().extract({
        left: col * cell + margin, top: row * cell + margin, width: span, height: span,
      }).removeAlpha().resize(size + overlap, size + overlap).raw().toBuffer();
      const raw = { width: size, height: size, channels: 3 };
      await sharp(wrapTexture(pixels, size, overlap), { raw }).png().toFile(output + 'terrain/' + name + '.png');
    }
  }
}

await packLandmarks();
await packTextures();
