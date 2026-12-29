import { L111_8 } from '@legarec/contracts';
import { colors, font, margin } from './firm/theme';

/** The legal reminder of the kit's block `mentions_recouvrement`, Legarec's own; the firm's footer adds the line of the case. */
export function Mentions() {
  return (
    <p style={{ ...margin(0, 0, 12, 0), fontFamily: font, fontSize: 11, lineHeight: 1.65, color: colors.footerText, textAlign: 'center' }}>
      Rappel légal (article L111-8 du Code des procédures civiles d&apos;exécution) : {L111_8}
    </p>
  );
}
