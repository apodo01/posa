import { Stack } from 'expo-router';
import { AppPalette } from '@/constants/Colors';

export default function UtilityScreensLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: AppPalette.surface },
        headerTintColor: AppPalette.primary,
        headerTitleStyle: { color: AppPalette.text, fontWeight: '700' },
        contentStyle: { backgroundColor: AppPalette.background },
      }}
    >
      <Stack.Screen name="ble" options={{ title: 'Bluetooth Manager' }} />
      <Stack.Screen name="qr" options={{ title: 'QR Scan' }} />
      <Stack.Screen name="websoket" options={{ title: 'Websocket' }} />
    </Stack>
  );
}
