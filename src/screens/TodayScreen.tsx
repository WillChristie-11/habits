import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { FadeIn, FadeOutDown, LinearTransition } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { useStore } from '../store';
import {
  activitiesOf,
  activitySlot,
  daysLabel,
  doneSummary,
  REPEAT_LABEL_SHORT,
  timeState,
  todayLayout,
  type DoneEntry,
} from '../lib/items';
import { formatTime, fromKey } from '../lib/dates';
import { Text, TextInput } from '../components/Text';
import { CheckCircle } from '../components/CheckCircle';
import { SwipeRow } from '../components/SwipeRow';
import { ReorderList } from '../components/ReorderList';
import type { Habit } from '../types';
import { useTheme, useThemedStyles, type Theme, type Tint } from '../theme';

const openEdit = (id?: number) => router.push({ pathname: '/edit', params: id != null ? { id: String(id) } : {} });

/** How long the "Left off at…" prompt stays if you don't touch it. */
const LEFT_OFF_MS = 8000;

/**
 * Today: starred tiles, then one list of everything else in your order (anything due within the
 * hour floats up), then what's done. Activities sit in a chip bar by the ＋; swipe up for Weeks.
 */
export function TodayScreen() {
  const insets = useSafeAreaInsets();
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { habits, done, today, now, starredToday, toggleDone, setStar, removeHabit, reorder } = useStore();
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [leftOffFor, setLeftOffFor] = useState<Habit | null>(null);
  const closeLeftOff = useCallback(() => setLeftOffFor(null), []);
  const { width } = useWindowDimensions();

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const layout = useMemo(
    () => todayLayout(habits, done, starredToday, today, nowMin),
    [habits, done, starredToday, today, nowMin],
  );
  const dateLine = fromKey(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const allDone = layout.total > 0 && layout.doneCount === layout.total;
  const nothing = layout.total === 0 && layout.done.length === 0;

  const check = (h: Habit) => {
    toggleDone(h);
    if (h.tough) setLeftOffFor(h);
  };
  const star = (h: Habit) => setStar(h.id, !starredToday.has(h.id));
  const tileWidth = (width - 32 - 12) / 2;

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <ScrollView scrollEnabled={scrollEnabled} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Text style={s.date}>{dateLine}</Text>
        <View style={s.titleRow}>
          <Text style={s.title}>Today</Text>
          {layout.total > 0 && (
            <Text style={s.count}>
              {layout.doneCount} of {layout.total} done
            </Text>
          )}
          <Pressable
            onPress={() => router.push('/settings')}
            hitSlop={12}
            style={({ pressed }) => [s.gear, pressed && { opacity: 0.5 }]}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <SymbolView
              name="gearshape"
              size={22}
              tintColor={t.muted}
              fallback={<Text style={{ color: t.muted, fontSize: 20 }}>⚙︎</Text>}
            />
          </Pressable>
        </View>

        {nothing && (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>Nothing here yet.</Text>
            <Text style={s.emptyText}>Tap ＋ to add something to do.</Text>
          </View>
        )}

        {layout.starred.length > 0 && (
          <>
            <View style={s.sectionRow}>
              <Text style={[s.sectionStar, { color: t.star }]}>★</Text>
              <Text style={s.section}>Starred</Text>
            </View>
            <View style={s.tiles}>
              {layout.starred.map((h) => (
                <Reanimated.View
                  key={h.id}
                  entering={FadeIn.duration(220)}
                  exiting={FadeOutDown.duration(260)}
                  layout={LinearTransition.duration(260)}
                  style={{ width: tileWidth }}
                >
                  <SwipeRow name={h.name} starred onStar={() => star(h)} radius={22}>
                    <Tile item={h} tint={h.tough ? t.sand : t.lavender} onCheck={() => check(h)} />
                  </SwipeRow>
                </Reanimated.View>
              ))}
            </View>
          </>
        )}

        {allDone && (
          <Reanimated.View entering={FadeIn.duration(300)}>
            <Text style={s.allDone}>All done for today.</Text>
          </Reanimated.View>
        )}

        {(layout.list.length > 0 || layout.done.length > 0) && (
          <Reanimated.View layout={LinearTransition.duration(260)} style={s.card}>
            <ReorderList
              items={layout.list}
              keyOf={(h) => h.id}
              setScrollEnabled={setScrollEnabled}
              onReorder={(ids) => {
                // Everything not in the list (starred, done, other days' items) keeps its order after it.
                const rest = habits.filter((h) => !ids.includes(h.id)).sort((a, b) => a.order - b.order);
                reorder([...ids, ...rest.map((h) => h.id)]);
              }}
              renderItem={(h, i) => (
                <SwipeRow name={h.name} starred={false} onStar={() => star(h)} onDelete={() => removeHabit(h.id)}>
                  <ItemRow item={h} nowMin={nowMin} first={i === 0} onCheck={() => check(h)} />
                </SwipeRow>
              )}
            />
            {layout.done.length > 0 && <DoneRow entries={layout.done} divider={layout.list.length > 0} />}
          </Reanimated.View>
        )}
        <View style={{ height: insets.bottom + 140 }} />
      </ScrollView>

      <BottomBar bottom={insets.bottom} />
      {leftOffFor && <LeftOffPrompt key={leftOffFor.id} item={leftOffFor} onClose={closeLeftOff} />}
    </View>
  );
}

function Tile({ item, tint, onCheck }: { item: Habit; tint: Tint; onCheck(): void }) {
  const s = useThemedStyles(makeStyles);
  const label = [
    item.tough ? 'Tough' : null,
    item.repeat ? (REPEAT_LABEL_SHORT[item.repeat] ?? daysLabel(item)) : null,
    item.scheduled_time ? formatTime(item.scheduled_time) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      onPress={() => openEdit(item.id)}
      style={[s.tile, { backgroundColor: tint.bg }]}
      accessibilityRole="button"
    >
      <View style={s.tileTop}>
        <CheckCircle
          checked={false}
          onToggle={onCheck}
          label={item.name}
          ring={tint.strong}
          fill={tint.strong}
          size={30}
        />
        {!!label && (
          <Text style={[s.tileLabel, { color: tint.strong }]} numberOfLines={1}>
            {label}
          </Text>
        )}
      </View>
      <Text style={[s.tileName, { color: tint.ink }]}>{item.name}</Text>
      {!!item.why && <Text style={[s.tileWhy, { color: tint.strong }]}>{item.why}</Text>}
      {item.tough && !!item.left_off && (
        <Text style={[s.tileLeftOff, { color: tint.strong }]}>Left off: {item.left_off}</Text>
      )}
    </Pressable>
  );
}

function ItemRow({ item, nowMin, first, onCheck }: { item: Habit; nowMin: number; first: boolean; onCheck(): void }) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const time = timeState(item.scheduled_time, nowMin);
  const soon = time?.kind === 'soon';
  const lineColor = soon ? t.sage : time?.kind === 'past' ? t.clay : t.muted;
  return (
    <Pressable
      onPress={() => openEdit(item.id)}
      style={[s.row, { backgroundColor: soon ? t.soonTint : t.card }, !first && s.rowDivider]}
      accessibilityRole="button"
    >
      <CheckCircle checked={false} onToggle={onCheck} label={item.name} />
      <View style={s.rowBody}>
        <Text style={s.rowName}>{item.name}</Text>
        {time && (
          <Text style={[s.rowTime, { color: lineColor }, time.kind !== 'later' && s.rowTimeStrong]}>
            {soon ? '● ' : ''}
            {time.label}
          </Text>
        )}
      </View>
      {item.repeat !== 'once' && (
        <SymbolView
          name="arrow.triangle.2.circlepath"
          size={17}
          tintColor={t.muted}
          fallback={<Text style={{ color: t.muted, fontSize: 16 }}>↻</Text>}
        />
      )}
    </Pressable>
  );
}

/** "Done  Meditate, Walk, Run +1 ›" — tap to see everything done today, each undoable. */
function DoneRow({ entries, divider }: { entries: DoneEntry[]; divider: boolean }) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { toggleDone, unlogActivity } = useStore();
  const [open, setOpen] = useState(false);
  return (
    <View style={divider && s.rowDivider}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={s.row}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <View style={[s.doneDot, { backgroundColor: t.sage }]}>
          <Text style={[s.doneMark, { color: t.onColor }]}>✓</Text>
        </View>
        <Text style={s.doneLabel}>Done</Text>
        <Text style={s.doneSummary} numberOfLines={1}>
          {doneSummary(entries)}
        </Text>
        <Text style={[s.chevron, open && { transform: [{ rotate: '90deg' }] }]}>›</Text>
      </Pressable>
      {open &&
        entries.map((e) => (
          <Reanimated.View key={e.habit.id} entering={FadeIn.duration(200)} style={[s.doneItem, s.rowDivider]}>
            <View style={{ flex: 1 }}>
              <Text style={s.doneName}>{e.habit.name}</Text>
              <Text style={s.doneTime}>
                {new Date(e.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                {e.minutes ? ` · ${e.minutes} min` : ''}
                {e.habit.kind === 'activity' ? ' · logged' : ''}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                if (e.habit.kind === 'activity') unlogActivity(e.habit);
                else toggleDone(e.habit);
              }}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Undo ${e.habit.name}`}
            >
              <Text style={s.undo}>Undo</Text>
            </Pressable>
          </Reanimated.View>
        ))}
    </View>
  );
}

/** Activity chips and the ＋; swipe up here for Weeks. */
function BottomBar({ bottom }: { bottom: number }) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { habits, done, today, logActivity, unlogActivity } = useStore();
  const activities = activitiesOf(habits);
  const pull = useRef(0);
  const swipeUp = usePanGesture({
    runOnJS: true,
    activeOffsetY: -12,
    failOffsetX: [-20, 20],
    onUpdate: (e) => {
      pull.current = e.translationY;
    },
    onFinalize: () => {
      if (pull.current < -40) router.push('/weeks');
      pull.current = 0;
    },
  });

  const log = (h: Habit) => {
    if (done.get(h.id)?.has(today)) {
      Alert.alert(`${h.name} is logged today`, undefined, [
        { text: 'Keep', style: 'cancel' },
        { text: 'Undo', style: 'destructive', onPress: () => unlogActivity(h) },
      ]);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (h.unit === 'min' && Platform.OS === 'ios') {
      Alert.prompt(
        h.name,
        'How many minutes? (optional)',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Log',
            onPress: (v?: string) => {
              const n = Math.round(Number(v));
              logActivity(h, v && n > 0 ? n : null);
            },
          },
        ],
        'plain-text',
        '',
        'number-pad',
      );
    } else logActivity(h);
  };

  return (
    <GestureDetector gesture={swipeUp}>
      <View style={[s.bottom, { paddingBottom: bottom + 6 }]}>
        <View style={s.bar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chips}
            style={{ flex: 1 }}
          >
            {activities.map((h) => {
              const c = t.activity[activitySlot(h, activities) % t.activity.length];
              const logged = done.get(h.id)?.has(today);
              return (
                <Pressable
                  key={h.id}
                  onPress={() => log(h)}
                  onLongPress={() => openEdit(h.id)}
                  style={({ pressed }) => [s.chip, { backgroundColor: c.bg }, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel={logged ? `${h.name}, logged today` : `Log ${h.name}`}
                >
                  <Text style={[s.chipText, { color: c.ink }]}>
                    {logged ? '✓ ' : ''}
                    {h.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              openEdit();
            }}
            style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.94 }] }]}
            accessibilityRole="button"
            accessibilityLabel="Add an item or activity"
          >
            <Text style={s.fabPlus}>＋</Text>
          </Pressable>
        </View>
        <Pressable onPress={() => router.push('/weeks')} accessibilityRole="button">
          <Text style={s.weeksHint}>Swipe up for weeks</Text>
        </Pressable>
      </View>
    </GestureDetector>
  );
}

/** After checking off a tough item: one optional line, gone on its own unless you start typing. */
function LeftOffPrompt({ item, onClose }: { item: Habit; onClose(): void }) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { setLeftOff } = useStore();
  const [text, setText] = useState(item.left_off ?? '');
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) return;
    const id = setTimeout(onClose, LEFT_OFF_MS);
    return () => clearTimeout(id);
  }, [touched, onClose]);
  const save = () => {
    if (text.trim() !== (item.left_off ?? '')) setLeftOff(item, text);
    onClose();
  };
  return (
    <Reanimated.View entering={FadeIn.duration(220)} exiting={FadeOutDown.duration(220)} style={s.prompt}>
      <Text style={s.promptTitle}>{item.name}: left off at…</Text>
      <View style={s.promptRow}>
        <TextInput
          value={text}
          onChangeText={setText}
          onFocus={() => setTouched(true)}
          onSubmitEditing={save}
          placeholder="Optional"
          placeholderTextColor={t.muted}
          keyboardAppearance={t.dark ? 'dark' : 'light'}
          returnKeyType="done"
          style={s.promptInput}
        />
        <Pressable onPress={touched ? save : onClose} hitSlop={10} accessibilityRole="button">
          <Text style={s.promptBtn}>{touched ? 'Save' : 'Skip'}</Text>
        </Pressable>
      </View>
    </Reanimated.View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    content: { paddingHorizontal: 16, paddingTop: 28 },
    date: { fontSize: 15, color: t.muted, marginLeft: 4 },
    titleRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2, marginBottom: 8, paddingLeft: 4 },
    title: { fontSize: 40, fontWeight: '600', color: t.text, letterSpacing: -0.8, flex: 1 },
    count: { fontSize: 15, color: t.muted, marginRight: 14, fontVariant: ['tabular-nums'] },
    gear: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
    sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18, marginBottom: 12, marginLeft: 4 },
    sectionStar: { fontSize: 14 },
    section: { fontSize: 15, fontWeight: '600', color: t.muted },
    tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    tile: { borderRadius: 22, padding: 16, minHeight: 150, gap: 4 },
    tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8 },
    tileLabel: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
    tileName: { fontSize: 18, fontWeight: '600' },
    tileWhy: { fontSize: 13.5, lineHeight: 18, opacity: 0.9 },
    tileLeftOff: { fontSize: 13, marginTop: 8 },
    allDone: { fontSize: 17, color: t.muted, textAlign: 'center', marginTop: 28, marginBottom: 12 },
    card: { backgroundColor: t.card, borderRadius: 22, overflow: 'hidden', marginTop: 16 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 15,
      gap: 14,
      minHeight: 60,
    },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
    rowBody: { flex: 1, gap: 2 },
    rowName: { fontSize: 17, color: t.text },
    rowTime: { fontSize: 14, fontVariant: ['tabular-nums'] },
    rowTimeStrong: { fontWeight: '600' },
    doneDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    doneMark: { fontSize: 15, fontWeight: '700' },
    doneLabel: { fontSize: 17, color: t.muted },
    doneSummary: { flex: 1, fontSize: 15, color: t.muted, textAlign: 'right' },
    chevron: { fontSize: 22, color: t.muted, marginLeft: 2, marginTop: -2 },
    doneItem: { flexDirection: 'row', alignItems: 'center', paddingLeft: 58, paddingRight: 16, paddingVertical: 11 },
    doneName: { fontSize: 16, color: t.text },
    doneTime: { fontSize: 13, color: t.muted, fontVariant: ['tabular-nums'] },
    undo: { fontSize: 15, fontWeight: '600', color: t.clay },
    empty: { alignItems: 'center', marginTop: 80, gap: 6 },
    emptyTitle: { fontSize: 20, fontWeight: '600', color: t.text },
    emptyText: { fontSize: 15, color: t.muted },
    bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.bg, paddingTop: 10 },
    bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 },
    chips: { gap: 8, alignItems: 'center', paddingRight: 4 },
    chip: { paddingHorizontal: 18, height: 44, borderRadius: 22, justifyContent: 'center' },
    chipText: { fontSize: 16, fontWeight: '600' },
    fab: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: t.clay,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: t.shadow,
      shadowOpacity: 0.18,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
    },
    fabPlus: { color: '#FFFFFF', fontSize: 28, fontWeight: '500', marginTop: -2 },
    weeksHint: { fontSize: 13, color: t.muted, textAlign: 'center', marginTop: 10 },
    prompt: {
      position: 'absolute',
      left: 16,
      right: 16,
      bottom: 150,
      backgroundColor: t.card,
      borderRadius: 18,
      padding: 14,
      gap: 8,
      shadowColor: t.shadow,
      shadowOpacity: 0.18,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
    },
    promptTitle: { fontSize: 14, fontWeight: '600', color: t.sand.strong },
    promptRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    promptInput: { flex: 1, fontSize: 16, color: t.text, paddingVertical: 6 },
    promptBtn: { fontSize: 15, fontWeight: '600', color: t.sage },
  });
