import { contactHours, paymentLinkTexts, REQUEST_BODIES, type SendingRefusal } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Injectable, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { Clock } from '../../platform/clock';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf, timeOf } from '../../platform/format';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Outbox } from '../../platform/queue/outbox';
import { isInsolvent } from '../insolvency/insolvency';
import { suspensionOf } from '../reminders/contact-rules';
import { MessageCaps } from '../reminders/message-caps';
import { SettingValues } from '../settings/values';
import { normalized } from './cases.service';

type Body = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/payment-links']>;
type Refusal = SendingRefusal | 'STOPPED' | 'NO_MAILBOX';
const refused = (reason: Refusal) => conflict(reason);
/** A number that receives an SMS: a French mobile, or a number abroad. */
const MOBILE = /^(0[67][0-9]{8}|\+[1-9][0-9]{6,14})$/u;

/**
 * « Envoyer un lien de paiement » from the case or during a call (lot T): the address of the payment portal, and how to
 * sign in, to a contact of the case. By e-mail, from the OVH mailbox of the colleague (as E-mails); by SMS, through the
 * SMS account of OVH (simulated without its keys), as an answer of SMS. The rules of a message to a debtor hold: the case
 * open, no collective procedure of the debtor (watch of the BODACC), no dispute nor litigation, the first letter sent, the
 * hours of the channel, the cap of contacts (overridden with a reason by the manager, or the Director on their cases), a
 * number that answered STOP. Refused before anything leaves.
 */
@Injectable()
export class PaymentLinks {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(MessageCaps) private readonly caps: MessageCaps,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  async send(id: string, body: Body): Promise<void> {
    this.caps.mayOverride(body.capOverride);
    const found = await this.ruled(id, body.channel);
    const texts = paymentLinkTexts({ reference: found.reference, portalUrl: this.config.DEBTOR_PORTAL_URL, individual: found.debtor.kind === 'INDIVIDUAL' });
    const exchange = body.channel === 'EMAIL' ? await this.byEmail(found.id, body.recipient, texts) : await this.bySms(found.id, body.recipient, texts.sms);
    // The cap of the debtor, with the reminders and the messages (question 241): beyond it, the request is taken back whole.
    await this.caps.check(exchange, body.channel, body.capOverride);
    await this.outbox.add(
      body.channel === 'EMAIL'
        ? { queue: 'staff-email', name: 'staff-email', payload: { exchangeId: exchange } }
        : { queue: 'sms', name: 'staff-sms', payload: { exchangeId: exchange } },
    );
    await this.database.tx
      .$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'PAYMENT_LINK_SENT', 'Lien de paiement envoyé', ${body.channel === 'EMAIL' ? 'E-mail' : 'SMS'}, 'info'::event_tone, false)`;
  }

  /**
   * « Envoyer un récapitulatif de l’échange par e-mail » of the sheet of a call (07/12/2026, question 386): its texts written
   * by the caller (`callRecapTexts`), from the colleague's OVH mailbox, to a usable address of the case, with the rules of a
   * payment link (its last paragraph is one) and the cap of e-mails. Refused with its reason, and the sheet with it.
   */
  async recap(caseId: string, recipient: string, texts: { subject: string; paragraphs: string[] }): Promise<void> {
    const found = await this.ruled(caseId, 'EMAIL');
    // An address marked invalid on the case receives nothing, whatever it once was.
    const usable = await this.database.tx.caseContact.count({
      where: { caseId: found.id, kind: 'EMAIL', invalidatedAt: null, status: { not: 'INVALID' }, valueNormalized: normalized('EMAIL', recipient) },
    });
    if (!usable) throw refused('UNKNOWN_RECIPIENT');
    const exchange = await this.byEmail(found.id, recipient, texts);
    await this.caps.check(exchange, 'EMAIL', undefined);
    await this.outbox.add({ queue: 'staff-email', name: 'staff-email', payload: { exchangeId: exchange } });
    await this.database.tx
      .$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'CALL_RECAP_SENT', 'Récapitulatif d’appel envoyé', 'E-mail', 'info'::event_tone, false)`;
  }

  /**
   * The case of a message to its debtor, read (404) and acted on (403), with the rules that refuse it before anything is
   * written: the case open, no collective procedure, dispute nor litigation, the first letter sent, the hours of the channel.
   */
  private async ruled(id: string, channel: 'EMAIL' | 'SMS') {
    const { tx } = this.database;
    const found = await tx.case.findFirst({
      where: { id },
      select: {
        id: true,
        reference: true,
        officerId: true,
        status: true,
        closedOn: true,
        anonymizedAt: true,
        firstLetterOn: true,
        firstLetterReference: true,
        debtor: { select: { kind: true } },
      },
    });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    if (found.closedOn || found.anonymizedAt) throw refused('CASE_CLOSED');
    // Nothing asks for a payment during a collective procedure of the debtor, a dispute or a litigation. A promise of payment
    // stops nothing: the link is how the debtor keeps it (question 218).
    const suspended = suspensionOf(found.status, 0, null, await isInsolvent(tx, found.id));
    if (suspended) throw refused(suspended);
    // The debtor signs in with the code of the first letter: nothing before it has left (question 83).
    if (!found.firstLetterOn || !found.firstLetterReference) throw refused('NO_FIRST_LETTER');
    const now = this.clock.now();
    const settings = await SettingValues.read(tx);
    if (contactHours((field) => settings.text('firm', 'relances', field)).outsideHours(channel, dayOf(now), timeOf(now))) throw refused('OUTSIDE_HOURS');
    return found;
  }

  /**
   * The SMS ticked on the sheet of a call (« Envoyer un SMS avec le lien… au mobile »): to the mobile of the case, the
   * primary one first; refused with its reason like any payment link, and the sheet with it.
   */
  async toMobile(caseId: string): Promise<void> {
    const phones = await this.database.tx.caseContact.findMany({
      where: { caseId, kind: 'PHONE', invalidatedAt: null, status: { not: 'INVALID' } },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      select: { valueNormalized: true },
    });
    const mobile = phones.find((item) => MOBILE.test(item.valueNormalized));
    if (!mobile) throw conflict('NO_MOBILE');
    await this.send(caseId, { channel: 'SMS', recipient: mobile.valueNormalized });
  }

  private async byEmail(caseId: string, recipient: string, texts: { subject: string; paragraphs: string[] }): Promise<string> {
    let row: { exchange: string | null; refusal: string | null } | undefined;
    try {
      [row] = await this.database.tx.$queryRaw<{ exchange: string | null; refusal: string | null }[]>`
        SELECT * FROM app.queue_staff_email(${caseId}::uuid, ${normalized('EMAIL', recipient)}::citext, ${texts.subject}, ${texts.paragraphs.join('\n\n')}, NULL::uuid)`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === '22023') throw refused('UNKNOWN_RECIPIENT');
      throw error;
    }
    if (row?.refusal === 'QUOTA') throw new ApiError(429, 'QUOTA');
    // Without a mailbox ready at OVH, nothing can leave.
    if (!row?.exchange) throw refused('NO_MAILBOX');
    return row.exchange;
  }

  private async bySms(caseId: string, recipient: string, text: string): Promise<string> {
    const phone = normalized('PHONE', recipient);
    if (!MOBILE.test(phone)) throw invalid({ fields: ['recipient'] });
    let row: { exchange: string | null; refusal: string | null } | undefined;
    try {
      [row] = await this.database.tx.$queryRaw<{ exchange: string | null; refusal: string | null }[]>`
        SELECT * FROM app.queue_case_sms(${caseId}::uuid, ${phone}, ${text})`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === '22023') throw refused('UNKNOWN_RECIPIENT');
      throw error;
    }
    if (!row?.exchange) throw refused('STOPPED');
    return row.exchange;
  }
}

@ApiTags('cases')
@Controller('staff/cases/:id/payment-links')
export class PaymentLinksController {
  constructor(@Inject(PaymentLinks) private readonly links: PaymentLinks) {}

  @Post()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  send(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/payment-links'] }) body: Body) {
    return this.links.send(id, body);
  }
}
