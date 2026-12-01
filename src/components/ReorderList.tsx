import React, { useRef, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import Reanimated, { FadeIn, FadeOutDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';
import { useThemedStyles, type Theme } from '../theme';

interface Props<T> {
  items: T[];
  keyOf(item: T): number;
  renderItem(item: T, index: number): React.ReactNode;
  /** The keys in their new order, after a drop. */
  onReorder(keys: number[]): void;
  setScrollEnabled(v: boolean): void;
  /** Rows leaving upward (just starred: they rise into the tiles); the rest fade down into Done. */
  leavingUp?: Set<number>;
}

/**
 * Hold a row, then drag to reorder. Rows that leave fade down (checked off) or up (starred), and
 * the rest glide into place.
 */
export function ReorderList<T>({ items, keyOf, renderItem, onReorder, setScrollEnabled, leavingUp }: Props<T>) {
  const s = useThemedStyles(makeStyles);
  const heights = useRef<number[]>([]);
  const [dy] = useState(() => new Animated.Value(0));
  const [drag, setDrag] = useState<{ from: number; to: number; h: number } | null>(null);
  const live = useRef<{ from: number; to: number } | null>(null);

  const begin = (i: number) => {
    live.current = { from: i, to: i };
    dy.setValue(0);
    setDrag({ from: i, to: i, h: heights.current[i] ?? 0 });
    setScrollEnabled(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };
  const move = (i: number, ty: number) => {
    dy.setValue(ty);
    const hs = heights.current;
    const tops: number[] = [];
    hs.reduce((acc, h, j) => ((tops[j] = acc), acc + (h ?? 0)), 0);
    const center = tops[i] + (hs[i] ?? 0) / 2 + ty;
    let to = i;
    for (let j = 0; j < items.length; j++) {
      const mid = tops[j] + (hs[j] ?? 0) / 2;
      if (j < i && center < mid) to = Math.min(to, j);
      if (j > i && center > mid) to = Math.max(to, j);
    }
    if (live.current && live.current.to !== to) {
      live.current = { from: i, to };
      setDrag({ from: i, to, h: hs[i] ?? 0 });
      Haptics.selectionAsync().catch(() => {});
    }
  };
  const end = () => {
    const d = live.current;
    if (!d) return; // a tap or a scroll that never became a drag
    live.current = null;
    dy.setValue(0);
    setDrag(null);
    setScrollEnabled(true);
    if (d.from === d.to) return;
    const next = [...items];
    const [moved] = next.splice(d.from, 1);
    next.splice(d.to, 0, moved);
    onReorder(next.map(keyOf));
  };

  return (
    <>
      {items.map((item, i) => {
        let shift = 0;
        if (drag && i !== drag.from) {
          if (drag.from < i && i <= drag.to) shift = -drag.h;
          else if (drag.to <= i && i < drag.from) shift = drag.h;
        }
        const dragging = drag?.from === i;
        return (
          <Reanimated.View
            key={keyOf(item)}
            entering={FadeIn.duration(220)}
            exiting={leavingUp?.has(keyOf(item)) ? FadeOutUp.duration(260) : FadeOutDown.duration(260)}
            layout={LinearTransition.duration(260)}
            style={dragging ? { zIndex: 10 } : undefined}
          >
            <DragUnit
              enabled={items.length > 1}
              onBegin={() => begin(i)}
              onMove={(ty) => move(i, ty)}
              onEnd={end}
              onLayout={(h) => (heights.current[i] = h)}
              style={
                dragging ? [{ transform: [{ translateY: dy }] }, s.lifted] : { transform: [{ translateY: shift }] }
              }
            >
              {renderItem(item, i)}
            </DragUnit>
          </Reanimated.View>
        );
      })}
    </>
  );
}

function DragUnit({
  enabled,
  onBegin,
  onMove,
  onEnd,
  onLayout,
  style,
  children,
}: {
  enabled: boolean;
  onBegin(): void;
  onMove(ty: number): void;
  onEnd(): void;
  onLayout(h: number): void;
  style: React.ComponentProps<typeof Animated.View>['style'];
  children: React.ReactNode;
}) {
  // Callbacks run on the JS thread; the list is short, so this keeps the logic simple.
  const pan = usePanGesture({
    enabled,
    runOnJS: true,
    activateAfterLongPress: 350,
    onActivate: onBegin,
    onUpdate: (e) => onMove(e.translationY),
    onFinalize: onEnd,
  });
  return (
    <GestureDetector gesture={pan}>
      <Animated.View onLayout={(e) => onLayout(e.nativeEvent.layout.height)} style={style}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    lifted: {
      shadowColor: t.shadow,
      shadowOpacity: 0.16,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
    },
  });
