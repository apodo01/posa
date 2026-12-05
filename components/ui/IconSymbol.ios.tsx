import { SymbolView, SymbolViewProps, SymbolWeight } from 'expo-symbols';
import { type ColorValue, type StyleProp, ViewStyle } from 'react-native';

export function IconSymbol({
  name,
  size = 24,
  color,
  style,
  weight = 'regular',
}: {
  name: SymbolViewProps['name'];
  size?: number;
  color: ColorValue;
  style?: StyleProp<ViewStyle>;
  weight?: SymbolWeight;
}) {
  const tintColor = color == null || typeof color === 'number' ? '#000' : color;

  return (
    <SymbolView
      weight={weight}
      tintColor={tintColor}
      resizeMode="scaleAspectFit"
      name={name}
      style={[
        {
          width: size,
          height: size,
        },
        style,
      ]}
    />
  );
}
