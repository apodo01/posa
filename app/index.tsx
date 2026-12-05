
import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { authStore } from '@/services/auth/store';
import { AppPalette } from '@/constants/Colors';

export default function Index() {
  const router = useRouter();

  useEffect(() => {
    let mounted = true;
    const nav = () => {
      const s = authStore.getSession();
      if (!mounted) return;
      if (!s.role || s.locked) router.replace('/auth/lock');
      else router.replace('/(tabs)');
    };
    // small timeout to allow store.init in layouts to run
    const t = setTimeout(nav, 200);
    return () => { mounted = false; clearTimeout(t); };
  }, [router]);

  return (
    <View style={styles.center}>
      <ActivityIndicator color={AppPalette.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});