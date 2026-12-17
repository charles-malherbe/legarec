import type { ReactNode } from 'react';
import { type Accent, calloutBackground, colors, font, margin, monoFont, padding } from '../theme';
import { presentation } from './layout';
import { H2 } from './text';

/* ------------------------------------------------------------------ Bouton */

/**
 * Bouton « à toute épreuve » : cellule de tableau colorée (bgcolor doublé pour Outlook)
 * contenant le lien. Reste lisible si la messagerie bloque les styles.
 */
export function Button({ href, color = colors.navy, children }: { href: string; color?: string; children: ReactNode }) {
  return (
    <table {...presentation} align="center" style={{ borderCollapse: 'collapse', ...margin(0, 'auto', 0, 'auto') }}>
      <tbody>
        <tr>
          <td
            align="center"
            bgcolor={color}
            style={{ borderRadius: 6, ...padding(15, 28, 15, 28), backgroundColor: color }}
          >
            <a
              href={href}
              target="_blank"
              style={{
                display: 'block',
                fontFamily: font,
                fontSize: 17,
                lineHeight: '20px',
                fontWeight: 'bold',
                color: colors.white,
                textDecoration: 'none',
              }}
            >
              {children}
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/* --------------------------------------------------------------- Étiquette */

/** Étiquette en capitales au-dessus du titre (ex. « CHÈQUE IMPAYÉ »). */
export function Badge({ color, children }: { color: string; children: ReactNode }) {
  return (
    <table {...presentation} style={{ borderCollapse: 'collapse', ...margin(0, 0, 14, 0) }}>
      <tbody>
        <tr>
          <td
            bgcolor={color}
            style={{
              borderRadius: 4,
              ...padding(6, 12, 6, 12),
              fontFamily: font,
              fontSize: 11,
              lineHeight: '14px',
              fontWeight: 'bold',
              letterSpacing: 1,
              color: colors.white,
              backgroundColor: color,
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------- Tableau de détails */

export interface DetailRow {
  label: ReactNode;
  value: ReactNode;
  /** Ligne affichée seulement si vrai (par défaut : affichée). */
  show?: boolean;
}

/**
 * Cadre à deux colonnes « libellé / valeur ».
 * `mb` : marge du bas du cadre (20 par défaut ; `null` pour aucune marge).
 * `wrap` : coupe les valeurs longues (références du dossier des relances).
 */
export function DetailsTable({ rows, mb = 20, wrap }: { rows: DetailRow[]; mb?: number | null; wrap?: boolean }) {
  const visible = rows.filter((row) => row.show !== false);
  return (
    <table
      {...presentation}
      width="100%"
      style={{
        borderCollapse: 'collapse',
        border: `1px solid ${colors.border}`,
        borderRadius: 8,
        ...(mb === null ? {} : margin(0, 0, mb, 0)),
      }}
    >
      <tbody>
        <tr>
          <td style={padding(4, 18, 4, 18)}>
            <table {...presentation} width="100%" style={{ borderCollapse: 'collapse' }}>
              <tbody>
                {visible.map((row, i) => {
                  const rule = i === 0 ? {} : { borderTop: `1px solid ${colors.border}` };
                  return (
                    <tr key={i}>
                      <td
                        width="42%"
                        style={{
                          ...padding(10, wrap ? 12 : 0, 10, 0),
                          ...rule,
                          fontFamily: font,
                          fontSize: 13,
                          lineHeight: 1.4,
                          color: colors.muted,
                        }}
                      >
                        {row.label}
                      </td>
                      <td
                        width="58%"
                        style={{
                          ...padding(10, 0, 10, 0),
                          ...rule,
                          fontFamily: font,
                          fontSize: 14,
                          lineHeight: 1.4,
                          fontWeight: 'bold',
                          color: colors.ink,
                          ...(wrap ? { wordBreak: 'break-word' } : {}),
                        }}
                      >
                        {row.value}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/* ---------------------------------------------------------------- Encadré */

/** Encadré avec filet de couleur à gauche : titre en couleur, texte en dessous. */
export function Callout({ accent, title, children }: { accent: Accent; title: ReactNode; children: ReactNode }) {
  const color = colors[accent];
  const background = calloutBackground[accent];
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse' }}>
      <tbody>
        <tr>
          <td
            bgcolor={background}
            style={{ ...padding(18, 20, 18, 20), borderLeft: `4px solid ${color}`, backgroundColor: background }}
          >
            <p style={{ ...margin(0, 0, 8, 0), fontFamily: font, fontSize: 16, lineHeight: 1.4, fontWeight: 'bold', color }}>
              {title}
            </p>
            <p style={{ ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 14, lineHeight: 1.65, color: colors.calloutText }}>
              {children}
            </p>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------- Tableau de données */

export interface Column {
  label: string;
  align?: 'left' | 'right';
}

/** Tableau à colonnes (échéances, lignes rejetées, mesures, détail par dossier). */
export function DataTable({ columns, rows }: { columns: Column[]; rows: ReactNode[][] }) {
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse' }}>
      <tbody>
        <tr>
          {columns.map((column, i) => {
            const align = column.align ?? 'left';
            return (
              <td
                key={i}
                align={align}
                style={{
                  ...padding(8, 10, 8, 10),
                  borderBottom: `2px solid ${colors.border}`,
                  fontFamily: font,
                  fontSize: 12,
                  lineHeight: 1.4,
                  fontWeight: 'bold',
                  letterSpacing: 1,
                  color: colors.muted,
                  textAlign: align,
                }}
              >
                {column.label}
              </td>
            );
          })}
        </tr>
        {rows.map((cells, r) => (
          <tr key={r}>
            {cells.map((cell, c) => {
              const align = columns[c]?.align ?? 'left';
              return (
                <td
                  key={c}
                  align={align}
                  style={{
                    ...padding(9, 10, 9, 10),
                    borderBottom: `1px solid ${colors.border}`,
                    fontFamily: font,
                    fontSize: 14,
                    lineHeight: 1.45,
                    color: colors.ink,
                    textAlign: align,
                    verticalAlign: 'top',
                  }}
                >
                  {cell}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------------------ Total */

/** Ligne de total encadrée de deux filets de couleur. */
export function TotalRow({ label, value, color }: { label: ReactNode; value: ReactNode; color: string }) {
  const rules = { borderTop: `2px solid ${color}`, borderBottom: `2px solid ${color}` };
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(4, 0, 0, 0) }}>
      <tbody>
        <tr>
          <td
            width="50%"
            style={{
              ...padding(14, 0, 14, 0),
              ...rules,
              fontFamily: font,
              fontSize: 17,
              lineHeight: 1.3,
              fontWeight: 'bold',
              color: colors.ink,
            }}
          >
            {label}
          </td>
          <td
            width="50%"
            align="right"
            style={{
              ...padding(14, 0, 14, 0),
              ...rules,
              fontFamily: font,
              fontSize: 22,
              lineHeight: 1.3,
              fontWeight: 'bold',
              color,
              textAlign: 'right',
            }}
          >
            {value}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/* ----------------------------------------------------- Moyens de paiement */

export interface PaymentMethodsProps {
  /** Titulaire du compte. */
  holder: string;
  bankName?: string | null;
  iban: string;
  bic?: string | null;
  /** Référence à indiquer en libellé et au dos du chèque. */
  reference: string;
  /** Ordre des chèques. */
  payee: string;
  /** Adresse d'envoi des chèques. */
  address: string;
}

/** Bloc « Moyens de paiement » : virement puis chèque. */
export function PaymentMethods({ holder, bankName, iban, bic, reference, payee, address }: PaymentMethodsProps) {
  const title = { ...margin(0, 0, 6, 0), fontFamily: font, fontSize: 14, lineHeight: 1.4, fontWeight: 'bold', color: colors.navy } as const;
  const text = { ...margin(0, 0, 0, 0), fontFamily: font, fontSize: 14, lineHeight: 1.6, color: colors.text } as const;
  return (
    <>
      <H2>Moyens de paiement</H2>
      <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', borderRadius: 8 }}>
        <tbody>
          <tr>
            <td bgcolor={colors.panel} style={{ ...padding(16, 20, 16, 20), backgroundColor: colors.panel }}>
              <p style={title}>Par virement bancaire</p>
              <p style={text}>
                Titulaire : {holder}
                {bankName ? `, ${bankName}` : null}
                <br />
                IBAN : {iban}
                <br />
                {bic ? (
                  <>
                    BIC : {bic}
                    <br />
                  </>
                ) : null}
                Libellé à indiquer : <strong>{reference}</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td
              bgcolor={colors.panel}
              style={{ ...padding(16, 20, 16, 20), borderTop: `1px solid ${colors.border}`, backgroundColor: colors.panel }}
            >
              <p style={title}>Par chèque</p>
              <p style={text}>
                À l'ordre de <strong>{payee}</strong>, à adresser à {address}, avec la référence <strong>{reference}</strong> au dos.
              </p>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

/* --------------------------------------------------------- Carte de facture */

export interface CardRow {
  label: ReactNode;
  value: ReactNode;
  show?: boolean;
  /** Ligne de total de la carte : filet au-dessus et texte gras. */
  total?: boolean;
}

/** Carte grise des relances : une facture, ou le récapitulatif du dossier. */
export function InfoCard({ title, rows }: { title: ReactNode; rows: CardRow[] }) {
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(0, 0, 12, 0) }}>
      <tbody>
        <tr>
          <td
            bgcolor={colors.panel}
            style={{ ...padding(18, 20, 18, 20), borderRadius: 8, backgroundColor: colors.panel }}
          >
            <table {...presentation} width="100%" style={{ borderCollapse: 'collapse' }}>
              <tbody>
                <tr>
                  <td
                    colSpan={2}
                    style={{ ...padding(0, 0, 10, 0), fontFamily: font, fontSize: 15, lineHeight: 1.4, fontWeight: 'bold', color: colors.navy }}
                  >
                    {title}
                  </td>
                </tr>
                {rows
                  .filter((row) => row.show !== false)
                  .map((row, i) => {
                    const cell = row.total
                      ? {
                          ...padding(8, 0, 0, 0),
                          borderTop: `1px solid ${colors.borderStrong}`,
                          fontFamily: font,
                          fontSize: 14,
                          lineHeight: 1.5,
                          fontWeight: 'bold',
                          color: colors.ink,
                        }
                      : { ...padding(4, 0, 4, 0), fontFamily: font, fontSize: 14, lineHeight: 1.5 };
                    return (
                      <tr key={i}>
                        <td width="60%" style={{ ...cell, ...(row.total ? {} : { color: colors.muted }) }}>
                          {row.label}
                        </td>
                        <td width="40%" align="right" style={{ ...cell, ...(row.total ? {} : { color: colors.ink }), textAlign: 'right' }}>
                          {row.value}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/* ------------------------------------------------- Citation, code, détails */

/** Citation en italique sur fond gris (commentaire du débiteur). */
export function Quote({ children }: { children: ReactNode }) {
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(0, 0, 8, 0) }}>
      <tbody>
        <tr>
          <td
            bgcolor={colors.panel}
            style={{
              ...padding(14, 18, 14, 18),
              borderLeft: `3px solid ${colors.border}`,
              fontFamily: font,
              fontSize: 14,
              lineHeight: 1.6,
              fontStyle: 'italic',
              color: colors.text,
              backgroundColor: colors.panel,
            }}
          >
            « {children} »
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** Bloc à chasse fixe qui garde les retours à la ligne (détails techniques). */
export function CodeBox({ children }: { children: ReactNode }) {
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(0, 0, 8, 0) }}>
      <tbody>
        <tr>
          <td
            className="mono"
            bgcolor={colors.panel}
            style={{
              ...padding(14, 16, 14, 16),
              borderRadius: 6,
              fontFamily: monoFont,
              fontSize: 12,
              lineHeight: 1.5,
              color: colors.ink,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              backgroundColor: colors.panel,
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

/** Code à saisir, en grand et espacé. */
export function BigCode({ children }: { children: ReactNode }) {
  return (
    <table {...presentation} width="100%" style={{ borderCollapse: 'collapse', ...margin(0, 0, 16, 0) }}>
      <tbody>
        <tr>
          <td
            align="center"
            bgcolor={colors.panel}
            style={{
              ...padding(16, 20, 16, 20),
              borderRadius: 8,
              fontFamily: font,
              fontSize: 28,
              lineHeight: 1.2,
              fontWeight: 'bold',
              letterSpacing: 6,
              color: colors.ink,
              textAlign: 'center',
              backgroundColor: colors.panel,
            }}
          >
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
