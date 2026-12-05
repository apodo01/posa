
import 'react-native-reanimated'; // must be first!
import 'react-native-url-polyfill/auto'; // must be second for Supabase

import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { Stack, usePathname, useRouter } from 'expo-router';
import { authStore } from '@/services/auth/store';

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    authStore.init().catch(error => {
      console.error('[Auth] Failed to initialize secure storage:', error);
    });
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
    <>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth/lock" options={{ headerShown: false }} />
        <Stack.Screen name="+not-found" />
      </Stack>
      <StatusBar style="auto" />
    </>
  );
}