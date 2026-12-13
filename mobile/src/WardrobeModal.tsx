import React, { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AVATAR_MAP_IMAGES, avatarLayers } from './avatar-assets';
import { useTraveler } from './TravelerContext';
import { getOwnedSetCount } from './adventure-state';
import type { AdventureState } from './adventure-state';
import {
  FOREST_SET_ID, formatChestAcquisition, getActiveSetEffect, getSetEquippedCount, getWardrobeItem,
  initialWardrobeState, RARITY_LABELS, SET_LABELS, SLOT_LABELS, WARDROBE_ITEMS, WARDROBE_SLOTS,
} from './wardrobe-state';
import type { WardrobeAction, WardrobeSlot, WardrobeState } from './wardrobe-state';
import type { WardrobeSaveStatus } from './useWardrobe';

export function AvatarPreview({ state, size = 180 }: { state: WardrobeState; size?: number }) {
  const { traveler } = useTraveler();
  return <View style={{ width: size, height: size * 1.25 }} pointerEvents="none">
    {avatarLayers(state, traveler).filter(layer => layer.visible).map(layer => <Image key={layer.slot}
      source={AVATAR_MAP_IMAGES[layer.image]} resizeMode="contain" fadeDuration={0}
      style={{ position: 'absolute', left: 0, top: 0, width: size, height: size * 1.25 }} />)}
  </View>;
}

function TravelerPicker() {
  const { traveler, selectTraveler, restore, status } = useTraveler();
  const loading = status === 'loading';
  return <>
    <View style={styles.picker} accessibilityRole="radiogroup" accessibilityLabel="旅人">
      <Text style={styles.pickerTitle}>旅人</Text>
      {(['girl', 'boy'] as const).map(choice => {
        const selected = traveler === choice;
        const label = choice === 'girl' ? '女生' : '男生';
        return <Pressable key={choice} disabled={loading} accessibilityRole="radio" accessibilityLabel={label}
          accessibilityState={{ checked: selected, disabled: loading }} onPress={() => selectTraveler(choice)}
          style={({ pressed }) => [styles.traveler, selected && styles.travelerActive, pressed && { opacity: 0.8 }]}>
          <View style={styles.portrait}>
            <Image accessible={false} fadeDuration={0} source={AVATAR_MAP_IMAGES[`dq-${choice}-face`]} style={styles.face} />
          </View>
          <Text style={[styles.travelerName, selected && styles.travelerNameActive]}>{label}</Text>
        </Pressable>;
      })}
    </View>
    {(status === 'read-error' || status === 'save-error') &&
      <Pressable accessibilityRole="button" onPress={() => status === 'read-error' ? restore() : selectTraveler(traveler)}
        style={styles.retry}>
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {status === 'read-error' ? '未能读取旅人选择，点此重试' : '旅人选择未保存，点此重试'}
        </Text>
      </Pressable>}
  </>;
}

// Focus each thumbnail on its piece in the shared 4:5 canvas. Keep all layers
// together so the detail crop matches what the player sees when wearing it.
const itemFocus: Record<WardrobeSlot, { x: number; y: number; width: number }> = {
  head:   { x: 0.50, y: 0.115, width: 212 },
  top:    { x: 0.50, y: 0.30, width: 181 },
  bottom: { x: 0.50, y: 0.46, width: 188 },
  shoes:  { x: 0.50, y: 0.79, width: 168 },
  back:   { x: 0.50, y: 0.46, width: 104 },
  hand:   { x: 0.66, y: 0.44, width: 186 },
};

function ItemThumbnail({ slot, itemId }: { slot: WardrobeSlot; itemId: string }) {
  const { x, y, width } = itemFocus[slot];
  const sample = { equipped: { ...initialWardrobeState.equipped, [slot]: itemId } };
  return <View style={styles.thumbnail} pointerEvents="none">
    <View style={{ position: 'absolute', left: 32 - x * width, top: 35 - y * width * 1.25 }}>
      <AvatarPreview state={sample} size={width} />
    </View>
  </View>;
}

function WardrobeFigure({ state }: { state: WardrobeState }) {
  const { height, width } = useWindowDimensions();
  const size = Math.min(width - 48, Math.max(235, Math.min(292, height * 0.32)));
  const halo = size * 0.84;
  const shadow = size * 0.38;
  return <View pointerEvents="none" style={styles.figure} accessible accessibilityLabel="当前穿戴角色预览">
    <View style={[styles.orbit, { width: halo, height: halo, top: size * 0.12 }]}>
      <View style={styles.halo} />
      <View style={[styles.jewel, { left: -4 }]} />
      <View style={[styles.jewel, { right: -4 }]} />
    </View>
    <View style={[styles.shadow, { width: shadow, top: size * 1.25 * 0.92 - shadow / 2 }]} />
    <AvatarPreview state={state} size={size} />
  </View>;
}

type Props = {
  visible: boolean; onClose: () => void; state: WardrobeState;
  dispatch: (action: WardrobeAction) => void; ready: boolean;
  saveStatus: WardrobeSaveStatus; retrySave: () => void;
  cloud?: {
    state: AdventureState; dispatch: (action: WardrobeAction) => void;
    practice: boolean; busy: boolean; error: string | null; retry: () => void;
  };
};

export function WardrobeModal(props: Props) {
  const { visible, onClose, saveStatus, retrySave, cloud } = props;
  const [preview, setPreview] = useState(false);
  const [selectedSlot, setSlot] = useState<WardrobeSlot>();
  const connected = !!cloud;
  useEffect(() => {
    if (!visible || !connected) {
      setPreview(false);
      setSlot(undefined);
    }
  }, [visible, connected]);

  const inventory = preview ? undefined : cloud;
  const state = inventory?.state.wardrobe ?? props.state;
  const dispatch = inventory?.dispatch ?? props.dispatch;
  const ready = inventory ? !inventory.busy && !inventory.error : props.ready;
  // The server orders owned items by acquisition time, oldest first.
  const latestItem = cloud && cloud.state.owned[cloud.state.owned.length - 1];
  const slot = selectedSlot ?? getWardrobeItem(latestItem?.itemId ?? null)?.slot ?? 'head';
  const collected = inventory && getOwnedSetCount(inventory.state, FOREST_SET_ID);
  const fullSet = collected === undefined || collected === WARDROBE_SLOTS.length;
  const canClear = ready && Object.values(state.equipped).some(Boolean);
  const count = getSetEquippedCount(state);
  const effect = getActiveSetEffect(state);
  const equipped = WARDROBE_ITEMS.find(item => item.id === state.equipped[slot]);
  return <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <View><Text style={styles.eyebrow}>DUOQUEST</Text><Text style={styles.title}>旅人衣橱</Text></View>
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}><Text style={styles.closeText}>返回地图</Text></Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {cloud && <View style={[styles.tabs, styles.modes]}>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: !preview }} onPress={() => setPreview(false)}
            style={[styles.tab, !preview && styles.tabActive]}>
            <Text style={[styles.tabText, !preview && styles.tabTextActive]}>
              {cloud.practice ? '练习收藏' : '我的收藏'} · {cloud.state.owned.length}/{cloud.practice ? WARDROBE_SLOTS.length : WARDROBE_ITEMS.length}
            </Text>
          </Pressable>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: preview }} onPress={() => setPreview(true)}
            style={[styles.tab, preview && styles.tabActive]}>
            <Text style={[styles.tabText, preview && styles.tabTextActive]}>自由试穿</Text>
          </Pressable>
        </View>}
        {inventory ? <View style={styles.cloudStatus}>
          <Text style={[styles.description, !!inventory.error && styles.error]} accessibilityLiveRegion="polite">
            {inventory.busy ? '正在更新衣橱…' : inventory.error ?? (inventory.practice
              ? '练习收藏与穿戴仅保存在本机，地图角色同步换装。'
              : inventory.state.owned.length ? '穿戴会保存到云端，地图角色同步换装。' : '还没有收藏。到达附近的宝箱后，打开宝箱收集装扮。')}
          </Text>
          {!!inventory.error && !inventory.busy &&
            <Pressable accessibilityRole="button" onPress={inventory.retry} style={styles.secondary}>
              <Text style={styles.secondaryText}>重新读取</Text>
            </Pressable>}
        </View> : <Text style={styles.description}>
          {cloud ? '试穿仅保存在本机，不影响收藏和地图角色。' : '自由试穿六个部位，搭配你的冒险旅装。'}
        </Text>}
        <View style={[styles.stage, effect && styles.stageActive]}>
          <TravelerPicker />
          <WardrobeFigure state={state} />
          <Text style={styles.setName}>森之精灵 · 已穿戴 {count}/6</Text>
          <Text style={[styles.effect, effect && styles.effectActive]} accessibilityLiveRegion="polite">
            {effect ? '森林微光 · 专属姿势' : '穿齐六件，解锁专属姿势'}
          </Text>
        </View>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={!ready || !fullSet} onPress={() => dispatch({ type: 'wear-set', setId: FOREST_SET_ID })}
            style={[styles.primary, (!ready || !fullSet) && styles.disabled]}>
            <Text style={styles.primaryText}>{fullSet ? '穿齐森之精灵' : `森之精灵 · 已收集 ${collected}/6`}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!canClear} onPress={() => dispatch({ type: 'clear' })} style={[styles.secondary, !canClear && styles.disabled]}><Text style={styles.secondaryText}>全部卸下</Text></Pressable>
        </View>
        <View style={styles.tabs}>
          {WARDROBE_SLOTS.map(value => {
            const owned = inventory?.state.owned.some(receipt => getWardrobeItem(receipt.itemId)?.slot === value);
            return <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: value === slot }}
              accessibilityLabel={SLOT_LABELS[value] + (owned ? '，已有收藏' : '')}
              onPress={() => setSlot(value)} style={[styles.tab, value === slot && styles.tabActive]}>
              <Text style={[styles.tabText, value === slot && styles.tabTextActive]}>{SLOT_LABELS[value]}</Text>
              {owned && <View style={styles.collectedMark} />}
            </Pressable>;
          })}
        </View>
        <View style={styles.slotHeader}><Text style={styles.sectionTitle}>{SLOT_LABELS[slot]}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`卸下${SLOT_LABELS[slot]}`} disabled={!ready || !equipped}
            onPress={() => dispatch({ type: 'unequip', slot })} style={styles.remove}><Text style={[styles.removeText, (!ready || !equipped) && styles.disabled]}>卸下{SLOT_LABELS[slot]}</Text></Pressable>
        </View>
        {WARDROBE_ITEMS.filter(item => item.slot === slot && (!inventory?.practice || item.setId === FOREST_SET_ID)).map(item => {
          const selected = item.id === state.equipped[slot];
          const receipt = inventory?.state.owned.find(entry => entry.itemId === item.id);
          const locked = !!inventory && !receipt;
          const disabled = !ready || locked || selected;
          const action = locked ? '未获得' : selected ? '已穿戴' : '穿戴';
          const detail = `${SET_LABELS[item.setId]} · ${RARITY_LABELS[item.rarity]}`;
          const source = inventory && receipt && formatChestAcquisition(receipt.obtainedAt, inventory.practice);
          return <Pressable key={item.id} accessibilityRole="button"
            accessibilityLabel={[item.name, SLOT_LABELS[slot], detail, source, action].filter(Boolean).join('，')}
            accessibilityState={{ selected, disabled }} disabled={disabled} onPress={() => dispatch({ type: 'equip', itemId: item.id })}
            style={[styles.item, selected && styles.itemActive, locked && styles.itemLocked]}>
            <ItemThumbnail slot={slot} itemId={item.id} />
            <View style={styles.itemText}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemDetail}>{detail}</Text>
              {source && <Text style={styles.itemDetail}>{source}</Text>}
            </View>
            <Text style={[styles.equipText, selected && styles.equippedText]}>{action}</Text>
          </Pressable>;
        })}
        {!inventory && <>
          <Text style={styles.save} accessibilityLiveRegion="polite">{
            saveStatus === 'loading' ? '正在读取本机穿戴…' : saveStatus === 'saved' ? '穿戴已保存在本机' :
            saveStatus === 'recovered' ? '已从备份恢复穿戴，重新搭配可保存。' :
            saveStatus === 'save-error' ? '穿戴暂未保存，请重试。' : saveStatus === 'load-error' ? '本机记录无法读取，已恢复基础角色。重新搭配可保存。' : '更换装扮后自动保存到本机'
          }</Text>
          {saveStatus === 'save-error' && <Pressable accessibilityRole="button" onPress={retrySave} style={styles.retry}><Text style={styles.secondaryText}>重试保存</Text></Pressable>}
          <Text style={styles.note}>开发预览 · 试穿不会解锁收藏。</Text>
        </>}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fbf7ec' },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: '#7d896b', fontSize: 10, fontWeight: '800', letterSpacing: 2 },
  title: { color: '#234b3d', fontSize: 25, fontWeight: '800', marginTop: 3 },
  close: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, backgroundColor: '#e7ebde' },
  closeText: { color: '#345747', fontWeight: '700', fontSize: 12 },
  content: { paddingHorizontal: 20, paddingBottom: 28 },
  description: { color: '#586751', fontSize: 13, lineHeight: 19, marginBottom: 12, flexShrink: 1 },
  modes: { marginBottom: 10 },
  cloudStatus: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 4 },
  error: { color: '#963b25' },
  stage: { backgroundColor: '#e6eee5', borderRadius: 24, alignItems: 'center', paddingBottom: 14, overflow: 'hidden', borderWidth: 1, borderColor: '#d0ddd2' },
  stageActive: { backgroundColor: '#d3e7da', borderColor: '#9bba97' },
  picker: { flexDirection: 'row', gap: 4, alignItems: 'center', backgroundColor: '#fffdf2ca', borderRadius: 28, marginTop: 12, padding: 3 },
  pickerTitle: { fontWeight: '700', color: '#547265', fontSize: 13, marginLeft: 12, marginRight: 6 },
  traveler: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, borderRadius: 22, paddingLeft: 5, paddingRight: 14 },
  travelerActive: { backgroundColor: '#265848' },
  travelerName: { fontSize: 13, fontWeight: '700', color: '#426453' },
  travelerNameActive: { color: '#fff9de' },
  portrait: { width: 34, height: 34, overflow: 'hidden', borderRadius: 17, backgroundColor: '#f9e5b8' },
  face: { position: 'absolute', width: 116, height: 145, top: -4, left: -41 },
  figure: { alignItems: 'center' },
  orbit: { position: 'absolute', justifyContent: 'center', borderRadius: 500, borderWidth: 1, borderColor: '#bfaa75', padding: 9 },
  halo: { flex: 1, backgroundColor: '#fcf8e6', borderRadius: 500 },
  jewel: { position: 'absolute', width: 7, height: 7, backgroundColor: '#af8d46', transform: [{ rotate: '45deg' }] },
  shadow: { position: 'absolute', aspectRatio: 1, backgroundColor: '#385f5529', borderRadius: 500, transform: [{ scaleY: 0.12 }] },
  setName: { fontSize: 16, fontWeight: '800', color: '#275649', marginTop: -4 },
  effect: { color: '#526b63', fontSize: 12, marginTop: 4 },
  effectActive: { color: '#326943', fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, marginVertical: 12 },
  primary: { flex: 1, minHeight: 46, justifyContent: 'center', alignItems: 'center', backgroundColor: '#315a44', borderRadius: 14 },
  primaryText: { color: '#fff7de', fontSize: 14, fontWeight: '700' },
  secondary: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: '#e8e9dd', borderRadius: 14 },
  secondaryText: { color: '#53664c', fontSize: 13, fontWeight: '600' },
  tabs: { flexDirection: 'row', padding: 4, backgroundColor: '#e7e9dc', borderRadius: 12 },
  tab: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  tabActive: { backgroundColor: '#fffdf4' },
  collectedMark: { position: 'absolute', bottom: 5, width: 12, height: 3, borderRadius: 2, backgroundColor: '#778f4e' },
  tabText: { fontSize: 12, color: '#70806c' },
  tabTextActive: { color: '#315a44', fontWeight: '800' },
  slotHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  sectionTitle: { fontSize: 15, color: '#34553f', fontWeight: '700' },
  remove: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  removeText: { color: '#788365', fontSize: 12 },
  item: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fffdf5', borderWidth: 1, borderColor: '#e5e5d5', borderRadius: 16, padding: 10, gap: 12, marginBottom: 8 },
  itemActive: { borderColor: '#789963', backgroundColor: '#f1f5e7' },
  itemLocked: { backgroundColor: '#efece2', borderColor: '#e7e4d9' },
  thumbnail: { width: 64, height: 70, overflow: 'hidden', backgroundColor: '#e5ede3', borderRadius: 12 },
  itemText: { flex: 1, gap: 5 },
  itemName: { color: '#36523c', fontSize: 14, fontWeight: '700' },
  itemDetail: { color: '#586751', fontSize: 12, lineHeight: 16 },
  equipText: { color: '#60714f', fontSize: 12, paddingHorizontal: 5 },
  equippedText: { color: '#3f703e', fontWeight: '800' },
  save: { color: '#71816a', fontSize: 11, textAlign: 'center', marginTop: 8, lineHeight: 17 },
  retry: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 20 },
  note: { color: '#91947e', fontSize: 11, textAlign: 'center', marginTop: 8, lineHeight: 17 },
  disabled: { opacity: 0.4 },
});
