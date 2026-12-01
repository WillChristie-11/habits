import React, { useMemo, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useStore } from '../store';
import { activitiesOf, daysLabel, itemsFor } from '../lib/items';
import { fromKey } from '../lib/dates';
import { ScreenHeader } from '../components/ScreenHeader';
import { FloatingAdd } from '../components/FloatingAdd';
import type { Habit } from '../types';
import { useThemedStyles, type Theme } from '../theme';

const openEdit = (kind: 'item' | 'activity' | 'cut_back', id?: number) =>
  router.push({ pathname: '/edit', params: id != null ? { kind, id: String(id) } : { kind } });

/** Today: the day's items to check off, then activities to log. A plain list. */
export function TodayScreen() {
  const insets = useSafeAreaInsets();
  const s = useThemedStyles(makeStyles);
  const { habits, done, today } = useStore();
  const [menu, setMenu] = useState(false);

  const items = useMemo(() => itemsFor(habits, done, today), [habits, done, today]);
  const activities = useMemo(() => activitiesOf(habits), [habits]);
  const dateLine = fromKey(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <ScreenHeader dateLine={dateLine} title="Today" />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 110 }]}>
        {items.length === 0 && activities.length === 0 && (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>Nothing here yet.</Text>
            <Text style={s.emptyText}>Tap ＋ to add something to do.</Text>
          </View>
        )}

        {items.length > 0 && <Text style={s.section}>To do</Text>}
        {items.map((h) => (
          <ItemRow key={h.id} item={h} />
        ))}

        {activities.length > 0 && <Text style={s.section}>Activities</Text>}
        {activities.map((h) => (
          <ActivityRow key={h.id} activity={h} />
        ))}
      </ScrollView>

      <FloatingAdd onPress={() => setMenu(true)} />
      <AddMenu visible={menu} onClose={() => setMenu(false)} />
    </View>
  );
}

function ItemRow({ item }: { item: Habit }) {
  const s = useThemedStyles(makeStyles);
  const { done, today, toggleDone } = useStore();
  const checked = done.get(item.id)?.has(today) ?? false;
  const days = daysLabel(item);
  const sub = [item.tough ? 'Tough' : null, item.repeat === 'once' ? 'Once' : days].filter(Boolean).join(' · ');
  return (
    <View style={s.row}>
      <Pressable
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          toggleDone(item);
        }}
        hitSlop={10}
        style={[s.check, checked && s.checkOn]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={item.name}
      >
        {checked && <Text style={s.checkMark}>✓</Text>}
      </Pressable>
      <Pressable style={s.body} onPress={() => openEdit('item', item.id)} accessibilityRole="button">
        <Text style={[s.name, checked && s.nameDone]}>{item.name}</Text>
        {!!sub && <Text style={s.sub}>{sub}</Text>}
        {item.tough && !!item.left_off && <Text style={s.leftOff}>Left off: {item.left_off}</Text>}
      </Pressable>
    </View>
  );
}

function ActivityRow({ activity }: { activity: Habit }) {
  const s = useThemedStyles(makeStyles);
  const { done, today, logActivity, unlogActivity } = useStore();
  const rec = done.get(activity.id)?.get(today);
  const minutes = typeof rec?.meta?.amount === 'number' ? rec.meta.amount : null;

  const log = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (activity.unit === 'min' && Platform.OS === 'ios') {
      Alert.prompt(
        activity.name,
        'How many minutes? (optional)',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Log',
            onPress: (v?: string) => {
              const n = Math.round(Number(v));
              logActivity(activity, v && n > 0 ? n : null);
            },
          },
        ],
        'plain-text',
        '',
        'number-pad',
      );
    } else logActivity(activity);
  };

  return (
    <View style={s.row}>
      <Pressable style={s.body} onPress={() => openEdit('activity', activity.id)} accessibilityRole="button">
        <Text style={s.name}>{activity.name}</Text>
        <Text style={s.sub}>{activity.unit === 'min' ? 'Minutes' : 'Times'}</Text>
      </Pressable>
      {rec ? (
        <Pressable onPress={() => unlogActivity(activity)} style={[s.logBtn, s.logBtnOn]} accessibilityRole="button">
          <Text style={[s.logText, s.logTextOn]}>✓ {minutes ? `${minutes} min` : 'Logged'}</Text>
        </Pressable>
      ) : (
        <Pressable onPress={log} style={s.logBtn} accessibilityRole="button">
          <Text style={s.logText}>Log</Text>
        </Pressable>
      )}
    </View>
  );
}

function AddMenu({ visible, onClose }: { visible: boolean; onClose(): void }) {
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const go = (fn: () => void) => {
    onClose();
    fn();
  };
  const options: { label: string; note: string; onPress(): void }[] = [
    { label: 'Item', note: 'Something to do: every day, some days, or once', onPress: () => openEdit('item') },
    { label: 'Activity', note: 'Something you log when you do it', onPress: () => openEdit('activity') },
    { label: 'Tempted?', note: 'Things you want to do less of', onPress: () => router.push('/tempted') },
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close">
        {/* Taps on the sheet itself shouldn't fall through to the backdrop. */}
        <Pressable style={[s.menu, { paddingBottom: insets.bottom + 12 }]} onPress={() => {}}>
          {options.map((o) => (
            <Pressable
              key={o.label}
              onPress={() => go(o.onPress)}
              style={({ pressed }) => [s.menuRow, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
            >
              <Text style={s.menuLabel}>{o.label}</Text>
              <Text style={s.menuNote}>{o.note}</Text>
            </Pressable>
          ))}
          <Pressable onPress={onClose} style={s.menuCancel} accessibilityRole="button">
            <Text style={s.menuCancelText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.background },
    content: { paddingHorizontal: 16, paddingTop: 8 },
    section: { fontSize: 13, fontWeight: '600', color: t.textMuted, marginTop: 20, marginBottom: 8 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.surface,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 8,
      gap: 12,
    },
    check: {
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 2,
      borderColor: t.dotEmpty,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkOn: { backgroundColor: t.accent, borderColor: t.accent },
    checkMark: { color: t.onAccent, fontSize: 16, fontWeight: '700' },
    body: { flex: 1, gap: 2 },
    name: { fontSize: 17, color: t.text, fontWeight: '500' },
    nameDone: { color: t.textMuted },
    sub: { fontSize: 13, color: t.textMuted },
    leftOff: { fontSize: 14, color: t.text, marginTop: 2 },
    logBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: t.muted },
    logBtnOn: { backgroundColor: t.accent },
    logText: { fontSize: 14, fontWeight: '600', color: t.text },
    logTextOn: { color: t.onAccent },
    empty: { alignItems: 'center', marginTop: 60, gap: 6 },
    emptyTitle: { fontSize: 20, fontWeight: '600', color: t.text },
    emptyText: { fontSize: 15, color: t.textMuted },
    scrim: { flex: 1, backgroundColor: t.scrim, justifyContent: 'flex-end' },
    menu: {
      backgroundColor: t.background,
      borderTopLeftRadius: 18,
      borderTopRightRadius: 18,
      paddingHorizontal: 16,
      paddingTop: 12,
      gap: 8,
    },
    menuRow: { backgroundColor: t.surface, borderRadius: 14, padding: 14, gap: 2 },
    menuLabel: { fontSize: 17, fontWeight: '600', color: t.text },
    menuNote: { fontSize: 13, color: t.textMuted },
    menuCancel: { alignItems: 'center', paddingVertical: 14 },
    menuCancelText: { fontSize: 16, fontWeight: '600', color: t.accent },
  });
