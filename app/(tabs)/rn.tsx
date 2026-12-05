import { router } from 'expo-router';
import React from 'react';
import { NavigationMenu } from '@/components/ui/NavigationMenu';

export default function TabRnScreen() {
  return (
    <NavigationMenu
      items={[
        {
          label: 'Bluetooth manager',
          icon: 'bluetooth',
          onPress: () => router.push('/screens/ble'),
        },
        {
          label: 'QR Scan',
          icon: 'qr-code-outline',
          onPress: () => router.push('/screens/qr'),
        },
        {
          label: 'Websocket',
          icon: 'checkmark-circle',
          onPress: () => router.push('/screens/websoket'),
        },
      ]}
    />
  );
}
