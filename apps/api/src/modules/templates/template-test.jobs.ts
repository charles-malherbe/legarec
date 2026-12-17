import { formatCents, parseCents, sirenGroups, withCentsMark } from '@legarec/contracts';
import { customTemplate, sourceOf, TEMPLATE_CATALOGUE, TEMPLATE_SAMPLES, type StoredTemplate } from '@legarec/contracts/templateCatalogue';
import { nestedValues } from '@legarec/contracts/templateRender';
import { plainTextOf } from '@legarec/documents';
import { AUTOMATIC_SENDER, type AutomaticMessage } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type ResendClient } from '../../emails/resend';
import { postalOf } from '../../letters/postal';
import type { Transaction } from '../../platform/database/database';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import { SettingValues } from '../settings/values';
import type { Vault } from '../vault/vault';
import type { TemplateEngine } from './engine';

/** The roles that test a template, as they import it: PostgreSQL is asked again when the task runs. */
export const TESTERS = ['DIRECTOR', 'COLLECTION_MANAGER'];

/** A template of the catalogue or one the firm added and kept, and the source of its version in service. */
export async function servedTemplate(
  tx: Transaction,
  id: string,
): Promise<{ item: StoredTemplate; source: string; task: { catalogue: number } | { custom: string } } | null> {
  const index = TEMPLATE_CATALOGUE.findIndex((entry) => entry.id === id);
  let item = TEMPLATE_CATALOGUE[index];
  let task: { catalogue: number } | { custom: string } = { catalogue: index };
  if (!item) {
    const row = await tx.customTemplate.findFirst({ where: { code: id, removedAt: null }, select: { id: true, code: true, name: true, kind: true } });
    if (!row) return null;
    item = customTemplate({ code: row.code, name: row.name, kind: row.kind as 'LETTER' | 'EMAIL' | 'SMS', date: '' });
    task = { custom: row.id };
  }
  const published = await tx.templateVersion.findFirst({ where: { templateCode: item.id, state: 'PUBLISHED' }, select: { source: true } });
  return { item, source: published?.source ?? sourceOf(item), task };
}

/** A task carries identifiers only: the place of a template in the catalogue, or the row of one the firm added. */
export async function templateOfTask(tx: Transaction, payload: Record<string, unknown>): Promise<string | null> {
  if (typeof payload.catalogue === 'number') return TEMPLATE_CATALOGUE[payload.catalogue]?.id ?? null;
  if (typeof payload.custom !== 'string') return null;
  const row = await tx.customTemplate.findFirst({ where: { id: payload.custom, removedAt: null }, select: { code: true } });
  return row?.code ?? null;
}

/** The values of an example of the preview (the first by default), as the template reads them (`{{debiteur.contact}}`). */
function sampleData(index = 0): Record<string, Record<string, string>> {
  // The amounts of the example written as the firm writes them (« Séparateur des centimes », 14/12/2026).
  const values = Object.entries(TEMPLATE_SAMPLES[index]?.values ?? {}).map(([code, value]) => [code, withCentsMark(value)]);
  return nestedValues(Object.fromEntries(values));
}

/**
 * The invoices of an example as a letter reads them in a loop (« Détail de la créance »), and as their numbers in a sentence:
 * the principal of the example shared between them, the dates of the example.
 */
function sampleInvoices(sample: Record<string, Record<string, string>>) {
  const text = sample.creance?.factures ?? '';
  const numbers = text.split(/\s*(?:,|\set\s)\s*/u).filter(Boolean);
  // Read with the point or the comma before the cents.
  const principal = parseCents(sample.creance?.principal ?? '') ?? 0;
  const share = Math.floor(principal / Math.max(numbers.length, 1));
  const items = numbers.map((numero, index) => ({
    facture: {
      numero,
      date: sample.facture?.date ?? '',
      echeance: sample.facture?.echeance ?? '',
      montant: formatCents(index === 0 ? principal - share * (numbers.length - 1) : share, { decimals: 'always' }),
    },
  }));
  return Object.defineProperty(items, 'toString', { value: () => text, enumerable: false });
}

/** A field of the firm the letters may do without (the bank, the BIC): left out while between brackets. */
const typed = (value: string) => (PLACEHOLDER.test(value) ? '' : value);

/** An example of the preview with the values of the firm, as Paramètres gives them: what a test or a preview shows. */
export function exampleData(index: number, firm: (field: string) => string) {
  const sample = sampleData(index);
  return {
    ...sample,
    creance: { ...sample.creance, factures: sampleInvoices(sample) },
    cabinet: {
      ...sample.cabinet,
      nom: firm('name'),
      adresse: firm('address'),
      telephone: firm('phone'),
      email: firm('email'),
      siren: sirenGroups(firm('siren')),
      tva: firm('vat'),
      titulaire: firm('holder'),
      ordre_cheques: firm('chequePayee'),
      adresse_cheques: firm('chequeAddress'),
      ville: postalOf(firm('address'))?.city ?? '',
      banque: typed(firm('bankName')),
      bic: typed(firm('bic')),
    },
    paiement: { ...sample.paiement, iban: firm('iban') },
  };
}

export interface TemplateTestParts {
  /** The rights of the worker: the key is read by them alone. */
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  resend: Pick<ResendClient, 'send'>;
  /** The engine of Paramètres › Modèles: the blocks of a letter (`en_tete`, `mentions_recouvrement`) an e-mail of the catalogue quotes. */
  engine: TemplateEngine;
  production: boolean;
  /** « Production » in Paramètres techniques › E-mails (was RESEND_ENV), read again each minute: without it, a key only writes to the test addresses. */
  real: () => boolean;
  devRecipients: readonly string[];
  simulate(message: AutomaticMessage): Promise<void>;
}

/**
 * « M’envoyer un test » of an e-mail template (question 210): its version in service, with the values of the first example
 * of the preview and those of the firm, to the address of whoever asked, by Resend with the key of the reminders. Nothing of
 * a real case. One try; a test that failed is asked again. Neither the address nor the message is logged or thrown.
 */
export function templateTestJobs({
  asWorker,
  vault,
  resend,
  engine,
  production,
  real,
  devRecipients,
  simulate,
}: TemplateTestParts): Record<string, JobDefinition> {
  return {
    'template-test': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ taskId, payload, asAuthor, authorize }) => {
        const asApplication = await authorize(async (tx) => {
          const [row] = await tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role()::text AS role`;
          return TESTERS.includes(row?.role ?? '');
        });
        const [served, me] = await asAuthor(
          async (tx) =>
            [
              await templateOfTask(tx, payload).then((id) => (id ? servedTemplate(tx, id) : null)),
              await tx.$queryRaw<{ email: string }[]>`SELECT u.email FROM users u WHERE u.id = app.user_id()`.then((rows) => rows[0]),
            ] as const,
        );
        if (!served || served.item.kind !== 'EMAIL') throw new GiveUp('NOT_AVAILABLE');
        if (!me) throw new GiveUp('AUTHOR_GONE');
        const settings = await asApplication((tx) => SettingValues.read(tx));
        const data = exampleData(0, (field: string) => settings.text('firm', 'cabinet', field));
        const sample = sampleData();
        let subject: string;
        let html: string;
        try {
          ({ subject, html } = engine.document({
            kind: 'EMAIL',
            source: served.source,
            subject: served.item.subject ?? served.item.name,
            data,
            address: (sample.debiteur?.adresse ?? '').split('\n'),
            reference: sample.dossier?.reference ?? '',
          }));
        } catch {
          throw new GiveUp('UNREADABLE_MESSAGE');
        }
        // A value of the firm, or a text of the template, still between brackets: nothing leaves with it.
        if (PLACEHOLDER.test(subject) || PLACEHOLDER.test(html)) throw new GiveUp('FIRM_INCOMPLETE');
        const [stored] = await asWorker(
          (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
        );
        const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
        if (!key && production) throw new TryLater('NO_KEY');
        if (key && !real() && !allowedOutsideProduction(me.email, devRecipients)) throw new GiveUp('DEV_RECIPIENT');
        const message: AutomaticMessage = { from: AUTOMATIC_SENDER, to: me.email, subject: `Test – ${subject}`, html, text: plainTextOf(html) };
        if (!key) return simulate(message);
        try {
          await resend.send(key, message, `template-test/${taskId}`);
        } catch (error) {
          if (error instanceof ProviderRefused) throw new GiveUp(error.code);
          throw new GiveUp('UNCERTAIN');
        }
      },
    },
  };
}
