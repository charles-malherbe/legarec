import type { CSSProperties } from 'react';

/** Couleurs des e-mails, reprises à l'identique des modèles Handlebars. */
export const colors = {
  navy: '#002B74',
  green: '#15803D',
  /** Rappel avant échéance (archive du 30/12/2026). */
  teal: '#0F766E',
  orange: '#C2410C',
  red: '#B91C1C',
  yellow: '#FCBE03',
  text: '#374151',
  ink: '#111827',
  calloutText: '#1F2937',
  muted: '#5D7087',
  border: '#E2E8F0',
  borderStrong: '#D5DCE6',
  panel: '#F3F6FA',
  footerBg: '#F4F4F4',
  footerText: '#555555',
  white: '#FFFFFF',
} as const;

/** Couleur d'accent d'un e-mail : bandeau, titre, bouton, encadré. */
export type Accent = 'navy' | 'green' | 'teal' | 'orange' | 'red';

/** Fond des encadrés selon l'accent. */
export const calloutBackground: Record<Accent, string> = {
  navy: colors.panel,
  green: '#F0FDF4',
  teal: '#F0FDFA',
  orange: '#FFF7ED',
  red: '#FEF2F2',
};

export const font = 'Arial, Helvetica, sans-serif';
/** Legarec: the name of the firm in the header, in the typeface of its logo (26/12/2026); Arial where a mailbox does not load it. */
export const nameFont = 'Poppins, Arial, Helvetica, sans-serif';
export const NAME_FONT_CSS =
  "@font-face { font-family: 'Poppins'; font-style: normal; font-weight: 700; src: url('https://media.legarec.fr/e-mails/v3/poppins-latin-700-normal.woff') format('woff'); }";
export const monoFont = "Consolas, 'Courier New', monospace";

/** Logo écrit en dur dans les relances (elles n'utilisent pas `config`). */
export const RECOVERY_LOGO_URL = 'https://media.legarec.fr/e-mails/v1/legarec-logo-en-tete.png';

/**
 * Marges et retraits écrits en propriétés longues (margin-top, margin-right…),
 * comme dans les modèles d'origine : certaines messageries lisent mal les abréviations.
 */
export const margin = (top: number | string, right: number | string, bottom: number | string, left: number | string): CSSProperties => ({
  marginTop: top,
  marginRight: right,
  marginBottom: bottom,
  marginLeft: left,
});

export const padding = (top: number | string, right: number | string, bottom: number | string, left: number | string): CSSProperties => ({
  paddingTop: top,
  paddingRight: right,
  paddingBottom: bottom,
  paddingLeft: left,
});

/** Élément masqué partout, y compris dans Outlook pour Windows. */
export const hidden: CSSProperties = { display: 'none', maxHeight: 0, overflow: 'hidden', msoHide: 'all' };
