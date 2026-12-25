import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { SignupChallenge } from './signup-verification';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Mapbox from '@rnmapbox/maps';
import type { MapChest } from './adventure-api';
import { canSearch } from './adventure-controller';
import { getOwnedSetCount, getPublicClaimEligibility, hasOwnedItem } from './adventure-state';
import type { ClaimRejectionReason } from './adventure-state';
import type { LocationSnapshot } from './location-controller';
import type { useAdventure } from './useAdventure';
import { AvatarPreview } from './WardrobeModal';
import {
  FOREST_SET_ID, getActiveSetEffect, getWardrobeItem, RARITY_LABELS, SET_LABELS,
  SLOT_LABELS, wardrobeReducer, WARDROBE_SLOTS,
} from './wardrobe-state';

const icons = {
  'dq-chest': require('../assets/map/chest.png'),
  'dq-open': require('../assets/map/chest-open.png'),
};

export function ChestMarkers({ chests, practice, onSelect }: {
  chests: readonly MapChest[]; practice: boolean; onSelect: (id: string) => void;
}) {
  return <>
    <Mapbox.Images images={icons} />
    <Mapbox.ShapeSource id="nearby-chests" hitbox={{ width: 44, height: 44 }}
      shape={{ type: 'FeatureCollection', features: chests.map(chest => ({
        type: 'Feature', properties: { id: chest.id, icon: chest.claimed ? 'dq-open' : 'dq-chest' },
        geometry: { type: 'Point', coordinates: [...chest.coordinate] },
      })) }}
      onPress={event => {
        const id = event.features[0]?.properties?.id;
        if (typeof id === 'string') onSelect(id);
      }}>
      <Mapbox.SymbolLayer id="chest-icons" style={{
        iconImage: ['get', 'icon'], iconSize: 0.30, iconAllowOverlap: true, iconIgnorePlacement: true,
        iconOffset: practice ? [155, 0] : [0, 0],
      }} />
    </Mapbox.ShapeSource>
  </>;
}

const reasons: Record<ClaimRejectionReason, string> = {
  'invalid-event': '宝箱信息有误，请刷新', 'invalid-time': '请检查设备时间',
  'location-unavailable': '需要实时位置', 'invalid-fix': '请重新定位', 'stale-fix': '位置已过期',
  'accuracy-unavailable': '无法获取定位精度', 'inaccurate-fix': '请等待更精确的位置',
  'mocked-fix': '模拟位置无法领取', 'not-started': '尚未开放', expired: '已结束', 'too-far': '还未到达',
};
type Props = {
  adventure: ReturnType<typeof useAdventure>;
  location: LocationSnapshot;
  selectedId: string | null;
  onLocate: () => void;
  onClose: () => void;
  onWardrobe: () => void;
};

function Action({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }} onPress={onPress}
    style={({ pressed }) => [styles.action, disabled && styles.disabled, pressed && { opacity: 0.75 }]}>
    <Text style={styles.actionText}>{label}</Text>
  </Pressable>;
}

function RewardCard({ adventure }: Pick<Props, 'adventure'>) {
  const { width } = useWindowDimensions();
  const { controller, inventory, reward, pending, syncError } = adventure;
  const item = getWardrobeItem(reward?.receipt.itemId ?? null);
  if (!reward || !inventory || !item) return null;
  const action = { type: 'equip' as const, itemId: item.id };
  const equipped = inventory.wardrobe.equipped[item.slot] === item.id;
  const owned = hasOwnedItem(inventory, item.id);
  return <View style={[styles.row, styles.reward]}>
    <View style={styles.rewardFigure} pointerEvents="none">
      <View style={styles.rewardHalo} />
      <AvatarPreview state={wardrobeReducer(inventory.wardrobe, action)} size={Math.min(156, width * 0.36)} />
    </View>
    <View style={[styles.grow, styles.rewardInfo]}>
      <Text accessibilityLiveRegion="polite" style={styles.kicker}>
        {reward.idempotent ? '已领取' : reward.alreadyOwned ? '已拥有这件装扮' : '获得新装扮'}
      </Text>
      <Text style={styles.name}>{item.name}</Text>
      <Text style={styles.detail}>{SET_LABELS[item.setId]} · {SLOT_LABELS[item.slot]} · {RARITY_LABELS[item.rarity]}</Text>
      {equipped ? <Text style={styles.link}>已穿戴 ✓</Text> :
        !owned || syncError ? <Text style={styles.link}>等待收藏同步</Text> :
        <Action label={pending === 'equip' ? '穿戴中…' : '立即穿戴'} disabled={!!pending} onPress={() => controller.equip(action)} />}
    </View>
  </View>;
}

function VerificationPanel({ challenge, cancel }: { challenge: SignupChallenge; cancel: () => void }) {
  return <>
    <Text style={styles.body}>请完成人机验证。通过后会自动继续创建冒险身份。</Text>
    <View style={styles.verification}>
      <WebView source={{ uri: challenge.uri }} javaScriptEnabled domStorageEnabled startInLoadingState
        geolocationEnabled={false} allowFileAccess={false} mixedContentMode="never"
        javaScriptCanOpenWindowsAutomatically={false} onOpenWindow={() => {}} cacheEnabled={false}
        onError={challenge.fail} onHttpError={challenge.fail}
        onContentProcessDidTerminate={challenge.fail} onRenderProcessGone={challenge.fail}
        onMessage={({ nativeEvent }) => challenge.receive(nativeEvent.url, nativeEvent.data)}
        // The built-in whitelist sends non-matches to external apps. Handle
        // every scheme here instead, including frame and redirect requests.
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={request => challenge.allowNavigation(request.url, request.isTopFrame)}
        onNavigationStateChange={({ url }) => {
          if (!challenge.allowNavigation(url, true)) challenge.fail();
        }}
      />
    </View>
    <Action label="取消验证" onPress={cancel} />
  </>;
}

export function AdventureSheet({ adventure, location, selectedId, onLocate, onClose, onWardrobe }: Props) {
  const { config, controller, pending, inventory, error, syncError, reward, chests, practice, verification } = adventure;
  const [challenge, showChallenge] = useState<SignupChallenge | null>(null);
  const [revealedId, revealId] = useState<string | null>(null);
  const pilotId = controller.pilotUserId();
  useEffect(() => { revealId(null); }, [pilotId]);
  useEffect(() => {
    if (practice) return;
    const detach = verification?.attach(showChallenge);
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        revealId(null);
        controller.cancelSignup();
      }
    });
    return () => {
      subscription.remove();
      controller.cancelSignup();
      detach?.();
    };
  }, [controller, practice, verification]);
  function close() {
    controller.cancelSignup();
    onClose();
  }
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (reward || error || syncError) scroll.current?.scrollTo({ y: 0 });
  }, [reward, error, syncError]);
  const [, tick] = useState(0);
  const waitSeconds = inventory ? 0 : adventure.signupWaitSeconds?.() ?? 0;
  const waiting = waitSeconds > 0;
  useEffect(() => {
    if (!inventory && !waiting) return;
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [inventory, waiting]);
  const now = Date.now();
  const fix = location.phase === 'ready' ? location.fix : null;
  const locating = location.phase === 'locating' || location.phase === 'requesting';
  const blocked = location.phase === 'denied' && !location.canAskAgain;
  const busy = !!pending;
  const selected = chests?.find(item => item.id === selectedId);
  const ordered = selected && chests ? [selected, ...chests.filter(item => item !== selected)] : chests;
  const ready = canSearch(fix, now, practice);
  const complete = practice && inventory && getOwnedSetCount(inventory) === WARDROBE_SLOTS.length;
  const wearingSet = !!inventory && !!getActiveSetEffect(inventory.wardrobe);
  const practiceChest = practice && chests?.find(chest => !chest.claimed);
  const showSearch = !practiceChest ||
    getPublicClaimEligibility(practiceChest, fix, now, { allowMocked: true }).reason === 'too-far';
  const searchLabel = practice ? (inventory?.owned.length ? '寻找下一只宝箱' : '寻找练习宝箱') :
    chests ? '刷新附近宝箱' : '搜索附近宝箱';
  return <Modal transparent animationType="slide" onRequestClose={close}>
    <View style={styles.scrim}>
      <Pressable accessibilityLabel="关闭冒险面板" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={close} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.row}>
          <Image source={icons['dq-chest']} style={styles.icon} />
          <View style={styles.grow}>
            <Text style={styles.kicker}>DUOQUEST　/　{practice ? '本机练习' : '探索'}</Text>
            <Text style={styles.title}>{practice ? '森林寻宝' : inventory ? '附近的宝箱' : '开启冒险'}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={close} style={styles.close}><Text style={styles.link}>返回地图</Text></Pressable>
        </View>
        <ScrollView ref={scroll} contentContainerStyle={styles.content}>
          {config !== 'configured' ? <Text style={styles.body}>
            {config === 'missing' ? '尚未连接冒险服务。' : '冒险服务配置无效。'}请检查 Supabase 网址和公开密钥。仍可浏览地图和自由试穿。
          </Text> : practice && !inventory ? <>
            <Text style={styles.body}>在模拟器上开启六只练习宝箱，收齐「森之精灵」。使用模拟器的前台位置，无需实际移动。</Text>
            <Text style={styles.body}>练习收藏只保存在本机，不会创建账号或同步到云端。</Text>
            <Action label={busy ? '读取中…' : '开始练习'} disabled={busy} onPress={controller.start} />
          </> : challenge && verification ? <VerificationPanel key={challenge.uri} challenge={challenge} cancel={verification.cancel} />
          : !inventory ? <>
            <Text style={styles.body}>开始后会创建或恢复匿名身份，在云端保存收藏与穿戴。清除应用数据或更换设备可能失去该身份。</Text>
            <Text style={styles.body}>搜索和领取时才会向冒险服务发送当前位置。自由试穿不会加入收藏。</Text>
            {verification && <Text style={styles.body}>新建身份时会加载 Cloudflare 人机验证。恢复已有身份无需验证。</Text>}
            {waiting && !error && <Text style={styles.body}>上次登录请求过于频繁。等待期间仍可恢复已有身份。</Text>}
            <Action label={pending === 'restore' ? '正在恢复…' : busy ? '正在连接…' :
              waiting ? `本机 ${waitSeconds} 秒后可重试` : '开始冒险'} disabled={busy || waiting} onPress={controller.start} />
            {(!!error || waiting) && <Action label="重新检查已有身份" disabled={busy} onPress={controller.restore} />}
          </> : <>
            <View style={styles.summary}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={controller.restore} style={styles.sync}>
                <Text style={styles.link}>{practice ? '练习收藏 ' + inventory.owned.length + '/6' : '已收藏 ' + inventory.owned.length + ' 件'} · {pending === 'restore' ? '读取中…' : '刷新'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onWardrobe} style={styles.close}>
                <Text style={styles.link}>前往衣橱　›</Text>
              </Pressable>
            </View>
            <RewardCard adventure={adventure} />
            {syncError ? <Action label={busy ? '同步中…' : '重新读取收藏'} disabled={busy} onPress={controller.restore} /> :
              complete ? <>
                <Text style={styles.name}>{wearingSet ? '森林微光已激活' : '森之精灵 · 六件已集齐'}</Text>
                {!wearingSet && <Action label="穿齐森之精灵" disabled={busy}
                  onPress={() => controller.equip({ type: 'wear-set', setId: FOREST_SET_ID })} />}
              </> :
              ready ? <>
                {!practice && <Text style={styles.body}>搜索当前位置周围 1 公里。请留意周围环境，只在安全、开放的公共区域停下领取。</Text>}
                {showSearch && <Action label={pending === 'search' ? '搜索中…' : searchLabel}
                  onPress={controller.search} disabled={busy} />}
              </> : <>
                <Text style={styles.body}>{fix?.mocked && !practice ? '模拟位置无法搜索或领取宝箱。' : fix ? '位置已过期，请重新定位。' :
                  practice ? '练习需要模拟器的前台位置，无需实际移动。' : '搜索需要前台定位，拖动地图或浏览示例区域不会改变领取资格。'}</Text>
                <Action label={blocked ? '打开应用设置' : locating ? '正在定位…' : practice ? '定位模拟器' : '使用我的位置'} disabled={busy || locating} onPress={onLocate} />
              </>}
          </>}
          {!!(error || syncError) && <Text accessibilityLiveRegion="polite" style={styles.error}>{syncError ?? error}</Text>}
          {ordered?.length === 0 && !complete && !pending && !error && <Text style={styles.body}>附近暂无开放的宝箱。</Text>}
          {ordered?.map(chest => {
            if (practice && chest.claimed) return null;
            const gate = getPublicClaimEligibility(chest, fix, now, { allowMocked: practice });
            const receipt = inventory?.claims.find(item => item.eventId === chest.id);
            const item = getWardrobeItem(receipt?.itemId ?? null);
            return <View key={chest.id} style={[styles.card, chest === selected && styles.selected]}>
              <View style={styles.row}>
                <Image source={icons[chest.claimed ? 'dq-open' : 'dq-chest']} style={styles.icon} />
                <View style={styles.grow}>
                  <Text style={styles.name}>{chest.title}</Text>
                  <Text style={styles.body}>{practice ? '仅本机 · 无需移动' : (chest.isDevelopment ? '开发测试 · ' : '') + (gate.distanceMeters === null ? '暂无距离' : `约 ${Math.round(gate.distanceMeters)} 米`)}</Text>
                </View>
              </View>
              {!!chest.safeLabel && <Text style={styles.body}>{chest.safeLabel}</Text>}
              {chest.claimed ? <Text style={styles.link}>已领取{item ? ' · ' + item.name : ''}</Text> :
                <Action label={gate.reason ? reasons[gate.reason] : pending === 'claim' ? '领取中…' : '打开宝箱'}
                  disabled={!gate.eligible || busy || !!syncError} onPress={() => controller.claim(chest.id)} />}
            </View>;
          })}
          {pilotId && <View>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: revealedId === pilotId }}
              style={styles.restart} onPress={() => revealId(revealedId === pilotId ? null : controller.pilotUserId())}>
              <Text style={styles.link}>{revealedId === pilotId ? '收起测试编号' : '查看测试编号'}</Text>
            </Pressable>
            {revealedId === pilotId && <View style={styles.card}>
              <Text style={styles.body}>仅用于接收指定宝箱的测试邀请。长按可复制，请只发给测试组织者。</Text>
              <Text selectable style={styles.pilotId}>{pilotId}</Text>
            </View>}
          </View>}
          {practice && inventory && <Pressable disabled={busy} accessibilityRole="button" style={styles.restart} onPress={() =>
            Alert.alert('清空练习记录？', '将清除本机的练习收藏和穿戴，保留自由试穿。想稍后继续，请取消并返回地图。', [
              { text: '取消', style: 'cancel' },
              { text: '确认清空', style: 'destructive', onPress: controller.endPractice },
            ])}>
            <Text style={styles.link}>清空练习记录</Text>
          </Pressable>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#14291e55' },
  sheet: { maxHeight: '82%', backgroundColor: '#fbf7ec', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, gap: 14 },
  content: { gap: 12, paddingBottom: 8 },
  verification: { height: 154, overflow: 'hidden', borderRadius: 14, backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  icon: { width: 42, height: 42 },
  kicker: { color: '#7c6d41', fontWeight: '700', fontSize: 10, letterSpacing: 1.5 },
  title: { color: '#234b3d', fontWeight: '800', fontSize: 22, marginTop: 3 },
  name: { color: '#234b3d', fontWeight: '700', fontSize: 16 },
  close: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 12, borderRadius: 24, backgroundColor: '#e7ebde' },
  link: { color: '#345747', fontWeight: '700', fontSize: 13 },
  body: { color: '#506451', fontSize: 14, lineHeight: 21 },
  pilotId: { fontSize: 14, lineHeight: 21, fontWeight: '600', color: '#234b3d' },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sync: { flex: 1, minHeight: 44, justifyContent: 'center' },
  action: { minHeight: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 14, backgroundColor: '#285540' },
  actionText: { color: '#fff9e8', fontSize: 14, fontWeight: '700' },
  disabled: { backgroundColor: '#748375' },
  error: { color: '#913d27', lineHeight: 21 },
  reward: { backgroundColor: '#faedc6', borderColor: '#e5cb8e', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  rewardFigure: { width: '35%', alignItems: 'center', justifyContent: 'center' },
  rewardHalo: { position: 'absolute', width: '100%', aspectRatio: 1, borderRadius: 500, backgroundColor: '#fffae9' },
  rewardInfo: { gap: 6, paddingVertical: 14 },
  detail: { color: '#675530', fontSize: 13, lineHeight: 18 },
  restart: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: '#fffdf5', borderWidth: 1, borderColor: '#e4dbbf', borderRadius: 18, padding: 14, gap: 10 },
  selected: { borderColor: '#b6862d', borderWidth: 2 },
});
