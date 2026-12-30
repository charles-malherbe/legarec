import { smsIdentifier, formatCents, PLACEHOLDER, type CustomTemplateKind, type Zones } from '@legarec/contracts';
import { customTemplate, SMS_STOP_NOTICE, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import type { Transaction } from '../../platform/database/database';
import { claimableOf, nothingToClaim, owedOf, type Ledgers } from '../payments/ledger';
import { renderSmsText } from '../templates/engine';
import { servedZones } from '../templates/zones';

/** The template of Paramètres › Modèles a reminder by SMS leaves with: « Relance SMS J+21 ». */
export const SMS_REMINDER_TEMPLATE = 'sms';
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const short = (date: Date) => `${date.toISOString().slice(8, 10)}/${date.toISOString().slice(5, 7)}/${date.toISOString().slice(0, 4)}`;
const portalLabel = (url: string) => url.replace(/^https?:\/\//u, '').replace(/\/$/u, '');

/**
 * The text of a template of SMS for these values, as `renderSmsText` gives it (its zone `texte` filled, then the mention
 * « STOP », 15/12/2026): null when a field is missing, or the text empty or too long.
 */
export function renderSms(zones: Zones, values: Readonly<Record<string, string>>): string | null {
  return renderSmsText(zones, values);
}

interface SmsFacts {
  caseId: string;
  today: string;
  portal: string;
}
/** What an SMS may say of a case as it stands, read with the rights of the colleague; refused when nothing is claimed on it. */
async function smsValues(
  tx: Transaction,
  ledgers: Ledgers,
  facts: SmsFacts,
): Promise<{ values: Record<string, string> } | { refusal: 'NOTHING_DUE' | 'CASE_DISPUTED' }> {
  const found = await tx.case.findUniqueOrThrow({
    where: { id: facts.caseId },
    select: {
      reference: true,
      firstLetterReference: true,
      firstLetterOn: true,
      contactName: true,
      officer: { select: { firstName: true, lastName: true } },
      creditor: { select: { name: true } },
      debtor: { select: { name: true, siren: true } },
    },
  });
  const whole = await ledgers.read(facts.caseId, facts.today);
  const ledger = whole && claimableOf(whole);
  const owed = ledger && owedOf(ledger);
  if (!ledger || !owed || owed.principal + owed.interest + owed.fees <= 0) return { refusal: nothingToClaim(whole) };
  const values = {
    'dossier.reference': found.reference,
    'dossier.gestionnaire': found.officer ? `${found.officer.firstName} ${found.officer.lastName}` : '',
    'dossier.premier_courrier_reference': found.firstLetterReference ?? '',
    'dossier.premier_courrier_date': found.firstLetterOn ? short(found.firstLetterOn) : '',
    'debiteur.raison_sociale': found.debtor.name,
    'debiteur.identifiant': smsIdentifier(found.debtor.siren, found.reference),
    'debiteur.contact': found.contactName ?? '',
    // The name shown everywhere (30/12/2026), as the e-mails.
    'creancier.nom': found.creditor.name,
    'creance.principal': money(owed.principal),
    'creance.interets': money(owed.interest),
    'creance.indemnites': money(owed.fees),
    'creance.total': money(owed.principal + owed.interest + owed.fees),
    'date.jour': `${facts.today.slice(8, 10)}/${facts.today.slice(5, 7)}/${facts.today.slice(0, 4)}`,
    'paiement.lien': portalLabel(facts.portal),
  };
  return { values };
}

/**
 * The reminder by SMS of a case (07/12/2026, question 387): the version in service of « Relance SMS J+21 », or the validated
 * one of the catalogue, filled with the case. `NOT_AVAILABLE` when the template asks for a field an SMS does not carry;
 * `FIRM_INCOMPLETE` when a value is still between brackets.
 */
export async function smsReminderText(
  tx: Transaction,
  ledgers: Ledgers,
  facts: SmsFacts,
): Promise<{ text: string } | { refusal: 'NOT_AVAILABLE' | 'FIRM_INCOMPLETE' | 'NOTHING_DUE' | 'CASE_DISPUTED' }> {
  const read = await smsValues(tx, ledgers, facts);
  if ('refusal' in read) return read;
  const published = await tx.templateVersion.findFirst({
    where: { templateCode: SMS_REMINDER_TEMPLATE, state: 'PUBLISHED' },
    select: { source: true, format: true },
  });
  const item = TEMPLATE_CATALOGUE.find((entry) => entry.id === SMS_REMINDER_TEMPLATE)!;
  const text = renderSms(servedZones(item, published), read.values);
  if (!text) return { refusal: 'NOT_AVAILABLE' };
  return PLACEHOLDER.test(text) ? { refusal: 'FIRM_INCOMPLETE' } : { text };
}

/**
 * « Modèle » of the page SMS (30/12/2026): the templates of SMS in service, those of the catalogue then the firm's own once
 * published, filled with the case, without the mention « STOP » the screen adds. Left out: the hidden ones, the reminder
 * (« Envoyer une relance » sends it, with its own checks), and any whose field this case does not fill.
 */
export async function smsTemplateTexts(tx: Transaction, ledgers: Ledgers, facts: SmsFacts): Promise<{ id: string; name: string; text: string }[]> {
  const read = await smsValues(tx, ledgers, facts);
  if ('refusal' in read) return [];
  const hidden = new Set((await tx.hiddenTemplate.findMany({ select: { code: true } })).map((row) => row.code));
  const own = await tx.customTemplate.findMany({
    where: { removedAt: null, kind: 'SMS' },
    orderBy: { createdAt: 'asc' },
    select: { code: true, name: true, kind: true },
  });
  const items = [
    ...TEMPLATE_CATALOGUE.filter((item) => item.kind === 'SMS' && item.id !== SMS_REMINDER_TEMPLATE),
    ...own.map((row) => customTemplate({ code: row.code, name: row.name, kind: row.kind as CustomTemplateKind, date: '' })),
  ].filter((item) => !hidden.has(item.id));
  const versions = await tx.templateVersion.findMany({
    where: { templateCode: { in: items.map((item) => item.id) }, state: 'PUBLISHED' },
    select: { templateCode: true, source: true, format: true },
  });
  const values = Object.fromEntries(Object.entries(read.values).filter(([, value]) => value !== ''));
  return items.flatMap((item) => {
    const version = versions.find((row) => row.templateCode === item.id);
    // One of the firm's own says nothing before its first version is published.
    if (!version && own.some((row) => row.code === item.id)) return [];
    const text = renderSms(servedZones(item, version), values);
    if (!text || PLACEHOLDER.test(text)) return [];
    return [{ id: item.id, name: item.name, text: text.slice(0, -SMS_STOP_NOTICE.length).trim() }];
  });
}
