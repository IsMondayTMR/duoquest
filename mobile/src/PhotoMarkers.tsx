import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import { photoAtTraveler, type PhotoPin, type VisitPhoto } from './photo-model';

const avatarHeight = 133;
const dotClearance = 10;
const pinSize = 54;

export function AlbumIcon() {
  return <View style={styles.camera}>
    <View style={styles.shutter} />
    <View style={styles.lens}><View style={styles.glint} /></View>
    <View style={styles.flash} />
  </View>;
}

export function VisitImage({ photo }: { photo: VisitPhoto }) {
  const [failed, setFailed] = useState<string>();
  const uri = failed === photo.thumbnail ? photo.uri : photo.thumbnail;
  return <Image style={StyleSheet.absoluteFill} source={{ uri }} accessible={false} resizeMode="cover"
    onError={() => setFailed(photo.thumbnail)} />;
}

export function PhotoMarkers({ pins, selectedId, traveler, onOpen }: {
  pins: readonly PhotoPin[];
  selectedId?: string;
  traveler?: number[];
  onOpen: (photo: VisitPhoto) => void;
}) {
  function pinButton({ photo, count }: PhotoPin) {
    const active = photo.id === selectedId;
    return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityLabel={`查看${photo.place.name}的照片，共${count}张`}
      onPress={() => onOpen(photo)} style={[styles.pin, active && styles.active]}>
      <View style={[styles.frame, active && styles.highlight]}>
        <VisitImage photo={photo} />
      </View>
      {count > 1 && <Text style={styles.count}>{count > 99 ? '99+' : count}</Text>}
    </Pressable>;
  }

  // Two annotation boxes touching at the GPS point can collide on Android.
  // Reserve the avatar and its pin together, anchored at the traveler's feet.
  const here = selectedId ? undefined : photoAtTraveler(pins, traveler);
  const anchorY = here ? avatarHeight / (avatarHeight + dotClearance + pinSize) : 1;
  return <>
    {!selectedId && traveler && (
      <Mapbox.MarkerView coordinate={traveler} priority={1} anchor={{ x: 0.5, y: anchorY }}
        pointerEvents={here ? 'box-none' : 'none'} allowOverlapWithPuck>
        <View style={styles.traveler} pointerEvents="box-none">
          <View style={styles.avatarSpace} pointerEvents="none" />
          {here && pinButton(here)}
        </View>
      </Mapbox.MarkerView>
    )}
    {pins.map(pin => {
      if (pin === here) return null;
      const { photo } = pin;
      return <Mapbox.MarkerView key={photo.id} coordinate={[photo.place.longitude, photo.place.latitude]}
        anchor={{ x: 0.5, y: selectedId ? 0.5 : 0 }} allowOverlapWithPuck allowOverlap={!!selectedId} isSelected={photo.id === selectedId}>
        {pinButton(pin)}
      </Mapbox.MarkerView>;
    })}
  </>;
}

const styles = StyleSheet.create({
  traveler: { alignItems: 'center', gap: dotClearance },
  avatarSpace: { width: 66, height: avatarHeight },
  camera: { width: 30, height: 22, marginTop: 3, borderRadius: 6, borderColor: '#4e351f',
    backgroundColor: '#bf7440', borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 14, height: 6, position: 'absolute', top: -6, left: 3, borderRadius: 2,
    backgroundColor: '#ffc966', borderColor: '#4e351f', borderWidth: 1.8 },
  lens: { width: 15, height: 15, borderRadius: 8, backgroundColor: '#235851', borderColor: '#ffde8a', borderWidth: 2 },
  glint: { backgroundColor: '#eafff2', width: 4, height: 4, margin: 1.5, borderRadius: 3 },
  flash: { backgroundColor: '#ffeb94', width: 4, height: 3, position: 'absolute', right: 1, top: 2, borderRadius: 1 },
  pin: { width: pinSize, height: pinSize, borderRadius: pinSize / 2, padding: 2, backgroundColor: '#16423888',
    shadowColor: '#122d29', shadowOpacity: 0.36, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  active: { width: 84, height: 84, padding: 6, borderRadius: 42, backgroundColor: '#148daac9' },
  frame: { flex: 1, overflow: 'hidden', backgroundColor: '#e0eae0', borderRadius: 26, borderWidth: 2, borderColor: '#fff' },
  highlight: { borderRadius: 38, borderWidth: 3 },
  count: { position: 'absolute', bottom: 1, right: 0, backgroundColor: '#1a493f', color: '#fff1be',
    fontSize: 11, fontWeight: '800', textAlign: 'center', minWidth: 19, padding: 2,
    borderRadius: 10, borderWidth: 1, borderColor: '#ffe9a3', overflow: 'hidden' },
});
