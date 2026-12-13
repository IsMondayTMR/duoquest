import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from './art-renderer.mjs';
import { avatarLayers } from '../src/avatar-layers.ts';
import { initialWardrobeState, wardrobeReducer } from '../src/wardrobe-state.ts';

// Atlas coordinates in source pixels. Align both poses on the neck, belt,
// cuffs and soles, then export all layers to a single shared 4:5 canvas.
const mobile = path.join(import.meta.dirname, '..');
const root = path.join(mobile, 'assets/avatar/traveler-v2');
const width = 512, height = 640, anchor = { x: 256, y: 590 };
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const blank = () => sharp({ create: { width, height, channels: 4, background: transparent } });
const read = name => sharp(path.join(mobile, 'art/atlas', name + '.png'))
  .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const [bodies, gear, portraits, poses, boy] = await Promise.all(
  ['anime', 'gear', 'portraits', 'poses', 'boy-pose'].map(read)
);
const layers = new Map();
const files = [];
const order = avatarLayers(initialWardrobeState).map(layer => layer.slot);
await mkdir(root, { recursive: true });

async function pack(id, slot, input) {
  const png = await input.png({ compressionLevel: 9 }).toBuffer();
  const file = id + '.png';
  await writeFile(path.join(root, file), png);
  layers.set(id, png);
  files.push({ id, slot, file, sha256: createHash('sha256').update(png).digest('hex') });
}

async function sprite(id, slot, sheet, bounds, target, mask = () => true) {
  const [x0,y0,x1,y1] = bounds;
  const [left,top,w,h] = target;
  const { data, info } = sheet;
  if (x1 > info.width || y1 > info.height) throw Error('Invalid bounds for ' + id);
  const tile = Buffer.alloc((x1-x0)*(y1-y0)*4);
  for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) {
    const i = (y*info.width+x)*4;
    if (data[i+3] <= 6 || !mask(x,y)) continue;
    const offset = ((y-y0)*(x1-x0)+(x-x0))*4;
    tile.writeUInt32LE(data.readUInt32LE(i), offset);
    if (tile[offset+3] >= 249) tile[offset+3] = 255;
  }
  const input = await sharp(tile,{raw:{width:x1-x0,height:y1-y0,channels:4}})
    .resize(w,h,{fit:'fill'}).png().toBuffer();
  await pack(id,slot,blank().composite([{ input,left,top }]));
}

// Both travelers share the same neck, belt, hand and boot anchors. A few
// pixels of overlap under the collar and belt prevent subpixel gaps.
const piece = (id, slot, center, mask) => sprite(id, slot, bodies,
  [center-300,0,center+300,1024], [90,69,332,526], (x,y) => mask(x-center,y));
const arm = (x,y,forest) => {
  const half = y < 390 ? 74+(y-342)*0.23 : Math.min(forest ? 125 : 111,85+(y-390)*0.46);
  return Math.abs(x) > half;
};
for (const [theme,center] of [['starter',419],['forest',1093]]) {
  const forest = theme === 'forest';
  await piece(theme+'-top','top',center, (x,y) =>
    y >= 157 && (y >= 174 || Math.abs(x) <= 35) && y < 532 &&
    (y < 357 || (y < 365 && Math.abs(x) < 44) || arm(x,y,forest)));
  await piece(theme+'-bottom','bottom',center, (x,y) =>
    y >= (forest ? 339 : 346) && y < 686 && (y >= 532 || !arm(x,y,forest)));
  await piece(theme+'-shoes','shoes',center, (x,y) => y >= 681);
}
await sprite('girl-face','base',portraits,[0,0,940,835],[167,21,166,147]);
await sprite('boy-face','base',portraits,[950,0,1884,835],[173,21,164,147]);
await sprite('forest-back','back',gear,[0,0,617,1024],[99,158,314,380], (x,y) => x < 590 || y > 420);
await sprite('forest-head','head',gear,[600,42,1150,271],[193,40,126,50]);
await sprite('traveler-head','head',gear,[615,272,1165,650],[184,0,165,101]);
// Break the shaft where the closed hand crosses it.
await sprite('forest-hand','hand',gear,[1175,0,1525,1024],[282,180,107,417],
  (x,y) => y < 347 || y > 368);
await sprite('cafe-hand','hand',gear,[740,665,978,980],[326,298,31,42]);

// The full outfits are illustrated from head to toe, with their own motion,
// hair and cloth. Keep the standing layers hidden until a piece changes.
await sprite('girl-forest-pose','base',poses,[0,0,768,1024],[32,16,432,576]);
await sprite('boy-forest-pose','base',boy,[0,0,boy.info.width,boy.info.height],[21,23,432,576]);
const effect = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="640" viewBox="0 0 512 640">
  <ellipse cx="256" cy="590" rx="149" ry="20" fill="none" stroke="#62c794" stroke-width="4" opacity=".7"/>
  <ellipse cx="256" cy="590" rx="144" ry="17" fill="none" stroke="#ffe59a" stroke-width="2"/>
</svg>`;
await pack('forest-effect','effect',sharp(Buffer.from(effect)));

const starter = initialWardrobeState;
const forest = wardrobeReducer(starter,{type:'wear-set',setId:'forest'});
const mixed = ['traveler-head','cafe-hand'].reduce(
  (state,itemId) => wardrobeReducer(state,{type:'equip',itemId}),forest);
for (const traveler of ['girl','boy']) {
  for (const [name,state] of Object.entries({starter,forest,mixed})) {
    const items = avatarLayers(state,traveler).filter(layer => layer.visible);
    const preview = items.map(({image}) => ({input:layers.get(image.slice(3))}));
    const file = (traveler === 'boy' ? 'boy-' : '')+name+'-composite.png';
    await blank().composite(preview).png().toFile(path.join(root,file));
  }
}
await writeFile(path.join(root,'manifest.json'),JSON.stringify({width,height,anchor,order,files},null,2)+'\n');
console.log('Packed '+files.length+' layers and 6 previews.');
