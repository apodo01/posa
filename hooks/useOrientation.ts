import { useWindowDimensions } from 'react-native';

export function useOrientation(): 'portrait' | 'landscape' {
  const { width, height } = useWindowDimensions();
  return width > height ? 'landscape' : 'portrait';
}
