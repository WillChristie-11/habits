import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { StoreProvider, useStore } from '../store';
import { useTheme } from '../theme';
import { NotificationBridge } from '../components/NotificationBridge';

// Today is always the base of the stack; the rest are modals over it.
export const unstable_settings = { anchor: 'index' };

function ThemedStack() {
  const { ready } = useStore();
  const t = useTheme();

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(t.background).catch(() => {});
  }, [t.background]);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.background }}>
        <ActivityIndicator color={t.accent} />
      </View>
    );
  }
  return (
    <>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <NotificationBridge />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="edit" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="tempted" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StoreProvider>
        <ThemedStack />
      </StoreProvider>
    </GestureHandlerRootView>
  );
}
