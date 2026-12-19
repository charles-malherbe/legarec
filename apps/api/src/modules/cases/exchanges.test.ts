import { caseDetail, caseExchangeList } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const exchangesOf = async (as: string, caseId: string) => {
  const answer = await test.call('GET', `/staff/cases/${caseId}`, { as });
  return answer.status === 200 ? caseDetail.parse(answer.body).exchanges : answer.status;
};

/** A conversation of a case, with its messages written as the worker and the team leave them. */
const conversation = async (
  caseId: string,
  creditorId: string,
  kind: 'EMAIL' | 'SMS',
  messages: { direction: 'IN' | 'OUT'; state: string; text: string; subject?: string; author?: string; at: string; delivered?: boolean }[],
) => {
  const counterpart = kind === 'EMAIL' ? 'compta@debiteur.example' : '0699000909';
  const [thread] = await rows<{ id: string }>(
    "INSERT INTO conversations (kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject) VALUES ($1, $2, $3, $4, $5, 'Paul Martin', 'Votre dossier') RETURNING id",
    [kind, caseId, creditorId, kind === 'EMAIL' ? mailbox : null, counterpart],
  );
  for (const message of messages)
    await rows(
      `INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, author_id, counterpart, subject, text, occurred_at, delivered_at)
       VALUES ($1, $2, $3, $4, $5, $6::exchange_state, $7, $8, $9, $10, $11, CASE WHEN $12 THEN $11::timestamptz END)`,
      [
        thread!.id,
        caseId,
        creditorId,
        kind,
        message.direction,
        message.state,
        message.author ?? null,
        counterpart,
        message.subject ?? '',
        message.text,
        message.at,
        message.delivered ?? false,
      ],
    );
  return thread!.id;
};

let mailbox: string;
let email: string;
let sms: string;
let outbound: string;

beforeAll(async () => {
  test = await startApp();
  [{ id: mailbox }] = (await rows<{ id: string }>(
    "INSERT INTO mailboxes (address, kind, size_mb, ovh_state, password_changed_at) VALUES ('echanges@legarec.fr', 'FUNCTION', 5000, 'DONE', now()) RETURNING id",
  )) as [{ id: string }];
  email = await conversation(test.s.cases.ofA, test.s.creditorA, 'EMAIL', [
    { direction: 'OUT', state: 'SENT', subject: 'Relance de vos factures', text: 'Bonjour, sauf erreur…', author: test.s.officerA, at: '2026-11-02T09:00:00Z' },
    { direction: 'IN', state: 'RECEIVED', subject: 'Re: Relance de vos factures', text: 'Je paie le ••••  vendredi.', at: '2026-11-03T09:00:00Z' },
  ]);
  sms = await conversation(test.s.cases.ofA, test.s.creditorA, 'SMS', [
    { direction: 'OUT', state: 'SENT', text: 'Votre dossier attend une réponse.', author: test.s.officerA, at: '2026-11-04T09:00:00Z', delivered: true },
    { direction: 'IN', state: 'RECEIVED', text: 'Bien reçu.', at: '2026-11-05T09:00:00Z' },
    { direction: 'OUT', state: 'FAILED', text: 'Merci.', author: test.s.officerA, at: '2026-11-06T09:00:00Z' },
  ]);
  // An e-mail to which nobody answered: E-mails does not list it.
  outbound = await conversation(test.s.cases.ofA, test.s.creditorA, 'EMAIL', [
    { direction: 'OUT', state: 'QUEUED', subject: 'Votre échéancier', text: 'Voici le calendrier.', author: test.s.officerA, at: '2026-11-07T09:00:00Z' },
  ]);
  await conversation(test.s.cases.ofB, test.s.creditorB, 'SMS', [{ direction: 'IN', state: 'RECEIVED', text: 'Ailleurs.', at: '2026-11-05T10:00:00Z' }]);
  // A registered letter followed by La Poste, and a simple one of the case of another officer.
  const letter = async (caseId: string, creditorId: string, author: string, channel: string, template: string, at: string, tracking: string | null) => {
    const [made] = await rows<{ id: string }>(
      'INSERT INTO sendings (case_id, creditor_id, channel, template, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [caseId, creditorId, channel, template, author, at],
    );
    // Queued, then given to MySendingBox: a sending never goes back.
    await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [made!.id]);
    await rows(
      `UPDATE sendings SET status = 'SENT', sent_at = created_at, provider_ref = $2, tracking_number = $3,
         confirmed_at = CASE WHEN $3::text IS NULL THEN NULL ELSE created_at END,
         presented_at = CASE WHEN $3::text IS NULL THEN NULL ELSE created_at + interval '2 days' END WHERE id = $1`,
      [made!.id, `ltr_${made!.id}`, tracking],
    );
  };
  await letter(test.s.cases.ofA, test.s.creditorA, test.s.officerA, 'REGISTERED_LETTER', 'FORMAL_NOTICE', '2026-11-08T09:00:00Z', '1A01234567890');
  await letter(test.s.cases.ofB, test.s.creditorB, test.s.officerB, 'LETTER', 'FRIENDLY', '2026-11-08T10:00:00Z', null);
});
afterAll(() => test.stop());

describe('the e-mails and SMS of a case (10/12/2026)', () => {
  it('are with its exchanges, in order, with their author, where they stand and their conversation', async () => {
    const lines = await exchangesOf('officerA', test.s.cases.ofA);
    if (typeof lines === 'number') throw new Error(`status ${lines}`);
    const mine = lines.filter((line) => line.id.startsWith('exchange-'));
    expect(mine.map((line) => [line.channel, line.title, line.delivery])).toEqual([
      ['EMAIL_OUT', 'Votre échéancier', 'QUEUED'],
      ['SMS_OUT', 'SMS du cabinet', 'FAILED'],
      ['SMS_IN', 'SMS du débiteur', null],
      ['SMS_OUT', 'SMS du cabinet', 'DELIVERED'],
      ['EMAIL_IN', 'Re: Relance de vos factures', null],
      ['EMAIL_OUT', 'Relance de vos factures', 'SENT'],
    ]);
    const [queued, failed, received, , answer, first] = mine;
    expect(first).toMatchObject({ author: expect.stringMatching(/\S+ \S+/u), thread: { kind: 'EMAIL', id: email } });
    expect(answer).toMatchObject({ author: 'Paul Martin', text: 'Je paie le •••• vendredi.', thread: { kind: 'EMAIL', id: email } });
    expect(received).toMatchObject({ author: null, text: 'Bien reçu.', thread: { kind: 'SMS', id: sms } });
    expect(failed!.text).toBe('Merci. · Non envoyé');
    expect(queued).toMatchObject({ thread: null });
    expect(outbound).toBeTruthy();
    // Never the messages of another case.
    expect(mine.some((line) => line.text === 'Ailleurs.')).toBe(false);
  });

  it('are read as the case is: the Director, the manager and the Developer, not another officer', async () => {
    const count = async (as: string) => {
      const lines = await exchangesOf(as, test.s.cases.ofA);
      return typeof lines === 'number' ? lines : lines.filter((line) => line.id.startsWith('exchange-')).length;
    };
    expect(await count('director')).toBe(6);
    expect(await count('manager')).toBe(6);
    expect([403, 404]).toContain(await count('officerB'));
    // The Developer reads every case, without any delegation (19/12/2026).
    for (const as of ['developer', 'developerAlone']) expect(await count(as), as).toBe(6);
  });
});

describe('« Échanges » of Débiteurs (10/12/2026)', () => {
  const list = async (as: string, filters = '', query = '') => {
    const answer = await test.call('POST', `/staff/cases/exchanges?period=all${filters}`, { as, body: { query } });
    return answer.status === 200 ? caseExchangeList.parse(answer.body) : answer.status;
  };
  const mine = (found: Awaited<ReturnType<typeof list>>) => {
    if (typeof found === 'number') throw new Error(`status ${found}`);
    return found.items.filter((item) => item.caseId === test.s.cases.ofA || item.caseId === test.s.cases.ofB);
  };

  it('lists the letters, e-mails and SMS of the cases read, the most recent first, with their case', async () => {
    const lines = mine(await list('officerA'));
    expect(lines.every((line) => line.caseId === test.s.cases.ofA)).toBe(true);
    expect(lines.map((line) => line.channel)).toEqual(['REGISTERED_LETTER', 'EMAIL_OUT', 'SMS_OUT', 'SMS_IN', 'SMS_OUT', 'EMAIL_IN', 'EMAIL_OUT']);
    expect(lines[0]).toMatchObject({
      tracking: '1A01234567890',
      delivery: 'SENT',
      date: '08/11/2026',
      text: expect.stringContaining('avisé le 10/11'),
      author: expect.stringMatching(/\S+ \S+/u),
    });
    expect(lines[0]!.reference).toMatch(/\S/u);
    // The manager reads both, the Director too, and the Developer as the Director, without any delegation (19/12/2026).
    expect(mine(await list('manager')).some((line) => line.caseId === test.s.cases.ofB)).toBe(true);
    expect(mine(await list('director')).length).toBe(9);
    expect(mine(await list('developerAlone')).length).toBe(9);
  });

  it('narrows by channel, direction, state and period', async () => {
    expect(mine(await list('manager', '&channel=REGISTERED_LETTER')).map((line) => line.tracking)).toEqual(['1A01234567890']);
    expect(mine(await list('manager', '&channel=LETTER')).map((line) => line.caseId)).toEqual([test.s.cases.ofB]);
    // « Suivi des courriers » (13/12/2026): the letters, simple and registered, and nothing else.
    expect(new Set(mine(await list('manager', '&channel=POSTAL')).map((line) => line.channel))).toEqual(new Set(['LETTER', 'REGISTERED_LETTER']));
    expect(mine(await list('officerA', '&direction=IN')).map((line) => line.channel)).toEqual(['SMS_IN', 'EMAIL_IN']);
    expect(mine(await list('officerA', '&channel=SMS&direction=OUT')).map((line) => line.delivery)).toEqual(['FAILED', 'DELIVERED']);
    expect(mine(await list('officerA', '&state=QUEUED')).map((line) => line.title)).toEqual(['Votre échéancier']);
    const recent = await test.call('POST', '/staff/cases/exchanges?period=7', { as: 'officerA', body: { query: '' } });
    // Written in November 2026: none of the last seven days.
    expect(mine(caseExchangeList.parse(recent.body))).toEqual([]);
  });

  it('seeks by number of La Poste, address written to, debtor or reference, from the body', async () => {
    expect(mine(await list('officerA', '', '1A0123 4567890')).map((line) => line.channel)).toEqual(['REGISTERED_LETTER']);
    expect(mine(await list('officerA', '', '0699000909')).map((line) => line.channel)).toEqual(['SMS_OUT', 'SMS_IN', 'SMS_OUT']);
    const [found] = await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [test.s.cases.ofB]);
    expect(mine(await list('manager', '', found!.reference)).every((line) => line.caseId === test.s.cases.ofB)).toBe(true);
    expect(mine(await list('officerA', '', found!.reference))).toEqual([]);
  });

  it('pages, and exports the whole list in the audit log', async () => {
    const first = await list('officerA', '&size=2&page=1');
    if (typeof first === 'number') throw new Error('status');
    expect(first.items).toHaveLength(2);
    expect(first.total).toBeGreaterThanOrEqual(7);
    const answer = await test.call('POST', '/staff/cases/exchanges/export?period=all&channel=REGISTERED_LETTER&format=csv', {
      as: 'officerA',
      body: { query: '' },
    });
    expect(answer.status).toBe(200);
    // The letters of « Suivi des courriers » are named as such (13/12/2026), the rest stays « echanges ».
    expect(answer.headers.get('content-disposition')).toMatch(/filename="courriers-\d{4}-\d{2}-\d{2}\.csv"/u);
    const text = new TextDecoder().decode(answer.body as Uint8Array);
    expect(text).toContain('LRAR;Envoyé');
    expect(text).toContain('1A01234567890');
    const [audit] = await rows<{ params: unknown }>("SELECT params FROM audit_log WHERE action = 'CASE_EXCHANGES_EXPORTED' ORDER BY occurred_at DESC LIMIT 1");
    expect(audit!.params).toEqual({ count: 1 });
    const messages = await test.call('POST', '/staff/cases/exchanges/export?period=all&channel=SMS&format=csv', { as: 'officerA', body: { query: '' } });
    expect(messages.headers.get('content-disposition')).toMatch(/filename="echanges-\d{4}-\d{2}-\d{2}\.csv"/u);
  });

  it('counts each state whatever the filter « Statut », and narrows to a group of states (13/12/2026)', async () => {
    const all = await list('manager', '&channel=POSTAL');
    if (typeof all === 'number') throw new Error(`status ${all}`);
    // Every letter has a state: the counts add up to the list.
    expect(Object.values(all.counts).reduce((sum, count) => sum + count, 0)).toBe(all.total);
    expect(all.counts.SENT).toBeGreaterThan(0);
    for (const [group, states] of [
      ['ON_THE_WAY', ['QUEUED', 'SENT']],
      ['ARRIVED', ['DELIVERED', 'ACKNOWLEDGED']],
      ['TO_CHECK', ['UNDELIVERED', 'UNCERTAIN', 'FAILED', 'COMPLAINED']],
    ] as const) {
      const narrowed = await list('manager', `&channel=POSTAL&state=${group}`);
      if (typeof narrowed === 'number') throw new Error(`status ${narrowed}`);
      // The same counts, whatever the filter; the lines of the group only.
      expect(narrowed.counts).toEqual(all.counts);
      expect(narrowed.total).toBe(states.reduce((sum, state) => sum + all.counts[state], 0));
      expect(narrowed.items.every((line) => (states as readonly string[]).includes(line.delivery ?? ''))).toBe(true);
    }
    // A search narrows the counts too; nothing found, nothing counted.
    const none = await list('manager', '&channel=POSTAL', 'Personne de ce nom');
    if (typeof none === 'number') throw new Error(`status ${none}`);
    expect(Object.values(none.counts).every((count) => count === 0)).toBe(true);
    // An unknown state reads as all of them.
    const unknown = await list('manager', '&channel=POSTAL&state=SOMEWHERE');
    if (typeof unknown === 'number') throw new Error(`status ${unknown}`);
    expect(unknown.total).toBe(all.total);
  });
});
