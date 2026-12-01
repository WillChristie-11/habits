import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOutDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useStore } from '../store';
import { activitiesOf, activityTint } from '../lib/items';
import { addDays } from '../lib/dates';
import { Text } from './Text';
import { Sheet } from './Sheet';
import { TimeField } from './TimeField';
import { Button } from './ui';
import type { Habit } from '../types';
import { useTheme, useThemedStyles, type Theme } from '../theme';

/** How long the "Logged Run · Undo" bar stays (longer when it also asks how long). */
const BAR_MS = 5000;
const BAR_WITH_MINUTES_MS = 8000;
const MINUTE_CHOICES = [10, 15, 20, 30, 45, 60];

interface Logged {
  habit: Habit;
  date: string;
  /** "Logged" or e.g. "Already logged today" */
  text: string;
  askMinutes: boolean;
  key: number;
}

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/**
 * The bar pinned to the bottom of Today: one tinted pill per activity (tap = log now, hold for
 * more), then the ＋. Swipe up on it for Weeks.
 */
export function ActivityDock({ bottom, onAdd }: { bottom: number; onAdd(): void }) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { habits, done, today, logActivity, unlogActivity, removeHabit } = useStore();
  const activities = activitiesOf(habits);
  const [bar, setBar] = useState<Logged | null>(null);
  const [pop, setPop] = useState<{ id: number; key: number } | null>(null);
  const [menuFor, setMenuFor] = useState<Habit | null>(null);
  const [earlierFor, setEarlierFor] = useState<Habit | null>(null);
  const keyRef = useRef(0);
  const closeBar = useCallback(() => setBar(null), []);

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

  const show = (habit: Habit, date: string, text: string, askMinutes: boolean) =>
    setBar({ habit, date, text, askMinutes, key: ++keyRef.current });

  const log = async (h: Habit, opts: { date?: string; at?: Date } = {}) => {
    const date = opts.date ?? today;
    const ok = await logActivity(h, opts);
    if (!ok) {
      Haptics.selectionAsync().catch(() => {});
      show(h, date, date === today ? `${h.name} is already logged today` : `${h.name} is already logged then`, false);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (date === today) setPop({ id: h.id, key: ++keyRef.current });
    const when = date === today ? '' : ' yesterday';
    show(h, date, `Logged ${h.name}${when}`, h.unit === 'min');
  };

  const remove = (h: Habit) =>
    Alert.alert(`Remove ${h.name}?`, 'Its history will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeHabit(h.id) },
    ]);

  return (
    <>
      {bar && <LogBar key={bar.key} bar={bar} onClose={closeBar} onUndo={() => unlogActivity(bar.habit, bar.date)} />}
      <GestureDetector gesture={swipeUp}>
        <View style={[s.dock, { paddingBottom: bottom + 6 }]}>
          <View style={s.row}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.pills}
              style={{ flex: 1 }}
            >
              {activities.map((h) => {
                const c = t.activity[activityTint(h, activities)];
                const logged = done.get(h.id)?.has(today);
                return (
                  <Pressable
                    key={h.id}
                    onPress={() => log(h)}
                    onLongPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      setMenuFor(h);
                    }}
                    style={({ pressed }) => [s.pill, { backgroundColor: c.bg }, pressed && { opacity: 0.75 }]}
                    accessibilityRole="button"
                    accessibilityLabel={logged ? `${h.name}, logged today` : `Log ${h.name}`}
                    accessibilityHint="Hold for more"
                  >
                    <Text style={[s.pillText, { color: c.ink }]}>{h.name}</Text>
                    {pop?.id === h.id && <PlusOne key={pop.key} color={c.ink} />}
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onAdd();
              }}
              style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.94 }] }]}
              accessibilityRole="button"
              accessibilityLabel="Add: new item, new activity, or Tempted?"
            >
              <Text style={s.fabPlus}>＋</Text>
            </Pressable>
          </View>
          <Pressable onPress={() => router.push('/weeks')} accessibilityRole="button">
            <Text style={s.hint}>Swipe up for weeks</Text>
          </Pressable>
        </View>
      </GestureDetector>

      <Sheet
        visible={!!menuFor}
        onClose={() => setMenuFor(null)}
        title={menuFor?.name}
        options={
          menuFor
            ? [
                { label: 'Log earlier today', onPress: () => setEarlierFor(menuFor) },
                {
                  label: 'Log yesterday',
                  onPress: () => {
                    const at = new Date();
                    at.setDate(at.getDate() - 1);
                    log(menuFor, { date: addDays(today, -1), at });
                  },
                },
                {
                  label: 'Edit',
                  onPress: () => router.push({ pathname: '/edit', params: { id: String(menuFor.id) } }),
                },
                { label: 'Remove', destructive: true, onPress: () => remove(menuFor) },
              ]
            : []
        }
      />
      <EarlierSheet habit={earlierFor} onClose={() => setEarlierFor(null)} onLog={(h, at) => log(h, { at })} />
    </>
  );
}

/** A small "+1" that floats up off the pill and fades. */
function PlusOne({ color }: { color: string }) {
  const s = useThemedStyles(makeStyles);
  const lift = useSharedValue(0);
  useEffect(() => {
    lift.set(withTiming(1, { duration: 750 }));
  }, [lift]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - lift.value,
    transform: [{ translateY: 4 - 8 * lift.value }],
  }));
  return (
    <Animated.View pointerEvents="none" style={[s.plusOne, style]}>
      <Text style={[s.plusOneText, { color }]}>+1</Text>
    </Animated.View>
  );
}

/** "Logged Run · Undo" for 5 s; for minute activities also a quick "How long?". */
function LogBar({ bar, onClose, onUndo }: { bar: Logged; onClose(): void; onUndo(): void }) {
  const s = useThemedStyles(makeStyles);
  const { setActivityMinutes } = useStore();
  const [picked, setPicked] = useState<number | null>(null);
  const undoable = bar.text.startsWith('Logged');
  useEffect(() => {
    const id = setTimeout(onClose, bar.askMinutes ? BAR_WITH_MINUTES_MS : BAR_MS);
    return () => clearTimeout(id);
  }, [bar, onClose]);
  return (
    <Animated.View entering={FadeIn.duration(180)} exiting={FadeOutDown.duration(180)} style={s.bar}>
      <View style={s.barRow}>
        <Text style={s.barText} numberOfLines={1}>
          {bar.text}
        </Text>
        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onUndo();
            onClose();
          }}
          hitSlop={10}
          accessibilityRole="button"
        >
          <Text style={s.barUndo}>Undo</Text>
        </Pressable>
      </View>
      {bar.askMinutes && undoable && (
        <View style={s.minutes}>
          <Text style={s.minutesLabel}>How long?</Text>
          {MINUTE_CHOICES.map((m) => (
            <Pressable
              key={m}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setPicked(m);
                setActivityMinutes(bar.habit, bar.date, m);
                setTimeout(onClose, 450);
              }}
              style={[s.minute, picked === m && s.minuteOn]}
              accessibilityRole="button"
              accessibilityLabel={`${m} minutes`}
            >
              <Text style={[s.minuteText, picked === m && s.minuteTextOn]}>{m}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </Animated.View>
  );
}

/** Log earlier today: pick the time. */
function EarlierSheet({
  habit,
  onClose,
  onLog,
}: {
  habit: Habit | null;
  onClose(): void;
  onLog(h: Habit, at: Date): void;
}) {
  const s = useThemedStyles(makeStyles);
  const [time, setTime] = useState(() => {
    const d = new Date(Date.now() - 60 * 60_000);
    d.setMinutes(Math.floor(d.getMinutes() / 5) * 5);
    return hm(d);
  });
  return (
    <Sheet visible={!!habit} onClose={onClose} title={habit ? `Log ${habit.name} earlier today` : undefined}>
      <View style={s.earlier}>
        <Text style={s.earlierLabel}>At</Text>
        <TimeField value={time} onChange={setTime} />
      </View>
      <Button
        title="Log"
        onPress={() => {
          if (!habit) return;
          const [h, m] = time.split(':').map(Number);
          const at = new Date();
          at.setHours(h, m, 0, 0);
          onClose();
          onLog(habit, at > new Date() ? new Date() : at); // never in the future
        }}
      />
    </Sheet>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    dock: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.bg, paddingTop: 10 },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10 },
    pills: { gap: 8, alignItems: 'center', paddingRight: 4 },
    pill: { paddingHorizontal: 20, height: 48, borderRadius: 24, justifyContent: 'center' },
    pillText: { fontSize: 16, fontWeight: '600' },
    plusOne: { position: 'absolute', top: 3, right: 9 },
    plusOneText: { fontSize: 12, fontWeight: '700' },
    fab: {
      width: 58,
      height: 58,
      borderRadius: 29,
      backgroundColor: t.clay,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: t.shadow,
      shadowOpacity: 0.18,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
    },
    fabPlus: { color: '#FFFFFF', fontSize: 28, fontWeight: '500', marginTop: -2 },
    hint: { fontSize: 13, color: t.muted, textAlign: 'center', marginTop: 10 },
    bar: {
      position: 'absolute',
      left: 16,
      right: 16,
      bottom: 150,
      backgroundColor: t.toast.bg,
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 12,
      gap: 10,
      zIndex: 5,
      shadowColor: t.shadow,
      shadowOpacity: 0.2,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 6 },
    },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    barText: { flex: 1, fontSize: 15, color: t.toast.text, fontWeight: '500' },
    barUndo: { fontSize: 15, fontWeight: '700', color: t.toast.action },
    minutes: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    minutesLabel: { fontSize: 14, color: t.toast.text, opacity: 0.75, marginRight: 4 },
    minute: {
      minWidth: 34,
      height: 30,
      borderRadius: 15,
      paddingHorizontal: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.toast.chip,
    },
    minuteOn: { backgroundColor: t.sage },
    minuteText: { fontSize: 14, fontWeight: '600', color: t.toast.text, fontVariant: ['tabular-nums'] },
    minuteTextOn: { color: t.onColor },
    earlier: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: t.card,
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 10,
      marginBottom: 4,
    },
    earlierLabel: { fontSize: 17, color: t.text },
  });
