import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Image, Linking, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Mapbox from '@rnmapbox/maps';
import { initialMapState, locationControl, mapReducer, publicMapboxToken } from './src/map-state';
import { useForegroundLocation } from './src/useForegroundLocation';
import type { LocationSnapshot } from './src/location-controller';
import fantasyStyle from './src/fantasy-style.json';
import { FantasyLayers } from './src/FantasyLayers';
import { photoPins, photoPlace, placeKey, type PhotoPlace, type VisitPhoto } from './src/photo-model';
import { photoOverview } from './src/photo-overview';
import { PhotoMap, PHOTO_HEADER, PHOTO_TRAY } from './src/PhotoMap';
import { usePhotoAlbum } from './src/usePhotoAlbum';
import { PhotoSheet } from './src/PhotoSheet';
import { AlbumIcon, PhotoMarkers } from './src/PhotoMarkers';
import { PREVIEW_REGIONS, INITIAL_CAMERA, cameraSnapshot } from './src/map-theme';
import type { CameraSnapshot } from './src/map-theme';
import { useWardrobe } from './src/useWardrobe';
import { WardrobeModal } from './src/WardrobeModal';
import { AVATAR_MAP_IMAGES, avatarLayers } from './src/avatar-assets';
import { TravelerProvider, useTraveler } from './src/TravelerContext';
import { useAdventure } from './src/useAdventure';
import type { AdventureBackend } from './src/useAdventure';
import { AdventureSheet, ChestMarkers } from './src/AdventureSheet';

const token = publicMapboxToken(process.env.EXPO_PUBLIC_MAPBOX_TOKEN);
if (token) Mapbox.setAccessToken(token);

const LOAD_TIMEOUT_MS = 30_000;
const FANTASY_STYLE_JSON = JSON.stringify(fantasyStyle);
const LOAD_ERROR = '地图加载失败。请检查网络及 Mapbox token，然后重试。';

function locationSubtitle(location: LocationSnapshot, following: boolean) {
  if (!location.fix) return location.phase === 'idle' ? '地图预览 · 点右下角箭头定位' : '地图预览 · 尚无实时位置';
  const { accuracy, mocked } = location.fix;
  const mode = following ? '跟随中' : '自由浏览';
  return [mocked ? '模拟位置' : '我的位置', mode, accuracy === null ? null : `精度约 ${Math.round(accuracy)} 米`]
    .filter(Boolean).join(' · ');
}

function locationDescription(location: LocationSnapshot) {
  switch (location.phase) {
    case 'requesting': return { title: '正在请求定位权限', body: '请在系统提示中选择是否允许定位。地图仍可自由浏览。' };
    case 'locating': return { title: '正在获取位置', body: '正在等待新的位置更新，你仍可自由浏览地图。' };
    case 'denied': return { title: '定位未授权', body: location.canAskAgain ? '可继续浏览地图，或点右下角箭头重新授权。' : '可继续浏览地图，或点右下角箭头打开应用设置，允许定位。' };
    case 'disabled': return { title: '系统定位已关闭', body: '地图仍可浏览。请在系统设置中开启定位，再重试。' };
    case 'timeout': return { title: '暂时未获取到位置', body: '可继续浏览地图，或点右下角箭头重试。' };
    case 'error': return { title: '暂时无法定位', body: '请检查系统定位和权限后重试。地图仍可浏览。' };
    case 'paused': return { title: '定位已暂停', body: '返回 App 后会重新检查定位权限和位置。' };
    default: return null;
  }
}

function MapScreen({ backend }: { backend: AdventureBackend }) {
  const { traveler } = useTraveler();
  const insets = useSafeAreaInsets();
  const [state, dispatch] = useReducer(mapReducer, initialMapState);
  const location = useForegroundLocation();
  const adventure = useAdventure(backend, location.currentFix);
  const [explore, setExplore] = useState<{ selectedId: string | null } | null>(null);
  const wardrobe = useWardrobe();
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const camera = useRef<Mapbox.Camera>(null);
  const [previewRegion, setPreviewRegion] = useState<string | null>('圣何塞');
  const [selectedPlace, setSelectedPlace] = useState<PhotoPlace | null>(null);
  const lastCamera = useRef<CameraSnapshot>(INITIAL_CAMERA);
  const loadCamera = useRef<CameraSnapshot>(INITIAL_CAMERA);
  const [following, setFollowing] = useState(true);
  const followIntent = useRef(true);
  const centered = useRef(false);
  const attempt = state.attempt;
  const activeAttempt = useRef(attempt);
  activeAttempt.current = attempt;
  const arrow = locationControl(location, following);
  const { width, height } = useWindowDimensions();
  const [photoView, setPhotoView] = useState<{ id: string; place: string; overview: boolean } | null>(null);
  function showPhoto(photo: VisitPhoto, overview = false) {
    followIntent.current = false;
    centered.current = false;
    setFollowing(false);
    setPreviewRegion(null);
    setSelectedPlace(null);
    setPhotoView({ id: photo.id, place: placeKey(photo.place), overview });
  }
  const album = usePhotoAlbum(location, state.status === 'ready' ? showPhoto : undefined);
  const pins = useMemo(() => photoPins(album.all, photoView?.id), [album.all, photoView?.id]);
  // If the selected visit is deleted, stay at the same place while it has photos.
  const selectedIndex = photoView ? Math.max(0, pins.findIndex(pin => placeKey(pin.photo.place) === photoView.place)) : 0;
  const selectedPhoto = photoView && state.status === 'ready' ? pins[selectedIndex]?.photo : undefined;
  const canBrowsePhotos = pins.length > 0 && state.status === 'ready';
  const trayHeight = PHOTO_TRAY + insets.bottom;
  useEffect(() => {
    if (!photoView) return;
    if (!selectedPhoto) { setPhotoView(null); return; }
    const back = BackHandler.addEventListener('hardwareBackPress', () => { setPhotoView(null); return true; });
    // Keep the Mapbox logo, attribution and viewpoint above the photo strip.
    const frame = photoOverview(photoView.overview ? album.all : [selectedPhoto],
      Math.max(1, width - 110), Math.max(1, height - trayHeight - 2 * (insets.top + PHOTO_HEADER + 48)));
    if (!frame) return () => back.remove();
    const view: CameraSnapshot = { ...frame, heading: 0, pitch: 0 };
    lastCamera.current = view;
    loadCamera.current = view;
    camera.current?.setCamera({ ...view, animationDuration: 550, animationMode: 'easeTo' });
    return () => back.remove();
  }, [album.all, photoView, selectedPhoto, width, height, insets.top, trayHeight]);
  function openPhotos(place: PhotoPlace | null = null) {
    setSelectedPlace(null);
    album.open(place);
  }
  const notice = state.status === 'error' ? { title: '暂时无法加载', body: state.message } :
    state.status === 'loading' ? { title: '正在加载地图', body: '正在连接 Mapbox，请稍候。' } :
    locationDescription(location);

  useEffect(() => {
    if (state.status !== 'ready' || !followIntent.current || !following || !location.fix) return;
    camera.current?.setCamera({
      centerCoordinate: location.fix.coordinate,
      ...(!centered.current ? { zoomLevel: 15 } : {}),
      animationDuration: 600,
    });
    centered.current = true;
    setPreviewRegion(null);
  }, [state.status, attempt, following, location.fix]);

  function locate() {
    setPreviewRegion(null);
    setSelectedPlace(null);
    followIntent.current = true;
    setFollowing(true);
    centered.current = false;
    if (location.phase === 'denied' && !location.canAskAgain) {
      void Linking.openSettings().catch(() => Alert.alert('无法打开设置', '请在系统设置中找到 DuoQuest 并允许位置权限。'));
      return;
    }
    if (location.phase === 'ready' && location.fix) {
      if (state.status === 'ready') {
        camera.current?.setCamera({ centerCoordinate: location.fix.coordinate, zoomLevel: 15, animationDuration: 600 });
        centered.current = true;
      }
      return;
    }
    location.request();
  }

  function reloadMap() {
    loadCamera.current = lastCamera.current;
    centered.current = false;
    setSelectedPlace(null);
    dispatch({ type: 'retry' });
  }

  function openAdventure(selectedId: string | null = null) {
    setSelectedPlace(null);
    setExplore({ selectedId });
  }

  function showPreview(region: typeof PREVIEW_REGIONS[number]) {
    followIntent.current = false;
    centered.current = false;
    setFollowing(false);
    setSelectedPlace(null);
    setPreviewRegion(region.label);
    lastCamera.current = region.camera;
    loadCamera.current = region.camera;
    camera.current?.setCamera({ ...region.camera, animationDuration: 800 });
  }

  useEffect(() => {
    if (!token || state.status !== 'loading') return;
    const timer = setTimeout(() => {
      dispatch({ type: 'error', attempt, message: '地图加载超时。请检查网络后重试。' });
    }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [attempt, state.status]);

  const panels = <>
    <PhotoSheet {...album.sheet} />
    {explore && <AdventureSheet adventure={adventure} location={location} selectedId={explore.selectedId}
      onLocate={() => location.phase === 'ready' ? location.request() : locate()}
      onClose={() => setExplore(null)}
      onWardrobe={() => { setExplore(null); setWardrobeOpen(true); }} />}
    <WardrobeModal visible={wardrobeOpen} onClose={() => setWardrobeOpen(false)} {...wardrobe} cloud={adventure.cloud} />
  </>;

  if (!token) {
    return (
      <SafeAreaView style={styles.setup}>
        <Text style={styles.brand}>DUOQUEST</Text>
        <Text style={styles.title}>连接冒险地图</Text>
        <Text style={styles.body}>请先配置 Mapbox 公开 token，再重新启动开发服务器。</Text>
        <Text style={styles.body}>配置方法见 mobile/README.md。</Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => openAdventure()}>
          <Text style={styles.buttonText}>探索与收藏</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => openPhotos()}>
          <Text style={styles.buttonText}>地点相册</Text>
        </Pressable>
        {panels}
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle={selectedPhoto ? 'light-content' : 'dark-content'} />
      <Mapbox.MapView
        key={attempt}
        style={[styles.map, selectedPhoto && { marginBottom: trayHeight - 20 }]}
        styleJSON={FANTASY_STYLE_JSON}
        zoomEnabled
        scrollEnabled
        rotateEnabled
        pitchEnabled={false}
        compassEnabled={!selectedPhoto}
        compassPosition={{ top: insets.top + 12, right: 12 }}
        scaleBarEnabled={false}
        logoEnabled
        attributionEnabled
        logoPosition={{ bottom: selectedPhoto ? 28 : insets.bottom + 12, left: 12 }}
        attributionPosition={{ bottom: selectedPhoto ? 28 : insets.bottom + 12, right: 12 }}
        onDidFinishLoadingMap={() => dispatch({ type: 'ready', attempt })}
        onMapLoadingError={() => dispatch({ type: 'error', attempt, message: LOAD_ERROR })}
        onLongPress={event => {
          if (state.status !== 'ready' || attempt !== activeAttempt.current) return;
          const target = photoPlace('地图标记', event.geometry.coordinates);
          if (target) openPhotos(target);
        }}
      >
        <Mapbox.Camera
          ref={camera}
          defaultSettings={loadCamera.current}
        />
        <Mapbox.CameraGestureObserver onCameraChanged={({ nativeEvent }) => {
          if (attempt !== activeAttempt.current) return;
          const snapshot = cameraSnapshot(nativeEvent.properties);
          if (snapshot) lastCamera.current = snapshot;
          if (nativeEvent.properties.isUserInteraction) {
            followIntent.current = false;
            centered.current = false;
            setFollowing(false);
            setPreviewRegion(null);
          }
        }} />
        <FantasyLayers photoMap={!!selectedPhoto} onPlace={place => {
          if (attempt === activeAttempt.current && !selectedPhoto) setSelectedPlace(place);
        }} />
        <Mapbox.Images images={AVATAR_MAP_IMAGES} />
        {location.fix && !selectedPhoto && (
          <Mapbox.ShapeSource id="device-position" shape={{
            type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: location.fix.coordinate },
          }}>
            {[
            <Mapbox.CircleLayer key="light" id="device-avatar-light" style={{
              circleTranslate: [0, -61], circleTranslateAnchor: 'viewport',
              circleRadius: 65, circleColor: '#fffad0', circleOpacity: 0.92, circleBlur: 0.86,
            }} />,
            <Mapbox.CircleLayer key="halo" id="device-position-halo" style={{ circleRadius: 18, circleColor: '#1d7566', circleOpacity: 0.36, circleStrokeColor: '#ffec9a', circleStrokeWidth: 1.5 }} />,
            <Mapbox.CircleLayer key="dot" id="device-position-dot" style={{ circleRadius: 5, circleColor: '#16b7bd', circleStrokeColor: '#fff9dc', circleStrokeWidth: 2 }} />,
            ...avatarLayers(adventure.inventory?.wardrobe ?? wardrobe.state, traveler).map(layer => <Mapbox.SymbolLayer key={layer.slot} id={`device-avatar-${layer.slot}`} style={{
              iconImage: layer.image, iconSize: 0.235, iconAnchor: 'bottom', iconOffset: [0, 50],
              // Only the visible face or full pose reserves the avatar rectangle.
              // Keep names and landmark paintings clear of the player.
              iconOpacity: layer.visible ? 1 : 0, iconAllowOverlap: true, iconIgnorePlacement: layer.slot !== 'base',
            }} />),
            ]}
          </Mapbox.ShapeSource>
        )}
        {!selectedPhoto && !!adventure.chests?.length && <ChestMarkers chests={adventure.chests} practice={adventure.practice} onSelect={id => {
          if (attempt === activeAttempt.current) openAdventure(id);
        }} />}
        {!!pins.length && <PhotoMarkers pins={pins} selectedId={selectedPhoto?.id} traveler={location.fix?.coordinate} onOpen={photo => {
          if (photo.id === selectedPhoto?.id) openPhotos(photo.place);
          else showPhoto(photo);
        }} />}
      </Mapbox.MapView>

      {selectedPhoto ? <PhotoMap pins={pins} index={selectedIndex} total={album.all.length}
        onSelect={showPhoto} onAlbum={openPhotos} onOverview={() => showPhoto(selectedPhoto, true)}
        onExit={() => setPhotoView(null)} /> :
      <SafeAreaView pointerEvents="box-none" style={styles.overlay} edges={['top', 'left', 'right']}>
        <View style={styles.header} pointerEvents="none">
          <Text style={styles.mapBrand}>✦　DUOQUEST{adventure.practice && ' · 本机练习'}</Text>
          <Text style={styles.subtitle}>{locationSubtitle(location, following)}</Text>
        </View>

        {notice && <View style={styles.card} accessibilityLiveRegion="polite">
          <View style={styles.statusRow}>
            {state.status === 'loading' && <ActivityIndicator color="#284f43" />}
            <Text style={styles.statusTitle}>{notice.title}</Text>
          </View>
          <Text style={styles.body}>{notice.body}</Text>
          {state.status === 'error' && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重新加载地图"
              onPress={() => reloadMap()}
              style={({ pressed }) => [styles.button, pressed && styles.pressed]}
            >
              <Text style={styles.buttonText}>重新加载</Text>
            </Pressable>
          )}
        </View>}
        <View style={styles.regions}>
          {PREVIEW_REGIONS.map(region => <Pressable key={region.id} accessibilityRole="button"
            accessibilityLabel={`浏览${region.label}示例区域`}
            accessibilityState={{ selected: previewRegion === region.label }}
            onPress={() => showPreview(region)} style={[styles.region, previewRegion === region.label && styles.regionActive]}>
            <Text style={[styles.regionText, previewRegion === region.label && styles.regionSelected]}>{region.label}</Text>
          </Pressable>)}
        </View>
        <Text style={styles.mapNote}>{previewRegion ? '示例区域' : '真实地图'} · 幻想地标仅作装饰</Text>
        {selectedPlace && <View style={[styles.placeCard, { bottom: insets.bottom + 130 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.statusTitle} numberOfLines={2}>{selectedPlace.name}</Text>
            <Text style={styles.body}>{selectedPlace.latitude.toFixed(5)}, {selectedPlace.longitude.toFixed(5)}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="打开此地点相册" style={styles.button}
            onPress={() => openPhotos(selectedPlace)}><Text style={styles.buttonText}>照片</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭地点信息" hitSlop={10}
            onPress={() => setSelectedPlace(null)}><Text style={styles.statusTitle}> × </Text></Pressable>
        </View>}
        <View pointerEvents="box-none" style={[styles.controls, { bottom: insets.bottom + 64 }]}>
          <Pressable testID="wardrobe-button" accessibilityRole="button" accessibilityLabel="打开衣橱"
            onPress={() => { setSelectedPlace(null); setWardrobeOpen(true); }}
            style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}>
            <Image accessible={false} style={styles.icon} source={require('./assets/map/hanger.png')} />
          </Pressable>
          <Pressable testID="explore-button" accessibilityRole="button" accessibilityLabel="探索附近宝箱"
            onPress={() => openAdventure()} style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}>
            <Image accessible={false} style={styles.icon} source={require('./assets/map/chest.png')} />
          </Pressable>
          <Pressable testID="album-button" accessibilityRole="button" accessibilityLabel={canBrowsePhotos ? '打开照片地图' : '打开地点相册'}
            onPress={() => canBrowsePhotos ? showPhoto(pins[0].photo, true) : openPhotos()}
            style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}>
            <AlbumIcon />
          </Pressable>
          <Pressable testID="location-button" accessibilityRole="button" accessibilityLabel={arrow.label}
            disabled={arrow.busy} accessibilityState={{ disabled: arrow.busy, busy: arrow.busy }}
            onPress={locate}
            style={({ pressed }) => [styles.iconButton, styles.locationButton, arrow.tracking && styles.tracking, pressed && styles.iconPressed]}>
            {arrow.busy ? <ActivityIndicator color="#284f43" /> :
              <Image accessible={false} style={[styles.icon, !arrow.tracking && styles.arrowIdle]}
                source={require('./assets/map/location-arrow.png')} />}
          </Pressable>
        </View>
      </SafeAreaView>}
      {panels}
    </View>
  );
}

export function createApp(backend: AdventureBackend) {
  return function App() {
    return <SafeAreaProvider><TravelerProvider><MapScreen backend={backend} /></TravelerProvider></SafeAreaProvider>;
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#e5ebdf' },
  map: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFillObject, paddingHorizontal: 16 },
  header: { alignSelf: 'flex-start', backgroundColor: '#143e3bf5', borderRadius: 18, borderWidth: 1.5, borderColor: '#f2d389',
    paddingHorizontal: 16, paddingVertical: 10, marginTop: 12, elevation: 4, maxWidth: '82%' },
  mapBrand: { color: '#ffe09a', fontWeight: '800', fontSize: 14, letterSpacing: 1.5 },
  brand: { color: '#284f43', fontSize: 14, fontWeight: '800', letterSpacing: 2 },
  subtitle: { color: '#ffffe9', fontSize: 12, marginTop: 3 },
  card: { backgroundColor: '#fffdf5', borderRadius: 16, padding: 18, marginTop: 12, gap: 10 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusTitle: { color: '#203b32', fontSize: 17, fontWeight: '700' },
  body: { color: '#40564a', fontSize: 14, lineHeight: 22 },
  button: { alignSelf: 'flex-start', backgroundColor: '#284f43', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  buttonText: { color: '#fffdf5', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.75 },
  controls: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', gap: 12 },
  iconButton: {
    width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#fff9e9', borderColor: '#c4a468', borderWidth: 1.5,
    shadowColor: '#392910', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.22, shadowRadius: 4, elevation: 4,
  },
  icon: { width: 32, height: 32 },
  iconPressed: { transform: [{ scale: 0.93 }], opacity: 0.85 },
  locationButton: { marginLeft: 'auto' },
  arrowIdle: { tintColor: '#245443' },
  tracking: { backgroundColor: '#245443', borderColor: '#ffedba' },
  regions: { flexDirection: 'row', alignSelf: 'flex-start', flexWrap: 'wrap', marginTop: 7, padding: 3, backgroundColor: '#fff6defc', borderWidth: 1, borderColor: '#cb9c53', borderRadius: 20 },
  region: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 18 },
  regionActive: { backgroundColor: '#25574b' },
  regionSelected: { color: '#fff4be' },
  regionText: { color: '#31543e', fontSize: 12, fontWeight: '600' },
  mapNote: { alignSelf: 'flex-start', marginTop: 5, color: '#fff7d8', backgroundColor: '#143e3bda', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, fontSize: 11 },
  placeCard: { position: 'absolute', left: 16, right: 16, backgroundColor: '#fff9e8', padding: 16, gap: 7,
    borderRadius: 16, borderWidth: 1, borderColor: '#d8c697', flexDirection: 'row', alignItems: 'center' },
  setup: { flex: 1, justifyContent: 'center', backgroundColor: '#fffdf5', padding: 28, gap: 16 },
  title: { color: '#203b32', fontSize: 28, fontWeight: '700' },
});
