import { formatCents, PLACEHOLDER } from '@legarec/contracts';
import { sourceOf, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import type { Transaction } from '../../platform/database/database';
import { owedOf, type Ledgers } from '../payments/ledger';
import { STOP_NOTICE } from '../sms/sms.controller';

/** The template of Paramètres › Modèles a reminder by SMS leaves with: « Relance SMS J+21 ». */
export const SMS_REMINDER_TEMPLATE = 'sms';
/** What SMS Partner carries at most: ten messages of the GSM alphabet, as `app.queue_case_sms` takes them. */
const SMS_MAX = 1600;
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const short = (date: Date) => `${date.toISOString().slice(8, 10)}/${date.toISOString().slice(5, 7)}/${date.toISOString().slice(0, 4)}`;
const portalLabel = (url: string) => url.replace(/^https?:\/\//u, '').replace(/\/$/u, '');

/**
 * The text of a template of SMS for these values: comments out, the mention « STOP : répondez STOP » in place of its block,
 * each field replaced. A field the case does not give (the access code above all, never in an SMS) leaves it unfinished:
 * null, and nothing leaves. Spaces as one, as a text message reads.
 */
export function renderSms(source: string, values: Readonly<Record<string, string>>): string | null {
  let unknown = false;
  const text = source
    .replace(/\{\{!--[\s\S]*?--\}\}|\{\{![\s\S]*?\}\}/gu, '')
    .replace(/\{\{>\s*mention_sms\s*\}\}/gu, STOP_NOTICE)
    .replace(/\{\{\{?\s*([a-z_]+\.[a-z_]+)\s*\}?\}\}/gu, (_all, field: string) => {
      const value = values[field];
      if (value === undefined) unknown = true;
      return value ?? '';
    })
    .replace(/\s+/gu, ' ')
    .trim();
  return unknown || text.includes('{{') || text.length === 0 || text.length > SMS_MAX ? null : text;
}

/**
 * The reminder by SMS of a case (07/12/2026, question 387): the version in service of « Relance SMS J+21 », or the validated
 * one of the catalogue, filled with the case as it stands, read with the rights of the colleague. `NOT_AVAILABLE` when the
 * template asks for a field an SMS does not carry; `FIRM_INCOMPLETE` when a value is still between brackets.
 */
export async function smsReminderText(
  tx: Transaction,
  ledgers: Ledgers,
  facts: { caseId: string; today: string; portal: string },
): Promise<{ text: string } | { refusal: 'NOT_AVAILABLE' | 'FIRM_INCOMPLETE' | 'NOTHING_DUE' }> {
  const found = await tx.case.findUniqueOrThrow({
    where: { id: facts.caseId },
    select: {
      reference: true,
      firstLetterReference: true,
      firstLetterOn: true,
      contactName: true,
      officer: { select: { firstName: true, lastName: true } },
      creditor: { select: { name: true, legalName: true } },
      debtor: { select: { name: true } },
    },
  });
  const ledger = await ledgers.read(facts.caseId, facts.today);
  const owed = ledger && owedOf(ledger);
  if (!ledger || !owed || owed.principal + owed.interest + owed.fees <= 0) return { refusal: 'NOTHING_DUE' };
  const published = await tx.templateVersion.findFirst({
    where: { templateCode: SMS_REMINDER_TEMPLATE, state: 'PUBLISHED' },
    select: { source: true },
  });
  const item = TEMPLATE_CATALOGUE.find((entry) => entry.id === SMS_REMINDER_TEMPLATE)!;
  const text = renderSms(published?.source ?? sourceOf(item), {
    'dossier.reference': found.reference,
    'dossier.gestionnaire': found.officer ? `${found.officer.firstName} ${found.officer.lastName}` : '',
    'dossier.premier_courrier_reference': found.firstLetterReference ?? '',
    'dossier.premier_courrier_date': found.firstLetterOn ? short(found.firstLetterOn) : '',
    'debiteur.raison_sociale': found.debtor.name,
    'debiteur.contact': found.contactName ?? '',
    'creancier.nom': found.creditor.legalName ?? found.creditor.name,
    'creance.principal': money(owed.principal),
    'creance.interets': money(owed.interest),
    'creance.indemnites': money(owed.fees),
    'creance.total': money(owed.principal + owed.interest + owed.fees),
    'date.jour': `${facts.today.slice(8, 10)}/${facts.today.slice(5, 7)}/${facts.today.slice(0, 4)}`,
    'paiement.lien': portalLabel(facts.portal),
  });
  if (!text) return { refusal: 'NOT_AVAILABLE' };
  return PLACEHOLDER.test(text) ? { refusal: 'FIRM_INCOMPLETE' } : { text };
}
