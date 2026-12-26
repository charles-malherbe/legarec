import { Img, Link } from '@react-email/components';
import type { CSSProperties, ReactNode } from 'react';
import type { EmailConfig, StaffMessageData } from '@legarec/contracts';
import { colors, font } from './firm/theme';

/** The firm's colours (`firm/theme.ts`), the gold of its band (`yellow`) included. */
const COLORS = { navy: colors.navy, muted: colors.muted, gold: colors.yellow } as const;
const FONT = font;
/** The properties of Outlook (`mso-*`), which React writes as it receives them. */
type EmailStyle = CSSProperties & { [property: `mso${string}`]: string | number | undefined };

// The type parameters must be named as React names them, to merge with its declarations.
/* eslint-disable @typescript-eslint/no-unused-vars */
declare module 'react' {
  /** The background of a table for the clients that ignore its style (Outlook). */
  interface TableHTMLAttributes<T> {
    bgcolor?: string | undefined;
  }
}
/* eslint-enable @typescript-eslint/no-unused-vars */

const TABLE: EmailStyle = { borderCollapse: 'collapse', msoTableLspace: '0pt', msoTableRspace: '0pt' };
const exactly = (size: string, lineHeight: string): EmailStyle => ({ fontFamily: FONT, fontSize: size, lineHeight, msoLineHeightRule: 'exactly' });
const VALUE: EmailStyle = { padding: 0, ...exactly('13px', '20px'), color: '#16233B', verticalAlign: 'top' };
/** The emblem of the media kit, not the whole logo (request of the user, 26/12/2026). */
const EMBLEM = { src: 'https://media.legarec.fr/marque/legarec-embleme-couleur.png', width: 72, height: 79 };
const LINK: EmailStyle = { color: COLORS.navy, textDecoration: 'none' };

function Frame({ children, background }: { children: ReactNode; background?: string }) {
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      bgcolor={background}
      style={{ ...TABLE, ...(background ? { backgroundColor: background } : {}) }}
    >
      <tbody>{children}</tbody>
    </table>
  );
}

function Line({ children }: { children: ReactNode }) {
  return (
    <tr>
      <td style={VALUE}>{children}</td>
    </tr>
  );
}

/**
 * The signature of a colleague, in the firm's colours (26/12/2026, request of the user: the same model as in the application):
 * its emblem, a gold line, then who writes, with the telephone, the address and the site as links. The 3CX number stays: only
 * the signature gives the extension, dialled after a pause. The espace shows this very drawing in « Mon compte ».
 */
export function Signature({ sender, config }: { sender: StaffMessageData['sender']; config: EmailConfig }) {
  const extension = sender.extension ? `,${sender.extension}` : '';
  return (
    <Frame background="#FFFFFF">
      <tr>
        <td bgcolor="#FFFFFF" style={{ padding: '14px 10px 14px 10px', backgroundColor: '#FFFFFF' }}>
          <Frame>
            <tr>
              <td width={EMBLEM.width} style={{ width: EMBLEM.width, padding: '0 14px 0 0', verticalAlign: 'middle' }}>
                <Img
                  {...EMBLEM}
                  alt={config.firm_name}
                  style={{ width: EMBLEM.width, height: EMBLEM.height, fontFamily: FONT, fontSize: 13, fontWeight: 'bold', color: COLORS.navy }}
                />
              </td>
              <td
                width="3"
                bgcolor={COLORS.gold}
                style={{ width: '3px', backgroundColor: COLORS.gold, fontSize: '1px', lineHeight: '1px', msoLineHeightRule: 'exactly' } as EmailStyle}
              >
                {'\u00a0'}
              </td>
              <td style={{ padding: '0 0 0 14px', verticalAlign: 'middle' }}>
                <Frame>
                  <tr>
                    <td style={{ padding: 0, ...exactly('16px', '22px'), fontWeight: 'bold', color: COLORS.navy }}>{sender.full_name}</td>
                  </tr>
                  {sender.job_title ? (
                    <tr>
                      <td style={{ ...VALUE, color: COLORS.muted }}>{sender.job_title}</td>
                    </tr>
                  ) : null}
                  <Line>
                    {'Tél. '}
                    <Link href={`tel:${sender.phone_href || config.phone_href}${extension}`} style={LINK}>
                      {`${sender.phone || config.phone}${sender.extension ? `, poste ${sender.extension}` : ''}`}
                    </Link>
                  </Line>
                  <Line>
                    <Link href={`mailto:${sender.email}`} style={LINK}>
                      {sender.email}
                    </Link>
                  </Line>
                  <Line>
                    <Link href={config.website_url} style={LINK}>
                      {config.website_label}
                    </Link>
                  </Line>
                  <Line>{config.firm_address}</Line>
                </Frame>
              </td>
            </tr>
            <tr>
              <td colSpan={3} style={{ padding: '12px 0 0 0', ...exactly('11px', '15px'), color: COLORS.muted }}>
                Ce message est confidentiel. S’il ne vous est pas destiné, merci de le signaler à l’expéditeur et de le supprimer.
              </td>
            </tr>
          </Frame>
        </td>
      </tr>
    </Frame>
  );
}
