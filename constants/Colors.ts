/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

const tintColorDark = '#fff';

export const AppPalette = {
  background: '#f5f7fa',
  surface: '#fff',
  text: '#1f2937',
  mutedText: '#64748b',
  primary: '#1976d2',
  primaryDark: '#1565c0',
  primaryLight: '#e3f2fd',
  primarySelected: '#bbdefb',
  border: '#cbd5e1',
  borderLight: '#e2e8f0',
  keypad: '#f0f0f0',
  success: '#2e7d32',
  successLight: '#e8f5e9',
  danger: '#d32f2f',
  dangerDark: '#b71c1c',
  dangerLight: '#ffebee',
  warning: '#b45309',
  warningLight: '#fff7ed',
  disabled: '#94a3b8',
} as const;

export const Colors = {
  light: {
    text: AppPalette.text,
    background: AppPalette.background,
    tint: AppPalette.primary,
    icon: AppPalette.mutedText,
    tabIconDefault: AppPalette.mutedText,
    tabIconSelected: AppPalette.primary,
  },
  dark: {
    text: '#ECEDEE',
    background: '#151718',
    tint: tintColorDark,
    icon: '#9BA1A6',
    tabIconDefault: '#9BA1A6',
    tabIconSelected: tintColorDark,
  },
};
