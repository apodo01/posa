import { Stack } from 'expo-router';
import { AppPalette } from '@/constants/Colors';

export default function ConsultingLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: AppPalette.surface },
        headerTintColor: AppPalette.primary,
        headerTitleStyle: { color: AppPalette.text, fontWeight: '700' },
        contentStyle: { backgroundColor: AppPalette.background },
      }}
    >
      <Stack.Screen name="history" options={{ title: 'Tickets History' }} />
      <Stack.Screen name="ra9m" options={{ title: 'Agenda/Premios' }} />
      <Stack.Screen name="list" options={{ title: 'Daily Lists' }} />
    </Stack>
  );
}
