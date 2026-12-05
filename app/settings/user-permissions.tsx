
import HiddenAdminTrigger from '@/components/Admin/HiddenAdminTrigger';
import UsersManager from '@/components/Admin/UsersManager';
import { authStore } from '@/services/auth/store';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPalette } from '@/constants/Colors';

export default function UserPermissionsScreen() {
  // Poll to reflect admin elevation after HiddenAdminTrigger
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const session = authStore.getSession();

  return (
    <View style={styles.container}>
      <HiddenAdminTrigger />
      <View style={styles.content}>
        {session.adminElevated ? (
          <UsersManager />
        ) : (
          <Text style={styles.muted}>Panel for admin only.</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppPalette.background,
    padding: 12,
    paddingVertical: 20,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  muted: { color: AppPalette.mutedText },
});