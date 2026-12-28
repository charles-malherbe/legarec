import { StyleSheet, Text } from 'react-native';
import { FAMILIES } from './fonts';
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
// A drawing more than a text: Roboto Black whatever the font chosen to read.
const style = StyleSheet.create({ mark: { fontSize: 26, lineHeight: 32, fontFamily: FAMILIES.roboto, fontWeight: '900' } });
