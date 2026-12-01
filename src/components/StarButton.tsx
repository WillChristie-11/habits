import React from 'react';
import { Pressable } from 'react-native';
import { SymbolView } from 'expo-symbols';
import * as Haptics from 'expo-haptics';
import { Text } from './Text';
import { useTheme } from '../theme';

/** A 44 pt star toggle: grey outline when off, the star colour filled when on. */
export function StarButton({ on, onPress, label }: { on: boolean; onPress(): void; label: string }) {
  const t = useTheme();
  const color = on ? t.star : t.ring;
  return (
    <Pressable
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
        pressed && { opacity: 0.5 },
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? `Unstar ${label}` : `Star ${label}`}
    >
      <SymbolView
        name={on ? 'star.fill' : 'star'}
        size={21}
        tintColor={color}
        fallback={<Text style={{ color, fontSize: 21 }}>{on ? '★' : '☆'}</Text>}
      />
    </Pressable>
  );
}
