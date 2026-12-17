import { Body, Head, Html, Img, Text } from '@react-email/components';
import type { ReactNode } from 'react';
import type { EmailConfig } from '@legarec/contracts';
import { COLORS, FONT, font, margin, padding, Table, type EmailStyle } from './blocks';

/** What a preview shows after the preheader, so that the first words of the body do not follow it: as in the kit. */
const PREHEADER_PADDING = '͏‌ '.repeat(30);
const HIDDEN: EmailStyle = { display: 'none', maxHeight: 0, overflow: 'hidden', msoHide: 'all' };
const DARK_LOGO =
  '[data-ogsc] .logo-light{display:none !important;}[data-ogsc] .logo-dark{display:block !important;max-height:none !important;overflow:visible !important;}';

/** The header (partial `en_tete` of the kit): the logo, or the name and the tagline of the firm in text. */
export function EnTete({ config }: { config: EmailConfig }) {
  const width = config.logo_width || 260;
  const logo: EmailStyle = {
    display: 'block',
    ...margin('0', 'auto', '0', 'auto'),
    width: `${width}px`,
    maxWidth: '100%',
    height: 'auto',
    border: 0,
    outline: 'none',
    textDecoration: 'none',
  };
  if (!config.logo_url) {
    const caps = { letterSpacing: '3px', textTransform: 'uppercase', textAlign: 'center', fontWeight: 'bold' } as const;
    return (
      <>
        <Text style={{ ...margin('0', '0', '0', '0'), ...font('34px', 1.1, COLORS.navy), ...caps }}>{config.firm_name}</Text>
        {config.firm_tagline ? (
          <Text style={{ ...margin('8px', '0', '0', '0'), ...font('12px', 1.4, COLORS.muted), ...caps }}>{config.firm_tagline}</Text>
        ) : null}
      </>
    );
  }
  return (
    <>
      <Img
        className="logo-light"
        src={config.logo_url}
        width={width}
        alt={config.firm_name}
        style={{ ...logo, ...font('24px', 1.2, COLORS.navy), fontWeight: 'bold' }}
      />
      {config.logo_dark_url ? (
        <div className="logo-dark" style={HIDDEN}>
          <Img src={config.logo_dark_url} width={width} alt={config.firm_name} style={{ ...logo, msoHide: 'all' } as EmailStyle} />
        </div>
      ) : null}
    </>
  );
}

const footer = (mb: string, size = '12px') => ({ ...margin('0', '0', mb, '0'), ...font(size, 1.65, COLORS.footer), textAlign: 'center' as const });

/** The legal reminder of the reminders (partial `mentions_recouvrement` of the kit), in place of « merci de ne pas répondre ». */
export function MentionsRecouvrement({ reference }: { reference: string }) {
  return (
    <>
      <Text style={footer('12px', '11px')}>
        Rappel légal (article L111-8 du Code des procédures civiles d&apos;exécution) : « Les frais de recouvrement entrepris sans titre exécutoire restent à la
        charge du créancier, sauf s&apos;ils concernent un acte dont l&apos;accomplissement est prescrit par la loi au créancier. Toute clause contraire est
        réputée non écrite, sauf disposition législative contraire. Cependant, le créancier peut demander au juge de l&apos;exécution de mettre à la charge du
        débiteur de mauvaise foi tout ou partie des frais directement causés par l&apos;acte de recouvrement. »
      </Text>
      <Text style={footer('8px')}>Message de service relatif au dossier de recouvrement n° {reference}. Vous pouvez répondre directement à ce message.</Text>
    </>
  );
}

/** The mention of every e-mail that accepts no reply. */
export const NoReply = () => <Text style={footer('8px')}>Ce message vous est envoyé automatiquement : merci de ne pas y répondre.</Text>;

/**
 * The common frame of every e-mail (`layout.hbs` of the kit): the hidden preheader, the band of its accent colour, the
 * header, the content (rows of the table of 600 px), then the mentions (« merci de ne pas répondre » by default) and the
 * firm's line.
 */
export function Layout({
  config,
  subject,
  preheader,
  accent = COLORS.gold,
  mentions,
  children,
}: {
  config: EmailConfig;
  subject: string;
  preheader: ReactNode;
  accent?: string;
  mentions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Html lang="fr">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title>{subject}</title>
        {config.logo_dark_url ? <style>{DARK_LOGO}</style> : null}
      </Head>
      <Body style={{ ...margin('0', '0', '0', '0'), ...padding('0', '0', '0', '0'), backgroundColor: '#FFFFFF', fontFamily: FONT }}>
        <div data-skip-in-text="true" style={HIDDEN}>
          {preheader}
          {PREHEADER_PADDING}
        </div>
        <Table width="100%">
          <tr>
            <td align="center" style={padding('0px', '10px', '0px', '10px')}>
              <Table width="600" style={{ maxWidth: '600px', width: '100%', backgroundColor: '#FFFFFF' }}>
                <tr>
                  <td bgcolor={accent} style={{ ...padding('0px', '0px', '0px', '0px'), height: '6px', fontSize: 0, lineHeight: 0, backgroundColor: accent }}>
                    {' '}
                  </td>
                </tr>
                <tr>
                  <td align="center" style={{ ...padding('28px', '40px', '20px', '40px'), textAlign: 'center' }}>
                    <EnTete config={config} />
                  </td>
                </tr>
                <tr>
                  <td style={padding('0px', '40px', '0px', '40px')}>
                    <Table width="100%">
                      <tr>
                        <td style={{ borderTop: `1px solid ${COLORS.border}`, fontSize: 0, lineHeight: 0 }}>{' '}</td>
                      </tr>
                    </Table>
                  </td>
                </tr>
                {children}
                <tr>
                  <td bgcolor="#F4F4F4" style={{ ...padding('28px', '40px', '28px', '40px'), textAlign: 'center', backgroundColor: '#F4F4F4' }}>
                    {mentions ?? <NoReply />}
                    <Text style={footer('0px')}>
                      {config.firm_name}
                      {config.firm_siren ? ` | SIREN ${config.firm_siren}` : null}
                      {config.phone ? ` | Tél. ${config.phone}` : null}
                    </Text>
                  </td>
                </tr>
              </Table>
            </td>
          </tr>
        </Table>
      </Body>
    </Html>
  );
}
