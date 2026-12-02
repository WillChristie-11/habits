import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { FadeIn, FadeInDown, FadeOutDown, LinearTransition } from 'react-native-reanimated';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { ActivityDock } from '../components/ActivityDock';
import { Sheet } from '../components/Sheet';
import { useStore } from '../store';
import { doneSummary, timeState, todayLayout, type DoneEntry } from '../lib/items';
import { formatTime, fromKey } from '../lib/dates';
import { Text, TextInput } from '../components/Text';
import { CheckCircle } from '../components/CheckCircle';
import { SwipeRow } from '../components/SwipeRow';
import { ReorderList } from '../components/ReorderList';
import { StarButton } from '../components/StarButton';
import type { Habit } from '../types';
import { useTheme, useThemedStyles, type Theme, type Tint } from '../theme';

const openEdit = (id?: number, kind?: 'item' | 'activity') =>
  router.push({ pathname: '/edit', params: id != null ? { id: String(id) } : kind ? { kind } : {} });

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
  const { habits, done, rolled, today, now, starredToday, toggleDone, setStar, removeHabit, reorder, settings } =
    useStore();
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [leftOffFor, setLeftOffFor] = useState<Habit | null>(null);
  const closeLeftOff = useCallback(() => setLeftOffFor(null), []);
  const [addMenu, setAddMenu] = useState(false);
  const { width } = useWindowDimensions();

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const layout = useMemo(
    () => todayLayout(habits, done, starredToday, today, nowMin, rolled.get(today)),
    [habits, done, starredToday, today, nowMin, rolled],
  );
  const dateLine = fromKey(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const allDone = layout.total > 0 && layout.doneCount === layout.total;
  const nothing = layout.total === 0 && layout.done.length === 0;

  const check = (h: Habit) => {
    toggleDone(h);
    if (h.tough) setLeftOffFor(h);
  };
  // Starring from the list: mark the row to leave upward, then star it on the next frame, so it
  // rises out of the list as its tile fades in above.
  const [leavingUp, setLeavingUp] = useState<Set<number>>(() => new Set());
  const star = (h: Habit) => {
    const on = !starredToday.has(h.id);
    if (!on) return setStar(h.id, false);
    setLeavingUp((cur) => new Set(cur).add(h.id));
    requestAnimationFrame(() => setStar(h.id, true));
    setTimeout(
      () =>
        setLeavingUp((cur) => {
          const next = new Set(cur);
          next.delete(h.id);
          return next;
        }),
      600,
    );
  };
  // One starred item: full width. Two or more: rows of two.
  const tileWidth = layout.starred.length === 1 ? width - 32 : (width - 32 - 12) / 2;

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
                  entering={FadeInDown.duration(280)}
                  exiting={FadeOutDown.duration(260)}
                  layout={LinearTransition.duration(260)}
                  style={{ width: tileWidth }}
                >
                  <SwipeRow name={h.name} starred onStar={() => star(h)} radius={22}>
                    <Tile
                      item={h}
                      tint={h.tough ? t.sand : t.lavender}
                      onCheck={() => check(h)}
                      onUnstar={() => star(h)}
                    />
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
              leavingUp={leavingUp}
              onReorder={(ids) => {
                // Everything not in the list (starred, done, other days' items) keeps its order after it.
                const rest = habits.filter((h) => !ids.includes(h.id)).sort((a, b) => a.order - b.order);
                reorder([...ids, ...rest.map((h) => h.id)]);
              }}
              renderItem={(h, i) => (
                <SwipeRow name={h.name} starred={false} onStar={() => star(h)} onDelete={() => removeHabit(h.id)}>
                  <ItemRow item={h} nowMin={nowMin} first={i === 0} onCheck={() => check(h)} onStar={() => star(h)} />
                </SwipeRow>
              )}
            />
            {layout.done.length > 0 && <DoneRow entries={layout.done} divider={layout.list.length > 0} />}
          </Reanimated.View>
        )}
        <View style={{ height: insets.bottom + 140 }} />
      </ScrollView>

      <ActivityDock bottom={insets.bottom} onAdd={() => setAddMenu(true)} />
      <Sheet
        visible={addMenu}
        onClose={() => setAddMenu(false)}
        options={[
          { label: 'New item', note: 'Once, daily, or on some days', onPress: () => openEdit(undefined, 'item') },
          {
            label: 'New activity',
            note: 'Something you log when you do it',
            onPress: () => openEdit(undefined, 'activity'),
          },
          // Tempted? is off unless switched back on in Settings.
          ...(settings.showTempted
            ? [{ label: 'Tempted?', note: 'Things you want to do less of', onPress: () => router.push('/tempted') }]
            : []),
        ]}
      />
      {leftOffFor && <LeftOffPrompt key={leftOffFor.id} item={leftOffFor} onClose={closeLeftOff} />}
    </View>
  );
}

/**
 * A starred item: check, name (with ↻ if it repeats), today's time, why and, for tough items,
 * where you left off. Never weekdays: the full schedule is in the edit sheet.
 */
function Tile({ item, tint, onCheck, onUnstar }: { item: Habit; tint: Tint; onCheck(): void; onUnstar(): void }) {
  const s = useThemedStyles(makeStyles);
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
        <View style={{ flex: 1 }} />
        <View style={s.tileStar}>
          <StarButton on onPress={onUnstar} label={item.name} />
        </View>
      </View>
      <View style={s.tileNameRow}>
        <Text style={[s.tileName, { color: tint.ink }]} numberOfLines={2}>
          {item.name}
        </Text>
        {item.repeat !== 'once' && <Text style={[s.tileRepeat, { color: tint.strong }]}>↻</Text>}
      </View>
      {!!item.scheduled_time && (
        <Text style={[s.tileTime, { color: tint.strong }]}>{formatTime(item.scheduled_time)}</Text>
      )}
      {!!item.why && (
        <Text style={[s.tileWhy, { color: tint.strong }]} numberOfLines={2}>
          {item.why}
        </Text>
      )}
      {item.tough && !!item.left_off && (
        <Text style={[s.tileLeftOff, { color: tint.strong }]} numberOfLines={2}>
          Left off: {item.left_off}
        </Text>
      )}
    </Pressable>
  );
}

function ItemRow({
  item,
  nowMin,
  first,
  onCheck,
  onStar,
}: {
  item: Habit;
  nowMin: number;
  first: boolean;
  onCheck(): void;
  onStar(): void;
}) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const time = timeState(item.scheduled_time, nowMin);
  const soon = time?.kind === 'soon';
  const lineColor = soon ? t.sage : time?.kind === 'past' ? t.clay : t.muted;
  return (
    <Pressable
      onPress={() => openEdit(item.id)}
      style={[s.row, s.rowWithStar, { backgroundColor: soon ? t.soonTint : t.card }, !first && s.rowDivider]}
      accessibilityRole="button"
    >
      <CheckCircle checked={false} onToggle={onCheck} label={item.name} />
      <View style={s.rowBody}>
        <View style={s.nameLine}>
          <Text style={s.rowName}>{item.name}</Text>
          {item.repeat !== 'once' && (
            <SymbolView
              name="arrow.triangle.2.circlepath"
              size={12}
              tintColor={t.muted}
              accessibilityLabel="Repeats"
              fallback={<Text style={{ color: t.muted, fontSize: 12 }}>↻</Text>}
            />
          )}
        </View>
        {time && (
          <Text style={[s.rowTime, { color: lineColor }, time.kind !== 'later' && s.rowTimeStrong]}>
            {soon ? '● ' : ''}
            {time.label}
          </Text>
        )}
      </View>
      <StarButton on={false} onPress={onStar} label={item.name} />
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
    tileTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
    tileNameRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
    tileRepeat: { fontSize: 14, fontWeight: '400', marginTop: 4 },
    tileTime: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
    // The star sits in the corner; its 44 pt target reaches into the tile's padding.
    tileStar: { marginRight: -12, marginVertical: -8 },
    tileName: { fontSize: 18, fontWeight: '600', flexShrink: 1 },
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
    // The star's 44 pt target runs to the card's right edge.
    rowWithStar: { paddingRight: 4 },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.line },
    rowBody: { flex: 1, gap: 2 },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    rowName: { fontSize: 17, color: t.text, flexShrink: 1 },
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
