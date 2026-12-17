import type { CSSProperties, ReactNode } from 'react';
import { colors, font, margin } from '../theme';

/** Titre principal (22 px), dans la couleur d'accent. */
export function H1({ color = colors.navy, children }: { color?: string; children: ReactNode }) {
  return (
    <h1 style={{ ...margin(0, 0, 20, 0), fontFamily: font, fontSize: 22, lineHeight: 1.3, fontWeight: 'bold', color }}>
      {children}
    </h1>
  );
}

/** Titre de section (17 px), par exemple « Moyens de paiement ». */
export function H2({ children }: { children: ReactNode }) {
  return (
    <h2 style={{ ...margin(0, 0, 12, 0), fontFamily: font, fontSize: 17, lineHeight: 1.3, fontWeight: 'bold', color: colors.ink }}>
      {children}
    </h2>
  );
}

/** Paragraphe du corps (15 px). `mb` : marge du bas en pixels (16 par défaut). */
export function P({ mb = 16, children }: { mb?: number; children: ReactNode }) {
  return (
    <p style={{ ...margin(0, 0, mb, 0), fontFamily: font, fontSize: 15, lineHeight: 1.65, color: colors.text }}>{children}</p>
  );
}

/** Petit texte gris (13 px) : validité d'un lien, lien de secours, mentions. */
export function Small({ mb = 16, center, children }: { mb?: number; center?: boolean; children: ReactNode }) {
  return (
    <p
      style={{
        ...margin(0, 0, mb, 0),
        fontFamily: font,
        fontSize: 13,
        lineHeight: 1.65,
        color: colors.muted,
        ...(center ? { textAlign: 'center' } : {}),
      }}
    >
      {children}
    </p>
  );
}

/** Lien secondaire centré (14 px), sous un bouton. */
export function CenteredLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <p style={{ ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 14, lineHeight: 1.65, color: colors.text, textAlign: 'center' }}>
      <A href={href}>{children}</A>
    </p>
  );
}

/** Surtitre en capitales (12 px), au-dessus d'un tableau. */
export function Eyebrow({ mt = 24, children }: { mt?: number; children: ReactNode }) {
  return (
    <p
      style={{
        ...margin(mt, 0, 10, 0),
        fontFamily: font,
        fontSize: 12,
        lineHeight: 1.4,
        fontWeight: 'bold',
        letterSpacing: 1,
        color: colors.muted,
      }}
    >
      {children}
    </p>
  );
}

/** Espace vertical de 20 px. */
export function Spacer() {
  return (
    <p data-skip-in-text style={{ ...margin(0, 0, 20, 0), fontSize: 0, lineHeight: 0 }}>
      {'\u00A0'}
    </p>
  );
}

type LinkVariant = 'default' | 'bold' | 'phone' | 'url';

const linkStyles: Record<LinkVariant, CSSProperties> = {
  default: { color: colors.navy, textDecoration: 'underline' },
  bold: { color: colors.navy, textDecoration: 'underline', fontWeight: 'bold' },
  phone: { color: colors.navy, textDecoration: 'underline', whiteSpace: 'nowrap' },
  url: { color: colors.navy, textDecoration: 'underline', wordBreak: 'break-all' },
};

/** Lien du texte, souligné en bleu marine. */
export function A({ href, variant = 'default', children }: { href: string; variant?: LinkVariant; children: ReactNode }) {
  return (
    <a href={href} target="_blank" style={linkStyles[variant]}>
      {children}
    </a>
  );
}

/** Texte qui ne doit pas être coupé en fin de ligne (téléphone). */
export function NoWrap({ children }: { children: ReactNode }) {
  return <span style={{ whiteSpace: 'nowrap' }}>{children}</span>;
}
