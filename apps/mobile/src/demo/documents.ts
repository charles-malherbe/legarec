import { fill, type Zones } from '@legarec/contracts';
import { SMS_STOP_NOTICE } from '@legarec/contracts/templateCatalogue';

type Values = Readonly<Record<string, string>>;
/** The demonstration lays out no document: the previews of the templates show their words, filled with the example. */
const pageOf = ({ zones, values }: { zones: Zones; values: Values }) => ({
  subject: fill(zones.objet ?? '', values).text,
  html: Object.entries(zones)
    .filter(([name]) => name !== 'objet')
    .map(([, text]) => `<p>${escaped(fill(text, values).text).replace(/\n/gu, '<br>')}</p>`)
    .join(''),
});
const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;');
export const renderBilling = pageOf;
export const renderRecovery = pageOf;
export function smsText(zones: Zones, values: Values) {
  const { text, missing } = fill(zones.texte ?? '', values);
  return { text: `${text} ${SMS_STOP_NOTICE}`.replace(/\s+/gu, ' ').trim(), missing };
}
