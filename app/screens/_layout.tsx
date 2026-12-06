import { Stack } from 'expo-router';

export default function UtilityScreensLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name="ble" options={{ title: 'Bluetooth Manager' }} />
      <Stack.Screen name="qr" options={{ title: 'QR Scan' }} />
      <Stack.Screen name="websoket" options={{ title: 'Websocket' }} />
    </Stack>
  );
}
