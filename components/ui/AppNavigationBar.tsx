import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppPalette } from '@/constants/Colors';

const destinations = [
  { label: 'Home', icon: 'home-outline' as const, path: '/(tabs)' },
  { label: 'Consulting', icon: 'people-outline' as const, path: '/(tabs)/consulting' },
  { label: 'Rn', icon: 'paper-plane-outline' as const, path: '/(tabs)/rn' },
  { label: 'Settings', icon: 'settings-outline' as const, path: '/(tabs)/settings' },
  { label: 'Receiver', icon: 'radio-outline' as const, path: '/(tabs)/receiver' },
];

export function AppNavigationBar() {
  const pathname = usePathname();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLandscape = width > height;

  // Keep the home screen's existing tab bar and layout untouched.
  if (pathname === '/' || pathname === '/index' || pathname === '/auth/lock') {
    return null;
  }

  const activePath = pathname.startsWith('/consulting')
    ? '/(tabs)/consulting'
    : pathname.startsWith('/screens')
      ? '/(tabs)/rn'
      : pathname.startsWith('/settings')
        ? '/(tabs)/settings'
        : pathname.startsWith('/receiver')
          ? '/(tabs)/receiver'
          : pathname.includes('rn')
            ? '/(tabs)/rn'
            : '';

  return (
    <View
      style={[
        styles.bar,
        isLandscape
          ? [styles.rail, { paddingTop: Math.max(insets.top, 8), paddingBottom: Math.max(insets.bottom, 8) }]
          : [styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 6) }],
      ]}
    >
      {destinations.map(item => {
        const selected = activePath === item.path;
        return (
          <TouchableOpacity
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            onPress={() => router.navigate(item.path as never)}
            style={[styles.item, isLandscape && styles.railItem, selected && styles.selectedItem]}
            activeOpacity={0.75}
          >
            <Ionicons
              name={item.icon}
              size={isLandscape ? 21 : 22}
              color={selected ? AppPalette.primary : AppPalette.mutedText}
            />
            <Text style={[styles.label, selected && styles.selectedLabel]} numberOfLines={1}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: AppPalette.surface,
    borderColor: AppPalette.borderLight,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
  },
  bottomBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 5,
    paddingHorizontal: 4,
  },
  rail: {
    width: 76,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 5,
    justifyContent: 'space-evenly',
  },
  item: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: 8,
  },
  railItem: {
    flex: 0,
    minHeight: 52,
    width: '100%',
    paddingHorizontal: 2,
  },
  selectedItem: {
    backgroundColor: AppPalette.primaryLight,
  },
  label: {
    color: AppPalette.mutedText,
    fontSize: 10,
    fontWeight: '500',
  },
  selectedLabel: {
    color: AppPalette.primary,
    fontWeight: '700',
  },
});
