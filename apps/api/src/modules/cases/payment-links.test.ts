import { CENTS_SEPARATOR_OPTIONS, publicHolidays } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { Clock } from '../../platform/clock';
import { dayOf } from '../../platform/format';

let test: TestApp;
let worker: MailWorker;
let reference = 80_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
/** A working day of this week of Paris (not of UTC, still Sunday on Monday night): what PostgreSQL dates today falls in it. */
const WORKING = (() => {
  const noon = Date.parse(`${dayOf(new Date())}T12:00:00Z`);
  const monday = noon - ((new Date(noon).getUTCDay() + 6) % 7) * 86_400_000;
  for (let index = 0; index < 6; index += 1) {
    const iso = new Date(monday + index * 86_400_000).toISOString().slice(0, 10);
    if (!publicHolidays(Number(iso.slice(0, 4))).has(iso)) return iso;
  }
  throw new Error('no working day this week');
})();
/** That day at this hour in Paris, whatever the season. */
const at = (day: string, time: string) => {
  const guess = Date.parse(`${day}T${time}:00Z`);
  // The date too: late in the evening, Paris is already on the next day of the guess.
  const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(guess);
  return new Date(2 * guess - Date.parse(`${shown.replace(' ', 'T')}:00Z`));
};
const clock = (now: Date) => vi.spyOn(test.app.get(Clock), 'now').mockReturnValue(now);
const send = (as: string, id: string, body: Record<string, unknown>) =>
  test.call('POST', `/staff/cases/${id}/payment-links`, { as, body, headers: { 'idempotency-key': randomUUID() } });

/** A case of officer A, its first letter sent, with an address and a mobile. */
const caseOf = async (kind: 'COMPANY' | 'INDIVIDUAL' = 'COMPANY', status = 'REMINDER', firstLetter = true) => {
  reference += 1;
  const [debtor] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1, $2, $3) RETURNING id', [
    kind,
    `Lien ${reference}`,
    kind === 'COMPANY' ? String(100_000_000 + reference) : null,
  ]);
  const [made] = await rows<{ id: string; creditor_id: string }>(
    `INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, first_letter_reference, first_letter_on)
     VALUES ($1, $2, $3, $4, $5::case_status, $6, $7) RETURNING id, creditor_id`,
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, test.s.officerA, status, firstLetter ? 'LR-2026-0001' : null, firstLetter ? '2026-09-15' : null],
  );
  const mobile = `06${String(reference).padStart(8, '0')}`;
  await rows(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary) VALUES
     ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'CREDITOR', 'VERIFIED', true), ($1, $2, 'PHONE', 'Mobile', $4, $4, 'CREDITOR', 'VERIFIED', true)`,
    [made!.id, made!.creditor_id, `compta${reference}@debiteur.example`, mobile],
  );
  return { id: made!.id, reference: `LGR-2026-${reference}`, email: `compta${reference}@debiteur.example`, mobile };
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  clock(at(WORKING, '10:30'));
  // The claims officer A has their mailbox at OVH, made from the screen.
  await rows("UPDATE users SET email = 'alba@legarec.fr' WHERE id = $1", [test.s.officerA]);
  const made = await test.call('POST', '/staff/mailboxes', {
    as: 'director',
    body: { local: 'alba', holderId: test.s.officerA, sizeMb: 5000 },
    headers: { 'idempotency-key': randomUUID() },
  });
  expect(made.status).toBe(200);
  await worker.run();
  await worker.run();
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('a payment link from the case', () => {
  it('leaves by e-mail from the mailbox of the colleague: the portal and how to sign in, never the code', async () => {
    const mine = await caseOf();
    expect((await send('officerA', mine.id, { channel: 'EMAIL', recipient: mine.email.toUpperCase() })).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('alba@legarec.fr');
    expect(sent.mail).toMatchObject({ to: mine.email, subject: `Dossier ${mine.reference} : votre lien de paiement` });
    expect(sent.mail.html).toContain('votre SIREN et votre code de paiement');
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'PAYMENT_LINK_SENT'", [mine.id])).toEqual([
      { title: 'Lien de paiement envoyé', detail: 'E-mail' },
    ]);
    // Only an address of the case.
    expect((await send('officerA', mine.id, { channel: 'EMAIL', recipient: 'autre@exemple.fr' })).body).toEqual({ code: 'UNKNOWN_RECIPIENT' });
  });

  it('leaves by SMS to a mobile of the case, in one message, and never to a number that answered STOP', async () => {
    const mine = await caseOf('INDIVIDUAL');
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: `${mine.mobile.slice(0, 2)} ${mine.mobile.slice(2)}` })).status).toBe(204);
    await worker.run();
    const sms = worker.smsApi.sent.at(-1)!;
    expect(sms.text).toBe(
      `Legarec : pour régler votre dossier ${mine.reference}, rendez-vous sur localhost:5175 avec la référence de votre dossier et votre code de paiement.`,
    );
    expect(sms.text.length).toBeLessThanOrEqual(160);
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: '0472184590' })).status).toBe(422);
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: '0699999999' })).body).toEqual({ code: 'UNKNOWN_RECIPIENT' });
    await rows('INSERT INTO phone_opt_outs (phone) VALUES ($1)', [mine.mobile]);
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: mine.mobile })).body).toEqual({ code: 'STOPPED' });
  });

  it('keeps the rules of the firm: dispute, first letter, hours, cap of contacts', async () => {
    const disputed = await caseOf('COMPANY', 'DISPUTE');
    expect((await send('officerA', disputed.id, { channel: 'SMS', recipient: disputed.mobile })).body).toEqual({ code: 'CASE_DISPUTED' });
    const early = await caseOf('COMPANY', 'REMINDER', false);
    expect((await send('officerA', early.id, { channel: 'SMS', recipient: early.mobile })).body).toEqual({ code: 'NO_FIRST_LETTER' });
    const mine = await caseOf();
    clock(at(WORKING, '22:30'));
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: mine.mobile })).body).toEqual({ code: 'OUTSIDE_HOURS' });
    clock(at(WORKING, '10:30'));
    // The cap of SMS of the debtor: beyond it, nothing leaves; the manager may override it with a reason, the officer may not.
    let answer = await send('officerA', mine.id, { channel: 'SMS', recipient: mine.mobile });
    while (answer.status === 204) answer = await send('officerA', mine.id, { channel: 'SMS', recipient: mine.mobile });
    expect(answer.body).toEqual({ code: 'CONTACT_CAP' });
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: mine.mobile, capOverride: 'Demandé par le débiteur au téléphone' })).status).toBe(403);
    expect((await send('manager', mine.id, { channel: 'SMS', recipient: mine.mobile, capOverride: 'Demandé par le débiteur au téléphone' })).status).toBe(204);
  });

  it('still leaves while a promise of payment holds the reminders: the link is how the debtor keeps it (question 218)', async () => {
    const mine = await caseOf();
    const headers = () => ({ 'idempotency-key': randomUUID() });
    const sheet = {
      outcome: 'PROMISE_TO_PAY',
      tcxCode: 'PROMESSE',
      interlocutor: 'Comptabilité',
      notes: '',
      promise: {
        amount: 500_000,
        date: new Date(at(WORKING, '10:30').getTime() + 5 * 86_400_000).toISOString().slice(0, 10),
        method: 'TRANSFER',
        invoices: ['F-2026-0001'],
      },
      alreadyPaid: null,
      dispute: null,
      absent: null,
      months: null,
      recall: null,
      announced: false,
      sendRecap: false,
    };
    expect((await test.call('POST', `/staff/calls/${mine.id}/qualification`, { as: 'officerA', body: sheet, headers: headers() })).status).toBe(204);
    const reminder = { channel: 'EMAIL', template: 'FRIENDLY', recipient: mine.email, message: 'Bonjour' };
    expect((await test.call('POST', `/staff/cases/${mine.id}/reminders`, { as: 'officerA', body: reminder, headers: headers() })).body).toEqual({
      code: 'PROMISE_PENDING',
    });
    expect((await send('officerA', mine.id, { channel: 'SMS', recipient: mine.mobile })).status).toBe(204);
    await worker.run();
    expect(worker.smsApi.sent.at(-1)).toMatchObject({ text: expect.stringContaining(mine.reference) });
  });

  it('leaves during a call, ticked on the sheet of a debtor absent, to the mobile of the case', async () => {
    const mine = await caseOf();
    const sheet = {
      outcome: 'ABSENT',
      tcxCode: 'ABSENT',
      interlocutor: '',
      notes: '',
      promise: null,
      alreadyPaid: null,
      dispute: null,
      absent: { voicemail: true, smsLink: true },
      months: null,
      recall: null,
      announced: false,
      sendRecap: false,
    };
    const qualify = (id: string) =>
      test.call('POST', `/staff/calls/${id}/qualification`, { as: 'officerA', body: sheet, headers: { 'idempotency-key': randomUUID() } });
    expect((await qualify(mine.id)).status).toBe(204);
    await worker.run();
    expect(worker.smsApi.sent.at(-1)).toMatchObject({ text: expect.stringContaining(mine.reference) });
    expect(await rows('SELECT outcome FROM calls WHERE case_id = $1', [mine.id])).toEqual([{ outcome: 'ABSENT' }]);
    // A refusal of the link refuses the sheet: nothing is written.
    const disputed = await caseOf('COMPANY', 'DISPUTE');
    expect((await qualify(disputed.id)).body).toEqual({ code: 'CASE_DISPUTED' });
    expect(await rows('SELECT outcome FROM calls WHERE case_id = $1', [disputed.id])).toEqual([]);
  });

  it('is refused without a mailbox, and to whoever does not act on the case', async () => {
    const mine = await caseOf();
    expect((await send('manager', mine.id, { channel: 'EMAIL', recipient: mine.email })).body).toEqual({ code: 'NO_MAILBOX' });
    expect((await send('officerB', mine.id, { channel: 'SMS', recipient: mine.mobile })).status).toBe(404);
    expect((await send('director', mine.id, { channel: 'SMS', recipient: mine.mobile })).status).toBe(403);
  });
});

describe('the recap of a call by e-mail (07/12/2026)', () => {
  const sheetOf = (recipient: string, more: Record<string, unknown> = {}) => ({
    outcome: 'PROMISE_TO_PAY',
    tcxCode: 'PROMESSE',
    interlocutor: 'Comptabilité',
    notes: 'Notes internes à ne jamais envoyer',
    promise: { amount: 125_050, date: '2026-12-31', method: 'CHEQUE', invoices: ['F-2026-0001'] },
    alreadyPaid: null,
    dispute: null,
    absent: null,
    months: null,
    recall: null,
    announced: false,
    sendRecap: true,
    recapRecipient: recipient,
    ...more,
  });
  const qualify = (id: string, sheet: Record<string, unknown>) =>
    test.call('POST', `/staff/calls/${id}/qualification`, { as: 'officerA', body: sheet, headers: { 'idempotency-key': randomUUID() } });

  it('leaves from the mailbox of the colleague with what the sheet says, never the notes, and is noted', async () => {
    const mine = await caseOf();
    expect((await qualify(mine.id, sheetOf(mine.email))).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('alba@legarec.fr');
    expect(sent.mail).toMatchObject({ to: mine.email, subject: `Dossier ${mine.reference} : confirmation de votre promesse de paiement` });
    expect(sent.mail.html).toMatch(/vous vous êtes engagé à régler 1\s250\.50\s€ le 31\/12\/2026, par chèque/u);
    expect(sent.mail.html).not.toContain('Notes internes');
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'CALL_RECAP_SENT'", [mine.id])).toEqual([
      { title: 'Récapitulatif d’appel envoyé', detail: 'E-mail' },
    ]);
  });

  it('writes the amount with the comma when the firm chose it (14/12/2026), in the worker as in the request', async () => {
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [
      'firm.cabinet.cents',
      CENTS_SEPARATOR_OPTIONS[1],
      test.s.director,
    ]);
    try {
      const mine = await caseOf();
      const answer = await qualify(mine.id, sheetOf(mine.email));
      expect(answer.status).toBe(204);
      expect(answer.headers.get('x-cents-separator')).toBe('comma');
      await worker.run();
      expect(worker.mailServer.sent.at(-1)!.mail.html).toMatch(/vous vous êtes engagé à régler 1\s250,50\s€ le 31\/12\/2026, par chèque/u);
    } finally {
      await rows("DELETE FROM settings WHERE key = 'firm.cabinet.cents'");
    }
  });

  it('is refused with its reason, and the whole sheet with it: address, first letter, dispute, hours', async () => {
    const mine = await caseOf();
    expect((await qualify(mine.id, sheetOf('autre@exemple.fr'))).body).toEqual({ code: 'UNKNOWN_RECIPIENT' });
    await rows("UPDATE case_contacts SET status = 'INVALID', invalidated_at = now(), is_primary = false WHERE case_id = $1 AND kind = 'EMAIL'", [mine.id]);
    expect((await qualify(mine.id, sheetOf(mine.email))).body).toEqual({ code: 'UNKNOWN_RECIPIENT' });
    const early = await caseOf('COMPANY', 'REMINDER', false);
    expect((await qualify(early.id, sheetOf(early.email))).body).toEqual({ code: 'NO_FIRST_LETTER' });
    // A dispute that suspends the reminders suspends the recap too: nothing of the sheet is written.
    const disputed = await caseOf();
    const dispute = { reason: 'Montant erroné', suspendReminders: true, askCreditor: false };
    const disputeSheet = (suspendReminders: boolean) =>
      sheetOf(disputed.email, { outcome: 'DISPUTE', tcxCode: 'LITIGE', promise: null, dispute: { ...dispute, suspendReminders } });
    expect((await qualify(disputed.id, disputeSheet(true))).body).toEqual({ code: 'CASE_DISPUTED' });
    expect(await rows('SELECT outcome FROM calls WHERE case_id = $1', [disputed.id])).toEqual([]);
    expect((await qualify(disputed.id, disputeSheet(false))).status).toBe(204);
    await worker.run();
    expect(worker.mailServer.sent.at(-1)!.mail.html).toContain('vous contestez la créance (motif : montant erroné)');
    const late = await caseOf();
    clock(at(WORKING, '22:30'));
    expect((await qualify(late.id, sheetOf(late.email))).body).toEqual({ code: 'OUTSIDE_HOURS' });
    clock(at(WORKING, '10:30'));
    expect(await rows('SELECT outcome FROM calls WHERE case_id = $1', [late.id])).toEqual([]);
  });
});

describe('a reminder by SMS from the case (07/12/2026)', () => {
  const remind = (as: string, id: string, body: Record<string, unknown>) =>
    test.call('POST', `/staff/cases/${id}/reminders`, {
      as,
      body: { channel: 'SMS', template: 'FRIENDLY', ...body },
      headers: { 'idempotency-key': randomUUID() },
    });
  /** A case of `caseOf`, with an invoice still due. */
  const owing = async (...args: Parameters<typeof caseOf>) => {
    const made = await caseOf(...args);
    await rows(
      `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents)
       SELECT id, creditor_id, 'F-2026-0712', '2026-08-15', '2026-09-14', 1860000, 1860000 FROM cases WHERE id = $1`,
      [made.id],
    );
    return made;
  };

  it('leaves through SMS Partner (simulated) with the published template and the STOP mention, and is noted', async () => {
    const mine = await owing('INDIVIDUAL');
    expect((await remind('officerA', mine.id, { recipient: mine.mobile })).status).toBe(204);
    await worker.run();
    const sms = worker.smsApi.sent.at(-1)!;
    expect(sms.text).toMatch(
      new RegExp(`18\\s600\\.00\\s€ dus \\(dossier ${mine.reference}\\), courrier LR-2026-0001 du 15/09/2026\\. Infos : localhost:5175`, 'u'),
    );
    expect(sms.text.endsWith('STOP : répondez STOP')).toBe(true);
    expect(sms.text).not.toMatch(/\{\{|\[/u);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'REMINDER_SENT'", [mine.id])).toEqual([
      { title: 'Relance envoyée', detail: 'SMS · Relance SMS J+21' },
    ]);
  });

  it('keeps the rules of an e-mail reminder: formal notice, dispute, first letter, mobile, hours, cap, STOP', async () => {
    const mine = await owing();
    expect((await remind('officerA', mine.id, { recipient: mine.mobile, template: 'FORMAL_NOTICE' })).body).toEqual({ code: 'NOT_AVAILABLE' });
    expect((await remind('officerA', mine.id, { recipient: '0699999999' })).body).toEqual({ code: 'UNKNOWN_RECIPIENT' });
    const disputed = await owing('COMPANY', 'DISPUTE');
    expect((await remind('officerA', disputed.id, { recipient: disputed.mobile })).body).toEqual({ code: 'CASE_DISPUTED' });
    const early = await owing('COMPANY', 'REMINDER', false);
    expect((await remind('officerA', early.id, { recipient: early.mobile })).body).toEqual({ code: 'NO_FIRST_LETTER' });
    const nothing = await caseOf();
    expect((await remind('officerA', nothing.id, { recipient: nothing.mobile })).body).toEqual({ code: 'NOTHING_DUE' });
    clock(at(WORKING, '22:30'));
    expect((await remind('officerA', mine.id, { recipient: mine.mobile })).body).toEqual({ code: 'OUTSIDE_HOURS' });
    clock(at(WORKING, '10:30'));
    let answer = await remind('officerA', mine.id, { recipient: mine.mobile });
    while (answer.status === 204) answer = await remind('officerA', mine.id, { recipient: mine.mobile });
    expect(answer.body).toEqual({ code: 'CONTACT_CAP' });
    expect((await remind('officerA', mine.id, { recipient: mine.mobile, capOverride: 'Demandé par le débiteur au téléphone' })).status).toBe(403);
    expect((await remind('manager', mine.id, { recipient: mine.mobile, capOverride: 'Demandé par le débiteur au téléphone' })).status).toBe(204);
    const stopped = await owing();
    await rows('INSERT INTO phone_opt_outs (phone) VALUES ($1)', [stopped.mobile]);
    expect((await remind('officerA', stopped.id, { recipient: stopped.mobile })).body).toEqual({ code: 'STOPPED' });
    expect((await remind('director', stopped.id, { recipient: stopped.mobile })).status).toBe(403);
  });
});
