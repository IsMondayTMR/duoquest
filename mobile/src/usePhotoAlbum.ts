import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking } from 'react-native';
import { photoPlace, placeKey } from './photo-model';
import type { PhotoPlace, VisitPhoto } from './photo-model';
import { deletePhoto, pickPhoto, readAlbum, releaseDraft, savePhoto } from './photo-storage';
import type { PhotoDraft } from './photo-storage';
import type { useForegroundLocation } from './useForegroundLocation';

export function usePhotoAlbum(location: ReturnType<typeof useForegroundLocation>, showOnMap?: (photo: VisitPhoto) => void) {
  const [all, setAll] = useState<VisitPhoto[]>([]);
  const [visible, setVisible] = useState(false);
  const [place, setPlace] = useState<PhotoPlace | null>(null);
  const [draft, setDraft] = useState<PhotoDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [locating, setLocating] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    void readAlbum().then(({ photos, damaged }) => {
      if (!active) return;
      setAll(photos);
      if (damaged) setWarning('部分照片无法读取，其余照片仍可查看。');
    }).catch(() => {
      if (active) setWarning('无法读取本机相册，请重新打开应用。');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  const photos = useMemo(() => place ? all.filter(p => placeKey(p.place) === placeKey(place)) : all, [all, place]);

  function open(target: PhotoPlace | null = null) {
    setPlace(target);
    setError(null);
    setVisible(true);
  }
  function discard() {
    if (draft) releaseDraft(draft.uri);
    setDraft(null);
    setError(null);
  }
  function close() {
    if (lock.current) return;
    setLocating(false);
    discard();
    setVisible(false);
  }

  // Freeze the chosen point before leaving for the system picker. A fresh
  // GPS update on returning to the app must not move an existing draft.
  useEffect(() => {
    if (!locating) return;
    if (location.phase === 'ready' && location.fix) {
      setPlace(photoPlace('我的位置', location.fix.coordinate));
      setLocating(false);
    } else if (['denied','disabled','timeout','error'].includes(location.phase)) {
      setError('暂时无法定位。你也可以返回地图，长按地点添加照片。');
      setLocating(false);
    }
  }, [locating, location.phase, location.fix]);
  function onLocate() {
    setError(null);
    const fix = location.currentFix();
    if (fix && Date.now() - fix.timestamp < 30000) {
      setPlace(photoPlace('我的位置', fix.coordinate));
    } else if (location.phase === 'denied' && !location.canAskAgain) {
      Alert.alert('未授权定位', '可在应用设置中允许定位，或返回地图长按选点。', [
        { text: '取消', style: 'cancel' },
        { text: '打开设置', onPress: () => void Linking.openSettings().catch(() => setError('无法打开设置。')) },
      ]);
    } else {
      setLocating(true);
      location.request();
    }
  }

  async function run(action: () => Promise<void>, failure: string) {
    if (lock.current || busy) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try { await action(); }
    catch { setError(failure); }
    finally { lock.current = false; setBusy(false); }
  }
  function onPick() {
    if (place) void run(async () => setDraft(await pickPhoto()), '无法读取照片，请重新选择一张图片。');
  }
  function onSave(name: string) {
    if (!place || !draft || !name.trim()) return;
    void run(async () => {
      const photo = await savePhoto({ ...place, name: name.trim() }, draft);
      setAll(previous => [photo, ...previous]);
      setPlace(photo.place);
      discard();
      // close() is guarded during writes. Reveal the committed visit only
      // after its files are ready, leaving failed drafts in the sheet.
      if (showOnMap) {
        setVisible(false);
        showOnMap(photo);
      }
    }, '保存失败。请检查本机存储空间后重试，或重新选择照片。');
  }
  function onRemove(photo: VisitPhoto) {
    Alert.alert('删除这张照片？', '仅删除 DuoQuest 中的记录，手机相册中的原图会保留。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void run(async () => {
        deletePhoto(photo.id);
        setAll(previous => previous.filter(p => p.id !== photo.id));
      }, '删除失败，请重试。') },
    ]);
  }

  return {
    open, all,
    sheet: {
      visible, place, photos, busy: busy || locating, error: error ?? warning,
      draftUri: draft?.uri ?? null, draftTime: draft?.visitedAt ?? 0, onDiscard: discard,
      onClose: close, onPick, onLocate, onSave, onRemove,
      onPlace: showOnMap ? (photo: VisitPhoto) => { close(); showOnMap(photo); } : undefined,
    },
  };
}
