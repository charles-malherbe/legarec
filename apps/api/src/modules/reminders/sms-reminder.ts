import { formatCents, PLACEHOLDER, type Zones } from '@legarec/contracts';
import { TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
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

/**
 * The reminder by SMS of a case (07/12/2026, question 387): the version in service of « Relance SMS J+21 », or the validated
 * one of the catalogue, filled with the case as it stands, read with the rights of the colleague. `NOT_AVAILABLE` when the
 * template asks for a field an SMS does not carry; `FIRM_INCOMPLETE` when a value is still between brackets.
 */
export async function smsReminderText(
  tx: Transaction,
  ledgers: Ledgers,
  facts: { caseId: string; today: string; portal: string },
): Promise<{ text: string } | { refusal: 'NOT_AVAILABLE' | 'FIRM_INCOMPLETE' | 'NOTHING_DUE' | 'CASE_DISPUTED' }> {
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
  const whole = await ledgers.read(facts.caseId, facts.today);
  const ledger = whole && claimableOf(whole);
  const owed = ledger && owedOf(ledger);
  if (!ledger || !owed || owed.principal + owed.interest + owed.fees <= 0) return { refusal: nothingToClaim(whole) };
  const published = await tx.templateVersion.findFirst({
    where: { templateCode: SMS_REMINDER_TEMPLATE, state: 'PUBLISHED' },
    select: { source: true, format: true },
  });
  const item = TEMPLATE_CATALOGUE.find((entry) => entry.id === SMS_REMINDER_TEMPLATE)!;
  const text = renderSms(servedZones(item, published), {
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
