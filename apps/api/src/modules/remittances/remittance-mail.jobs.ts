import { formatCents } from '@legarec/contracts';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type ResendClient } from '../../emails/resend';
import { ApiError } from '../../platform/errors/api-error';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface RemittanceMailParts {
  /** The rights of the worker: the key of Resend is read by them alone. */
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  emails: Pick<EmailsService, 'compose' | 'firmIncomplete'>;
  resend: Pick<ResendClient, 'send'>;
  /** Where « Télécharger la facture » and « Voir le relevé détaillé » lead: Reversements of the creditors' space. */
  partnerPortal: string;
  production: boolean;
  /** « Production » in Paramètres techniques › E-mails (was RESEND_ENV), read again each minute: without it, a key only writes to the test addresses. */
  real: () => boolean;
  devRecipients: readonly string[];
  simulate(message: AutomaticMessage): Promise<void>;
}

/** What `app.remittance_mail` reads: amounts in cents, days as `2026-12-05`. */
interface RemittanceMail {
  email: string;
  firstName: string;
  creditor: string;
  paidOn: string;
  until: string;
  since: string | null;
  collected: number;
  fees: number;
  net: number;
  account: string | null;
  invoice: string;
  invoiceNet: number;
  invoiceVat: number;
  invoiceGross: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });

/** The data of `remittance-invoice`: no debtor named, the detail waits in the space of the creditor (question 296). */
export function remittanceMailData(read: RemittanceMail, partnerPortal: string) {
  return {
    recipient: { first_name: read.firstName },
    creditor: { name: read.creditor },
    remittance: {
      date: day(read.paidOn),
      period: read.since ? `du ${day(read.since)} au ${day(read.until)}` : `jusqu’au ${day(read.until)}`,
      collected: money(read.collected),
      fees: money(read.fees),
      net_amount: money(read.net),
      bank_account: read.account ?? undefined,
      // The transfer is labelled with the number of its invoice (question 296).
      reference: read.invoice,
    },
    invoice: {
      number: read.invoice,
      amount_excl_tax: money(read.invoiceNet),
      vat: money(read.invoiceVat),
      amount_incl_tax: money(read.invoiceGross),
      // The commission is always retained from the remittance (R1).
      settled_by_offset: true,
    },
    invoice_url: `${partnerPortal}/reversements`,
    statement_url: `${partnerPortal}/reversements`,
  };
}

/**
 * « Reversement et facture » to one account of a creditor paid in a batch (lot S): queued when the transfers are marked
 * paid, in the name of who marked them; read again with their rights, then sent by Resend with the key of the reminders.
 * Without the key outside production, simulated. One try: a message reaches a person. Neither the address nor the amounts
 * are logged or thrown.
 */
export function remittanceMailJobs({
  asWorker,
  vault,
  emails,
  resend,
  partnerPortal,
  production,
  real,
  devRecipients,
  simulate,
}: RemittanceMailParts): Record<string, JobDefinition> {
  return {
    'remittance-invoice': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ taskId, payload, asAuthor, authorize }) => {
        const remittance = typeof payload.remittance === 'string' && UUID.test(payload.remittance) ? payload.remittance : null;
        const recipient = typeof payload.recipient === 'string' && UUID.test(payload.recipient) ? payload.recipient : null;
        if (!remittance || !recipient) throw new GiveUp('UNKNOWN_TASK');
        // Its author still reads the billing: asked again now.
        await authorize(async (tx) => {
          const [row] = await tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`;
          return row?.allowed === true;
        });
        const read = await asAuthor(async (tx) => {
          try {
            const [row] = await tx.$queryRaw<{ data: RemittanceMail | null }[]>`SELECT app.remittance_mail(${remittance}::uuid, ${recipient}::uuid) AS data`;
            return row?.data ?? null;
          } catch (error) {
            if (error instanceof ApiError) return null;
            throw error;
          }
        });
        // An account disabled, a space closed since: nothing leaves.
        if (!read) throw new GiveUp('NOT_ALLOWED');
        if (await emails.firmIncomplete()) throw new GiveUp('FIRM_INCOMPLETE');
        let message: AutomaticMessage;
        try {
          message = await emails.compose('remittance-invoice', read.email, remittanceMailData(read, partnerPortal));
        } catch {
          throw new GiveUp('UNREADABLE_MESSAGE');
        }
        const [stored] = await asWorker(
          (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
        );
        const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
        if (!key && production) throw new TryLater('NO_KEY');
        if (key && !real() && !allowedOutsideProduction(read.email, devRecipients)) throw new GiveUp('DEV_RECIPIENT');
        if (!key) return simulate(message);
        try {
          await resend.send(key, message, `remittance-invoice/${taskId}`);
        } catch (error) {
          if (error instanceof ProviderRefused) throw new GiveUp(error.code);
          throw new GiveUp('UNCERTAIN');
        }
      },
    },
  };
}
