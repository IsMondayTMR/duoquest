import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import type { PhotoPlace, VisitPhoto } from './photo-model';

export function AlbumIcon() {
  return <View style={styles.camera}>
    <View style={styles.shutter} />
    <View style={styles.lens}><View style={styles.glint} /></View>
    <View style={styles.flash} />
  </View>;
}

export function PhotoMarkers({ pins, onOpen }: {
  pins: readonly { photo: VisitPhoto; count: number }[];
  onOpen: (place: PhotoPlace) => void;
}) {
  return <>{pins.map(({ photo, count }) => (
    <Mapbox.MarkerView key={photo.id} coordinate={[photo.place.longitude, photo.place.latitude]}
      anchor={{ x: 0.5, y: 0 }} allowOverlap={false}>
      <Pressable accessibilityRole="button" accessibilityLabel={`查看${photo.place.name}的照片，共${count}张`}
        onPress={() => onOpen(photo.place)} style={styles.pin}>
        <View style={styles.tip} />
        <View style={styles.frame}>
          <Image source={{ uri: photo.thumbnail }} style={styles.photo} resizeMode="cover" />
        </View>
        {count > 1 && <Text style={styles.count}>{count > 99 ? '99+' : count}</Text>}
      </Pressable>
    </Mapbox.MarkerView>
  ))}</>;
}

const styles = StyleSheet.create({
  camera: { width: 30, height: 22, marginTop: 3, borderRadius: 6, borderColor: '#4e351f',
    backgroundColor: '#bf7440', borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 14, height: 6, position: 'absolute', top: -6, left: 3, borderRadius: 2,
    backgroundColor: '#ffc966', borderColor: '#4e351f', borderWidth: 1.8 },
  lens: { width: 15, height: 15, borderRadius: 8, backgroundColor: '#235851', borderColor: '#ffde8a', borderWidth: 2 },
  glint: { backgroundColor: '#eafff2', width: 4, height: 4, margin: 1.5, borderRadius: 3 },
  flash: { backgroundColor: '#ffeb94', width: 4, height: 3, position: 'absolute', right: 1, top: 2, borderRadius: 1 },
  pin: { alignItems: 'center', paddingHorizontal: 5, paddingTop: 7, paddingBottom: 4 },
  tip: { width: 13, height: 13, position: 'absolute', top: 4, transform: [{ rotate: '45deg' }], backgroundColor: '#224a40' },
  frame: { backgroundColor: '#fff4d2', borderRadius: 8, padding: 3, borderWidth: 2, borderColor: '#224a40' },
  photo: { width: 40, height: 34, borderRadius: 4 },
  count: { position: 'absolute', bottom: 1, right: 0, backgroundColor: '#1a493f', color: '#fff1be',
    fontSize: 11, fontWeight: '800', textAlign: 'center', minWidth: 19, padding: 2,
    borderRadius: 10, borderWidth: 1, borderColor: '#ffe9a3', overflow: 'hidden' },
});
