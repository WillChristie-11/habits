import React, { useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';
import type { Habit } from '../types';
import { useThemedStyles, type Theme } from '../theme';

/** How long a hold lifts a pill (like a home-screen icon). */
export const LIFT_MS = 400;
/** Moving less than this while lifted counts as "released without moving" → the menu. */
const MOVE_SLOP = 8;
const GAP = 8;

interface Props {
  activities: Habit[];
  renderPill(h: Habit, lifted: boolean): React.ReactNode;
  /** Tap: log it. */
  onTap(h: Habit): void;
  /** Held and released without moving. */
  onMenu(h: Habit): void;
  /** Dropped somewhere new: ids in their new order. */
  onReorder(ids: number[]): void;
}

/**
 * Activity pills in a horizontal row. Tap a pill to log it; hold it (0.4 s) and it lifts with a
 * haptic: drag to reorder, or let go without moving for its menu.
 */
export function PillBar({ activities, renderPill, onTap, onMenu, onReorder }: Props) {
  const s = useThemedStyles(makeStyles);
  const layouts = useRef<{ x: number; w: number }[]>([]);
  const [dx] = useState(() => new Animated.Value(0));
  const [drag, setDrag] = useState<{ from: number; to: number; w: number } | null>(null);
  const live = useRef<{ from: number; to: number; moved: boolean } | null>(null);
  const [scroll, setScroll] = useState(true);

  const begin = (i: number) => {
    live.current = { from: i, to: i, moved: false };
    dx.setValue(0);
    setDrag({ from: i, to: i, w: layouts.current[i]?.w ?? 0 });
    setScroll(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };
  const move = (i: number, tx: number) => {
    const d = live.current;
    if (!d) return;
    dx.setValue(tx);
    if (Math.abs(tx) > MOVE_SLOP) d.moved = true;
    const ls = layouts.current;
    const center = (ls[i]?.x ?? 0) + (ls[i]?.w ?? 0) / 2 + tx;
    let to = i;
    for (let j = 0; j < activities.length; j++) {
      const mid = (ls[j]?.x ?? 0) + (ls[j]?.w ?? 0) / 2;
      if (j < i && center < mid) to = Math.min(to, j);
      if (j > i && center > mid) to = Math.max(to, j);
    }
    if (d.to !== to) {
      d.to = to;
      setDrag({ from: i, to, w: ls[i]?.w ?? 0 });
      Haptics.selectionAsync().catch(() => {});
    }
  };
  const end = () => {
    const d = live.current;
    if (!d) return; // a tap or a scroll, never lifted
    live.current = null;
    dx.setValue(0);
    setDrag(null);
    setScroll(true);
    if (!d.moved) return onMenu(activities[d.from]);
    if (d.from === d.to) return;
    const next = [...activities];
    const [moved] = next.splice(d.from, 1);
    next.splice(d.to, 0, moved);
    onReorder(next.map((h) => h.id));
  };

  return (
    <ScrollView
      horizontal
      scrollEnabled={scroll}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.row}
      style={{ flex: 1 }}
    >
      {activities.map((h, i) => {
        let shift = 0;
        if (drag && i !== drag.from) {
          if (drag.from < i && i <= drag.to) shift = -(drag.w + GAP);
          else if (drag.to <= i && i < drag.from) shift = drag.w + GAP;
        }
        const lifted = drag?.from === i;
        return (
          <Pill
            key={h.id}
            onTap={() => onTap(h)}
            onBegin={() => begin(i)}
            onMove={(tx) => move(i, tx)}
            onEnd={end}
            onLayout={(x, w) => (layouts.current[i] = { x, w })}
            style={
              lifted
                ? [{ transform: [{ translateX: dx }, { scale: 1.08 }], zIndex: 10 }, s.lifted]
                : { transform: [{ translateX: shift }] }
            }
          >
            {renderPill(h, lifted)}
          </Pill>
        );
      })}
    </ScrollView>
  );
}

function Pill({
  onTap,
  onBegin,
  onMove,
  onEnd,
  onLayout,
  style,
  children,
}: {
  onTap(): void;
  onBegin(): void;
  onMove(tx: number): void;
  onEnd(): void;
  onLayout(x: number, w: number): void;
  style: React.ComponentProps<typeof Animated.View>['style'];
  children: React.ReactNode;
}) {
  // A hold wins over a tap: the tap only fires if the finger lifts before the hold does.
  const hold = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: LIFT_MS,
    onActivate: onBegin,
    onUpdate: (e) => onMove(e.translationX),
    onFinalize: onEnd,
  });
  const tap = useTapGesture({ runOnJS: true, maxDuration: LIFT_MS, onActivate: onTap });
  const gesture = useExclusiveGestures(hold, tap);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View onLayout={(e) => onLayout(e.nativeEvent.layout.x, e.nativeEvent.layout.width)} style={style}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: { gap: GAP, alignItems: 'center', paddingRight: 4, paddingVertical: 6 },
    lifted: {
      borderRadius: 24,
      shadowColor: t.shadow,
      shadowOpacity: 0.2,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
    },
  });
