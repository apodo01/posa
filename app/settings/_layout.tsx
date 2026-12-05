import { Stack } from 'expo-router';
import { AppPalette } from '@/constants/Colors';

export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: AppPalette.surface },
        headerTintColor: AppPalette.primary,
        headerTitleStyle: { color: AppPalette.text, fontWeight: '700' },
        contentStyle: { backgroundColor: AppPalette.background },
      }}
    >
      <Stack.Screen name="other" options={{ title: 'Other Settings' }} />
      <Stack.Screen name="user-permissions" options={{ title: 'User Permissions' }} />
      <Stack.Screen name="printer" options={{ title: 'Printer Settings' }} />
      <Stack.Screen name="AdminPanel" options={{ title: 'Admin Panel' }} />
    </Stack>
  );
}
