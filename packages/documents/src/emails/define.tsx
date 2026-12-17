import type { EmailConfig } from '@legarec/contracts';
import type { ReactElement } from 'react';

/** What the component of an e-mail receives: its data read by its schema, the values of the firm, its subject (its title). */
export interface EmailProps<Data> {
  data: Data;
  config: EmailConfig;
  subject: string;
}
/** An e-mail ready to render: its subject on one line, and its element. */
export interface BuiltEmail {
  subject: string;
  element: ReactElement;
}
export type EmailBuilder = (data: unknown, config: EmailConfig) => BuiltEmail;

/** A header must stay on one line: no header can be injected through a subject. */
export const oneLine = (value: string) => value.replace(/[\r\n]+/gu, ' ').trim();

/**
 * An e-mail: its schema reads the data (unknown keys dropped: only the reminders declare `case.access_code`), its subject is
 * plain text (a header, never HTML), its component the body.
 */
export function defineEmail<Data>(
  schema: { parse(value: unknown): Data },
  subject: (data: Data, config: EmailConfig) => string,
  Email: (props: EmailProps<Data>) => ReactElement,
): EmailBuilder {
  return (input, config) => {
    const data = schema.parse(input);
    const line = oneLine(subject(data, config));
    return { subject: line, element: <Email data={data} config={config} subject={line} /> };
  };
}
