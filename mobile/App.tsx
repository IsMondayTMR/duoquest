import React, { useEffect, useReducer, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Mapbox from '@rnmapbox/maps';
import { initialMapState, mapReducer, publicMapboxToken } from './src/map-state';
import { useForegroundLocation } from './src/useForegroundLocation';
import type { LocationSnapshot } from './src/location-controller';
import fantasyStyle from './src/fantasy-style.json';
import { FantasyLayers } from './src/FantasyLayers';
import type { FantasyPlace } from './src/FantasyLayers';
import { PREVIEW_REGIONS, INITIAL_CAMERA, cameraSnapshot } from './src/map-theme';
import type { CameraSnapshot } from './src/map-theme';
import { useWardrobe } from './src/useWardrobe';
import { WardrobeModal } from './src/WardrobeModal';
import { AVATAR_MAP_IMAGES, avatarLayers } from './src/avatar-assets';
import { useAdventure } from './src/useAdventure';
import { AdventureSheet, ChestMarkers } from './src/AdventureSheet';

const token = publicMapboxToken(process.env.EXPO_PUBLIC_MAPBOX_TOKEN);
if (token) Mapbox.setAccessToken(token);

const LOAD_TIMEOUT_MS = 30_000;
const FANTASY_STYLE_JSON = JSON.stringify(fantasyStyle);
const LOAD_ERROR = '地图加载失败。请检查网络及 Mapbox token，然后重试。';

function locationDescription(location: LocationSnapshot, following: boolean) {
  switch (location.phase) {
    case 'ready': {
      const accuracy = location.fix?.accuracy;
      const precision = accuracy === null || accuracy === undefined ? '位置已更新。' : `定位精度约 ${Math.round(accuracy)} 米。`;
      return { title: following ? '已定位 · 跟随中' : '已定位 · 自由浏览', body: precision + (following ? '拖动地图可自由浏览。' : '点击“回到当前位置”恢复跟随。') };
    }
    case 'requesting': return { title: '正在请求定位权限', body: '请在系统提示中选择是否允许定位。地图仍可自由浏览。' };
    case 'locating': return { title: '正在获取位置', body: '正在等待新的位置更新，你仍可自由浏览地图。' };
    case 'denied': return { title: '定位未授权', body: location.canAskAgain ? '你可以继续浏览地图，也可再次点击按钮授权定位。' : '你可以继续浏览地图。需要定位时，请在应用设置中允许位置权限。' };
    case 'disabled': return { title: '系统定位已关闭', body: '地图仍可浏览。请在系统设置中开启定位，再重试。' };
    case 'timeout': return { title: '暂时未获取到位置', body: '定位时间较长。你可以继续浏览，或点击“重试定位”。' };
    case 'error': return { title: '暂时无法定位', body: '请检查系统定位和权限后重试。地图仍可浏览。' };
    case 'paused': return { title: '定位已暂停', body: '返回 App 后会重新检查定位权限和位置。' };
    default: return { title: '地图已显示', body: '点击“使用我的位置”显示当前位置。' };
  }
}

function MapScreen() {
  const insets = useSafeAreaInsets();
  const [state, dispatch] = useReducer(mapReducer, initialMapState);
  const location = useForegroundLocation();
  const adventure = useAdventure(location.currentFix);
  const [explore, setExplore] = useState<{ selectedId: string | null } | null>(null);
  const wardrobe = useWardrobe();
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const camera = useRef<Mapbox.Camera>(null);
  const [previewRegion, setPreviewRegion] = useState<string | null>('圣何塞');
  const [selectedPlace, setSelectedPlace] = useState<FantasyPlace | null>(null);
  const lastCamera = useRef<CameraSnapshot>(INITIAL_CAMERA);
  const loadCamera = useRef<CameraSnapshot>(INITIAL_CAMERA);
  const [following, setFollowing] = useState(true);
  const followIntent = useRef(true);
  const centered = useRef(false);
  const attempt = state.attempt;
  const activeAttempt = useRef(attempt);
  activeAttempt.current = attempt;
  const positionText = locationDescription(location, following);
  const locating = location.phase === 'requesting' || location.phase === 'locating';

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
        {panels}
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="dark-content" />
      <Mapbox.MapView
        key={attempt}
        style={styles.map}
        styleJSON={FANTASY_STYLE_JSON}
        zoomEnabled
        scrollEnabled
        rotateEnabled
        pitchEnabled={false}
        compassEnabled
        compassPosition={{ top: insets.top + 12, right: 12 }}
        scaleBarEnabled={false}
        logoEnabled
        attributionEnabled
        logoPosition={{ bottom: insets.bottom + 12, left: 12 }}
        attributionPosition={{ bottom: insets.bottom + 12, right: 12 }}
        onDidFinishLoadingMap={() => dispatch({ type: 'ready', attempt })}
        onMapLoadingError={() => dispatch({ type: 'error', attempt, message: LOAD_ERROR })}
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
        <FantasyLayers onPlace={place => {
          if (attempt === activeAttempt.current) setSelectedPlace(place);
        }} />
        <Mapbox.Images images={AVATAR_MAP_IMAGES} />
        {location.fix && (
          <Mapbox.ShapeSource id="device-position" shape={{
            type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: location.fix.coordinate },
          }}>
            {[
            <Mapbox.CircleLayer key="halo" id="device-position-halo" style={{ circleRadius: 15, circleColor: '#2084ec', circleOpacity: 0.18 }} />,
            <Mapbox.CircleLayer key="dot" id="device-position-dot" style={{ circleRadius: 6, circleColor: '#1679dd', circleStrokeColor: '#ffffff', circleStrokeWidth: 3 }} />,
            ...avatarLayers(adventure.inventory?.wardrobe ?? wardrobe.state).map(layer => <Mapbox.SymbolLayer key={layer.slot} id={`device-avatar-${layer.slot}`} style={{
              iconImage: layer.image, iconSize: 0.30, iconAnchor: 'bottom', iconOffset: [0, 36],
              iconOpacity: layer.visible ? 1 : 0, iconAllowOverlap: true, iconIgnorePlacement: true,
            }} />),
            ]}
          </Mapbox.ShapeSource>
        )}
        {!!adventure.chests?.length && <ChestMarkers chests={adventure.chests} onSelect={id => {
          if (attempt === activeAttempt.current) openAdventure(id);
        }} />}
      </Mapbox.MapView>

      <SafeAreaView pointerEvents="box-none" style={styles.overlay} edges={['top', 'left', 'right']}>
        <View style={styles.header} pointerEvents="none">
          <Text style={styles.brand}>DUOQUEST</Text>
          <Text style={styles.subtitle}>{location.fix ? (location.fix.mocked ? '模拟位置' : '我的位置') : '地图预览 · 尚无实时位置'}</Text>
        </View>

        <View style={styles.card} accessibilityLiveRegion="polite">
          <View style={styles.statusRow}>
            {(state.status === 'loading' || (state.status === 'ready' && locating)) && <ActivityIndicator color="#284f43" />}
            <Text style={styles.statusTitle}>
              {state.status === 'loading' ? '正在加载地图' : state.status === 'ready' ? positionText.title : '暂时无法加载'}
            </Text>
          </View>
          <Text style={styles.body}>
            {state.status === 'error'
              ? state.message
              : state.status === 'ready'
                ? positionText.body
                : '正在连接 Mapbox，请稍候。'}
          </Text>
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
        </View>
        <View style={styles.regions}>
          {PREVIEW_REGIONS.map(region => <Pressable key={region.id} accessibilityRole="button"
            accessibilityLabel={`浏览${region.label}示例区域`}
            onPress={() => showPreview(region)} style={styles.region}>
            <Text style={styles.regionText}>{region.label}</Text>
          </Pressable>)}
        </View>
        <Text style={styles.mapNote}>{previewRegion ? `${previewRegion} · 示例区域` : '真实地图'} · 地标为风格化装饰</Text>
        {selectedPlace && <Pressable accessibilityRole="button" accessibilityLabel={`${selectedPlace.name}，真实地点，关闭地点信息`}
          onPress={() => setSelectedPlace(null)} style={[styles.placeCard, { bottom: insets.bottom + 130 }]}>
          <Text style={styles.statusTitle}>{selectedPlace.name}</Text>
          <Text style={styles.body}>真实地点 · 幻想风格地标　关闭 ×</Text>
        </Pressable>}
        <View style={[styles.controls, { bottom: insets.bottom + 64 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="打开衣橱"
            onPress={() => { setSelectedPlace(null); setWardrobeOpen(true); }}
            style={styles.wardrobeButton}><Text style={styles.wardrobeButtonText}>衣橱</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="探索附近宝箱"
            onPress={() => openAdventure()} style={styles.exploreButton}>
            <Text style={styles.wardrobeButtonText}>探索</Text>
          </Pressable>
          <Pressable
            testID="location-button"
            accessibilityRole="button"
            disabled={locating}
            accessibilityState={{ disabled: locating }}
            onPress={locate}
            style={({ pressed }) => [styles.locationButton, pressed && styles.pressed, locating && styles.disabled]}
          >
            <Text style={styles.buttonText}>{
              locating ? '正在定位…' : location.phase === 'denied' && !location.canAskAgain ? '打开应用设置' :
              location.phase === 'ready' ? (following ? '重新定位' : '回到当前位置') :
              location.phase === 'idle' ? '使用我的位置' : '重试定位'
            }</Text>
          </Pressable>
        </View>
      </SafeAreaView>
      {panels}
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><MapScreen /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#e5ebdf' },
  map: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFillObject, paddingHorizontal: 16 },
  header: { alignSelf: 'flex-start', backgroundColor: '#fffdf5', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 12, marginTop: 12 },
  brand: { color: '#284f43', fontSize: 14, fontWeight: '800', letterSpacing: 2 },
  subtitle: { color: '#53665a', fontSize: 12, marginTop: 4 },
  card: { backgroundColor: '#fffdf5', borderRadius: 16, padding: 18, marginTop: 12, gap: 10 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusTitle: { color: '#203b32', fontSize: 17, fontWeight: '700' },
  body: { color: '#40564a', fontSize: 14, lineHeight: 22 },
  button: { alignSelf: 'flex-start', backgroundColor: '#284f43', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, minHeight: 44, justifyContent: 'center' },
  buttonText: { color: '#fffdf5', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.65 },
  controls: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', gap: 8 },
  locationButton: { flexShrink: 1, marginLeft: 'auto', backgroundColor: '#284f43', paddingHorizontal: 16, borderRadius: 24, minHeight: 48, justifyContent: 'center' },
  wardrobeButton: { backgroundColor: '#fff5d9', paddingHorizontal: 16, borderRadius: 24, minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: '#c5be94' },
  exploreButton: { backgroundColor: '#ffda83', paddingHorizontal: 16, borderRadius: 24, minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: '#b68a46' },
  wardrobeButtonText: { color: '#38583c', fontSize: 14, fontWeight: '800' },
  regions: { flexDirection: 'row', gap: 7, marginTop: 8 },
  region: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: '#fff9e6f5', borderRadius: 18 },
  regionText: { color: '#31543e', fontSize: 12, fontWeight: '600' },
  mapNote: { alignSelf: 'flex-start', marginTop: 6, color: '#355541', backgroundColor: '#fff8e2e8', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, fontSize: 11 },
  placeCard: { position: 'absolute', left: 16, right: 16, backgroundColor: '#fff9e8', padding: 16, gap: 7, borderRadius: 16, borderWidth: 1, borderColor: '#d8c697' },
  setup: { flex: 1, justifyContent: 'center', backgroundColor: '#fffdf5', padding: 28, gap: 16 },
  title: { color: '#203b32', fontSize: 28, fontWeight: '700' },
});
