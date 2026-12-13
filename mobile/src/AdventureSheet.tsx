import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Mapbox from '@rnmapbox/maps';
import type { MapChest } from './adventure-api';
import { canSearch } from './adventure-controller';
import { getPublicClaimEligibility } from './adventure-state';
import type { ClaimRejectionReason } from './adventure-state';
import type { LocationSnapshot } from './location-controller';
import type { useAdventure } from './useAdventure';
import { getWardrobeItem } from './wardrobe-state';

const icons = {
  'dq-chest': require('../assets/map/chest.png'),
  'dq-open': require('../assets/map/chest-open.png'),
};

export function ChestMarkers({ chests, onSelect }: {
  chests: readonly MapChest[]; onSelect: (id: string) => void;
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

export function AdventureSheet({ adventure, location, selectedId, onLocate, onClose, onWardrobe }: Props) {
  const { config, controller, pending, inventory, error, syncError, reward, chests } = adventure;
  const insets = useSafeAreaInsets();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!inventory) return;
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [inventory]);
  const now = Date.now();
  const fix = location.phase === 'ready' ? location.fix : null;
  const locating = location.phase === 'locating' || location.phase === 'requesting';
  const blocked = location.phase === 'denied' && !location.canAskAgain;
  const busy = !!pending;
  const selected = chests?.find(item => item.id === selectedId);
  const ordered = selected && chests ? [selected, ...chests.filter(item => item !== selected)] : chests;
  const ready = canSearch(fix, now);
  return <Modal transparent animationType="slide" onRequestClose={onClose}>
    <View style={styles.scrim}>
      <Pressable accessibilityLabel="关闭冒险面板" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.row}>
          <Image source={icons['dq-chest']} style={styles.icon} />
          <View style={styles.grow}>
            <Text style={styles.kicker}>DUOQUEST　/　探索</Text>
            <Text style={styles.title}>{inventory ? '附近的宝箱' : '开启冒险'}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}><Text style={styles.link}>返回地图</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {config !== 'configured' ? <Text style={styles.body}>
            {config === 'missing' ? '尚未连接冒险服务。' : '冒险服务配置无效。'}请检查 Supabase 网址和公开密钥。仍可浏览地图和自由试穿。
          </Text> : !inventory ? <>
            <Text style={styles.body}>开始后会创建或恢复匿名身份，在云端保存收藏与穿戴。清除应用数据或更换设备可能失去该身份。</Text>
            <Text style={styles.body}>搜索和领取时才会向冒险服务发送当前位置。自由试穿不会加入收藏。</Text>
            <Action label={pending === 'restore' ? '正在恢复…' : busy ? '正在连接…' : '开始冒险'} disabled={busy} onPress={controller.start} />
            {!!error && <Action label="重新检查已有身份" disabled={busy} onPress={controller.restore} />}
          </> : <>
            <View style={styles.summary}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={controller.restore} style={styles.sync}>
                <Text style={styles.link}>已收藏 {inventory.owned.length} 件 · {pending === 'restore' ? '同步中…' : '刷新收藏'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onWardrobe} style={styles.close}>
                <Text style={styles.link}>前往衣橱　›</Text>
              </Pressable>
            </View>
            {!!reward && <Text accessibilityLiveRegion="polite" style={styles.reward}>
              {reward.idempotent ? '已领取' : reward.alreadyOwned ? '已拥有这件装扮' : '获得新装扮'} · {getWardrobeItem(reward.receipt.itemId)?.name}
            </Text>}
            {syncError ? <Action label={busy ? '同步中…' : '重新读取收藏'} disabled={busy} onPress={controller.restore} /> :
              ready ? <>
                <Text style={styles.body}>搜索当前位置周围 1 公里。请留意周围环境，只在安全、开放的公共区域停下领取。</Text>
                <Action label={pending === 'search' ? '搜索中…' : chests ? '刷新附近宝箱' : '搜索附近宝箱'}
                  onPress={controller.search} disabled={busy} />
              </> : <>
                <Text style={styles.body}>{fix?.mocked ? '模拟位置无法搜索或领取宝箱。' : fix ? '位置已过期，请重新定位。' : '搜索需要前台定位，拖动地图或浏览示例区域不会改变领取资格。'}</Text>
                <Action label={blocked ? '打开应用设置' : locating ? '正在定位…' : '使用我的位置'} disabled={busy || locating} onPress={onLocate} />
              </>}
          </>}
          {!!(error || syncError) && <Text accessibilityLiveRegion="polite" style={styles.error}>{syncError ?? error}</Text>}
          {ordered?.length === 0 && !pending && !error && <Text style={styles.body}>附近暂无开放的宝箱。</Text>}
          {ordered?.map(chest => {
            const gate = getPublicClaimEligibility(chest, fix, now);
            const receipt = inventory?.claims.find(item => item.eventId === chest.id);
            const item = getWardrobeItem(receipt?.itemId ?? null);
            return <View key={chest.id} style={[styles.card, chest === selected && styles.selected]}>
              <View style={styles.row}>
                <Image source={icons[chest.claimed ? 'dq-open' : 'dq-chest']} style={styles.icon} />
                <View style={styles.grow}>
                  <Text style={styles.name}>{chest.title}</Text>
                  <Text style={styles.body}>{chest.isDevelopment ? '开发测试 · ' : ''}{gate.distanceMeters === null ? '暂无距离' : `约 ${Math.round(gate.distanceMeters)} 米`}</Text>
                </View>
              </View>
              {!!chest.safeLabel && <Text style={styles.body}>{chest.safeLabel}</Text>}
              {chest.claimed ? <Text style={styles.link}>已领取{item ? ' · ' + item.name : ''}</Text> :
                <Action label={gate.reason ? reasons[gate.reason] : pending === 'claim' ? '领取中…' : '打开宝箱'}
                  disabled={!gate.eligible || busy || !!syncError} onPress={() => controller.claim(chest.id)} />}
            </View>;
          })}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#14291e55' },
  sheet: { maxHeight: '82%', backgroundColor: '#fbf7ec', borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, gap: 14 },
  content: { gap: 12, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  icon: { width: 42, height: 42 },
  kicker: { color: '#7c6d41', fontWeight: '700', fontSize: 10, letterSpacing: 1.5 },
  title: { color: '#234b3d', fontWeight: '800', fontSize: 22, marginTop: 3 },
  name: { color: '#234b3d', fontWeight: '700', fontSize: 16 },
  close: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 12, borderRadius: 24, backgroundColor: '#e7ebde' },
  link: { color: '#345747', fontWeight: '700', fontSize: 13 },
  body: { color: '#506451', fontSize: 14, lineHeight: 21 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sync: { flex: 1, minHeight: 44, justifyContent: 'center' },
  action: { minHeight: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 14, backgroundColor: '#285540' },
  actionText: { color: '#fff9e8', fontSize: 14, fontWeight: '700' },
  disabled: { backgroundColor: '#748375' },
  error: { color: '#913d27', lineHeight: 21 },
  reward: { color: '#745319', backgroundColor: '#faebba', borderRadius: 12, padding: 14, fontWeight: '700' },
  card: { backgroundColor: '#fffdf5', borderWidth: 1, borderColor: '#e4dbbf', borderRadius: 18, padding: 14, gap: 10 },
  selected: { borderColor: '#b6862d', borderWidth: 2 },
});
