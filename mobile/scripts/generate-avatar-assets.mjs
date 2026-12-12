import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require('sharp');
} catch {
  // The Codex desktop runtime bundles sharp; no package installation is needed.
  sharp = require(path.resolve(path.dirname(process.execPath), '../node_modules/sharp'));
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/avatar');
const width = 256;
const height = 320;
const anchor = { x: 128, y: 284, role: 'feet on ground' };
const layerOrder = ['back', 'base', 'shoes', 'bottom', 'top', 'head', 'hand', 'effect'];
const outline = '#493e3a';

const defs = `<defs>
  <linearGradient id="skin" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffe5c7"/><stop offset="1" stop-color="#f3bd9d"/></linearGradient>
  <linearGradient id="hair" x1="0" y1="0" x2="0.8" y2="1"><stop stop-color="#916547"/><stop offset="1" stop-color="#5d4438"/></linearGradient>
  <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#abd485"/><stop offset="1" stop-color="#3c855a"/></linearGradient>
  <linearGradient id="cloth" x1="0" y1="0" x2="0.8" y2="1"><stop stop-color="#79a775"/><stop offset="1" stop-color="#3c6d53"/></linearGradient>
  <linearGradient id="leather" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#aa7851"/><stop offset="1" stop-color="#694b3d"/></linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="0.8" y2="1"><stop stop-color="#fff0ac"/><stop offset="1" stop-color="#c19a50"/></linearGradient>
  <radialGradient id="glow"><stop stop-color="#eaffcb" stop-opacity=".7"/><stop offset="1" stop-color="#adf1b1" stop-opacity="0"/></radialGradient>
</defs>`;

function svg(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs}<g stroke="${outline}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}

function leaf(x, y, angle = 0, scale = 1, color = 'url(#leaf)') {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})"><path d="M0 0 C-12-4-16-17-12-28 C1-27 12-17 0 0Z" fill="${color}"/><path d="M0-2-10-24" fill="none" stroke="#447356" stroke-width="1.5"/></g>`;
}

const eye = (x) => `<g transform="translate(${x} 0)">
  <path d="M-12 92 Q0 83 12 92 Q13 113 0 115 Q-13 113-12 92Z" fill="#fffaf0" stroke-width="2"/>
  <ellipse cx="0" cy="101" rx="8.5" ry="12" fill="#4b735c" stroke="none"/>
  <ellipse cx="0" cy="99" rx="4" ry="7.5" fill="#293c36" stroke="none"/>
  <ellipse cx="-3" cy="94" rx="3.4" ry="4.3" fill="#fff" stroke="none"/>
  <circle cx="3.8" cy="106" r="2.2" fill="#e4f9e7" stroke="none"/>
  <path d="M-13 91 Q0 83 13 91" fill="none" stroke-width="3.4"/>
</g>`;

const assets = [
  {
    id: 'base', slot: 'base', theme: null, file: 'base.png',
    body: `<ellipse cx="128" cy="284" rx="45" ry="6.5" fill="#463e35" opacity=".12" stroke="none"/>
      <path d="M76 73 C66 42 94 19 126 21 C163 15 190 44 187 84 L183 119 Q176 151 128 152 Q82 151 74 119Z" fill="url(#hair)"/>
      <path d="M107 223 125 224 124 270 Q116 279 107 268Z" fill="url(#skin)"/>
      <path d="M132 224 150 223 150 268 Q141 279 132 270Z" fill="url(#skin)"/>
      <path d="M108 254 124 254 126 275 Q115 283 102 277 Q100 270 108 267Z" fill="#f7efda"/>
      <path d="M132 254 148 254 149 267 Q157 270 155 277 Q142 283 130 275Z" fill="#f7efda"/>
      <path d="M91 155 Q82 151 77 163 L63 194 Q57 205 64 211 Q73 217 80 206 L98 173Z" fill="url(#skin)"/>
      <path d="M165 155 Q174 151 179 163 L193 194 Q199 205 192 211 Q183 217 176 206 L158 173Z" fill="url(#skin)"/>
      <path d="M98 198 Q128 208 158 198 L156 235 Q141 244 129 234 Q115 244 100 235Z" fill="#e5d7bc"/>
      <path d="M128 211 129 234" fill="none" stroke="#b5a98f"/>
      <path d="M95 151 111 146 145 146 161 151 177 171 163 184 156 175 157 209 Q128 218 99 209 L100 175 92 184 78 171Z" fill="#fff4df"/>
      <path d="M113 147 Q128 162 143 147" fill="none" stroke="#bda785" stroke-width="2"/>
      <path d="M119 136 119 149 Q128 156 137 149 L137 136Z" fill="url(#skin)"/>
      <ellipse cx="74" cy="96" rx="10" ry="13" fill="url(#skin)"/>
      <ellipse cx="182" cy="96" rx="10" ry="13" fill="url(#skin)"/>
      <path d="M77 77 C75 48 96 34 128 34 C160 34 181 50 179 79 L177 100 C173 125 155 141 128 142 C101 141 82 125 79 101Z" fill="url(#skin)"/>
      <path d="M76 77 C72 43 99 23 130 27 C164 20 188 47 180 84 L164 67 153 75 143 57 Q132 78 111 80 L116 60 Q103 76 86 86 L87 67Z" fill="url(#hair)"/>
      <path d="M94 48 Q104 36 123 34 M151 36 Q166 41 172 54" fill="none" stroke="#b28a61" stroke-width="4" opacity=".65"/>
      <path d="M94 83 Q104 78 114 82 M142 82 Q152 78 163 83" fill="none" stroke="#684733" stroke-width="2"/>
      ${eye(104)}${eye(152)}
      <ellipse cx="87" cy="116" rx="9" ry="4.2" fill="#e88f89" opacity=".45" stroke="none"/>
      <ellipse cx="169" cy="116" rx="9" ry="4.2" fill="#e88f89" opacity=".45" stroke="none"/>
      <path d="M126 110 128 112 130 110" fill="none" stroke="#d69a7b" stroke-width="1.6"/>
      <path d="M121 122 Q128 130 135 122" fill="#d98a7c" stroke="#a66055" stroke-width="1.8"/>
      <path d="M123 124 Q128 127 133 124" fill="none" stroke="#f6b3a5" stroke-width="2"/>`,
  },
  {
    id: 'forest-back', slot: 'back', theme: 'forest', file: 'forest/back.png',
    body: `<path d="M97 140 Q128 130 159 140 C188 155 203 193 213 245 L184 234 170 253 Q144 245 128 230 Q109 247 86 253 L73 234 42 245 C52 193 67 156 97 140Z" fill="#356950"/>
      <path d="M93 148 Q73 173 59 228 L81 220 88 239 Q112 228 128 202 Q147 232 167 239 L176 219 197 229 Q184 176 161 148Z" fill="url(#leaf)"/>
      <path d="M80 169 70 208 M175 169 188 209 M107 148 92 209 M149 148 166 208" fill="none" stroke="#619664" stroke-width="2"/>
      <path d="M96 143 Q128 156 160 143" fill="none" stroke="#e2cb8e" stroke-width="4"/>`,
  },
  {
    id: 'forest-shoes', slot: 'shoes', theme: 'forest', file: 'forest/shoes.png',
    body: `<path d="M102 236 128 236 126 274 Q127 280 119 282 L99 282 Q96 276 101 268Z" fill="url(#leather)"/>
      <path d="M129 236 154 236 155 268 Q160 276 157 282 L137 282 Q129 280 130 274Z" fill="url(#leather)"/>
      <path d="M100 277 125 277 M131 277 157 277" fill="none" stroke="#473b33" stroke-width="3.5"/>
      <path d="M102 237 128 237 127 245 101 245Z M129 237 154 237 155 245 129 245Z" fill="#c7bc84"/>
      <path d="M110 252 119 252 119 261 110 261Z M138 252 147 252 147 261 138 261Z" fill="url(#gold)" stroke-width="1.6"/>
      <path d="M113 255 117 259 M141 255 145 259" fill="none" stroke="#846747" stroke-width="1.3"/>`,
  },
  {
    id: 'forest-bottom', slot: 'bottom', theme: 'forest', file: 'forest/bottom.png',
    body: `<path d="M102 199 Q128 192 154 199 L155 239 Q143 246 130 240 L128 217 126 240 Q114 246 101 239Z" fill="#6d8060"/>
      <path d="M106 219 106 236 M150 219 150 236 M128 207 128 217" fill="none" stroke="#455f4b" stroke-width="2"/>
      <path d="M101 234 Q114 239 126 234 L126 241 Q113 247 101 241Z M130 234 Q143 239 155 234 L155 241 Q143 247 130 241Z" fill="#c6cb93"/>`,
  },
  {
    id: 'forest-top', slot: 'top', theme: 'forest', file: 'forest/top.png',
    body: `<path d="M94 151 111 143 Q128 149 145 143 L162 151 184 179 168 194 158 180 160 211 Q128 225 96 211 L98 180 88 194 72 179Z" fill="url(#cloth)"/>
      <path d="M111 143 128 151 145 143 151 153 128 172 105 153Z" fill="#dfddb2"/>
      <path d="M128 172 128 195" fill="none" stroke="#31583f" stroke-width="2"/>
      <path d="M93 153 151 203 157 197 102 149Z" fill="url(#leather)" stroke-width="1.8"/>
      <path d="M97 195 Q128 201 159 195 L159 205 Q128 211 97 205Z" fill="#6c4e3c"/>
      <rect x="119" y="196" width="18" height="13" rx="3" fill="url(#gold)" stroke-width="1.8"/>
      <rect x="123" y="200" width="10" height="5" rx="1" fill="#6c4e3c" stroke="none"/>
      <path d="M73 179 88 193 94 186 79 172Z M177 172 162 186 168 193 183 179Z" fill="#c9ce99" stroke-width="1.8"/>
      ${leaf(150, 181, 35, 0.45)}
      <path d="M108 212 Q128 220 149 212" fill="none" stroke="#9bc084" stroke-width="2"/>`,
  },
  {
    id: 'forest-head', slot: 'head', theme: 'forest', file: 'forest/head.png',
    body: `<path d="M69 69 C66 38 94 14 125 17 C156 8 188 33 190 64 L172 63 Q130 34 81 71Z" fill="url(#cloth)"/>
      <path d="M75 61 Q126 37 181 60 L181 70 Q128 48 76 73Z" fill="#afc48a"/>
      ${leaf(85, 61, -48, 0.85)}${leaf(106, 52, -15, 0.77)}${leaf(130, 47, 18, 0.7)}${leaf(151, 51, 55, 0.78)}${leaf(174, 61, 92, 0.82)}
      <ellipse cx="129" cy="55" rx="9" ry="7" fill="url(#gold)" stroke-width="1.8"/>
      <path d="M129 50 133 55 129 60 125 55Z" fill="#5d8c60" stroke="none"/>
      <path d="M178 57 Q198 55 204 72 Q188 76 180 68" fill="#6c9f67"/>
      <path d="M185 64 200 69" fill="none" stroke="#bfda99" stroke-width="1.8"/>`,
  },
  {
    id: 'forest-hand', slot: 'hand', theme: 'forest', file: 'forest/hand.png',
    body: `<path d="M206 162 201 278" fill="none" stroke="#453c35" stroke-width="9"/>
      <path d="M206 162 201 278" fill="none" stroke="#a97b4e" stroke-width="5"/>
      <path d="M201 150 Q204 156 201 164 Q201 171 207 171 Q214 170 211 163 Q208 156 211 150Z" fill="#f4e5b7" stroke-width="2.2"/>
      <path d="M180 145 C185 119 226 116 233 145 Q235 151 207 153 Q180 153 180 145Z" fill="#b9654d"/>
      <path d="M185 140 Q191 125 207 126" fill="none" stroke="#df9b6d" stroke-width="2.5"/>
      <ellipse cx="207" cy="149" rx="25" ry="5" fill="#ead4aa" stroke-width="1.8"/>
      <path d="M187 149 199 152 M196 147 202 152 M217 148 211 152 M226 149 214 152" fill="none" stroke="#b49a78" stroke-width="1.2"/>
      <g fill="#fff0ce" stroke="none"><ellipse cx="197" cy="133" rx="4.5" ry="3.4" transform="rotate(-18 197 133)"/><ellipse cx="218" cy="135" rx="4" ry="3.2" transform="rotate(18 218 135)"/><ellipse cx="187" cy="142" rx="3" ry="2.2"/><circle cx="207" cy="140" r="2.8"/></g>
      <path d="M202 171 Q189 174 185 162 Q197 158 205 168 M209 170 Q220 174 224 163 Q216 158 208 166" fill="#92bc71" stroke-width="2"/>
      <path d="M191 201 Q199 197 207 201 L207 209 Q198 213 191 208" fill="url(#skin)" stroke-width="2"/>
      <path d="M202 201 207 202 M202 205 207 206" fill="none" stroke="#c8896d" stroke-width="1.3"/>
      <path d="M199 267 205 267" fill="none" stroke="#e4c07d" stroke-width="3"/>`,
  },
  {
    id: 'forest-effect', slot: 'effect', theme: 'forest', file: 'forest/effect.png',
    activatesWhen: 'All six forest pieces are currently equipped.',
    body: `<ellipse cx="128" cy="283" rx="67" ry="17" fill="url(#glow)" stroke="none"/>
      <ellipse cx="128" cy="284" rx="61" ry="10" fill="none" stroke="#80c684" stroke-width="2.5" opacity=".8"/>
      <path d="M73 280 Q128 270 183 280" fill="none" stroke="#e8fbbd" stroke-width="1.8" opacity=".8"/>
      <g opacity=".85" stroke-width="1.5">${leaf(33, 183, -45, 0.42)}${leaf(222, 112, 72, 0.42)}${leaf(196, 47, 45, 0.32)}${leaf(70, 273, -50, 0.32)}${leaf(216, 253, 65, 0.32)}</g>
      <g fill="#e4f4b8" stroke="#94b67b" stroke-width="1"><path d="M43 133 45 139 51 141 45 143 43 149 41 143 35 141 41 139Z"/><path d="M219 190 221 196 227 198 221 200 219 206 217 200 211 198 217 196Z"/><path d="M61 69 63 74 68 76 63 78 61 83 59 78 54 76 59 74Z"/></g>`,
  },
  {
    id: 'traveler-head', slot: 'head', theme: 'traveler', file: 'traveler/head.png',
    body: `<path d="M82 48 89 25 Q92 17 103 19 L127 26 150 17 Q164 15 170 29 L178 49Z" fill="#c7a371"/>
      <path d="M82 42 Q128 55 177 41 L180 53 Q130 67 79 54Z" fill="#966849"/>
      <path d="M59 51 Q74 46 90 52 Q130 63 171 51 Q188 43 198 54 Q194 68 168 71 Q128 75 88 70 Q62 67 59 58Z" fill="#dabe87"/>
      <path d="M76 60 Q126 72 181 59" fill="none" stroke="#f2dda8" stroke-width="2"/>
      <path d="M161 42 Q164 17 184 12 Q186 32 170 48Z" fill="#75a38a"/>
      <path d="M165 44 180 17" fill="none" stroke="#ddcfa1" stroke-width="2"/>
      <rect x="143" y="43" width="14" height="11" rx="2" fill="url(#gold)" stroke-width="1.7"/>
      <rect x="147" y="46" width="6" height="5" fill="#966849" stroke="none"/>`,
  },
  {
    id: 'cafe-hand', slot: 'hand', theme: 'cafe', file: 'cafe/hand.png',
    body: `<path d="M197 184 Q190 176 197 170 M207 183 Q214 175 207 167" fill="none" stroke="#d6c6ac" stroke-width="2.5" opacity=".85"/>
      <path d="M211 195 Q228 192 226 205 Q225 215 211 212" fill="#fff1d7" stroke-width="2.5"/>
      <path d="M213 200 Q222 198 220 205 Q219 208 213 207" fill="none" stroke="#ba9270" stroke-width="2"/>
      <path d="M181 192 214 192 211 216 Q197 223 184 216Z" fill="#fff0d4"/>
      <ellipse cx="197.5" cy="192" rx="16.5" ry="5" fill="#98664b"/>
      <path d="M188 192 Q197 187 207 192" fill="none" stroke="#d8b186" stroke-width="2"/>
      <path d="M197 199 C190 193 187 202 197 208 C207 202 204 193 197 199Z" fill="#b87260" stroke="none"/>
      <path d="M186 216 Q193 220 202 216 L205 221 Q193 227 185 220" fill="url(#skin)" stroke-width="2"/>`,
  },
];

async function alphaBounds(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels + 3] === 0) continue;
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
  }
  return { left, top, right: right + 1, bottom: bottom + 1, width: right + 1 - left, height: bottom + 1 - top };
}

await fs.mkdir(root, { recursive: true });
const entries = [];
for (const asset of assets) {
  const pngPath = path.join(root, asset.file);
  const svgPath = pngPath.replace(/\.png$/, '.svg');
  await fs.mkdir(path.dirname(pngPath), { recursive: true });
  const source = svg(asset.body);
  await fs.writeFile(svgPath, source);
  const png = await sharp(Buffer.from(source)).ensureAlpha().png().toBuffer();
  await fs.writeFile(pngPath, png);
  entries.push({
    id: asset.id, slot: asset.slot, theme: asset.theme,
    file: asset.file, source: asset.file.replace(/\.png$/, '.svg'),
    width, height, anchor, order: layerOrder.indexOf(asset.slot),
    bbox: await alphaBounds(png),
    sha256: crypto.createHash('sha256').update(png).digest('hex'),
    ...(asset.activatesWhen ? { activatesWhen: asset.activatesWhen } : {}),
  });
}

async function composite(file, ids) {
  const layers = entries.filter((entry) => ids.includes(entry.id)).sort((a, b) => a.order - b.order);
  await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers.map((entry) => ({ input: path.join(root, entry.file) })))
    .png().toFile(path.join(root, file));
}

await composite('forest-composite.png', entries.filter((entry) => entry.theme === 'forest' || entry.slot === 'base').map((entry) => entry.id));
await composite('mixed-composite.png', ['base', 'forest-back', 'forest-top', 'forest-bottom', 'forest-shoes', 'traveler-head', 'cafe-hand']);

await fs.writeFile(path.join(root, 'manifest.json'), JSON.stringify({
  version: '1.0-technical-prototype',
  canvas: { width, height, pixelFormat: 'RGBA', background: 'transparent', anchor },
  pose: 'front-facing chibi, shared body and feet anchor',
  layerOrder, assets: entries,
  previews: { forest: 'forest-composite.png', mixed: 'mixed-composite.png' },
  notes: [
    'Original code-native SVG geometry. Not cut from the whole-character hero PNG.',
    'Each PNG is a full 256x320 transparent canvas. Do not crop or rescale layers separately.',
    'Back is drawn before base; effects are last and only used for six currently equipped matching forest pieces.',
    'Base wears a modest cotton underlayer; this is a technical outfit and layering prototype, not final production art.',
    'No combat statistics, gender selection, animation frames, or paid rewards are encoded in these files.',
  ],
  generator: 'mobile/scripts/generate-avatar-assets.mjs',
  renderer: { name: 'sharp', version: sharp.versions.sharp },
}, null, 2) + '\n');

console.log(`Generated ${entries.length} independently usable avatar PNGs, matching SVG sources and two compositing previews.`);
