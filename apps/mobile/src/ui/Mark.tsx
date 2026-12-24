import { StyleSheet, Text } from 'react-native';
import { useColors } from './theme';

/** « L. », the signature of Legarec at the right end of the blue bar: a white capital, a gold full stop. Never read aloud. */
export function Mark() {
  const colors = useColors();
  return (
    <Text allowFontScaling={false} accessibilityElementsHidden importantForAccessibility="no" style={[style.mark, { color: colors['on-primary'] }]}>
      L<Text style={{ color: colors.or }}>.</Text>
    </Text>
  );
}
const style = StyleSheet.create({ mark: { fontSize: 26, lineHeight: 32, fontWeight: '900' } });
