import { Stack } from 'expo-router';

export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name="other" options={{ title: 'Other Settings' }} />
      <Stack.Screen name="user-permissions" options={{ title: 'User Permissions' }} />
      <Stack.Screen name="printer" options={{ title: 'Printer Settings' }} />
      <Stack.Screen name="AdminPanel" options={{ title: 'Admin Panel' }} />
    </Stack>
  );
}
