import { Ionicons } from '@expo/vector-icons';
import React, { type ComponentProps } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppPalette } from '@/constants/Colors';
import { navigationLayout } from '@/utils/responsiveLayout';
import { useScreenContentWidth } from '@/hooks/useScreenContentWidth';

type MenuItem = {
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
};

type NavigationMenuProps = {
  items: MenuItem[];
};

export function NavigationMenu({ items }: NavigationMenuProps) {
  const { cardWidth } = navigationLayout(useScreenContentWidth());

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.content}>
          {items.map(item => (
            <TouchableOpacity
              key={item.label}
              accessibilityRole="button"
              style={[styles.card, { width: cardWidth }]}
              onPress={item.onPress}
              activeOpacity={0.85}
            >
              <Ionicons name={item.icon} size={36} color={AppPalette.surface} />
              <Text style={styles.label}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 16 },
  content: {
    width: '100%',
    maxWidth: 1018,
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
  },
  card: {
    minHeight: 112,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppPalette.primary,
    elevation: 2,
  },
  label: {
    color: AppPalette.surface,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 8,
  },
});
