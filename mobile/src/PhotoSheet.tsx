import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PhotoPlace, VisitPhoto } from './photo-model';

type Props = {
  visible: boolean; onClose: () => void;
  place: PhotoPlace | null; photos: readonly VisitPhoto[];
  busy: boolean; error: string | null;
  onPick: () => void; draftUri: string | null; draftTime: number; onDiscard: () => void;
  onSave: (name: string) => void; onRemove: (photo: VisitPhoto) => void;
  onPlace?: (photo: VisitPhoto) => void; onLocate: () => void;
};

const storageNote = '照片仅存于本机的 DuoQuest 内，卸载后可能丢失。';

function visitTime(timestamp: number) {
  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}  ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function coordinates(place: PhotoPlace) {
  return `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`;
}

function Button({ label, onPress, disabled = false, kind = 'link' }: {
  label: string; onPress: () => void; disabled?: boolean;
  kind?: 'link' | 'primary' | 'secondary' | 'remove';
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    accessibilityState={{ disabled }} onPress={onPress}
    style={({ pressed }) => [styles.button, kind === 'primary' && styles.primary,
      kind === 'secondary' && styles.secondary, (pressed || disabled) && styles.dim]}>
    <Text style={[styles.link, kind === 'primary' && styles.light, kind === 'remove' && styles.error]}>{label}</Text>
  </Pressable>;
}

function PhotoDraft({ place, uri, busy, draftTime, onSave }: Pick<Props, 'busy' | 'draftTime' | 'onSave'> & {
  place: PhotoPlace; uri: string;
}) {
  const [name, setName] = useState(place.name);
  const { height } = useWindowDimensions();
  const disabled = busy || !name.trim();
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Image source={{ uri }} accessibilityLabel="所选照片" resizeMode="contain"
      style={[styles.preview, { height: Math.min(height * 0.27, 270) }]} />
    <View>
      <Text style={styles.kicker}>地点名称</Text>
      <TextInput accessibilityLabel="地点名称" value={name} onChangeText={setName} editable={!busy}
        placeholder="为这个地方取个名字" placeholderTextColor="#727e70" maxLength={80}
        returnKeyType="done" style={styles.input} />
      <Text style={styles.detail}>{coordinates(place)}</Text>
      <Text style={styles.detail}>本次到访　{visitTime(draftTime)}</Text>
    </View>
    <Text style={styles.detail}>{storageNote}</Text>
    <Button label="保存到本机" kind="primary" disabled={disabled} onPress={() => onSave(name.trim())} />
  </ScrollView>;
}

function PhotoHistory({ place, photos, busy, onLocate, onPick, onPlace, onRemove, onView }:
  Props & { onView: (id: string) => void }) {
  const { width, fontScale } = useWindowDimensions();
  const grid = photos.length > 1 && width >= 350 * Math.max(1, fontScale);
  return <FlatList key={grid ? 'grid' : 'single'} data={photos} keyExtractor={photo => photo.id}
    numColumns={grid ? 2 : 1} columnWrapperStyle={grid ? styles.columns : undefined}
    contentContainerStyle={styles.content}
    ListHeaderComponent={<>
      {place ? <View style={styles.intro}>
        <View>
          <Text style={styles.name}>{place.name}</Text>
          <Text style={styles.detail}>{coordinates(place)}</Text>
        </View>
        <Button kind="primary" label="从相册选择" disabled={busy} onPress={onPick} />
      </View> : <View style={styles.intro}>
        <Text style={styles.body}>为当前位置添加照片，也可以回到地图点选地标或长按选点。</Text>
        <Button kind="primary" label="使用当前位置" disabled={busy} onPress={onLocate} />
      </View>}
      <Text style={styles.detail}>{storageNote}</Text>
      <View style={[styles.row, styles.section]}>
        <Text style={styles.name}>{place ? '这里的照片' : '全部照片'}</Text>
        <View style={styles.rule} />
        <Text style={styles.kicker}>{photos.length} 张</Text>
      </View>
    </>}
    ListEmptyComponent={!busy ? <Text style={styles.empty}>
      {place ? '还没有在这里留下照片。' : '保存照片后，就能从地图上重温这次到访。'}
    </Text> : null}
    renderItem={({ item }) => <View style={[styles.entry, grid && styles.half]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`查看大图，${item.place.name}，${visitTime(item.visitedAt)}`}
        onPress={() => onView(item.id)} style={({ pressed }) => pressed && styles.dim}>
        <Image style={[styles.thumbnail, !grid && styles.widePhoto]} resizeMode="cover"
          source={{ uri: grid ? item.thumbnail : item.uri }} />
        <Text style={styles.caption} numberOfLines={1}>{item.place.name}</Text>
        <Text style={styles.detail}>{visitTime(item.visitedAt)}</Text>
      </Pressable>
      <View style={styles.actions}>
        {onPlace && <Button label="查看地图" disabled={busy} onPress={() => onPlace(item)} />}
        <Button kind="remove" label="删除照片" disabled={busy} onPress={() => onRemove(item)} />
      </View>
    </View>} />;
}

export function PhotoSheet(props: Props) {
  const { visible, onClose, place, photos, busy, draftUri, onDiscard, error } = props;
  const insets = useSafeAreaInsets();
  const [viewId, setViewId] = useState<string | null>(null);
  useEffect(() => { if (!visible) setViewId(null); }, [visible]);
  const viewing = viewId ? photos.find(photo => photo.id === viewId) : null;
  const editing = !!(place && draftUri);
  function back() {
    if (viewing) setViewId(null);
    else if (editing) { if (!busy) onDiscard(); }
    else onClose();
  }
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={back}>
    <KeyboardAvoidingView style={styles.scrim} behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      accessibilityElementsHidden={!!viewing} importantForAccessibility={viewing ? 'no-hide-descendants' : 'auto'}>
      {!editing && <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="关闭地点相册"
        accessibilityRole="button" onPress={back} />}
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.row}>
          <Image accessible={false} source={require('../assets/map/atlas/landmarks/village.png')} style={styles.icon} />
          <View style={styles.grow}>
            <Text style={styles.kicker}>DUOQUEST</Text>
            <Text style={styles.title}>{editing ? '确认照片' : '地点相册'}</Text>
          </View>
          {busy && <ActivityIndicator color="#285540" accessibilityLabel="正在处理照片" />}
          <Button kind="secondary" label={editing ? '取消' : '返回地图'} disabled={editing && busy} onPress={back} />
        </View>
        {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
        {place && draftUri ? <PhotoDraft key={draftUri} place={place} uri={draftUri}
          busy={busy} draftTime={props.draftTime} onSave={props.onSave} /> :
          <PhotoHistory {...props} onView={setViewId} />}
      </View>
    </KeyboardAvoidingView>
    {viewing && <View style={[styles.viewer, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 14 }]}>
      <View style={styles.row}>
        <Text style={[styles.name, styles.light, styles.grow]} numberOfLines={2}>{viewing.place.name}</Text>
        <Button kind="secondary" label="返回相册" onPress={back} />
      </View>
      <Image source={{ uri: viewing.uri }} accessibilityLabel={viewing.place.name} resizeMode="contain" style={styles.grow} />
      <Text style={[styles.detail, styles.light]}>{visitTime(viewing.visitedAt)}　·　{coordinates(viewing.place)}</Text>
    </View>}
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#14291e66' },
  sheet: { maxHeight: '88%', backgroundColor: '#fbf7ec', borderTopLeftRadius: 26, borderTopRightRadius: 26,
    paddingHorizontal: 18, paddingTop: 16, gap: 12 },
  viewer: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0a231f', paddingHorizontal: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grow: { flex: 1 },
  icon: { width: 46, height: 46 },
  kicker: { fontSize: 11, fontWeight: '800', color: '#806e40', letterSpacing: 1.5 },
  title: { fontSize: 22, fontWeight: '800', color: '#234b3d', marginTop: 2 },
  content: { gap: 10, paddingBottom: 12 },
  intro: { backgroundColor: '#fff3d3', borderWidth: 1, borderColor: '#e5cc94', borderRadius: 18,
    padding: 14, gap: 8, marginBottom: 6 },
  name: { fontSize: 16, fontWeight: '700', color: '#234b3d' },
  body: { color: '#405c49', fontSize: 14, lineHeight: 21 },
  detail: { color: '#596953', fontSize: 12, lineHeight: 18, marginTop: 3 },
  section: { marginTop: 16 },
  rule: { flex: 1, height: 1, backgroundColor: '#ddcfab' },
  empty: { color: '#596953', fontSize: 13, lineHeight: 20, paddingVertical: 10, textAlign: 'center' },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: '#285540', borderRadius: 14, paddingHorizontal: 12 },
  secondary: { backgroundColor: '#e7ebde', borderRadius: 18, paddingHorizontal: 14 },
  link: { color: '#295542', fontSize: 13, fontWeight: '700' },
  light: { color: '#fff9e8' },
  error: { color: '#963b25', lineHeight: 20 },
  dim: { opacity: 0.55 },
  input: { marginVertical: 5, paddingHorizontal: 12, fontSize: 16, minHeight: 46, borderRadius: 12,
    borderColor: '#c8ccb5', borderWidth: 1, backgroundColor: '#fffdf6', color: '#234b3d' },
  preview: { width: '100%', backgroundColor: '#e5ede3', borderRadius: 14 },
  columns: { justifyContent: 'space-between' },
  entry: { paddingHorizontal: 9, paddingTop: 9, borderRadius: 16, borderColor: '#e3d8b8',
    borderWidth: 1, backgroundColor: '#fffdf6' },
  half: { width: '48.5%' },
  thumbnail: { width: '100%', aspectRatio: 1.35, borderRadius: 10, backgroundColor: '#e5ede3' },
  widePhoto: { aspectRatio: 1.6, maxHeight: 270, alignSelf: 'center' },
  caption: { fontSize: 15, color: '#234b3d', fontWeight: '700', marginTop: 9 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8,
    marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#e3d8b8' },
});
