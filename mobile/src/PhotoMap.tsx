import React, { useEffect, useRef } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlbumIcon, VisitImage } from './PhotoMarkers';
import { placeKey, type PhotoPin, type PhotoPlace, type VisitPhoto } from './photo-model';

export const PHOTO_HEADER = 66;
export const PHOTO_TRAY = 224;
const gap = 14;

type Props = {
  pins: readonly PhotoPin[];
  index: number;
  total: number;
  onSelect: (photo: VisitPhoto) => void;
  onAlbum: (place?: PhotoPlace) => void;
  onOverview: () => void;
  onExit: () => void;
};

function dateLabel(time: number) {
  const d = new Date(time);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('.');
}

export function PhotoMap({ pins, index, total, onSelect, onAlbum, onOverview, onExit }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(360, Math.round(width * (pins.length > 1 ? 0.72 : 0.86)));
  const step = cardWidth + gap;
  const list = useRef<FlatList<PhotoPin>>(null);
  const dragging = useRef(false);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: index * step, animated: true });
  }, [index, step]);

  return <>
    <View style={[styles.header, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
      <Pressable accessibilityRole="button" accessibilityLabel="返回探索地图" onPress={onExit} style={styles.round}>
        <View style={styles.back} />
      </Pressable>
      <View style={styles.heading} pointerEvents="none">
        <Text style={styles.brand}>✦  DUOQUEST</Text>
        <Text style={styles.title}>我的照片地图</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="打开全部照片" onPress={() => onAlbum()} style={styles.round}>
        <AlbumIcon />
      </Pressable>
    </View>
    <View style={[styles.tray, { height: PHOTO_TRAY + insets.bottom, paddingBottom: insets.bottom }]}>
      <View style={styles.toolbar}>
        <Text style={styles.total}>{pins.length} 个地点  ·  {total} 张照片</Text>
        {pins.length > 1 && <Pressable accessibilityRole="button" onPress={onOverview} hitSlop={6} style={styles.pill}>
          <Text style={styles.action}>全部地点</Text>
        </Pressable>}
      </View>
      <FlatList horizontal ref={list} data={pins} keyExtractor={pin => placeKey(pin.photo.place)}
        showsHorizontalScrollIndicator={false} snapToInterval={step} decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: (width - cardWidth) / 2 }}
        ItemSeparatorComponent={() => <View style={{ width: gap }} />}
        initialScrollIndex={index} extraData={index}
        getItemLayout={(_, i) => ({ length: cardWidth, offset: i * step, index: i })}
        onScrollBeginDrag={() => { dragging.current = true; }}
        onMomentumScrollEnd={({ nativeEvent }) => {
          // Programmatic scrolling from a marker tap must not select another place.
          if (!dragging.current) return;
          dragging.current = false;
          const next = Math.max(0, Math.min(pins.length - 1, Math.round(nativeEvent.contentOffset.x / step)));
          if (next !== index) onSelect(pins[next].photo);
        }}
        renderItem={({ item: { photo, count }, index: i }) => (
          <Pressable accessibilityRole="button" accessibilityState={{ selected: i === index }}
            accessibilityLabel={i === index ? `打开${photo.place.name}的相册` : `定位到${photo.place.name}`}
            onPress={() => i === index ? onAlbum(photo.place) : onSelect(photo)}
            style={[styles.card, { width: cardWidth }, i !== index && styles.inactive]}>
            <View style={styles.image}>
              <VisitImage photo={photo} />
              <View style={styles.caption}>
                <Text numberOfLines={1} style={styles.name}>{photo.place.name}</Text>
                <Text style={styles.date}>{dateLabel(photo.visitedAt)}</Text>
              </View>
            </View>
            <View style={styles.footer}>
              <Text style={styles.meta}>{count} 张照片</Text>
              <Text style={styles.action}>{i === index ? '查看相册  ›' : '查看地点  ›'}</Text>
            </View>
          </Pressable>
        )} />
    </View>
  </>;
}

const styles = StyleSheet.create({
  header: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 24,
    experimental_backgroundImage: 'linear-gradient(180deg, #082c32ed 0%, #123e47b0 62%, #123e4700 100%)' },
  heading: { alignItems: 'center' },
  brand: { fontSize: 10, color: '#ffe49f', fontWeight: '800', letterSpacing: 2 },
  title: { color: '#ffffff', fontWeight: '800', fontSize: 21, marginTop: 1,
    textShadowColor: '#173d35', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  round: { width: 44, height: 44, backgroundColor: '#fffaebfa', borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  back: { width: 13, height: 13, borderLeftWidth: 2.5, borderTopWidth: 2.5, borderColor: '#21483e',
    transform: [{ rotate: '-45deg' }], marginLeft: 5 },
  tray: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fcf8ed',
    borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  toolbar: { height: 48, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 22 },
  total: { color: '#254e44', fontSize: 14, fontWeight: '700' },
  pill: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 18, backgroundColor: '#e0ece1' },
  action: { color: '#175f55', fontSize: 13, fontWeight: '700' },
  card: { height: 164, borderRadius: 17, backgroundColor: '#ffffff', overflow: 'hidden',
    borderWidth: 2, borderColor: '#268ea4' },
  inactive: { borderColor: '#e7dfcd', opacity: 0.85 },
  image: { flex: 1, backgroundColor: '#3b6358', justifyContent: 'flex-end', overflow: 'hidden' },
  caption: { paddingHorizontal: 14, paddingTop: 35, paddingBottom: 10,
    experimental_backgroundImage: 'linear-gradient(180deg, #00202400 0%, #061f29e6 100%)' },
  name: { color: 'white', fontWeight: '800', fontSize: 20 },
  date: { color: 'white', marginTop: 2, fontSize: 12, fontWeight: '600', letterSpacing: 0.6 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 36, paddingHorizontal: 14 },
  meta: { color: '#586b65', fontSize: 13 },
});
