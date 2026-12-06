
import 'react-native-reanimated'; // must be first!
import 'react-native-url-polyfill/auto'; // must be second for Supabase

import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack, usePathname, useRouter } from 'expo-router';
import { authStore } from '@/services/auth/store';
import { AppNavigationBar } from '@/components/ui/AppNavigationBar';
import { AppState, useWindowDimensions, View } from 'react-native';
import { CloudSync } from '@/services/cloudSync';
import { ra9mRabee7Service } from '@/services/ra9mRabee7Service';
import NetInfo from '@react-native-community/netinfo';
import type { AgendaRealtimeChange } from '@/services/cloudSync';

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;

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
    const id = setInterval(() => {
      const s = authStore.getSession();
      const onLock = !s.role || s.locked;
      if (onLock && pathname !== '/auth/lock') {
        router.replace('/auth/lock');
      }
      if (!onLock && pathname === '/auth/lock') {
        router.replace('/(tabs)');
      }
    }, 500);
    return () => clearInterval(id);
  }, [router, pathname]);

  return (
    <View style={{ flex: 1, flexDirection: isLandscape ? 'row' : 'column' }}>
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="auth/lock" />
          <Stack.Screen name="+not-found" />
        </Stack>
      </View>
      <AppNavigationBar />
      <StatusBar style="auto" />
    </View>
  );
}
