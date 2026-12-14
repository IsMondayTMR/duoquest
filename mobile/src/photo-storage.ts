import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { isPhotoId, isPhotoRecord } from './photo-model';
import type { PhotoRecord, VisitPhoto } from './photo-model';

const album = new Directory(Paths.document, 'duoquest-photos-v1');
const image = (folder: Directory) => new File(folder, 'image.jpg');
const thumb = (folder: Directory) => new File(folder, 'thumb.jpg');
const metadata = (folder: Directory) => new File(folder, 'visit.json');

function localPhoto(folder: Directory, record: PhotoRecord): VisitPhoto {
  return { ...record, uri: image(folder).uri, thumbnail: thumb(folder).uri };
}

export async function readAlbum() {
  const photos: VisitPhoto[] = [];
  let damaged = false;
  if (album.exists) for (const entry of album.list()) {
    if (!(entry instanceof Directory) || !isPhotoId(entry.name)) continue;
    try {
      const record: unknown = JSON.parse(await metadata(entry).text());
      if (!isPhotoRecord(record) || record.id !== entry.name || !image(entry).size) {
        damaged = true;
        continue;
      }
      const photo = localPhoto(entry, record);
      photos.push(thumb(entry).size ? photo : { ...photo, thumbnail: photo.uri });
    } catch { damaged = true; }
  }
  return { photos: photos.sort((a, b) => b.visitedAt - a.visitedAt), damaged };
}

// Only our own temporary copies may be deleted. Never follow a path supplied
// by metadata or delete the original item selected from the system library.
export function releaseDraft(uri: string) {
  if (!uri.startsWith(Paths.cache.uri.replace(/\/$/, '') + '/')) return;
  try { new File(uri).delete(); } catch { /* The OS can evict cache files. */ }
}

async function jpeg(uri: string, width: number, height: number, limit: number) {
  const context = ImageManipulator.manipulate(uri);
  try {
    if (Math.max(width, height) > limit) context.resize(width > height ? { width: limit } : { height: limit });
    const frame = await context.renderAsync();
    try { return await frame.saveAsync({ format: SaveFormat.JPEG, compress: 0.86 }); }
    finally { frame.release(); }
  } finally { context.release(); }
}

export type PhotoDraft = { uri: string; width: number; height: number; visitedAt: number };

export async function pickPhoto(): Promise<PhotoDraft | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsEditing: false, allowsMultipleSelection: false, exif: false, quality: 1,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  // Re-encode pixels so the album does not inherit embedded GPS or camera data.
  try {
    const copy = await jpeg(asset.uri, asset.width, asset.height, 2048);
    return { ...copy, visitedAt: Date.now() };
  } finally {
    // Expo's picker returns a cache copy on Android and iOS.
    if (asset.uri.includes('/ImagePicker/')) releaseDraft(asset.uri);
  }
}

export async function savePhoto(place: PhotoRecord['place'], draft: PhotoDraft) {
  const record = { id: randomUUID(), place, visitedAt: draft.visitedAt };
  if (!isPhotoRecord(record)) throw new Error('Invalid visit');
  album.create({ intermediates: true, idempotent: true });
  const staged = new Directory(album, '.draft-' + record.id);
  const saved = new Directory(album, record.id);
  staged.create();
  try {
    const preview = await jpeg(draft.uri, draft.width, draft.height, 480);
    try {
      new File(draft.uri).copy(image(staged));
      new File(preview.uri).copy(thumb(staged));
    } finally { releaseDraft(preview.uri); }
    metadata(staged).write(JSON.stringify(record));
    if (!image(staged).size || !thumb(staged).size || !metadata(staged).size) throw new Error('Incomplete visit');
    // Publish the complete visit in one rename, leaving the draft available for retry on failure.
    staged.rename(record.id);
  } catch (error) {
    if (staged.exists) staged.delete();
    throw error;
  }
  return localPhoto(saved, record);
}

export function deletePhoto(id: string) {
  if (!isPhotoId(id)) throw new Error('Invalid photo');
  const folder = new Directory(album, id);
  if (folder.exists) folder.delete();
}
