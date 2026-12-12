import React, { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AVATAR_MAP_IMAGES, avatarLayers } from './avatar-assets';
import { FOREST_SET_ID, getActiveSetEffect, getSetEquippedCount, SLOT_LABELS, WARDROBE_ITEMS, WARDROBE_SLOTS } from './wardrobe-state';
import type { WardrobeAction, WardrobeSlot, WardrobeState } from './wardrobe-state';
import type { WardrobeSaveStatus } from './useWardrobe';

export function AvatarPreview({ state, size = 180 }: { state: WardrobeState; size?: number }) {
  return <View style={{ width: size, height: size * 1.25 }} pointerEvents="none">
    {avatarLayers(state).filter(layer => layer.visible).map(layer => <Image key={layer.slot}
      source={AVATAR_MAP_IMAGES[layer.image]} resizeMode="contain"
      style={{ position: 'absolute', left: 0, top: 0, width: size, height: size * 1.25 }} />)}
  </View>;
}

type Props = {
  visible: boolean; onClose: () => void; state: WardrobeState;
  dispatch: (action: WardrobeAction) => void; ready: boolean;
  saveStatus: WardrobeSaveStatus; retrySave: () => void;
};

export function WardrobeModal({ visible, onClose, state, dispatch, ready, saveStatus, retrySave }: Props) {
  const [slot, setSlot] = useState<WardrobeSlot>('head');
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
        <Text style={styles.description}>自由试穿六个部位，搭配你的冒险旅装。</Text>
        <View style={[styles.stage, effect && styles.stageActive]} accessibilityLabel="当前穿戴角色预览">
          <View style={styles.halo} />
          <AvatarPreview state={state} />
          <Text style={styles.setName}>森之精灵 · {count}/6</Text>
          <Text style={[styles.effect, effect && styles.effectActive]} accessibilityLiveRegion="polite">
            {effect ? '森林微光已激活' : '穿齐六件，点亮森林微光'}
          </Text>
        </View>
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={!ready} onPress={() => dispatch({ type: 'wear-set', setId: FOREST_SET_ID })} style={[styles.primary, !ready && styles.disabled]}><Text style={styles.primaryText}>穿齐森之精灵</Text></Pressable>
          <Pressable accessibilityRole="button" disabled={!ready} onPress={() => dispatch({ type: 'clear' })} style={styles.secondary}><Text style={styles.secondaryText}>全部卸下</Text></Pressable>
        </View>
        <View style={styles.tabs}>
          {WARDROBE_SLOTS.map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: value === slot }}
            onPress={() => setSlot(value)} style={[styles.tab, value === slot && styles.tabActive]}>
            <Text style={[styles.tabText, value === slot && styles.tabTextActive]}>{SLOT_LABELS[value]}</Text>
          </Pressable>)}
        </View>
        <View style={styles.slotHeader}><Text style={styles.sectionTitle}>{SLOT_LABELS[slot]}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`卸下${SLOT_LABELS[slot]}`} disabled={!ready || !equipped}
            onPress={() => dispatch({ type: 'unequip', slot })} style={styles.remove}><Text style={[styles.removeText, !equipped && styles.disabled]}>卸下{SLOT_LABELS[slot]}</Text></Pressable>
        </View>
        {WARDROBE_ITEMS.filter(item => item.slot === slot).map(item => {
          const selected = item.id === state.equipped[slot];
          const sampleState = { equipped: { head: null, top: null, bottom: null, shoes: null, back: null, hand: null, [slot]: item.id } } as WardrobeState;
          return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`${item.name}，${selected ? '已穿戴' : '穿戴'}`}
            accessibilityState={{ selected, disabled: !ready }} disabled={!ready} onPress={() => dispatch({ type: 'equip', itemId: item.id })}
            style={[styles.item, selected && styles.itemActive]}>
            <View style={styles.thumbnail}><AvatarPreview state={sampleState} size={54} /></View>
            <View style={styles.itemText}><Text style={styles.itemName}>{item.name}</Text><Text style={styles.itemDetail}>{item.setId === FOREST_SET_ID ? '森之精灵' : '跨主题搭配预览'}</Text></View>
            <Text style={[styles.equipText, selected && styles.equippedText]}>{selected ? '已穿戴' : '穿戴'}</Text>
          </Pressable>;
        })}
        <Text style={styles.save} accessibilityLiveRegion="polite">{
          saveStatus === 'loading' ? '正在读取本机穿戴…' : saveStatus === 'saved' ? '穿戴已保存在本机' :
          saveStatus === 'recovered' ? '已从备份恢复穿戴，重新搭配可保存。' :
          saveStatus === 'save-error' ? '穿戴暂未保存，请重试。' : saveStatus === 'load-error' ? '本机记录无法读取，已恢复基础角色。重新搭配可保存。' : '更换装扮后自动保存到本机'
        }</Text>
        {saveStatus === 'save-error' && <Pressable accessibilityRole="button" onPress={retrySave} style={styles.retry}><Text style={styles.secondaryText}>重试保存</Text></Pressable>}
        <Text style={styles.note}>开发预览 · 原型部件可自由试穿，尚未接入探索获得与个人库存。</Text>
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
  description: { color: '#687564', fontSize: 13, marginBottom: 12 },
  stage: { backgroundColor: '#eceddd', borderRadius: 24, alignItems: 'center', paddingVertical: 8, overflow: 'hidden', borderWidth: 1, borderColor: '#dfe4ce' },
  stageActive: { backgroundColor: '#e3edcf', borderColor: '#a4bd7a' },
  halo: { position: 'absolute', width: 184, height: 184, borderRadius: 92, top: 20, backgroundColor: '#fff7dbb0' },
  setName: { fontSize: 16, fontWeight: '800', color: '#345c43', marginTop: -8 },
  effect: { color: '#73806b', fontSize: 12, marginTop: 4, marginBottom: 4 },
  effectActive: { color: '#437727', fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, marginVertical: 12 },
  primary: { flex: 1, minHeight: 46, justifyContent: 'center', alignItems: 'center', backgroundColor: '#315a44', borderRadius: 14 },
  primaryText: { color: '#fff7de', fontSize: 14, fontWeight: '700' },
  secondary: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: '#e8e9dd', borderRadius: 14 },
  secondaryText: { color: '#53664c', fontSize: 13, fontWeight: '600' },
  tabs: { flexDirection: 'row', padding: 4, backgroundColor: '#e7e9dc', borderRadius: 12 },
  tab: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  tabActive: { backgroundColor: '#fffdf4' },
  tabText: { fontSize: 12, color: '#70806c' },
  tabTextActive: { color: '#315a44', fontWeight: '800' },
  slotHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  sectionTitle: { fontSize: 15, color: '#34553f', fontWeight: '700' },
  remove: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  removeText: { color: '#788365', fontSize: 12 },
  item: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fffdf5', borderWidth: 1, borderColor: '#e5e5d5', borderRadius: 16, padding: 10, gap: 12, marginBottom: 8 },
  itemActive: { borderColor: '#789963', backgroundColor: '#f1f5e7' },
  thumbnail: { width: 64, height: 70, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ebeedd', borderRadius: 12 },
  itemText: { flex: 1, gap: 5 },
  itemName: { color: '#36523c', fontSize: 14, fontWeight: '700' },
  itemDetail: { color: '#8a9177', fontSize: 11 },
  equipText: { color: '#60714f', fontSize: 12, paddingHorizontal: 5 },
  equippedText: { color: '#3f703e', fontWeight: '800' },
  save: { color: '#71816a', fontSize: 11, textAlign: 'center', marginTop: 8, lineHeight: 17 },
  retry: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 20 },
  note: { color: '#91947e', fontSize: 11, textAlign: 'center', marginTop: 8, lineHeight: 17 },
  disabled: { opacity: 0.4 },
});
