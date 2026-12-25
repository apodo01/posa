
import 'react-native-reanimated'; // must be first!
import 'react-native-url-polyfill/auto'; // must be second for Supabase

import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack, usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setReceiverFullscreen, useReceiverFullscreen } from '@/services/receiverDisplaySettings';
import { authStore } from '@/services/auth/store';
import { AppNavigationBar } from '@/components/ui/AppNavigationBar';
import { AppState, Pressable, Text, View } from 'react-native';
import { CloudSync } from '@/services/cloudSync';
import { ra9mRabee7Service } from '@/services/ra9mRabee7Service';
import NetInfo from '@react-native-community/netinfo';
import type { AgendaRealtimeChange } from '@/services/cloudSync';

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const receiverFullscreen = useReceiverFullscreen();
  const insets = useSafeAreaInsets();
  const fullscreen = receiverFullscreen && pathname === '/receiver';

  useEffect(() => {
    authStore.init().catch(error => {
      console.error('[Auth] Failed to initialize secure storage:', error);
    });
  }, []);

  useEffect(() => {
    let active = true;
    const syncAgenda = (change?: AgendaRealtimeChange) => {
      if (!active) return;
      if (change?.date) {
        void ra9mRabee7Service.applyRealtimeChange(change).catch(error => {
          console.error('[AgendaSync] Failed to apply realtime agenda update locally:', error);
        });
        return;
      }
      void (async () => {
        const now = new Date();
        await ra9mRabee7Service.getMonthlyAgenda(
          now.getMonth() + 1,
          now.getFullYear(),
          { forceRefresh: true },
        );
        await ra9mRabee7Service.syncPendingAgendas();
      })().catch(error => console.error('[AgendaSync] Failed to save cloud updates locally:', error));
    };

    syncAgenda();
    const unsubscribe = CloudSync.subscribeToAgendaChanges(syncAgenda);
    const appStateSubscription = AppState.addEventListener('change', state => {
      if (state === 'active') syncAgenda();
    });
    let networkStateInitialized = false;
    let wasOnline = false;
    const networkSubscription = NetInfo.addEventListener(state => {
      const isOnline = state.isConnected === true && state.isInternetReachable !== false;
      if (networkStateInitialized && isOnline && !wasOnline) syncAgenda();
      networkStateInitialized = true;
      wasOnline = isOnline;
    });

    return () => {
      active = false;
      appStateSubscription.remove();
      networkSubscription();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const syncLockRoute = () => {
      const s = authStore.getSession();
      const onLock = !s.role || s.locked;
      if (onLock && pathname !== '/auth/lock') {
        router.replace('/auth/lock');
      }
      if (!onLock && pathname === '/auth/lock') {
        router.replace('/(tabs)');
      }
    };
    syncLockRoute();
    return authStore.subscribe(syncLockRoute);
  }, [router, pathname]);

  return (
    <View style={{ flex: 1, flexDirection: 'column' }}>
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="auth/lock" />
          <Stack.Screen name="+not-found" />
        </Stack>
      </View>
      {!fullscreen && <AppNavigationBar />}
      {fullscreen && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Exit Receiver full screen"
          onPress={() => {
            void setReceiverFullscreen(false).catch(error => console.warn('Could not save Receiver display settings', error));
            router.navigate('/(tabs)/settings');
          }}
          style={{ position: 'absolute', top: Math.max(insets.top, 8), right: Math.max(insets.right, 8), padding: 8, borderRadius: 8, backgroundColor: '#00000055' }}
        >
          <Text style={{ color: '#fff', fontSize: 12 }}>Exit full screen</Text>
        </Pressable>
      )}
      <StatusBar style="auto" hidden={fullscreen} />
    </View>
  );
}
