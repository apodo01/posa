import { Tabs, usePathname } from 'expo-router';
import React from 'react';
import { Platform } from 'react-native';

import { IconSymbol } from '@/components/ui/IconSymbol';
import TabBarBackground from '@/components/ui/TabBarBackground';
import { Colors } from '@/constants/Colors';
import { useColorScheme } from '@/hooks/useColorScheme';
import { useOrientation } from '@/hooks/useOrientation';

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const orientation = useOrientation();
  const pathname = usePathname();
  const isHome = pathname === '/' || pathname === '/index';

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: Colors[colorScheme ?? 'light'].tint,
        headerShown: false,
        tabBarPosition: 'bottom',
        tabBarLabelPosition: 'below-icon',
        tabBarBackground: TabBarBackground,
        tabBarStyle: !isHome ? { display: 'none' } : Platform.select({
          ios: orientation === 'landscape' ? {} : { position: 'absolute' },
          default: {},
        }),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="house.fill" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="consulting"
        options={{
          title: 'Consulting',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="person.2.fill" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="rn"
        options={{
          title: 'Rn',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="paperplane.fill" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="gearshape.fill" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="receiver"
        options={{
          title: 'Receiver',
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="antenna.radiowaves.left.and.right" color={color} />
          ),
        }}
      />
      {/** Hidden routes to prevent extra tabs from appearing for settings sub-pages */}
      <Tabs.Screen
        name="other"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="user-permissions"
        options={{
          href: null,
        }}
      />
      
      
    </Tabs>
  );
}
