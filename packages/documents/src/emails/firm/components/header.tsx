import type { FirmConfig } from '../config';
import { colors, font, hidden, margin, nameFont, padding, RECOVERY_LOGO_URL } from '../theme';
import { has } from './utils';

/**
 * En-tête des 22 e-mails de l'application (ancien partiel `en_tete`) :
 * logo si `config.logo_url` est renseigné, avec le nom du cabinet comme texte de remplacement ;
 * sinon nom du cabinet en texte.
 */
export function FirmHeader({ config }: { config: FirmConfig }) {
  if (has(config.logo_url)) {
    const width = has(config.logo_width) ? config.logo_width : 260;
    const logoStyle = {
      display: 'block',
      ...margin(0, 'auto', 0, 'auto'),
      width,
      maxWidth: '100%',
      height: 'auto',
      border: 0,
      outline: 'none',
      textDecoration: 'none',
    } as const;
    return (
      <>
        <img
          className="logo-light"
          src={config.logo_url}
          width={width}
          alt={config.firm_name}
          border="0"
          style={{
            ...logoStyle,
            fontFamily: font,
            fontSize: 24,
            lineHeight: 1.2,
            fontWeight: 'bold',
            color: colors.navy,
          }}
        />
        {has(config.logo_dark_url) ? (
          <div className="logo-dark" style={hidden}>
            <img
              src={config.logo_dark_url}
              width={width}
              alt={config.firm_name}
              border="0"
              style={{ ...logoStyle, msoHide: 'all' }}
            />
          </div>
        ) : null}
      </>
    );
  }
  // Legarec (26/12/2026, requests of the user): the name alone, at the left as the text below, over a short gold line.
  return (
    <>
      <p
        style={{
          ...margin(0, 0, 0, 0),
          fontFamily: nameFont,
          fontSize: 28,
          lineHeight: '34px',
          fontWeight: 'bold',
          letterSpacing: 1,
          textTransform: 'uppercase',
          color: colors.navy,
          textAlign: 'left',
        }}
      >
        {config.firm_name}
      </p>
      <table role="presentation" cellSpacing={0} cellPadding={0} border={0} style={{ borderCollapse: 'collapse' }}>
        <tbody>
          <tr>
            <td data-skip-in-text style={{ ...padding(0, 0, 0, 0), height: 8, fontSize: 0, lineHeight: 0 }}>
              {'\u00A0'}
            </td>
          </tr>
          <tr>
            <td
              data-skip-in-text
              width="44"
              bgcolor={colors.yellow}
              style={{ ...padding(0, 0, 0, 0), width: 44, height: 4, fontSize: 0, lineHeight: 0, backgroundColor: colors.yellow }}
            >
              {'\u00A0'}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

/** Logo des relances, écrit dans le modèle (les relances n'ont pas de `config`). */
export function RecoveryLogo({ alt, src = RECOVERY_LOGO_URL }: { alt: string; src?: string }) {
  return (
    <img
      src={src}
      width={260}
      alt={alt}
      border="0"
      style={{
        display: 'block',
        ...margin(0, 'auto', 0, 'auto'),
        width: 260,
        maxWidth: '100%',
        height: 'auto',
        border: 0,
        outline: 'none',
        textDecoration: 'none',
        fontFamily: font,
        fontSize: 24,
        lineHeight: 1.2,
        fontWeight: 'bold',
        color: colors.navy,
      }}
    />
  );
}
