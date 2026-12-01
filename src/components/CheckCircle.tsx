import React, { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Text } from './Text';
import { useTheme } from '../theme';

/** How long the check shows before the row moves into Done. */
export const CHECK_MS = 380;

interface Props {
  checked: boolean;
  /** Called after the check has had a moment to show. */
  onToggle(): void;
  label: string;
  /** Ring colour when unchecked, fill when checked. */
  ring?: string;
  fill?: string;
  size?: number;
}

/** A round check: a light haptic and a soft pop, then the change is applied. */
export function CheckCircle({ checked, onToggle, label, ring, fill, size = 28 }: Props) {
  const t = useTheme();
  // What the circle shows: the tap's answer right away, until the new `checked` arrives.
  const [pending, setPending] = useState<boolean | null>(null);
  const [prev, setPrev] = useState(checked);
  if (prev !== checked) {
    setPrev(checked);
    setPending(null);
  }
  const shown = pending ?? checked;
  const scale = useSharedValue(1);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  const press = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const next = !shown;
    setPending(next);
    if (next) {
      scale.set(
        withSequence(
          withTiming(0.86, { duration: 90 }),
          withTiming(1.08, { duration: 140 }),
          withTiming(1, { duration: 120 }),
        ),
      );
      setTimeout(onToggle, CHECK_MS);
    } else onToggle();
  };

  const color = fill ?? t.sage;
  return (
    <Pressable
      onPress={press}
      hitSlop={10}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: shown }}
      accessibilityLabel={label}
    >
      <Animated.View
        style={[
          s.circle,
          { width: size, height: size, borderRadius: size / 2, borderColor: ring ?? t.ring },
          shown && { backgroundColor: color, borderColor: color },
          pop,
        ]}
      >
        {shown && <Text style={[s.mark, { color: t.onColor, fontSize: size * 0.55 }]}>✓</Text>}
      </Animated.View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  circle: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  mark: { fontWeight: '700', marginTop: -1 },
});
