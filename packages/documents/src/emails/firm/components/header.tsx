import type { FirmConfig } from '../config';
import { colors, font, hidden, margin, nameFont, RECOVERY_LOGO_URL } from '../theme';
import { has } from './utils';

/**
 * En-tête des 22 e-mails de l'application (ancien partiel `en_tete`) :
 * logo si `config.logo_url` est renseigné, avec le nom du cabinet comme texte de remplacement ;
 * sinon nom et sous-titre du cabinet en texte.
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
  return (
    <>
      <p
        style={{
          ...margin(0, 0, 0, 0),
          fontFamily: nameFont,
          fontSize: 34,
          lineHeight: 1.1,
          fontWeight: 'bold',
          letterSpacing: 3,
          textTransform: 'uppercase',
          color: colors.navy,
          textAlign: 'center',
        }}
      >
        {config.firm_name}
      </p>
      {has(config.firm_tagline) ? (
        <p
          style={{
            ...margin(8, 0, 0, 0),
            fontFamily: nameFont,
            fontSize: 12,
            lineHeight: 1.4,
            fontWeight: 'bold',
            letterSpacing: 3,
            textTransform: 'uppercase',
            color: colors.muted,
            textAlign: 'center',
          }}
        >
          {config.firm_tagline}
        </p>
      ) : null}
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
