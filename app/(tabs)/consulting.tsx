import { router } from 'expo-router';
import React from 'react';
import { NavigationMenu } from '@/components/ui/NavigationMenu';

export default function ConsultingScreen() {
  return (
    <NavigationMenu
      items={[
        {
          label: 'Tickets History',
          icon: 'receipt-outline',
          onPress: () => router.push('/consulting/history'),
        },
        {
          label: 'Agenda/Premios',
          icon: 'calendar-outline',
          onPress: () => router.push('/consulting/ra9m'),
        },
        {
          label: 'Daily Lists',
          icon: 'list-outline',
          onPress: () => router.push('/consulting/list'),
        },
      ]}
    />
  );
}
