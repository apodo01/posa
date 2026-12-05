import HiddenAdminTrigger from '@/components/Admin/HiddenAdminTrigger';
import { NavigationMenu } from '@/components/ui/NavigationMenu';
import React from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';

export default function SettingsScreen() {
  const safePush = (path: string) => {
    console.log(`Attempting navigation to: ${path}`);
    try {
      router.navigate(path as any);
      console.log(`Navigation to ${path} successful`);
    } catch (e) {
      console.error('Navigation error to', path, e);
      Alert.alert(
        'Navigation Error',
        `Failed to navigate to ${path}. This screen may not exist yet. Error: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <HiddenAdminTrigger />
      <NavigationMenu
        items={[
          {
            label: 'Printer Settings',
            icon: 'print-outline',
            onPress: () => safePush('/settings/printer'),
          },
          {
            label: 'Users & Permissions',
            icon: 'people-outline',
            onPress: () => safePush('/settings/user-permissions'),
          },
          {
            label: 'Other Settings',
            icon: 'settings-outline',
            onPress: () => safePush('/settings/other'),
          },
        ]}
      />
    </View>
  );
}
