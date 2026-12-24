import Svg, { G, Path } from 'react-native-svg';
import { ARROWS, OUTLINE, SHIELD } from '../../../../packages/ui/src/marque/embleme';

/** The emblem of the logo in the colours of the negative one, on the night blue. */
export const Emblem = ({ height }: { height: number }) => (
  <Svg height={height} width={(height * 434) / 500} viewBox="86 83 434 500" accessibilityElementsHidden importantForAccessibility="no">
    <G transform="translate(-15 -15)">
      <Path d={OUTLINE} fill="#FFFFFF" />
    </G>
    <Path d={SHIELD} fill="#002B74" fillRule="evenodd" />
    <Path d={ARROWS} fill="#FCBE03" fillRule="evenodd" />
  </Svg>
);
