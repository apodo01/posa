import { Stack } from 'expo-router';

export default function ConsultingLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false }}
    >
      <Stack.Screen name="history" options={{ title: 'Tickets History' }} />
      <Stack.Screen name="ra9m" options={{ title: 'Agenda/Premios' }} />
      <Stack.Screen name="list" options={{ title: 'Daily Lists' }} />
    </Stack>
  );
}
