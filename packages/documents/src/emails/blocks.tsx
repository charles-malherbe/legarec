import { Heading, Link, Text } from '@react-email/components';
import type { CSSProperties, ReactNode } from 'react';
import type { EmailConfig } from '@legarec/contracts';

/**
 * The pieces every e-mail is built from, with the inline styles of the kit `kits/emails-handlebars` (Arial, tables of
 * presentation, colours of the firm): the kit stays the reference, each e-mail says the same words in the same places.
 */
export const FONT = 'Arial, Helvetica, sans-serif';
export const COLORS = {
  navy: '#002B74',
  gold: '#FCBE03',
  muted: '#5D7087',
  body: '#374151',
  ink: '#111827',
  dark: '#1F2937',
  border: '#E2E8F0',
  panel: '#F3F6FA',
  footer: '#555555',
} as const;
export type Tone = 'navy' | 'green' | 'orange' | 'red';
/** Each tone: its colour, and the pale background of its callouts. */
export const TONES: Record<Tone, { main: string; soft: string }> = {
  navy: { main: '#002B74', soft: '#F3F6FA' },
  green: { main: '#15803D', soft: '#F0FDF4' },
  orange: { main: '#C2410C', soft: '#FFF7ED' },
  red: { main: '#B91C1C', soft: '#FEF2F2' },
};

/** The properties of Outlook (`mso-*`), which React writes as it receives them. */
export type EmailStyle = CSSProperties & { [property: `mso${string}`]: string | number | undefined };

// The type parameters must be named as React names them, to merge with its declarations.
/* eslint-disable @typescript-eslint/no-unused-vars */
declare module 'react' {
  /** The background of a cell or a table for the clients that ignore its style (Outlook): as in the kit. */
  interface TdHTMLAttributes<T> {
    bgcolor?: string | undefined;
  }
  interface TableHTMLAttributes<T> {
    bgcolor?: string | undefined;
  }
}
/* eslint-enable @typescript-eslint/no-unused-vars */
export const margin = (top: string, right: string, bottom: string, left: string) => ({
  marginTop: top,
  marginRight: right,
  marginBottom: bottom,
  marginLeft: left,
});
export const padding = (top: string, right: string, bottom: string, left: string) => ({
  paddingTop: top,
  paddingRight: right,
  paddingBottom: bottom,
  paddingLeft: left,
});
export const font = (fontSize: string, lineHeight: number | string, color: string): CSSProperties => ({ fontFamily: FONT, fontSize, lineHeight, color });

/** A table of presentation, its rows in a body. */
export function Table({ children, style, width, align }: { children: ReactNode; style?: CSSProperties; width?: string; align?: 'center' }) {
  return (
    <table role="presentation" width={width} align={align} cellSpacing={0} cellPadding={0} border={0} style={{ borderCollapse: 'collapse', ...style }}>
      <tbody>{children}</tbody>
    </table>
  );
}

/** A row of the content, 40 px from each side. */
export function Block({ top, bottom, children }: { top: string; bottom: string; children: ReactNode }) {
  return (
    <tr>
      <td style={padding(top, '40px', bottom, '40px')}>{children}</td>
    </tr>
  );
}

/** A paragraph of the body: 15 px, grey ink. */
export function P({ children, mt = '0', mb = '16px', style }: { children: ReactNode; mt?: string; mb?: string; style?: CSSProperties }) {
  return <Text style={{ ...margin(mt, '0', mb, '0'), ...font('15px', 1.65, COLORS.body), ...style }}>{children}</Text>;
}

/** A small grey paragraph: the validity of a link, a note under a table. */
export function Note({ children, mb = '16px', center = false }: { children: ReactNode; mb?: string; center?: boolean }) {
  return <Text style={{ ...margin('0', '0', mb, '0'), ...font('13px', 1.65, COLORS.muted), ...(center ? { textAlign: 'center' } : {}) }}>{children}</Text>;
}

export function Title({ children, color = COLORS.navy }: { children: ReactNode; color?: string }) {
  return (
    <Heading as="h1" style={{ ...margin('0', '0', '20px', '0'), ...font('22px', 1.3, color), fontWeight: 'bold' }}>
      {children}
    </Heading>
  );
}

/** A label in capitals above a table. */
export function Label({ children, mt = '0px' }: { children: ReactNode; mt?: string }) {
  return <Text style={{ ...margin(mt, '0', '10px', '0'), ...font('12px', 1.4, COLORS.muted), fontWeight: 'bold', letterSpacing: '1px' }}>{children}</Text>;
}

/** The badge above a title (« RELANCE DE PAIEMENT »). */
export function Badge({ children, color }: { children: ReactNode; color: string }) {
  return (
    <Table style={margin('0', '0', '14px', '0')}>
      <tr>
        <td
          bgcolor={color}
          style={{
            borderRadius: '4px',
            ...padding('6px', '12px', '6px', '12px'),
            ...font('11px', '14px', '#FFFFFF'),
            fontWeight: 'bold',
            letterSpacing: '1px',
            backgroundColor: color,
          }}
        >
          {children}
        </td>
      </tr>
    </Table>
  );
}

/** A blank line between blocks. */
export function Spacer() {
  return <Text style={{ ...margin('0', '0', '20px', '0'), fontSize: 0, lineHeight: 0 }}>{' '}</Text>;
}

/** The button of the e-mail: a cell of its colour, the link inside. */
export function Button({ href, color = COLORS.navy, children }: { href: string; color?: string; children: ReactNode }) {
  return (
    <Table align="center" style={margin('0', 'auto', '0', 'auto')}>
      <tr>
        <td align="center" bgcolor={color} style={{ borderRadius: '6px', ...padding('15px', '28px', '15px', '28px'), backgroundColor: color }}>
          <Link href={href} target="_blank" style={{ display: 'block', ...font('17px', '20px', '#FFFFFF'), fontWeight: 'bold', textDecoration: 'none' }}>
            {children}
          </Link>
        </td>
      </tr>
    </Table>
  );
}

const LINK: Record<'plain' | 'bold' | 'phone' | 'mutedPhone' | 'url', CSSProperties> = {
  plain: { color: COLORS.navy, textDecoration: 'underline' },
  bold: { color: COLORS.navy, textDecoration: 'underline', fontWeight: 'bold' },
  phone: { color: COLORS.navy, textDecoration: 'underline', whiteSpace: 'nowrap' },
  mutedPhone: { color: COLORS.muted, textDecoration: 'underline', whiteSpace: 'nowrap' },
  url: { color: COLORS.navy, textDecoration: 'underline', wordBreak: 'break-all' },
};
/** A link of the text, opened in a new window. */
export function A({ href, kind = 'plain', children }: { href: string; kind?: keyof typeof LINK; children: ReactNode }) {
  return (
    <Link href={href} target="_blank" style={LINK[kind]}>
      {children}
    </Link>
  );
}
export const PhoneLink = ({ config }: { config: EmailConfig }) => (
  <A href={`tel:${config.phone_href}`} kind="phone">
    {config.phone}
  </A>
);
export const PortalLink = ({ config }: { config: EmailConfig }) => (
  <A href={config.portal_url} kind="bold">
    {config.portal_label}
  </A>
);
const QUIET: Record<'plain' | 'phone' | 'bold', CSSProperties> = {
  plain: { color: COLORS.navy },
  phone: { color: COLORS.navy, whiteSpace: 'nowrap' },
  bold: { color: COLORS.navy, fontWeight: 'bold' },
};
/** A link of the text without underline, opened where it is clicked (the additions to the kit). */
export function QuietLink({ href, kind = 'plain', children }: { href: string; kind?: keyof typeof QUIET; children: ReactNode }) {
  return (
    <a href={href} style={QUIET[kind]}>
      {children}
    </a>
  );
}
export const MailLink = ({ email }: { email: string }) => <A href={`mailto:${email}`}>{email}</A>;

/** « Si le bouton ne fonctionne pas… », the link written out. */
export function FallbackLink({ href }: { href: string }) {
  return (
    <Note>
      Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br />
      <A href={href} kind="url">
        {href}
      </A>
    </Note>
  );
}

/** A table of facts: a label on the left, its value in bold on the right, a rule between the rows. */
export function Facts({ rows, mb = '20px' }: { rows: ([string, ReactNode] | false | null | undefined)[]; mb?: string }) {
  const shown = rows.filter((row): row is [string, ReactNode] => Boolean(row));
  return (
    <Table width="100%" style={{ border: `1px solid ${COLORS.border}`, borderRadius: '8px', ...margin('0', '0', mb, '0') }}>
      <tr>
        <td style={padding('4px', '18px', '4px', '18px')}>
          <Table width="100%">
            {shown.map(([label, value], index) => {
              const rule = index === 0 ? {} : { borderTop: `1px solid ${COLORS.border}` };
              return (
                <tr key={label}>
                  <td width="42%" style={{ ...padding('10px', '0', '10px', '0'), ...rule, ...font('13px', 1.4, COLORS.muted) }}>
                    {label}
                  </td>
                  <td width="58%" style={{ ...padding('10px', '0', '10px', '0'), ...rule, ...font('14px', 1.4, COLORS.ink), fontWeight: 'bold' }}>
                    {value}
                  </td>
                </tr>
              );
            })}
          </Table>
        </td>
      </tr>
    </Table>
  );
}

/** A coloured callout: its title, then its text. */
export function Callout({ tone, title, children }: { tone: Tone; title: ReactNode; children: ReactNode }) {
  const { main, soft } = TONES[tone];
  return (
    <Table width="100%">
      <tr>
        <td bgcolor={soft} style={{ ...padding('18px', '20px', '18px', '20px'), borderLeft: `4px solid ${main}`, backgroundColor: soft }}>
          <Text style={{ ...margin('0', '0', '8px', '0'), ...font('16px', 1.4, main), fontWeight: 'bold' }}>{title}</Text>
          <Text style={{ ...margin('0', '0', '0', '0'), ...font('14px', 1.65, COLORS.dark) }}>{children}</Text>
        </td>
      </tr>
    </Table>
  );
}

/** A framed panel with a navy rule on its left: a request, a code, a plan. */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <Table width="100%" style={margin('0', '0', '24px', '0')}>
      <tr>
        <td style={{ borderLeft: `3px solid ${COLORS.navy}`, ...padding('12px', '16px', '12px', '16px'), backgroundColor: '#F3F5F9' }}>{children}</td>
      </tr>
    </Table>
  );
}

/** A table of columns in capitals: rejected lines, measures, installments, cases. */
export function Grid({ head, rows }: { head: { label: string; right?: boolean }[]; rows: { key: string; cells: ReactNode[] }[] }) {
  const cell = (right: boolean | undefined) => ({
    ...padding('9px', '10px', '9px', '10px'),
    borderBottom: `1px solid ${COLORS.border}`,
    ...font('14px', 1.45, COLORS.ink),
    textAlign: right ? ('right' as const) : ('left' as const),
    verticalAlign: 'top' as const,
  });
  return (
    <Table width="100%">
      <tr>
        {head.map(({ label, right }) => (
          <td
            key={label}
            align={right ? 'right' : 'left'}
            style={{
              ...padding('8px', '10px', '8px', '10px'),
              borderBottom: `2px solid ${COLORS.border}`,
              ...font('12px', 1.4, COLORS.muted),
              fontWeight: 'bold',
              letterSpacing: '1px',
              textAlign: right ? 'right' : 'left',
            }}
          >
            {label}
          </td>
        ))}
      </tr>
      {rows.map(({ key, cells }) => (
        <tr key={key}>
          {cells.map((content, index) => (
            <td key={index} align={head[index]?.right ? 'right' : 'left'} style={cell(head[index]?.right)}>
              {content}
            </td>
          ))}
        </tr>
      ))}
    </Table>
  );
}

/** The total under a list, between two rules of its colour. */
export function TotalBar({ label, value, color }: { label: string; value: ReactNode; color: string }) {
  const rules = { ...padding('14px', '0', '14px', '0'), borderTop: `2px solid ${color}`, borderBottom: `2px solid ${color}` };
  return (
    <Table width="100%" style={margin('4px', '0', '0', '0')}>
      <tr>
        <td width="50%" style={{ ...rules, ...font('17px', 1.3, COLORS.ink), fontWeight: 'bold' }}>
          {label}
        </td>
        <td width="50%" align="right" style={{ ...rules, ...font('22px', 1.3, color), fontWeight: 'bold', textAlign: 'right' }}>
          {value}
        </td>
      </tr>
    </Table>
  );
}

/** « Moyens de paiement »: transfer and cheque, with the reference of the case. */
export function PaymentMeans({ reference, config }: { reference: string; config: EmailConfig }) {
  const title = { ...margin('0', '0', '6px', '0'), ...font('14px', 1.4, COLORS.navy), fontWeight: 'bold' } as const;
  const text = { ...margin('0', '0', '0', '0'), ...font('14px', 1.6, COLORS.body) } as const;
  return (
    <>
      <Heading as="h2" style={{ ...margin('0px', '0', '12px', '0'), ...font('17px', 1.3, COLORS.ink), fontWeight: 'bold' }}>
        Moyens de paiement
      </Heading>
      <Table width="100%" style={{ borderRadius: '8px' }}>
        <tr>
          <td bgcolor={COLORS.panel} style={{ ...padding('16px', '20px', '16px', '20px'), backgroundColor: COLORS.panel }}>
            <Text style={title}>Par virement bancaire</Text>
            <Text style={text}>
              Titulaire : {config.account_holder}
              {config.bank_name ? `, ${config.bank_name}` : null}
              <br />
              IBAN : {config.iban}
              <br />
              BIC : {config.bic}
              <br />
              Libellé à indiquer : <strong>{reference}</strong>
            </Text>
          </td>
        </tr>
        <tr>
          <td
            bgcolor={COLORS.panel}
            style={{ ...padding('16px', '20px', '16px', '20px'), borderTop: `1px solid ${COLORS.border}`, backgroundColor: COLORS.panel }}
          >
            <Text style={title}>Par chèque</Text>
            <Text style={text}>
              À l&apos;ordre de <strong>{config.cheque_payee}</strong>, à adresser à {config.cheque_address}, avec la référence <strong>{reference}</strong> au
              dos.
            </Text>
          </td>
        </tr>
      </Table>
    </>
  );
}

/** The signature of the firm, in bold, the name of the firm under it in grey. */
export function Signed({ by, children }: { by: string; children?: ReactNode }) {
  return (
    <Text style={{ ...margin('0', '0', '0', '0'), ...font('15px', 1.6, COLORS.ink) }}>
      <strong>{by}</strong>
      {children}
    </Text>
  );
}
export const FirmLine = ({ config }: { config: EmailConfig }) => (
  <>
    <br />
    <span style={{ color: COLORS.muted }}>{config.firm_name}</span>
  </>
);

/** « Veuillez agréer… » then the signature of a service of the firm: the letters to a debtor. */
export function FormalClosing({ config, by = 'Le service recouvrement' }: { config: EmailConfig; by?: string }) {
  return (
    <>
      <P mb="20px">Veuillez agréer, Madame, Monsieur, l&apos;expression de nos salutations distinguées.</P>
      <Signed by={by}>
        <FirmLine config={config} />
      </Signed>
    </>
  );
}

/** « Cordialement, » then « L'équipe … »: the e-mails to a creditor or to the team. */
export function TeamClosing({ config }: { config: EmailConfig }) {
  return (
    <>
      <P mb="12px">Cordialement,</P>
      <Signed by={`L'équipe ${config.firm_name}`} />
    </>
  );
}

/** « Pour toute question, contactez-nous… »: the line of the e-mails to a debtor. */
export function QuestionsLine({ config }: { config: EmailConfig }) {
  return (
    <P>
      Pour toute question, contactez-nous au <PhoneLink config={config} /> ou consultez votre dossier sur <PortalLink config={config} />.
    </P>
  );
}

/** « Bonjour Prénom, » or « Bonjour, ». */
export const Hello = ({ name }: { name?: string | undefined }) => <P>{name ? `Bonjour ${name},` : 'Bonjour,'}</P>;

/** Whether Handlebars would show a block for this value: an empty text, zero, false and an empty list hide it. */
export const shown = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : Boolean(value));
