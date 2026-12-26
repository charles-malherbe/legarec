import type { ReactNode } from 'react';
// Legarec: from @react-email/components (already in the lockfile) in place of the package react-email.
import { Body, Head, Html, Preview } from '@react-email/components';
import { colors, font, hidden, margin, NAME_FONT_CSS, padding } from '../theme';

/** Empêche l'iPhone de styler les numéros, dates et adresses qu'il transforme en liens. */
const APPLE_LINKS_CSS =
  'a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }';

/**
 * Même chose pour Gmail (`u + #body a`, d'où `id="body"` sur <body>) et Samsung Mail.
 * Sans `!important`, pour que les boutons et liens stylés dans les modèles gardent leurs couleurs.
 */
const CLIENT_LINKS_CSS =
  'u + #body a { color: inherit; text-decoration: none; font-size: inherit; font-family: inherit; font-weight: inherit; line-height: inherit; } #MessageViewBody a { color: inherit; text-decoration: none; font-size: inherit; font-family: inherit; font-weight: inherit; line-height: inherit; }';

/** Outlook (webmail et nouvelle application) en mode sombre : logo négatif à la place du logo couleur. */
const DARK_LOGO_CSS =
  '[data-ogsc] .logo-light{display:none !important;}[data-ogsc] .logo-dark{display:block !important;max-height:none !important;overflow:visible !important;}';

/**
 * Style conditionnel d'Outlook pour Windows. React ne sait pas écrire de commentaire
 * conditionnel : `renderEmail()` l'insère dans le <head> après le rendu.
 */
export const MSO_HEAD =
  "<!--[if mso]><style type=\"text/css\">body, table, td, th, p, a, span, strong, b, h1, h2, div { font-family: Arial, Helvetica, sans-serif !important; } .mono { font-family: Consolas, 'Courier New', monospace !important; }</style><![endif]-->";

export interface EmailLayoutProps {
  /** Objet de l'e-mail, repris dans <title>. */
  subject: string;
  /** Texte d'aperçu affiché par les messageries après l'objet (masqué dans le corps). */
  preview: string;
  /** Couleur du bandeau en haut de l'e-mail. */
  barColor: string;
  /** En-tête : logo ou nom du cabinet. */
  header: ReactNode;
  /** Contenu du pied de page gris. */
  footer: ReactNode;
  /** Ajoute le style d'échange du logo en mode sombre (Outlook). */
  darkLogo?: boolean;
  /** Lignes du corps : des <Block>. */
  children: ReactNode;
}

const presentation = { role: 'presentation', cellSpacing: 0, cellPadding: 0, border: 0 } as const;

export function EmailLayout({ subject, preview, barColor, header, footer, darkLogo, children }: EmailLayoutProps) {
  return (
    <Html lang="fr" dir="ltr">
      <Head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title>{subject}</title>
        <meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no" />
        <style type="text/css" dangerouslySetInnerHTML={{ __html: APPLE_LINKS_CSS }} />
        <style type="text/css" dangerouslySetInnerHTML={{ __html: CLIENT_LINKS_CSS }} />
        {/* Legarec: on its own, for the mailboxes that drop a whole style over a rule they refuse. */}
        <style type="text/css" dangerouslySetInnerHTML={{ __html: NAME_FONT_CSS }} />
        {darkLogo ? <style dangerouslySetInnerHTML={{ __html: DARK_LOGO_CSS }} /> : null}
      </Head>
      <Body
        id="body"
        lang="fr"
        style={{ ...margin(0, 0, 0, 0), ...padding(0, 0, 0, 0), backgroundColor: colors.white, fontFamily: font }}
      >
        {/* Legarec: `useTitleTag` is a prop of react-email 6 only; this Preview writes the hidden div by default. */}
        <Preview style={hidden}>
          {preview}
        </Preview>
        <table {...presentation} width="100%" style={{ borderCollapse: 'collapse' }}>
          <tbody>
            <tr>
              <td align="center" style={padding(0, 10, 0, 10)}>
                <table
                  {...presentation}
                  width="600"
                  style={{ borderCollapse: 'collapse', maxWidth: 600, width: '100%', backgroundColor: colors.white }}
                >
                  <tbody>
                    <tr>
                      <td
                        data-skip-in-text
                        bgcolor={barColor}
                        style={{ ...padding(0, 0, 0, 0), height: 6, fontSize: 0, lineHeight: 0, backgroundColor: barColor }}
                      >
                        {'\u00A0'}
                      </td>
                    </tr>
                    <tr>
                      <td align="center" style={{ ...padding(28, 40, 20, 40), textAlign: 'center' }}>
                        {header}
                      </td>
                    </tr>
                    <tr>
                      <td style={padding(0, 40, 0, 40)}>
                        <table {...presentation} width="100%" style={{ borderCollapse: 'collapse' }}>
                          <tbody>
                            <tr>
                              <td data-skip-in-text style={{ borderTop: `1px solid ${colors.border}`, fontSize: 0, lineHeight: 0 }}>
                                {'\u00A0'}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                    {children}
                    <tr>
                      <td
                        bgcolor={colors.footerBg}
                        style={{ ...padding(28, 40, 28, 40), textAlign: 'center', backgroundColor: colors.footerBg }}
                      >
                        {footer}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </Body>
    </Html>
  );
}

/** Une ligne du corps, avec les retraits latéraux de 40 px. */
export function Block({
  top,
  bottom,
  center,
  children,
}: {
  top: number;
  bottom: number;
  center?: boolean;
  children: ReactNode;
}) {
  if (center) {
    return (
      <tr>
        <td align="center" style={{ fontFamily: font, ...padding(top, 40, bottom, 40), textAlign: 'center' }}>
          {children}
        </td>
      </tr>
    );
  }
  return (
    <tr>
      <td style={padding(top, 40, bottom, 40)}>{children}</td>
    </tr>
  );
}

export { presentation };
