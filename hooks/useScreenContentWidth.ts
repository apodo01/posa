import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Navigation is at the bottom in both orientations.
export function useScreenContentWidth(): number {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return Math.max(0, width - insets.left - insets.right);
}
