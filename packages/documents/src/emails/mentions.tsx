import { colors, font, margin } from './firm/theme';

/** The legal reminder of the kit's block `mentions_recouvrement`, Legarec's own; the firm's footer adds the line of the case. */
export function Mentions() {
  return (
    <p style={{ ...margin(0, 0, 12, 0), fontFamily: font, fontSize: 11, lineHeight: 1.65, color: colors.footerText, textAlign: 'center' }}>
      Rappel légal (article L111-8 du Code des procédures civiles d&apos;exécution) : « Les frais de recouvrement entrepris sans titre exécutoire restent à la
      charge du créancier, sauf s&apos;ils concernent un acte dont l&apos;accomplissement est prescrit par la loi au créancier. Toute clause contraire est
      réputée non écrite, sauf disposition législative contraire. Cependant, le créancier peut demander au juge de l&apos;exécution de mettre à la charge du
      débiteur de mauvaise foi tout ou partie des frais directement causés par l&apos;acte de recouvrement. »
    </p>
  );
}
