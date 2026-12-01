import React, { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, {
  SwipeDirection,
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Text } from './Text';
import { useTheme, useThemedStyles, type Theme } from '../theme';

/** What shows behind the row exists only while it's being swiped, so nothing shows at rest. */
function Reveal({
  progress,
  style,
  children,
}: {
  progress: SharedValue<number>;
  style: object;
  children: React.ReactNode;
}) {
  const shown = useAnimatedStyle(() => ({ opacity: progress.value > 0.02 ? 1 : 0 }));
  return <Animated.View style={[style, shown]}>{children}</Animated.View>;
}

interface Props {
  name: string;
  starred: boolean;
  /** Swipe right: star or unstar (done as the row opens; it springs back). */
  onStar(): void;
  /** Swipe left: "Delete <name>?" then delete. Leave out where deleting isn't offered. */
  onDelete?: () => void;
  radius?: number;
  children: React.ReactNode;
}

export function SwipeRow({ name, starred, onStar, onDelete, radius = 0, children }: Props) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const ref = useRef<SwipeableMethods>(null);
  const [live, setLive] = useState(false);

  const onOpen = (direction: SwipeDirection) => {
    if (direction === SwipeDirection.RIGHT) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      onStar();
      ref.current?.close();
      return;
    }
    if (!onDelete) return ref.current?.close();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    Alert.alert(`Delete ${name}?`, 'Its history will be removed.', [
      { text: 'Cancel', style: 'cancel', onPress: () => ref.current?.close() },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);
  };

  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={1.6}
      leftThreshold={70}
      rightThreshold={70}
      overshootLeft={false}
      overshootRight={false}
      onSwipeableOpenStartDrag={() => setLive(true)}
      onSwipeableOpen={onOpen}
      onSwipeableClose={() => setLive(false)}
      containerStyle={{ borderRadius: radius }}
      renderLeftActions={(progress) =>
        live ? (
          <Reveal progress={progress} style={[s.action, s.left, { backgroundColor: t.star }]}>
            <Text style={s.actionText}>{starred ? 'Unstar' : '★ Star'}</Text>
          </Reveal>
        ) : null
      }
      renderRightActions={(progress) =>
        live && onDelete ? (
          <Reveal progress={progress} style={[s.action, s.right, { backgroundColor: t.clay }]}>
            <Text style={s.actionText}>Delete</Text>
          </Reveal>
        ) : (
          <View />
        )
      }
    >
      {children}
    </ReanimatedSwipeable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    action: { width: 96, justifyContent: 'center' },
    left: { alignItems: 'flex-start', paddingLeft: 22 },
    right: { alignItems: 'flex-end', paddingRight: 22 },
    actionText: { fontSize: 15, fontWeight: '600', color: t.onColor },
  });
