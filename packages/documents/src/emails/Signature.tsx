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
const LETTER: EmailStyle = { width: '22px', padding: 0, ...exactly('13px', '19px'), fontWeight: 'bold', color: COLORS.muted, verticalAlign: 'top' };
const VALUE: EmailStyle = { padding: 0, ...exactly('13px', '19px'), color: '#16233B', verticalAlign: 'top' };
const LINK: EmailStyle = { color: COLORS.navy, textDecorationLine: 'none', textDecoration: 'none' };
/** As the link of React Email writes it, without its library: Mon compte draws this signature too (26/12/2026). */
function Link({ href, style, children }: { href: string; style: EmailStyle; children: ReactNode }) {
  return (
    <a href={href} style={style} target="_blank">
      {children}
    </a>
  );
}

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

function Line({ letter, children }: { letter: string; children: ReactNode }) {
  return (
    <tr>
      <td width="22" style={LETTER}>
        {` ${letter}`}
      </td>
      <td style={VALUE}>{children}</td>
    </tr>
  );
}

export interface SignatureProps {
  sender: StaffMessageData['sender'];
  config: Pick<EmailConfig, 'phone' | 'phone_href' | 'firm_address' | 'website_url' | 'website_label'>;
}

/**
 * The signature of a colleague (partial `signature` of the kit addition `staff-message`): the charte of the firm's mail
 * signatures, without what the e-mail already shows (logo, SIREN). The 3CX number stays: only the signature gives the
 * extension, dialled after a pause.
 */
export function Signature({ sender, config }: SignatureProps) {
  const extension = sender.extension ? `,${sender.extension}` : '';
  return (
    <Frame background="#FFFFFF">
      <tr>
        <td bgcolor="#FFFFFF" style={{ padding: '14px 18px 14px 18px', backgroundColor: '#FFFFFF' }}>
          <Frame>
            <tr>
              <td
                width="3"
                bgcolor={COLORS.navy}
                style={{ width: '3px', backgroundColor: COLORS.navy, fontSize: '1px', lineHeight: '1px', msoLineHeightRule: 'exactly' } as EmailStyle}
              >
                {' '}
              </td>
              <td style={{ padding: '0 0 0 14px', verticalAlign: 'top' }}>
                <Frame>
                  <tr>
                    <td style={{ padding: 0, ...exactly('17px', '22px'), fontWeight: 'bold', color: COLORS.navy }}>{sender.full_name}</td>
                  </tr>
                  {sender.job_title ? (
                    <tr>
                      <td style={{ padding: '2px 0 0 0', ...exactly('13px', '18px'), color: COLORS.muted }}>{sender.job_title}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <td style={{ padding: '10px 0 12px 0' }}>
                      <Frame>
                        <tr>
                          <td
                            width="36"
                            height="2"
                            bgcolor={COLORS.gold}
                            style={
                              {
                                width: '36px',
                                height: '2px',
                                backgroundColor: COLORS.gold,
                                fontSize: '1px',
                                lineHeight: '1px',
                                msoLineHeightRule: 'exactly',
                              } as EmailStyle
                            }
                          >
                            {' '}
                          </td>
                        </tr>
                      </Frame>
                    </td>
                  </tr>
                  <tr>
                    <td style={{ padding: 0 }}>
                      <Frame>
                        <Line letter="E">
                          <Link href={`mailto:${sender.email}`} style={LINK}>
                            {sender.email}
                          </Link>
                        </Line>
                        <Line letter="T">
                          <Link href={`tel:${sender.phone_href || config.phone_href}${extension}`} style={{ ...LINK, whiteSpace: 'nowrap' }}>
                            {sender.phone || config.phone}
                            {sender.extension ? ` · poste ${sender.extension}` : null}
                          </Link>
                        </Line>
                        <Line letter="A">{config.firm_address}</Line>
                        <Line letter="W">
                          <Link href={config.website_url} style={LINK}>
                            {config.website_label}
                          </Link>
                        </Line>
                      </Frame>
                    </td>
                  </tr>
                </Frame>
              </td>
            </tr>
            <tr>
              <td colSpan={2} style={{ padding: '12px 0 0 0', ...exactly('11px', '15px'), color: COLORS.muted }}>
                Ce message est confidentiel. S’il ne vous est pas destiné, merci de le signaler à l’expéditeur et de le supprimer.
              </td>
            </tr>
          </Frame>
        </td>
      </tr>
    </Frame>
  );
}
