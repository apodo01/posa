import { Ionicons } from '@expo/vector-icons';
import React, { type ComponentProps } from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppPalette } from '@/constants/Colors';

type MenuItem = {
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
};

type NavigationMenuProps = {
  items: MenuItem[];
};

export function NavigationMenu({ items }: NavigationMenuProps) {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;

  return (
    <View style={styles.screen}>
      <View style={[styles.content, isLandscape && styles.contentLandscape]}>
        {items.map(item => (
          <TouchableOpacity
            key={item.label}
            accessibilityRole="button"
            style={styles.card}
            onPress={item.onPress}
            activeOpacity={0.85}
          >
            <Ionicons
              name={item.icon}
              size={isLandscape ? 36 : 42}
              color={AppPalette.surface}
            />
            <Text style={styles.label}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: AppPalette.background,
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    justifyContent: 'center',
    padding: 16,
    gap: 12,
  },
  contentLandscape: {
    flexDirection: 'row',
    maxWidth: 1050,
  },
  card: {
    flex: 1,
    minHeight: 112,
    maxHeight: 190,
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
