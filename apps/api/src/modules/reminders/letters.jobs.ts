import { contactHours, smsIdentifier, formatCents, reminderAmount, sirenGroups, type Zones } from '@legarec/contracts';
import { ACCESS_CODE_FIELD, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import type { ClaimInvoice, LetterPlan, LetterSettlement } from '@legarec/documents';
import { randomBytes, randomUUID } from 'node:crypto';
import { ProviderRefused } from '../../emails/resend';
import { sameEstablishment, type CompanyRegister } from '../../letters/companies';
import { signatureImage } from '../../letters/layout';
import type { MySendingBoxClient, PostalAddress } from '../../letters/mysendingbox';
import { postalOf, streetLinesOf } from '../../letters/postal';
import { qrCodeSvg } from '../../letters/qrCode';
import { Audit } from '../../platform/audit/audit';
import { Keyring } from '../../platform/crypto/keyring';
import { databaseCode } from '../../platform/database/codes';
import type { Database, Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import { FirmIncomplete, PLACEHOLDER, type PdfRenderer } from '../../platform/pdf/pdf';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
import { bindingOf } from '../debtor-access/access-codes';
import { sealedBinding } from '../documents/sealed';
import { claimableOf, Ledgers, nothingToClaim, owedOf } from '../payments/ledger';
import { respectedOf } from '../payments/plans';
import { SettingValues } from '../settings/values';
import { keysIn } from '../vault/internal-keys';
import type { Vault } from '../vault/vault';
import { isInsolvent } from '../insolvency/insolvency';
import { LAST_PROMISE, promisedUntil, sendingDeadline, suspensionOf } from './contact-rules';
import { TemplateEngine } from '../templates/engine';
import { servedZones } from '../templates/zones';
import { markFailed, sentNote } from './sendings.jobs';

interface Parts {
  database: Database;
  vault: Vault;
  storage: Storage;
  pdf: Pick<PdfRenderer, 'render'>;
  /** The folder `templates/pdf`, next to the sources as to the built programs. */
  templates: string;
  mysendingbox: MySendingBoxClient;
  /** The rights of the worker, for what fails before the author has passed the check of the task. */
  asWorker: Run;
  /** In production, a missing key makes the letter wait; elsewhere it is simulated and nothing leaves the machine. */
  production: boolean;
  /**
   * « Production » in Paramètres techniques › Courriers (was MYSENDINGBOX_ENV), read again each minute: the letters are posted with the `live_` key. Without it, only the
   * `test_` key is read, and MySendingBox posts nothing.
   */
  real: () => boolean;
  /** Where the address of the debtor's portal is read. */
  portal: string;
  /**
   * The fingerprint of the link of a letter (`AuthKeys.debtorLink`): the QR code of a letter that asks for a payment opens the page of access
   * with the identifier filled in, never the code (30/12/2026). The link itself is only in the letter.
   */
  linkHash: (token: string) => Buffer;
  /**
   * The register of companies (question 112): a letter carries the access code only to an establishment it knows at that
   * address. Without it (the tests, by default), never.
   */
  companies?: CompanyRegister;
  now?: () => Date;
}

const id = (value: unknown): string => {
  if (typeof value !== 'string') throw new GiveUp('NO_IDENTIFIER');
  return value;
};
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const short = (value: Date | string) => {
  const iso = typeof value === 'string' ? value : value.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};
const long = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const plusDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The template of Paramètres › Modèles for each letter of the reminder form, and its level for the amounts (question 213). */
export const LETTERS = {
  FRIENDLY: { code: 'amiable', level: 1, category: 'REMINDER_LETTER', title: 'Relance amiable' },
  FIRM: { code: 'ferme', level: 2, category: 'REMINDER_LETTER', title: 'Relance ferme' },
  FORMAL_NOTICE: { code: 'demeure', level: 3, category: 'FORMAL_NOTICE', title: 'Mise en demeure' },
  // No reminder: what a settled case receives, filed with the receipts (Rédaction).
  CLEARANCE: { code: 'attestation', level: 0, category: 'RECEIPT', title: 'Attestation de solde' },
  // The plan that waits for its debtor, accepted in its space (question 76): no reminder either.
  PAYMENT_PLAN: { code: 'echeancier', level: 0, category: 'PAYMENT_PLAN', title: 'Proposition d’échéancier' },
} as const;
export type LetterTemplate = keyof typeof LETTERS;
/** Days the debtor is given to pay from the day of the letter (« date limite »), unless Rédaction gave 15 or 30. */
const DEADLINE_DAYS = 8;
export const LETTER_DELAYS: readonly number[] = [8, 15, 30];
/** Days the link of a letter still works after the date it gives to answer. */
const LINK_DAYS = 30;
export const delayOf = (value: unknown) => (typeof value === 'number' && LETTER_DELAYS.includes(value) ? value : DEADLINE_DAYS);
const METHODS = { TRANSFER: 'Virement', CHEQUE: 'Chèque' } as const;
const portalLabel = (url: string) => url.replace(/^https?:\/\//u, '').replace(/\/$/u, '');

export type Prepared =
  | { refusal: string }
  | {
      refusal: undefined;
      bytes: Buffer;
      to: PostalAddress;
      from: PostalAddress;
      firm: (field: string) => string;
      /** How the document of the case is named and filed. */
      title: string;
      category: (typeof LETTERS)[LetterTemplate]['category'];
      /** The letter that leaves, with the access code (question 118); `bytes` is then the copy without it, kept in the case. */
      original?: Buffer;
    };
type Facts =
  | { refusal: string }
  | {
      refusal: undefined;
      to: PostalAddress;
      siret: string;
      reference: string;
      /** The whole of what it asks for, or certifies as paid. */
      total: number;
      /** The merge fields as written (`creance.total`), the case as it stands. */
      values: Record<string, string>;
      /** The invoices of the claim, printed in « Détail de la créance ». */
      invoices: ClaimInvoice[];
      /** « Proposition d’échéancier »: its installments; « Attestation de solde »: the payments received (19/12/2026). */
      plan?: LetterPlan;
      settlement?: LetterSettlement;
      /** The zones of the version in service of Paramètres › Modèles, or of the catalogue (15/12/2026). */
      zones: Zones;
    };
/** What a letter tells the debtor to open their space with: their SIREN and the access code. */
export type Access = { siren: string; code: string };
/** Whether this letter may carry the code (question 112), asked once its address is known, outside any transaction. */
export type AccessFor = (to: PostalAddress, siret: string) => Promise<Access | null>;

/** The two reminders that only ask to be paid. */
const AMICABLE: ReadonlySet<LetterTemplate> = new Set(['FRIENDLY', 'FIRM']);

/** What the letter says, read with the rights of the colleague who asked: as the case stands when it leaves. */
async function factsOf(
  database: Database,
  tx: Transaction,
  caseId: string,
  template: LetterTemplate,
  today: string,
  portal: string,
  delay: number,
): Promise<Facts> {
  const found = await tx.case.findFirst({
    // A settled case is closed at once: its certificate is written after; nothing else of a closed case.
    where: { id: caseId, anonymizedAt: null, ...(template === 'CLEARANCE' ? {} : { closedOn: null }) },
    select: {
      reference: true,
      status: true,
      firstLetterReference: true,
      firstLetterOn: true,
      debtorSiret: true,
      debtorAddress: true,
      debtorPostalCode: true,
      debtorCity: true,
      contactName: true,
      _count: { select: { plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } } } } },
      calls: LAST_PROMISE,
      officer: { select: { firstName: true, lastName: true } },
      creditor: { select: { name: true, legalName: true, address: true, postalCode: true, city: true, siren: true } },
      debtor: { select: { name: true, siren: true } },
      contacts: {
        where: { kind: { in: ['EMAIL', 'PHONE'] }, status: { not: 'INVALID' } },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        select: { kind: true, value: true },
      },
      invoices: { select: { id: true, issuedOn: true } },
      plans: {
        where: { status: 'WAITING_DEBTOR' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { totalCents: true, installments: { orderBy: { number: 'asc' }, select: { dueOn: true, amountCents: true } } },
      },
    },
  });
  if (!found) return { refusal: 'CASE_CLOSED' };
  const plan = template === 'PAYMENT_PLAN' ? found.plans[0] : undefined;
  if (template === 'PAYMENT_PLAN' && (!plan || plan.installments.length === 0)) return { refusal: 'NO_PLAN_PROPOSED' };
  const { level, code } = LETTERS[template];
  const clearance = template === 'CLEARANCE';
  // A collective procedure of the debtor, a dispute, a plan or a promise of payment until its day stops a reminder; the
  // proposal of a plan answers the debtor, a promise does not hold it (question 218). The certificate that everything is
  // paid stops at nothing but a balance.
  const promised = template === 'PAYMENT_PLAN' ? null : promisedUntil(found.calls, today);
  const suspended = clearance
    ? null
    : suspensionOf(found.status, await respectedOf(tx, caseId, found._count.plans, today), promised, await isInsolvent(tx, caseId));
  if (suspended) return { refusal: suspended };
  if (level > 1 && (!found.firstLetterReference || !found.firstLetterOn)) return { refusal: 'NO_FIRST_LETTER' };
  const street = streetLinesOf(found.debtorAddress);
  if (!street || !found.debtorPostalCode || !found.debtorCity?.trim()) return { refusal: 'NO_ADDRESS' };
  const whole = await new Ledgers(database, new Audit(database)).read(caseId, today);
  const ledger = whole && !clearance ? claimableOf(whole) : whole;
  const unpaid = ledger?.invoices.filter((invoice) => invoice.principalLeft > 0) ?? [];
  const owed = ledger && owedOf(ledger);
  // An invoice cancelled is not named on the certificate, and one written off was never paid: no certificate then.
  const certified = ledger?.invoices.filter((invoice) => invoice.state !== 'CREDITED') ?? [];
  if (clearance) {
    if (
      !ledger ||
      !owed ||
      certified.length === 0 ||
      certified.some((invoice) => invoice.state === 'WRITTEN_OFF') ||
      unpaid.length > 0 ||
      owed.principal + owed.interest + owed.fees > 0
    )
      return { refusal: 'NOT_SETTLED' };
  } else if (!ledger || !owed || unpaid.length === 0) return { refusal: nothingToClaim(whole) };
  // The certificate names every invoice of the case, all paid; a reminder those still due.
  const named = clearance ? certified : unpaid;
  // As the e-mails of the same level: the indemnities from the firm letter on, interest in the formal notice only (question 213).
  const total = reminderAmount(Math.max(level, 1), owed);
  const paid = ledger.invoices.reduce((sum, invoice) => sum + invoice.principal - invoice.principalLeft, 0);
  const oldest = named.reduce((first, invoice) => (invoice.dueOn < first ? invoice.dueOn : first), named[0]!.dueOn);
  const issued = new Map(found.invoices.map((invoice) => [invoice.id, invoice.issuedOn]));
  const item = TEMPLATE_CATALOGUE.find((entry) => entry.id === code)!;
  // The version in service of Paramètres › Modèles, or the validated one of the catalogue.
  const published = await tx.templateVersion.findFirst({ where: { templateCode: code, state: 'PUBLISHED' }, select: { source: true, format: true } });
  const creditorAddress = [found.creditor.address, [found.creditor.postalCode, found.creditor.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const email = found.contacts.find((contact) => contact.kind === 'EMAIL')?.value ?? '';
  const phone = found.contacts.find((contact) => contact.kind === 'PHONE')?.value ?? '';
  // What is left after each installment, to the cent.
  let left = plan?.totalCents ?? 0;
  // A cheque that bounced was never received.
  const received = clearance ? ledger.payments.filter((payment) => payment.status !== 'BOUNCED') : [];
  return {
    refusal: undefined,
    to: { name: found.debtor.name, lines: street, postalCode: found.debtorPostalCode, city: found.debtorCity.trim() },
    ...(plan
      ? {
          plan: {
            total: money(plan.totalCents),
            installments: plan.installments.map((row) => {
              left -= row.amountCents;
              return { dueOn: short(row.dueOn), amount: money(row.amountCents), left: money(left) };
            }),
          },
        }
      : {}),
    ...(received.length > 0
      ? {
          settlement: {
            total: money(received.reduce((sum, payment) => sum + payment.amount, 0)),
            settledOn: short(received.at(-1)!.receivedOn),
            payments: received.map((payment) => ({ on: short(payment.receivedOn), method: METHODS[payment.method], amount: money(payment.amount) })),
          },
        }
      : {}),
    siret: found.debtorSiret ?? '',
    reference: found.reference,
    total: clearance ? paid : (plan?.totalCents ?? total),
    zones: servedZones(item, published),
    invoices: named.map((invoice) => ({
      numero: invoice.number,
      date: short(issued.get(invoice.id) ?? invoice.dueOn),
      echeance: short(invoice.dueOn),
      montant: money(invoice.principalLeft),
    })),
    values: {
      'dossier.reference': found.reference,
      'dossier.gestionnaire': found.officer ? `${found.officer.firstName} ${found.officer.lastName}` : '',
      'dossier.premier_courrier_reference': found.firstLetterReference ?? '',
      'dossier.premier_courrier_date': found.firstLetterOn ? long(found.firstLetterOn.toISOString().slice(0, 10)) : '',
      'debiteur.raison_sociale': found.debtor.name,
      'debiteur.adresse': [...street, `${found.debtorPostalCode} ${found.debtorCity.trim()}`].join(', '),
      'debiteur.siret': found.debtorSiret ?? '',
      'debiteur.identifiant': smsIdentifier(found.debtor.siren, found.reference),
      'debiteur.contact': found.contactName ?? '',
      'debiteur.email': email,
      'debiteur.telephone': phone,
      'creance.principal': money(owed.principal),
      'creance.interets': money(owed.interest),
      'creance.indemnites': money(owed.fees),
      'creance.frais': money(0),
      // The plan proposes its own total: what its installments add up to.
      'creance.total': money(plan ? plan.totalCents : total),
      'creance.deja_paye': money(paid),
      'creance.anciennete': `${Math.max(0, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${oldest}T12:00:00Z`)) / 86_400_000))} jours`,
      // Their numbers in a sentence; the invoices themselves are printed by the letter.
      'creance.factures': named.map((invoice) => invoice.number).join(', '),
      // The name shown everywhere (30/12/2026); the legal one where the document engages: the formal notice, a plan, a certificate.
      'creancier.nom': (AMICABLE.has(template) ? null : found.creditor.legalName) ?? found.creditor.name,
      'creancier.adresse': creditorAddress,
      'creancier.siren': sirenGroups(found.creditor.siren ?? ''),
      'date.jour': long(today),
      'date.limite': long(plusDays(today, delay)),
      'echeancier.mensualites': plan ? String(plan.installments.length) : '',
      'echeancier.montant': plan ? money(plan.installments[0]!.amountCents) : '',
      'echeancier.premiere_date': plan ? long(plan.installments[0]!.dueOn.toISOString().slice(0, 10)) : '',
      'paiement.lien': portalLabel(portal),
    },
  };
}

/** The fields of the firm a letter quotes: one still between brackets makes it wait. */
const FIRM_FIELDS = ['name', 'address', 'phone', 'siren', 'iban', 'holder', 'chequePayee', 'chequeAddress'];
/** A field of the firm a letter may do without (the bank, the BIC): printed once typed, left out while between brackets. */
const typed = (value: string) => (PLACEHOLDER.test(value) ? '' : value);

/**
 * « Envoyer » of Documents: the PDF of the case as it is, read again with the rights of the colleague who asked, with the
 * rules of a plain letter as the case stands when it leaves on `today` (a day of Paris). MySendingBox adds a page for the
 * address.
 */
async function documentOf(
  asAuthor: Run,
  asApplication: Run,
  storage: Pick<Storage, 'read'>,
  caseId: string,
  documentId: unknown,
  today: string,
): Promise<{ refusal: string } | { refusal: undefined; bytes: Buffer; to: PostalAddress; from: PostalAddress }> {
  if (typeof documentId !== 'string') throw new GiveUp('NO_IDENTIFIER');
  const [found, document, insolvent] = await asAuthor(
    async (tx) =>
      [
        await tx.case.findFirst({
          where: { id: caseId, anonymizedAt: null, closedOn: null },
          select: {
            status: true,
            debtorAddress: true,
            debtorPostalCode: true,
            debtorCity: true,
            debtor: { select: { name: true } },
            _count: { select: { plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } } } } },
            calls: LAST_PROMISE,
          },
        }),
        await tx.document.findFirst({
          where: { id: documentId, caseId },
          select: { storageKey: true, kind: true, scanStatus: true, containsAccessCode: true, creditorFiles: { select: { id: true } } },
        }),
        await isInsolvent(tx, caseId),
      ] as const,
  );
  if (!found) return { refusal: 'CASE_CLOSED' };
  const respected = await asAuthor((tx) => respectedOf(tx, caseId, found._count.plans, today));
  const suspended = suspensionOf(found.status, respected, promisedUntil(found.calls, today), insolvent);
  if (suspended) return { refusal: suspended };
  const street = streetLinesOf(found.debtorAddress);
  if (!street || !found.debtorPostalCode || !found.debtorCity?.trim()) return { refusal: 'NO_ADDRESS' };
  if (!document) return { refusal: 'UNKNOWN_DOCUMENT' };
  if (document.scanStatus !== 'CLEAN') return { refusal: 'NOT_SCANNED' };
  if (document.containsAccessCode) return { refusal: 'CONTAINS_ACCESS_CODE' };
  // « Dossier remis au créancier » (question 485): never to the debtor.
  if (document.creditorFiles.length > 0) return { refusal: 'CREDITOR_FILE' };
  if (document.kind !== 'PDF') return { refusal: 'NOT_PDF' };
  const settings = await asApplication((tx) => SettingValues.read(tx));
  const firmText = (field: string) => settings.text('firm', 'cabinet', field);
  const firmPostal = postalOf(firmText('address'));
  if (!firmPostal || FIRM_FIELDS.some((field) => PLACEHOLDER.test(firmText(field)))) throw new TryLater('FIRM_INCOMPLETE');
  return {
    refusal: undefined,
    bytes: await storage.read(document.storageKey),
    to: { name: found.debtor.name, lines: street, postalCode: found.debtorPostalCode, city: found.debtorCity.trim() },
    from: { name: firmText('name'), ...firmPostal },
  };
}

/**
 * Posts the registered letters a request has written in `sendings` (question 210), in the queue of the reminders: one try.
 * The PDF is written and kept in the case before anything leaves, and the line is taken (« uncertain ») with it, once.
 * Then MySendingBox says what happened: accepted, refused (nothing left), or nothing clear, and the line stays uncertain
 * until a person decides. A letter posted for real, and the first of its case, becomes its first letter (`LR-AAAA-NNNN`):
 * the e-mail reminders and the portal of the debtor open with it. The test key never makes one.
 */
/** What writes the PDF of a letter: shared by the letters and by the e-mail that carries one (« E-mail avec PDF joint »). */
export type LetterPreparer = (
  asAuthor: Run,
  asApplication: Run,
  caseId: string,
  template: LetterTemplate,
  mode: string,
  today: string,
  delay: number,
  accessFor?: AccessFor,
  /** The link of this letter (its QR code), kept by who stores it; without it, the address of the space, the same for everyone. */
  link?: string,
) => Promise<Prepared>;

/** The page of a letter, before Chromium: what the PDF prints, and what the preview of Rédaction shows (26/12/2026). */
export type Written =
  | { refusal: string }
  | {
      refusal: undefined;
      html: string;
      /** The page that leaves with the access code (question 118); `html` never has it. */
      original?: string;
      to: PostalAddress;
      from: PostalAddress;
      firm: (field: string) => string;
      /** What the letter asks for. */
      total: number;
    };

export function letterWriter({
  database,
  engine,
  portal,
  storage,
}: Pick<Parts, 'database' | 'portal'> & {
  engine: TemplateEngine;
  storage: Pick<Storage, 'serverOnly'>;
}) {
  /**
   * A letter, from the published template of Paramètres › Modèles, as the case stands: read with the rights of
   * the colleague who asked. A value of the firm still between brackets makes it wait; what the template refuses is a code.
   */
  return async (
    asAuthor: Run,
    asApplication: Run,
    caseId: string,
    template: LetterTemplate,
    mode: string,
    today: string,
    delay: number,
    accessFor?: AccessFor,
    /** For the screen alone: the values of the case marked, and the code that no preview carries left blank. */
    preview?: { highlight: boolean },
    link?: string,
  ): Promise<Written> => {
    const settings = await asApplication((tx) => SettingValues.read(tx));
    const facts = await asAuthor((tx) => factsOf(database, tx, caseId, template, today, portal, delay));
    if (facts.refusal !== undefined) return { refusal: facts.refusal };
    const firmText = (field: string) => settings.text('firm', 'cabinet', field);
    const firmPostal = postalOf(firmText('address'));
    // A value of the firm still between brackets, or an address the post cannot read: it waits for the Director.
    if (!firmPostal || FIRM_FIELDS.some((field) => PLACEHOLDER.test(firmText(field)))) throw new TryLater('FIRM_INCOMPLETE');
    const values: Record<string, string> = {
      ...facts.values,
      'cabinet.nom': firmText('name'),
      'cabinet.adresse': firmText('address'),
      'cabinet.telephone': firmText('phone'),
      'cabinet.email': firmText('email'),
      'cabinet.siren': sirenGroups(firmText('siren')),
      'cabinet.tva': firmText('vat'),
      'cabinet.titulaire': firmText('holder'),
      'cabinet.ordre_cheques': firmText('chequePayee'),
      'cabinet.adresse_cheques': firmText('chequeAddress'),
      // « Paris, le … », and the bank of the dedicated account once the Director has typed it: never a value between brackets.
      'cabinet.ville': firmPostal.city,
      'cabinet.banque': typed(firmText('bankName')),
      'cabinet.bic': typed(firmText('bic')),
      // The legal identity at the foot of each page, once typed (19/12/2026).
      'cabinet.forme': typed(firmText('legalForm')),
      'cabinet.rcs': typed(firmText('rcs')),
      'paiement.iban': firmText('iban'),
    };
    // « Signer en ligne » of a plan (19/12/2026): the page of the plan in the debtor's space, by the link of this letter
    // (30/12/2026), which names nobody and carries no code; the same address for everyone in a preview or a draft.
    const space = portal.replace(/\/+$/u, '');
    const prefilled = link ? { prefilled: true } : {};
    const plan = facts.plan && { ...facts.plan, qr: await qrCodeSvg(`${space}/${link ?? 'espace'}/echeancier`), ...prefilled };
    // The reminders and the formal notice open the space of the debtor the same way, in place of the transfer QR code; one QR code a
    // letter, never two (30/12/2026).
    const online = LETTERS[template].level > 0 ? { qr: await qrCodeSvg(link ? `${space}/${link}` : space), ...prefilled } : undefined;
    // The image of the signature of the Directeur signataire (questions 308 and 378), or none; on the screen too (30/12/2026).
    // A file that cannot be read makes a letter wait, but does not hide its preview.
    const signature = await signatureImage(asApplication, storage).catch((error: unknown) => {
      if (preview) return '';
      throw error;
    });
    // Asked after the case was read, outside its transaction: the register is a service of the State.
    const access = accessFor && (LETTERS[template].level > 0 || template === 'PAYMENT_PLAN') ? await accessFor(facts.to, facts.siret) : null;
    const letter = (code: Access | null) =>
      engine.document(
        {
          kind: 'LETTER',
          zones: facts.zones,
          // The copy never carries the code (question 118); without the register, nor does the letter.
          values: { ...values, ...(code ? { [ACCESS_CODE_FIELD]: code.code } : {}) },
          mode,
          address: [...facts.to.lines, `${facts.to.postalCode} ${facts.to.city}`],
          invoices: facts.invoices,
          reference: facts.reference,
          ...(signature ? { signature } : {}),
          access: code,
          title: LETTERS[template].title,
          ...(plan ? { plan } : {}),
          ...(online ? { online } : {}),
          ...(facts.settlement ? { settlement: facts.settlement } : {}),
        },
        preview?.highlight,
      );
    const copy = letter(null);
    // A field without a value (the access code where none may be given): what would leave would be unfinished; only a code stays.
    const original = access ? letter(access) : null;
    if ((original ?? copy).missing.some((field) => !preview || field !== ACCESS_CODE_FIELD)) return { refusal: 'UNREADABLE_MESSAGE' };
    // The mode of sending and the address hold in the window of the envelope at 7.5 pt at least, or nothing leaves (17/12/2026).
    if (!copy.fits) return { refusal: 'NO_ADDRESS' };
    return {
      refusal: undefined,
      html: copy.html,
      ...(original ? { original: original.html } : {}),
      to: facts.to,
      from: { name: firmText('name'), ...firmPostal },
      firm: firmText,
      total: facts.total,
    };
  };
}

/** The same letter as a PDF. */
export function letterPreparer({ pdf, templates, ...parts }: Pick<Parts, 'database' | 'pdf' | 'templates' | 'portal' | 'storage'>): LetterPreparer {
  const write = letterWriter({ ...parts, engine: new TemplateEngine(templates) });
  return async (asAuthor, asApplication, caseId, template, mode, today, delay, accessFor, link) => {
    const written = await write(asAuthor, asApplication, caseId, template, mode, today, delay, accessFor, undefined, link);
    if (written.refusal !== undefined) return written;
    const { html, original, to, from, firm } = written;
    const { title, category } = LETTERS[template];
    try {
      return {
        refusal: undefined,
        bytes: await pdf.render(html),
        ...(original ? { original: await pdf.render(original) } : {}),
        to,
        from,
        firm,
        title,
        category,
      };
    } catch (error) {
      if (error instanceof FirmIncomplete) throw new TryLater('FIRM_INCOMPLETE');
      throw error;
    }
  };
}

/** The access code of the debtor of a case, read with the rights of the colleague who asked; null if none opens. */
async function accessCodeOf(tx: Transaction, vault: Vault, caseId: string): Promise<string | null> {
  const [row] = await tx.$queryRaw<{ debtor_id: string; code_cipher: Uint8Array }[]>`SELECT debtor_id, code_cipher FROM app.access_code(${caseId}::uuid)`;
  if (!row) return null;
  const [current, ...previous] = await keysIn(tx, vault, 'ACCESS_CODE_KEY');
  try {
    return new Keyring(current!, previous).decrypt(row.code_cipher, bindingOf(row.debtor_id)).toString();
  } catch {
    return null;
  }
}

/** The link of a letter that asks for a payment, drawn before it is written; none for a certificate, whose case is closed, nor a document. */
const drawLink = (template: string) => (template !== 'CLEARANCE' && template in LETTERS ? randomBytes(8).toString('base64url') : undefined);

/** Keeps the fingerprint of a link with the letter that carries it, until 30 days after the date it gives to answer. */
async function keepLink(tx: Transaction, hash: Buffer, caseId: string, creditorId: string, today: string, delay: number) {
  const { debtorId } = await tx.case.findFirstOrThrow({ where: { id: caseId }, select: { debtorId: true } });
  // Written as granted: Prisma would name `uses` too, which the worker may not set.
  await tx.$executeRaw`INSERT INTO debtor_links (debtor_id, case_id, creditor_id, token_hash, channel, expires_at)
    VALUES (${debtorId}::uuid, ${caseId}::uuid, ${creditorId}::uuid, ${hash}, 'LETTER', ${new Date(`${plusDays(today, delay + LINK_DAYS)}T23:59:59Z`)})`;
}

export function letterJobs({
  database,
  vault,
  storage,
  pdf,
  templates,
  mysendingbox,
  asWorker,
  production,
  real,
  portal,
  linkHash,
  companies,
  now = () => new Date(),
}: Parts) {
  const prepare = letterPreparer({ database, pdf, templates, portal, storage });
  /**
   * Question 112: the code goes to a company only, at the address of one of its establishments the register knows and
   * says open. Whatever else (no SIRET, no answer, another address), the letter leaves without it.
   */
  const accessFor =
    (asAuthor: Run, caseId: string): AccessFor =>
    async (to, siret) => {
      if (!companies || !/^\d{14}$/u.test(siret)) return null;
      const establishment = await companies(siret);
      if (!establishment || !sameEstablishment(to, establishment)) return null;
      const code = await asAuthor((tx) => accessCodeOf(tx, vault, caseId));
      return code ? { siren: sirenGroups(siret.slice(0, 9)), code } : null;
    };
  const fail = async (asApplication: Run, sending: string, caseId: string, failure: string, from: 'QUEUED' | 'UNCERTAIN' = 'QUEUED'): Promise<never> => {
    throw new GiveUp((await markFailed(asApplication, sending, caseId, failure, from)).code);
  };

  /**
   * The letter is kept in the case with the line it belongs to, which is taken at the same moment: a second run sends
   * nothing (false).
   */
  const keep = async (
    asApplication: Run,
    sending: string,
    caseId: string,
    creditorId: string,
    template: LetterTemplate,
    registered: boolean,
    today: string,
    bytes: Buffer,
    original: Buffer | undefined,
    link: { token: string; delay: number } | undefined,
  ): Promise<boolean> => {
    const file = await storage.put(bytes);
    const { title, category } = LETTERS[template];
    try {
      await asApplication(async (tx) => {
        const document = await tx.document.create({
          data: {
            caseId,
            creditorId,
            category,
            kind: 'PDF',
            title: `${title} (${registered ? 'recommandé' : 'courrier simple'})`,
            originalName: `courrier-${today}.pdf`,
            storageKey: file.key,
            sizeBytes: file.size,
            sha256: file.sha256,
            source: 'GENERATED',
            scanStatus: 'CLEAN',
            scannedAt: new Date(),
          },
          select: { id: true },
        });
        const { count } = await tx.sending.updateMany({ where: { id: sending, status: 'QUEUED' }, data: { status: 'UNCERTAIN', documentId: document.id } });
        if (count !== 1) throw new GiveUp('ALREADY_TAKEN');
        if (link) await keepLink(tx, linkHash(link.token), caseId, creditorId, today, link.delay);
        // The original that carries the code, with the copy it belongs to: encrypted, opened by the Director alone (question 118).
        if (original) {
          const sealed = randomUUID();
          const [current, ...previous] = await keysIn(tx, vault, 'ACCESS_CODE_KEY');
          const cipher = new Keyring(current!, previous).encrypt(original, sealedBinding(sealed));
          await tx.$executeRaw`INSERT INTO sealed_letters (id, case_id, creditor_id, document_id, pdf_cipher)
            VALUES (${sealed}::uuid, ${caseId}::uuid, ${creditorId}::uuid, ${document.id}::uuid, ${cipher})`;
        }
      });
      return true;
    } catch (error) {
      await storage.remove(file.key);
      if (error instanceof GiveUp && error.code === 'ALREADY_TAKEN') return false;
      throw error;
    }
  };

  const job: JobDefinition = {
    from: ['STAFF'],
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const sending = id(payload.sending);
      const caseId = id(payload.case);
      let asApplication: Run;
      try {
        asApplication = await authorize(mayActOn(caseId));
      } catch (error) {
        if (error instanceof GiveUp) return fail(asWorker, sending, caseId, error.code);
        throw error;
      }
      const line = await asApplication((tx) =>
        tx.sending.findFirst({ where: { id: sending, caseId }, select: { status: true, channel: true, template: true, creditorId: true, createdAt: true } }),
      );
      if (!line) throw new GiveUp('UNKNOWN_SENDING');
      if (line.status !== 'QUEUED') return;
      // A document of the case leaves as a plain letter only (« Envoyer » of Documents).
      const document = line.template === 'DOCUMENT';
      if ((line.channel !== 'REGISTERED_LETTER' && line.channel !== 'LETTER') || (document ? line.channel !== 'LETTER' : !(line.template in LETTERS)))
        return fail(asApplication, sending, caseId, 'NOT_AVAILABLE');
      const template = line.template as LetterTemplate | 'DOCUMENT';
      const settings = await asApplication((tx) => SettingValues.read(tx));
      const hours = contactHours((field) => settings.text('firm', 'relances', field));
      // Both are required for a real letter (05/12/2026): the server, and « Production » chosen by the Director.
      const live = real() && settings.text('firm', 'cabinet', 'letters') === 'Production';
      const moment = now();
      // One that has waited too long never leaves (a key, a value of the firm).
      if (moment >= sendingDeadline(line.createdAt, hours)) return fail(asApplication, sending, caseId, 'EXPIRED');
      // A letter came back for want of a right address since this one was asked: it waits for nobody, it fails (lot 7).
      const held = await asApplication((tx) => tx.case.findFirst({ where: { id: caseId }, select: { addressCheckSince: true } }));
      if (held?.addressCheckSince) return fail(asApplication, sending, caseId, 'ADDRESS_TO_CHECK');
      const today = dayOf(moment);
      const registered = line.channel === 'REGISTERED_LETTER';
      const delay = delayOf(payload.delay);
      const token = drawLink(template);
      const prepared =
        template === 'DOCUMENT'
          ? await documentOf(asAuthor, asApplication, storage, caseId, payload.document, today)
          : await prepare(
              asAuthor,
              asApplication,
              caseId,
              template,
              registered ? 'Lettre recommandée avec accusé de réception' : 'Lettre simple',
              today,
              delay,
              // A letter that posts nothing never carries the code: it would only sit in the test account.
              live ? accessFor(asAuthor, caseId) : undefined,
              token,
            );
      if (prepared.refusal !== undefined) return fail(asApplication, sending, caseId, prepared.refusal);
      const { bytes, to, from } = prepared;
      const original: Buffer | undefined = 'original' in prepared ? (prepared.original as Buffer | undefined) : undefined;
      const name = live ? 'MYSENDINGBOX_API_KEY' : 'MYSENDINGBOX_TEST_API_KEY';
      const [stored] = await asApplication(
        (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key(${name})`,
      );
      const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
      if (!key && production) throw new TryLater('NO_KEY');
      // Outside « Production » of the server and of the Director, only a key that posts nothing.
      if (key && !live && !key.startsWith('test_')) return fail(asApplication, sending, caseId, 'TEST_KEY_REQUIRED');
      // The document is in the case already: the line names it as it is taken, once.
      if (template === 'DOCUMENT') {
        const documentId = id(payload.document);
        const { count } = await asApplication((tx) =>
          tx.sending.updateMany({ where: { id: sending, status: 'QUEUED' }, data: { status: 'UNCERTAIN', documentId } }),
        );
        if (count !== 1) return;
      } else if (
        !(await keep(asApplication, sending, caseId, line.creditorId, template, registered, today, bytes, original, token ? { token, delay } : undefined))
      )
        return;
      const sent = async (change: { simulated?: boolean; providerRef?: string }, first: boolean) => {
        const { count } = await asApplication(async (tx) => {
          const changed = await tx.sending.updateMany({ where: { id: sending, status: 'UNCERTAIN' }, data: { status: 'SENT', sentAt: new Date(), ...change } });
          // The first letter of the case, once: under the lock of the case, so that two letters never both take a number.
          if (changed.count && first && template !== 'DOCUMENT' && LETTERS[template].level > 0) {
            const [open] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM cases WHERE id = ${caseId}::uuid AND first_letter_on IS NULL FOR UPDATE`;
            if (open) {
              const [numbered] = await tx.$queryRaw<{ for_year: number; number: number }[]>`SELECT * FROM app.next_number('FIRST_LETTER')`;
              await tx.case.updateMany({
                where: { id: caseId, firstLetterOn: null },
                data: {
                  firstLetterReference: `LR-${numbered!.for_year}-${String(numbered!.number).padStart(4, '0')}`,
                  firstLetterOn: new Date(`${today}T00:00:00Z`),
                },
              });
            }
          }
          // A formal notice posted for real: the interest of an individual runs from it, until its delivery is known (question 98).
          if (changed.count && first && template === 'FORMAL_NOTICE')
            await tx.case.updateMany({ where: { id: caseId, formalNoticeOn: null }, data: { formalNoticeOn: new Date(`${today}T00:00:00Z`) } });
          return changed;
        });
        if (!count) return;
        const note = sentNote(caseId, { channel: line.channel, template, level: null });
        await asAuthor(note).catch((error: unknown) => {
          if (databaseCode(error) !== '42501') throw error;
          return asApplication(note);
        });
      };
      if (!key) return sent({ simulated: true }, false);
      let answer: { ref: string; test: boolean };
      try {
        answer = await mysendingbox.send(
          key,
          { pdf: original ?? bytes, to, from, postage: registered ? 'lrar' : 'prioritaire', sending },
          `sending/${sending}`,
        );
      } catch (error) {
        if (error instanceof ProviderRefused) return fail(asApplication, sending, caseId, error.code, 'UNCERTAIN');
        // Nothing clear came back: the line stays uncertain, and so does its task.
        throw new GiveUp('UNCERTAIN');
      }
      // A letter of the test mode is rendered, never posted: it opens nothing.
      // Only a registered letter is a first letter: its sending is proved (question 83).
      await sent({ providerRef: answer.ref, ...(answer.test ? { simulated: true } : {}) }, registered && live && !answer.test);
    },
  };
  /**
   * « Télécharger seulement » of Rédaction: the same PDF, kept in the case, sent to nobody. Neither a sending nor
   * a contact: no cap, no first letter. One try: a second run would keep a second copy. A draft (« Enregistrer le
   * brouillon ») is the same PDF, named as one.
   */
  const fileJob = (draft: boolean): JobDefinition => ({
    from: ['STAFF'],
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const caseId = id(payload.case);
      const template = payload.template;
      if (typeof template !== 'string' || !(template in LETTERS)) throw new GiveUp('NOT_AVAILABLE');
      const asApplication = await authorize(mayActOn(caseId));
      const today = dayOf(now());
      const delay = delayOf(payload.delay);
      // Downloaded, a letter may be posted by hand: it has its link; a draft has none.
      const token = draft ? undefined : drawLink(template);
      const prepared = await prepare(asAuthor, asApplication, caseId, template as LetterTemplate, 'Courrier', today, delay, undefined, token);
      if (prepared.refusal !== undefined) throw new GiveUp(prepared.refusal);
      const { title, category } = LETTERS[template as LetterTemplate];
      const stored = await storage.put(prepared.bytes);
      try {
        await asApplication(async (tx) => {
          const found = await tx.case.findFirst({ where: { id: caseId }, select: { creditorId: true } });
          if (!found) throw new GiveUp('UNKNOWN_CASE');
          await tx.document.create({
            data: {
              caseId,
              creditorId: found.creditorId,
              category,
              kind: 'PDF',
              title: draft ? `${title} (brouillon)` : title,
              originalName: `${draft ? 'brouillon' : 'courrier'}-${today}.pdf`,
              storageKey: stored.key,
              sizeBytes: stored.size,
              sha256: stored.sha256,
              source: 'GENERATED',
              scanStatus: 'CLEAN',
              scannedAt: new Date(),
            },
            select: { id: true },
          });
          if (token) await keepLink(tx, linkHash(token), caseId, found.creditorId, today, delay);
          const [event, detail] = draft ? ['Brouillon de courrier enregistré', `${title} · non envoyé`] : ['Courrier généré', `${title} · sans envoi`];
          await tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'DOCUMENT_ADDED', ${event}, ${detail}, 'info'::event_tone, false) WHERE app.case_writable(${caseId}::uuid)`;
        });
      } catch (error) {
        await storage.remove(stored.key);
        throw error;
      }
    },
  });
  return { 'case-letter': job, 'case-letter-file': fileJob(false), 'case-letter-draft': fileJob(true) };
}
