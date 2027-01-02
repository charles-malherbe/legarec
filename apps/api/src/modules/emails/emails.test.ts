import { mailboxData, mailboxesData, mailboxFound, shellData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { createLogger } from '../../platform/logging/logger';
import { Vault } from '../vault/vault';
import { readMailboxes } from './emails.jobs';

let test: TestApp;
let worker: MailWorker;
const DEBTOR = 'compta@debiteur-un.example';
const OTHER_DEBTOR = 'compta@debiteur-b.example';
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/emails${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const inbox = async (as = 'officerA') => mailboxData.parse((await call(as, 'GET', '')).body);
/** The counter of the menu (25/12/2026). */
const counted = async (as: string) => shellData.parse((await test.call('GET', '/staff/shell', { as })).body).counts.unreadEmails;
const read = () =>
  readMailboxes(worker.asWorker, {
    vault: new Vault(test.config),
    real: () => false,
    simulated: worker.mailServer,
    server: worker.mailServer,
    logger: createLogger('silent'),
  });
let number = 0;
const arrive = (to: string, from: string, more: Record<string, unknown> = {}) => {
  number += 1;
  return worker.mailServer.deliver(to, {
    messageId: `<m${number}-${randomUUID()}@debiteur.example>`,
    inReplyTo: null,
    from,
    fromName: 'Julien Ferrand',
    subject: `Votre relance ${number}`,
    text: 'Bonjour,\n\nJe règle la facture cette semaine.',
    date: new Date(),
    attachmentName: null,
    ...more,
  });
};
const threadFrom = async (from: string, as = 'officerA') => (await inbox(as)).threads.find((item) => item.email === from)!;
const reply = (as: string, id: string, text = 'Merci, nous notons votre paiement.', statement = false) =>
  call(as, 'POST', `/${id}/replies`, { text, statement });
const message = (as: string, body: Record<string, unknown>) =>
  call(as, 'POST', '/messages', {
    to: DEBTOR,
    subject: 'Votre dossier',
    paragraphs: ['Bonjour,', 'Merci de nous rappeler.'],
    caseId: null,
    statement: false,
    ...body,
  });

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  // The claims officer A has their mailbox at OVH, made from the screen (its password drawn and kept encrypted).
  await rows("UPDATE users SET email = 'alba@legarec.fr' WHERE id = $1", [test.s.officerA]);
  const made = await test.call('POST', '/staff/mailboxes', {
    as: 'director',
    body: { local: 'alba', holderId: test.s.officerA, sizeMb: 5000 },
    headers: { 'idempotency-key': randomUUID() },
  });
  expect(made.status).toBe(200);
  await worker.run();
  await worker.run();
  const contact = (caseId: string, creditorId: string, value: string) =>
    rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'VERIFIED', 'IMPORT')",
      [caseId, creditorId, value],
    );
  await contact(test.s.cases.ofA, test.s.creditorA, DEBTOR);
  await contact(test.s.cases.ofB, test.s.creditorB, OTHER_DEBTOR);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the messages of a collaborator', () => {
  it('start with their own mailbox, the quota of the hour and the templates of the firm', async () => {
    const data = await inbox();
    expect(data.sender).toMatchObject({
      name: 'Alba TEST',
      address: 'alba@legarec.fr',
      roleLabel: 'Gestionnaire de créances',
      sentThisHour: 0,
      hourlyQuota: 180,
    });
    expect(data.templates.map((item) => item.id)).toEqual(['echeancier', 'paiement', 'contestation', 'ferme', 'contact', 'justificatif', 'point', 'piece']);
    expect(data.threads).toEqual([]);
  });

  it('are refused to the creditors and the debtors; the Developer reads them as the Director does (19/12/2026)', async () => {
    for (const as of ['partnerA', 'debtorA']) expect([401, 403]).toContain((await call(as, 'GET', '')).status);
    const director = await inbox('director');
    const developer = await inbox('developerAlone');
    // The same conversations, through the cases both read; his own name, never the Director's.
    expect(developer.threads.map((thread) => thread.id)).toEqual(director.threads.map((thread) => thread.id));
    expect(developer.sender).toMatchObject({ name: 'Devon TEST' });
  });

  it('show what arrived, once, in the case whose contact wrote, to whoever reads the case', async () => {
    const mail = arrive('alba@legarec.fr', DEBTOR, { attachmentName: 'justificatif.pdf' });
    expect(await read()).toBe(1);
    expect(await read()).toBe(0);
    const thread = await threadFrom(DEBTOR);
    expect(thread).toMatchObject({
      caseId: test.s.cases.ofA,
      reference: 'LGR-2026-00001',
      debtor: 'Débiteur UN',
      unread: true,
      canAct: true,
      subject: mail.subject,
      body: mail.text,
      attachment: 'justificatif.pdf',
      category: 'OTHER',
      replies: [],
    });
    // The Director reads it, without acting on a case that is not theirs; the other claims officer does not see it.
    expect((await threadFrom(DEBTOR, 'director')).canAct).toBe(false);
    expect((await inbox('officerB')).threads).toEqual([]);
    expect((await call('officerB', 'POST', `/${thread.id}/read`)).status).toBe(404);
    expect((await call('director', 'POST', `/${thread.id}/read`)).status).toBe(403);
    expect((await call('officerA', 'POST', `/${thread.id}/read`)).status).toBe(204);
    expect((await threadFrom(DEBTOR)).unread).toBe(false);
  });

  it('never keep the access code of the debtor who wrote, nor anything that looks like one after « code »', async () => {
    const shown = await test.call('GET', `/staff/cases/${test.s.cases.ofA}/access-code`, { as: 'officerA' });
    const { code } = shown.body as { code: string };
    expect(code).toMatch(/^[A-Z]{4}$/u);
    const spaced = [...code.toLowerCase()].join(' ');
    // Another address of the same debtor, former: its own thread.
    const former = 'ancienne@debiteur-un.example';
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source, invalidated_at) VALUES ($1, $2, 'EMAIL', 'Ancienne', $3, $3, 'INVALID', 'IMPORT', now())",
      [test.s.cases.ofA, test.s.creditorA, former],
    );
    arrive('alba@legarec.fr', former, { subject: `Code ${code}`, text: `Bonjour, voici mon code : ${spaced}.`, attachmentName: `${code}.pdf` });
    arrive('alba@legarec.fr', 'inconnu-code@exemple.test', { subject: 'Accès', text: `Mon code d’accès est ${code}` });
    expect(await read()).toBe(2);
    const stored = await rows<{ subject: string; text: string; attachment_name: string | null }>(
      "SELECT subject, text, attachment_name FROM exchanges WHERE direction = 'IN' AND counterpart IN ($1, 'inconnu-code@exemple.test')",
      [former],
    );
    const conversations = await rows<{ subject: string }>('SELECT subject FROM conversations');
    expect(JSON.stringify([stored, conversations]).toUpperCase()).not.toContain(code);
    expect(stored.map((item) => item.text)).toEqual(expect.arrayContaining(['Bonjour, voici mon code : ••••.', 'Mon code d’accès est ••••']));
  });
  it('are answered from the mailbox of the author, in the thread, copied in its sent items, never through Resend', async () => {
    const thread = await threadFrom(DEBTOR);
    const [received] = await rows<{ message_id: string }>("SELECT message_id FROM exchanges WHERE conversation_id = $1 AND direction = 'IN'", [thread.id]);
    expect((await reply('officerA', thread.id)).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('alba@legarec.fr');
    expect(sent.mail).toMatchObject({ to: DEBTOR, subject: `Re: ${thread.subject}`, inReplyTo: received!.message_id });
    expect(sent.mail.from).toContain('<alba@legarec.fr>');
    expect(sent.mail.html).toContain('LGR-2026-00001');
    expect(worker.mailServer.copies.at(-1)!.mail.messageId).toBe(sent.mail.messageId);
    expect(worker.simulated).toEqual([]);
    const after = await threadFrom(DEBTOR);
    expect(after.replies).toEqual([expect.objectContaining({ text: 'Merci, nous notons votre paiement.', status: 'SENT' })]);
    expect((await inbox()).sender.sentThisHour).toBe(1);
    expect(await rows("SELECT title FROM case_events WHERE case_id = $1 AND kind = 'EMAIL_SENT'", [test.s.cases.ofA])).toEqual([{ title: 'E-mail envoyé' }]);
    // The answer of the debtor comes back in the same conversation.
    arrive('alba@legarec.fr', 'autre-adresse@debiteur-un.example', { inReplyTo: sent.mail.messageId });
    await read();
    const [{ count }] = (await rows<{ count: number }>('SELECT count(*)::int AS count FROM exchanges WHERE conversation_id = $1', [thread.id])) as [
      { count: number },
    ];
    expect(count).toBe(3);
  });

  it('say when the mailbox refused it, and send nothing else instead', async () => {
    const thread = await threadFrom(DEBTOR);
    worker.mailServer.refuseNext = true;
    const before = worker.mailServer.sent.length;
    expect((await reply('officerA', thread.id, 'Second message.')).status).toBe(204);
    await worker.run();
    expect(worker.mailServer.sent.length).toBe(before);
    expect((await threadFrom(DEBTOR)).replies.at(-1)).toMatchObject({ text: 'Second message.', status: 'FAILED' });
    expect(await rows("SELECT error_code FROM exchanges WHERE text = 'Second message.'")).toEqual([{ error_code: 'SMTP_REFUSED' }]);
    expect(worker.simulated).toEqual([]);
  });

  it('are refused without a mailbox ready at OVH, and beyond the quota of the hour', async () => {
    const thread = await threadFrom(DEBTOR);
    // The manager acts on the cases of the claims officers, but has no mailbox.
    expect((await reply('manager', thread.id)).body).toMatchObject({ code: 'NO_MAILBOX' });
    expect((await reply('director', thread.id)).status).toBe(403);
    const [{ id }] = (await rows<{ id: string }>("SELECT id FROM mailboxes WHERE address = 'alba@legarec.fr'")) as [{ id: string }];
    await rows(
      `INSERT INTO exchanges (conversation_id, channel, direction, state, author_id, mailbox_id, counterpart, text)
       SELECT $1, 'EMAIL', 'OUT', 'SENT', $2, $3, 'x@exemple.test', 'x' FROM generate_series(1, 180)`,
      [thread.id, test.s.officerA, id],
    );
    const refused = await reply('officerA', thread.id);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: 'QUOTA' });
    await rows("DELETE FROM exchanges WHERE counterpart = 'x@exemple.test'");
  });

  it('are written from a case to its contacts only, and outside a case to an address no case of another one knows', async () => {
    expect((await message('officerA', { caseId: test.s.cases.ofA, to: 'tiers@exemple.test' })).body).toMatchObject({ code: 'NOT_A_CONTACT' });
    expect((await message('officerB', { caseId: test.s.cases.ofA })).status).toBe(404);
    expect((await message('director', { caseId: test.s.cases.ofA })).status).toBe(403);
    expect((await message('officerA', { statement: true })).status).toBe(422);
    expect((await message('officerA', { caseId: test.s.cases.ofA })).status).toBe(204);
    // The address of the debtor of a case of B: refused to A, even outside a case.
    expect((await message('officerA', { to: OTHER_DEBTOR })).status).toBe(403);
    expect((await message('officerA', { to: 'prospect@exemple.test' })).status).toBe(204);
    await worker.run();
    expect(worker.mailServer.sent.slice(-2).map((item) => item.mail.to)).toEqual([DEBTOR, 'prospect@exemple.test']);
    const cases = await rows<{ case_id: string | null }>("SELECT case_id FROM conversations WHERE counterpart = 'prospect@exemple.test'");
    expect(cases).toEqual([{ case_id: null }]);
  });

  it('find the known addresses typed in « Destinataire », and are filed with the creditor whose contact was picked (07/12/2026)', async () => {
    await rows("INSERT INTO creditor_contacts (creditor_id, name, email, is_main) VALUES ($1, 'Lucie Vidal', 'compta@creancier-a.example', false)", [
      test.s.creditorA,
    ]);
    const search = async (query: string, as = 'officerA') => {
      const answer = await call(as, 'POST', '/recipients', { query });
      expect(answer.status).toBe(200);
      return (answer.body as { items: { kind: string; email: string; caseId: string | null; creditorId: string }[] }).items;
    };
    // The contacts of the cases acted on only: never the debtor of a case of B.
    expect((await search('debiteur')).map((item) => [item.kind, item.email, item.caseId])).toEqual([['DEBTOR', DEBTOR, test.s.cases.ofA]]);
    // By the SIRET too, however it is typed: what a case is told by on every screen (26/12/2026).
    await rows("UPDATE cases SET debtor_siret = '73282932000074' WHERE id = $1", [test.s.cases.ofA]);
    expect(await search('732 829 320')).toEqual([expect.objectContaining({ caseId: test.s.cases.ofA, siret: '73282932000074' })]);
    await rows('UPDATE cases SET debtor_siret = NULL WHERE id = $1', [test.s.cases.ofA]);
    expect(await search('creancier-a')).toEqual([
      expect.objectContaining({ kind: 'CREDITOR', email: 'compta@creancier-a.example', caseId: null, creditorId: test.s.creditorA }),
    ]);
    // Each word on its own, in any order (26/12/2026): the person and the company, the debtor and a piece of the address.
    expect((await search('vidal creancier-a')).map((item) => item.email)).toEqual(['compta@creancier-a.example']);
    expect((await search('UN débiteur compta')).map((item) => item.email)).toEqual([DEBTOR]);
    expect(await search('debiteur introuvable')).toEqual([]);
    // Those of a case only read are counted, never given (22/12/2026).
    expect((await call('director', 'POST', '/recipients', { query: 'debiteur' })).body).toMatchObject({ withheld: expect.any(Number) });
    expect(((await call('director', 'POST', '/recipients', { query: 'debiteur' })).body as { withheld: number }).withheld).toBeGreaterThan(0);
    expect((await call('officerA', 'POST', '/recipients', { query: 'introuvable' })).body).toEqual({ items: [], withheld: 0 });
    // What is typed stays in the body; too short, refused.
    expect((await call('officerA', 'POST', '/recipients', { query: 'c' })).status).toBe(422);
    // Filed with the creditor, to one of its contacts only, outside any case.
    expect((await message('officerA', { to: 'tiers@exemple.test', creditorId: test.s.creditorA })).body).toMatchObject({ code: 'NOT_A_CONTACT' });
    expect((await message('officerA', { caseId: test.s.cases.ofA, creditorId: test.s.creditorA })).status).toBe(422);
    expect((await message('officerA', { to: 'compta@creancier-a.example', creditorId: test.s.creditorA })).status).toBe(204);
    expect(await rows("SELECT case_id, creditor_id FROM conversations WHERE counterpart = 'compta@creancier-a.example'")).toEqual([
      { case_id: null, creditor_id: test.s.creditorA },
    ]);
    expect(await rows("SELECT creditor_id FROM exchanges WHERE counterpart = 'compta@creancier-a.example'")).toEqual([{ creditor_id: test.s.creditorA }]);
  });

  it('are searched in the whole mailbox as it is typed, each word in every message and in the case (26/12/2026)', async () => {
    const found = async (query: string, as = 'officerA') => {
      const answer = await call(as, 'POST', '/search', { query });
      expect(answer.status, query).toBe(200);
      return mailboxFound.parse(answer.body);
    };
    arrive('alba@legarec.fr', DEBTOR, {
      subject: 'Écluse numéro sept',
      text: 'Le virement de 12\u202f500 € part demain.',
      attachmentName: 'preuve-virement.pdf',
    });
    await read();
    const kept = await threadFrom(DEBTOR);
    // Older than every message the page loads: the list no longer has it, the search does.
    await rows("UPDATE conversations SET last_message_at = now() - interval '2 years' WHERE id = $1", [kept.id]);
    const [{ id: box }] = (await rows<{ id: string }>("SELECT id FROM mailboxes WHERE address = 'alba@legarec.fr'")) as [{ id: string }];
    await rows(
      `WITH made AS (
         INSERT INTO conversations (kind, mailbox_id, counterpart, counterpart_name, subject)
         SELECT 'EMAIL', $1, 'foule' || n || '@exemple.test', 'Foule ' || n, 'Sujet ' || n FROM generate_series(1, 210) n RETURNING id, mailbox_id, counterpart)
       INSERT INTO exchanges (conversation_id, channel, direction, state, mailbox_id, counterpart, text) SELECT id, 'EMAIL', 'IN', 'RECEIVED', mailbox_id, counterpart, 'Rien.' FROM made`,
      [box],
    );
    try {
      expect((await inbox()).threads.some((item) => item.id === kept.id)).toBe(false);
      const words = ['ecluse', 'ECLUSE sept', 'virement 12500', '12 500', 'preuve-virement', 'débiteur un ecluse', 'LGR-2026-00001 écluse'];
      for (const query of words)
        expect(
          (await found(query)).threads.map((item) => item.id),
          query,
        ).toContain(kept.id);
      expect((await found('ecluse introuvable')).threads).toEqual([]);
      // Its signs are looked for as they are.
      expect((await found('%%')).threads).toEqual([]);
      const many = await found('foule');
      expect([many.threads.length, many.more]).toEqual([200, true]);
      expect((await found('foule 207')).threads.map((item) => item.email)).toEqual(['foule207@exemple.test']);
      // PostgreSQL decides: nothing for a colleague who does not read the case, nor the mailbox.
      expect((await found('ecluse', 'officerB')).threads).toEqual([]);
      expect((await found('foule', 'officerB')).threads).toEqual([]);
      expect((await call('officerA', 'POST', '/search', { query: 'e' })).status).toBe(422);
    } finally {
      await rows("DELETE FROM exchanges WHERE counterpart LIKE 'foule%'");
      await rows("DELETE FROM conversations WHERE counterpart LIKE 'foule%'");
      await rows('UPDATE conversations SET last_message_at = now() WHERE id = $1', [kept.id]);
    }
  });

  it('carry the account statement of their case when asked, written as they leave, never outside a case (question 240)', async () => {
    const setFirm = (field: string, value: string) =>
      rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
        `firm.cabinet.${field}`,
        value,
        test.s.director,
      ]);
    await setFirm('address', '10 rue de la Paix, 75002 Paris');
    await setFirm('siren', '732829007');
    expect((await message('officerA', { caseId: test.s.cases.ofA, subject: 'Votre relevé', statement: true })).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.mail).toMatchObject({ to: DEBTOR, subject: 'Votre relevé' });
    // Its name says nothing of the debtor; the copy in the sent items carries it too.
    expect(sent.mail.attachments?.map((item) => [item.filename, item.contentType])).toEqual([['releve-de-compte.pdf', 'application/pdf']]);
    expect(sent.mail.attachments![0]!.content.subarray(0, 5).toString()).toBe('%PDF-');
    expect(worker.mailServer.copies.at(-1)!.mail.attachments).toHaveLength(1);
    // An answer in the conversation of the case carries it as well; a message without it, nothing.
    const thread = await threadFrom(DEBTOR);
    expect((await reply('officerA', thread.id, 'Voici votre relevé de compte.', true)).status).toBe(204);
    expect((await reply('officerA', thread.id, 'Sans relevé.')).status).toBe(204);
    await worker.run();
    expect(worker.mailServer.sent.slice(-2).map((item) => item.mail.attachments?.length ?? 0)).toEqual([1, 0]);
    // A conversation outside any case: no statement to join.
    arrive('alba@legarec.fr', 'sans-dossier@exemple.test');
    await read();
    const lone = await threadFrom('sans-dossier@exemple.test');
    expect(lone.caseId).toBe('');
    expect((await reply('officerA', lone.id, 'Bonjour.', true)).status).toBe(422);
    // A value of the firm between brackets: the message does not leave without its statement.
    await setFirm('siren', '[SIREN]');
    try {
      const before = worker.mailServer.sent.length;
      expect((await reply('officerA', thread.id, 'Relevé en attente.', true)).status).toBe(204);
      await worker.run();
      expect(worker.mailServer.sent.length).toBe(before);
      expect(await rows("SELECT state, error_code FROM exchanges WHERE text = 'Relevé en attente.'")).toEqual([
        { state: 'FAILED', error_code: 'FIRM_INCOMPLETE' },
      ]);
    } finally {
      await setFirm('siren', '732829007');
    }
  });

  it('are archived and put in another category by whoever acts on the case', async () => {
    const thread = await threadFrom(DEBTOR);
    expect((await call('officerA', 'PUT', `/${thread.id}/archive`, { archived: true })).status).toBe(204);
    expect((await call('officerA', 'PUT', `/${thread.id}/category`, { category: 'PAYMENT' })).status).toBe(204);
    expect(await threadFrom(DEBTOR)).toMatchObject({ archived: true, category: 'PAYMENT', recategorized: true });
    expect((await call('director', 'PUT', `/${thread.id}/archive`, { archived: false })).status).toBe(403);
    expect((await call('officerA', 'PUT', `/${thread.id}/archive`, { archived: false })).status).toBe(204);
  });

  it('keep without a case what arrived in recouvrement@ from an unknown address, for the manager only', async () => {
    const vault = new Vault(test.config);
    const id = randomUUID();
    await rows('INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, $2, $3)', [id, 'COLLECTION_MAILBOX_PASSWORD', vault.seal(id, 'secret')]);
    arrive('recouvrement@legarec.fr', 'inconnu@exemple.test');
    await read();
    const thread = await threadFrom('inconnu@exemple.test', 'manager');
    expect(thread).toMatchObject({ caseId: '', canAct: true });
    for (const as of ['officerA', 'director']) expect((await inbox(as)).threads.some((item) => item.email === 'inconnu@exemple.test')).toBe(false);
    expect((await call('officerA', 'POST', `/${thread.id}/read`)).status).toBe(404);
  });

  it('keep the drafts of their author only', async () => {
    const saved = await call('officerA', 'POST', '/drafts', { to: DEBTOR, subject: 'Brouillon', text: 'À finir', caseId: test.s.cases.ofA });
    expect(saved.status).toBe(200);
    const { id } = saved.body as { id: string };
    expect((await inbox()).drafts).toEqual([
      expect.objectContaining({ id, subject: 'Brouillon', recipient: { name: 'Débiteur UN', reference: 'LGR-2026-00001', siret: null } }),
    ]);
    expect((await call('officerA', 'POST', '/drafts', { id, to: DEBTOR, subject: 'Brouillon 2', text: 'À finir', caseId: null })).body).toEqual({ id });
    expect((await inbox()).drafts).toEqual([expect.objectContaining({ id, subject: 'Brouillon 2', caseId: null, recipient: null })]);
    expect((await inbox('manager')).drafts).toEqual([]);
    // Another's identifier makes a new draft; removing it touches nothing of A.
    expect((await call('manager', 'POST', '/drafts', { id, to: '', subject: 'M', text: '', caseId: null })).body).not.toEqual({ id });
    expect((await call('manager', 'DELETE', `/drafts/${id}`)).status).toBe(204);
    expect((await inbox()).drafts).toHaveLength(1);
    expect((await call('officerB', 'POST', '/drafts', { to: '', subject: '', text: '', caseId: test.s.cases.ofA })).status).toBe(404);
    expect((await call('director', 'POST', '/drafts', { to: '', subject: '', text: '', caseId: test.s.cases.ofA })).status).toBe(403);
    expect((await call('officerA', 'DELETE', `/drafts/${id}`)).status).toBe(204);
    expect((await inbox()).drafts).toEqual([]);
  });

  it('keep the creditor whose contact a draft is written to, outside any case (07/12/2026)', async () => {
    const saved = await call('officerA', 'POST', '/drafts', {
      to: 'compta@creancier-a.example',
      subject: 'Facture',
      text: '',
      caseId: null,
      creditorId: test.s.creditorA,
    });
    expect(saved.status).toBe(200);
    const { id } = saved.body as { id: string };
    expect((await inbox()).drafts).toEqual([expect.objectContaining({ id, caseId: null, creditor: { id: test.s.creditorA, name: expect.any(String) } })]);
    expect(await rows('SELECT case_id, creditor_id FROM email_drafts WHERE id = $1', [id])).toEqual([{ case_id: null, creditor_id: test.s.creditorA }]);
    // A case is filed with its own creditor; a creditor the author does not read is not found.
    expect(
      (await call('officerA', 'POST', '/drafts', { to: DEBTOR, subject: '', text: '', caseId: test.s.cases.ofA, creditorId: test.s.creditorA })).status,
    ).toBe(422);
    expect((await call('officerA', 'POST', '/drafts', { to: '', subject: '', text: '', caseId: null, creditorId: randomUUID() })).status).toBe(404);
    expect((await call('officerA', 'DELETE', `/drafts/${id}`)).status).toBe(204);
  });

  it('count in the cap of e-mails of the debtor, with the reminders; an answer of less than 7 days always goes', async () => {
    // Two a week by default, all creditors together: beyond, the message is refused and nothing of it is kept.
    let answer = await message('officerA', { caseId: test.s.cases.ofA, subject: 'Plafond 1' });
    for (let sent = 2; answer.status === 204 && sent <= 5; sent += 1)
      answer = await message('officerA', { caseId: test.s.cases.ofA, subject: `Plafond ${sent}` });
    expect(answer).toMatchObject({ status: 409, body: { code: 'CONTACT_CAP' } });
    const kept = await rows<{ subject: string }>("SELECT subject FROM exchanges WHERE subject LIKE 'Plafond %' ORDER BY occurred_at");
    expect(kept.length).toBeLessThan(5);
    // A reason is for the manager or the Director.
    expect((await message('officerA', { caseId: test.s.cases.ofA, subject: 'Plafond motivé', capOverride: 'Le débiteur a demandé ce message.' })).status).toBe(
      403,
    );
    // The debtor writes: the answer goes, beyond the cap.
    arrive('alba@legarec.fr', DEBTOR, { subject: 'Question sur la facture' });
    await read();
    const thread = (await inbox()).threads.find((item) => item.subject === 'Question sur la facture')!;
    expect((await reply('officerA', thread.id)).status).toBe(204);
  });

  it('show the messages of the space of the debtor, answered there, to whoever reads the case (question 241)', async () => {
    const caseId = test.s.cases.ofB;
    const write = (text: string, kind: string | null = null, minutes = 0) =>
      rows(
        `INSERT INTO portal_messages (case_id, creditor_id, side, text, request_kind, created_at) VALUES ($1, $2, 'DEBTOR', $3, $4::debtor_request_kind, now() - make_interval(mins => $5))`,
        [caseId, test.s.creditorB, text, kind, minutes],
      );
    await write('Je vous envoie le justificatif.', null, 10);
    await write('Nous demandons un échéancier en 6 mois.', 'PLAN');
    const portal = (box: Awaited<ReturnType<typeof inbox>>) => box.threads.find((item) => item.source === 'DEBTOR_PORTAL' && item.id === caseId);
    const seen = portal(await inbox('officerB'));
    expect(seen).toMatchObject({
      caseId,
      verified: true,
      category: 'PAYMENT_PLAN',
      subject: 'Demande d’échéancier',
      body: 'Nous demandons un échéancier en 6 mois.',
      unread: true,
      archived: false,
      canAct: true,
      email: '',
      replies: [],
    });
    expect((await inbox('officerB')).stats.todo).toBeGreaterThanOrEqual(1);
    // Read by the Director, never answered by them; not shown to a claims officer who does not act on the case.
    expect(portal(await inbox('director'))).toMatchObject({ canAct: false });
    expect(portal(await inbox('officerA'))).toBeUndefined();
    expect((await reply('director', caseId, 'Réponse du Directeur.')).status).toBe(403);
    expect((await call('director', 'POST', `/${caseId}/read`)).status).toBe(403);
    expect((await reply('officerA', caseId)).status).toBe(404);
    // Neither archived nor sorted: it is not a conversation of the mailboxes.
    expect((await call('officerB', 'PUT', `/${caseId}/archive`, { archived: true })).status).toBe(404);
    expect((await call('officerB', 'PUT', `/${caseId}/category`, { category: 'OTHER' })).status).toBe(404);
    // Answered in the space of the debtor: no e-mail, no statement, no cap of contacts, the length of the space.
    expect((await reply('officerB', caseId, 'Avec le relevé.', true)).status).toBe(422);
    expect((await call('officerB', 'POST', `/${caseId}/replies`, { text: 'x'.repeat(5001), statement: false })).status).toBe(422);
    expect(
      (await call('manager', 'POST', `/${caseId}/replies`, { text: 'Avec un motif.', statement: false, capOverride: 'Motif sans objet ici.' })).status,
    ).toBe(422);
    const queued = (await rows("SELECT count(*)::int AS n FROM exchanges WHERE channel = 'EMAIL' AND direction = 'OUT'"))[0];
    expect((await reply('officerB', caseId, 'Nous préparons la proposition.')).status).toBe(204);
    expect((await rows("SELECT count(*)::int AS n FROM exchanges WHERE channel = 'EMAIL' AND direction = 'OUT'"))[0]).toEqual(queued);
    expect(await rows("SELECT side::text, author_id FROM portal_messages WHERE text = 'Nous préparons la proposition.'")).toEqual([
      { side: 'STAFF', author_id: test.s.officerB },
    ]);
    expect(portal(await inbox('officerB'))).toMatchObject({ unread: false, replies: [{ text: 'Nous préparons la proposition.', status: 'SENT' }] });
    // A new message of the debtor: unread again, then read from the list.
    await write('Merci, j’attends la proposition.');
    expect(portal(await inbox('officerB'))).toMatchObject({ unread: true, category: 'OTHER', subject: 'Message de l’espace paiement' });
    const unread = (await inbox('officerB')).stats.unread;
    expect(await counted('officerB')).toBe(unread);
    expect((await call('officerB', 'POST', `/${caseId}/read`)).status).toBe(204);
    expect(portal(await inbox('officerB'))).toMatchObject({ unread: false });
    expect((await inbox('officerB')).stats.unread).toBe(unread - 1);
    expect(await counted('officerB')).toBe(unread - 1);
  });

  it('show the messages written without the access code to the manager alone, answered by e-mail', async () => {
    const write = (name: string, email: string | null, reference: string | null, text: string) =>
      rows<{ id: string }>('INSERT INTO limited_messages (sender_name, sender_email, claimed_reference, text) VALUES ($1, $2, $3, $4) RETURNING id', [
        name,
        email,
        reference,
        text,
      ]);
    const [withAddress] = await write('Paul Martin', 'paul.martin@exemple-particulier.example', 'LGR-2026-00999', 'Je ne retrouve plus mon code.');
    const [without] = await write('Anne Leroy', null, null, 'Rappelez-moi.');
    const unverified = (box: Awaited<ReturnType<typeof inbox>>, id: string) => box.threads.find((item) => item.id === id);
    // The counter of the menu says what the page does, for each one.
    for (const as of ['officerA', 'manager', 'director']) expect(await counted(as)).toBe((await inbox(as)).stats.unread);
    expect(await counted('manager')).toBeGreaterThanOrEqual(2);
    // The claims officers and the Director never see them.
    for (const as of ['officerA', 'director']) expect(unverified(await inbox(as), withAddress!.id)).toBeUndefined();
    expect((await call('officerA', 'POST', `/${withAddress!.id}/read`)).status).toBe(404);
    expect(unverified(await inbox('manager'), withAddress!.id)).toMatchObject({
      source: 'DEBTOR_PORTAL',
      verified: false,
      caseId: '',
      from: 'Paul Martin',
      email: 'paul.martin@exemple-particulier.example',
      // As the sender typed it: never checked, never linked.
      reference: 'LGR-2026-00999',
      subject: 'Message sans code d’accès',
      body: 'Je ne retrouve plus mon code.',
      unread: true,
      canAct: true,
      replies: [],
    });
    // Neither archived nor sorted, no statement, and nothing to answer without an address.
    expect((await call('manager', 'PUT', `/${withAddress!.id}/archive`, { archived: true })).status).toBe(404);
    expect((await call('manager', 'POST', `/${withAddress!.id}/replies`, { text: 'Avec le relevé.', statement: true })).status).toBe(422);
    expect((await call('manager', 'POST', `/${without!.id}/replies`, { text: 'Bonjour.', statement: false })).status).toBe(422);
    expect((await call('manager', 'POST', `/${without!.id}/read`)).status).toBe(204);
    expect(unverified(await inbox('manager'), without!.id)).toMatchObject({ unread: false, email: '' });
    // Answered by e-mail from the mailbox of the manager, to the address the sender gave.
    await rows("UPDATE users SET email = 'resp@legarec.fr' WHERE id = $1", [test.s.manager]);
    const made = await test.call('POST', '/staff/mailboxes', {
      as: 'director',
      body: { local: 'resp', holderId: test.s.manager, sizeMb: 5000 },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(made.status).toBe(200);
    await worker.run();
    await worker.run();
    expect((await reply('manager', withAddress!.id, 'Nous vous rappelons demain.')).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('resp@legarec.fr');
    expect(sent.mail).toMatchObject({ to: 'paul.martin@exemple-particulier.example', subject: 'Votre message à Legarec' });
    // Nothing of a case: the reference they typed is never put in the answer.
    expect(sent.mail.html).not.toContain('LGR-2026-00999');
    expect(unverified(await inbox('manager'), withAddress!.id)).toMatchObject({
      unread: false,
      replies: [{ text: 'Nous vous rappelons demain.', status: 'SENT' }],
    });
  });

  it('are forwarded to a colleague who may read their case, never to anyone else', async () => {
    await rows("UPDATE users SET email = 'resp@legarec.fr' WHERE id = $1", [test.s.manager]);
    await rows("UPDATE users SET email = 'direction@legarec.fr' WHERE id = $1", [test.s.director]);
    await rows("UPDATE users SET email = 'basile@legarec.fr' WHERE id = $1", [test.s.officerB]);
    await rows("UPDATE users SET email = 'dev@legarec.fr' WHERE id = $1", [test.s.developer]);
    arrive('alba@legarec.fr', DEBTOR, { subject: 'Litige facture', text: 'Je conteste la facture 12.', attachmentName: 'contestation.pdf' });
    await read();
    const thread = (await inbox()).threads.find((item) => item.subject === 'Litige facture')!;
    // The Director and the manager read the cases of a claims officer; another claims officer, the Developer and oneself do not.
    const listed = await call('officerA', 'GET', `/${thread.id}/forward-recipients`);
    expect(listed.status).toBe(200);
    const items = (listed.body as { items: { id: string; address: string }[] }).items;
    expect(items.map((item) => item.address).sort()).toEqual(['direction@legarec.fr', 'resp@legarec.fr']);
    expect((await call('officerB', 'GET', `/${thread.id}/forward-recipients`)).status).toBe(404);
    const manager = items.find((item) => item.address === 'resp@legarec.fr')!;
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { to: test.s.officerB })).body).toMatchObject({ code: 'NOT_A_COLLEAGUE' });
    expect((await call('director', 'POST', `/${thread.id}/forward`, { to: manager.id })).status).toBe(403);
    const before = worker.mailServer.sent.length;
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { to: manager.id, note: 'Peux-tu reprendre ce litige ?' })).status).toBe(204);
    await worker.run();
    expect(worker.mailServer.sent.length).toBe(before + 1);
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('alba@legarec.fr');
    expect(sent.mail).toMatchObject({ to: 'resp@legarec.fr', subject: 'Tr: Litige facture' });
    for (const part of ['Peux-tu reprendre ce litige ?', 'Message transféré', 'Je conteste la facture 12.', 'Débiteur UN · LGR-2026-00001', 'contestation.pdf'])
      expect(sent.mail.html, part).toContain(part);
    expect(sent.mail.attachments ?? []).toEqual([]);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'EMAIL_FORWARDED'", [test.s.cases.ofA])).toEqual([
      { title: 'E-mail transféré', detail: 'À Remi Test · Objet : Litige facture' },
    ]);
  });

  it('are forwarded outside the firm too (question 291), by the worker, written to the history and to the audit log', async () => {
    const thread = (await inbox()).threads.find((item) => item.subject === 'Litige facture')!;
    const audits = () => rows("SELECT entity_type, entity_id, params FROM audit_log WHERE action = 'EMAIL_FORWARDED_OUTSIDE' ORDER BY occurred_at");
    const outbox = () => rows<{ n: number }>("SELECT count(*)::int AS n FROM outbox WHERE name = 'staff-email'");
    const queued = await outbox();
    // One recipient: a colleague or an address. Not the debtor, nor an address of the firm typed by hand.
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { to: test.s.manager, address: 'conseil@avocats.example' })).status).toBe(422);
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { address: 'pas une adresse' })).status).toBe(422);
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { address: DEBTOR.toUpperCase() })).body).toMatchObject({ code: 'DEBTOR_ADDRESS' });
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { address: 'basile@legarec.fr' })).body).toMatchObject({ code: 'NOT_OUTSIDE' });
    // Neither whoever does not act on the case.
    expect((await call('director', 'POST', `/${thread.id}/forward`, { address: 'conseil@avocats.example' })).status).toBe(403);
    expect((await call('officerB', 'POST', `/${thread.id}/forward`, { address: 'conseil@avocats.example' })).status).toBe(404);
    // Refused: nothing queued, nothing written.
    expect(await outbox()).toEqual(queued);
    expect(await audits()).toEqual([]);

    const before = worker.mailServer.sent.length;
    expect((await call('officerA', 'POST', `/${thread.id}/forward`, { address: 'Conseil@Avocats.example', note: 'Pour avis.' })).status).toBe(204);
    // Nothing leaves in the request: the worker sends it, from the mailbox of the author.
    expect(worker.mailServer.sent.length).toBe(before);
    await worker.run();
    expect(worker.mailServer.sent.length).toBe(before + 1);
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('alba@legarec.fr');
    expect(sent.mail).toMatchObject({ to: 'conseil@avocats.example', subject: 'Tr: Litige facture' });
    for (const part of ['Pour avis.', 'Message transféré', 'Je conteste la facture 12.', 'contestation.pdf']) expect(sent.mail.html, part).toContain(part);
    expect(sent.mail.attachments ?? []).toEqual([]);
    expect(await rows("SELECT detail FROM case_events WHERE case_id = $1 AND kind = 'EMAIL_FORWARDED' ORDER BY occurred_at, id", [test.s.cases.ofA])).toEqual([
      { detail: 'À Remi Test · Objet : Litige facture' },
      { detail: 'À conseil@avocats.example (hors du cabinet) · Objet : Litige facture' },
    ]);
    // Who and which case; neither the address nor the subject.
    expect(await audits()).toEqual([{ entity_type: 'case', entity_id: test.s.cases.ofA, params: {} }]);
  });

  it('are read at once on « Actualiser », one reading for all in fifteen seconds (23/12/2026)', async () => {
    const queued = () => rows("SELECT 1 FROM outbox WHERE queue = 'imap' AND name = 'imap-read-now'").then((found) => found.length);
    // Two slots may follow each other between two calls: at most one reading each.
    const before = await queued();
    const first = await call('officerA', 'POST', '/refresh');
    expect(first).toMatchObject({ status: 202, body: { queued: true } });
    const others = [await call('manager', 'POST', '/refresh'), await call('officerA', 'POST', '/refresh')];
    expect(others.map((item) => item.status)).toEqual([202, 202]);
    expect((await queued()) - before).toBeLessThanOrEqual(2);
    expect([401, 403]).toContain((await call('partnerA', 'POST', '/refresh')).status);
    // The time of the reading says it is done.
    const last = (await inbox()).syncedAt;
    await arrive('alba@legarec.fr', DEBTOR, { subject: 'Relève demandée' });
    await worker.run();
    // Done, not left to be published again.
    expect(await rows("SELECT 1 FROM outbox WHERE name = 'imap-read-now' AND (done_at IS NULL OR failure IS NOT NULL)")).toEqual([]);
    const after = await inbox();
    expect(after.syncedAt).not.toBe(last);
    expect(after.threads.some((thread) => thread.subject === 'Relève demandée')).toBe(true);
  });

  it('say which mailbox is not read and why, and one bad message never holds back the next (02/01/2027)', async () => {
    const box = async () =>
      mailboxesData.parse((await test.call('GET', '/staff/mailboxes', { as: 'developer' })).body).items.find((item) => item.address === 'alba@legarec.fr')!;
    worker.mailServer.failing.set('alba@legarec.fr', 'IMAP_PASSWORD_REFUSED');
    await read();
    expect(await box()).toMatchObject({ connection: 'PASSWORD_NEEDED', reading: { error: 'PASSWORD_REFUSED' } });
    worker.mailServer.failing.set('alba@legarec.fr', 'IMAP_UNREACHABLE');
    await read();
    expect(await box()).toMatchObject({ connection: 'OK', reading: { error: 'UNREACHABLE' } });
    worker.mailServer.failing.clear();

    // PostgreSQL refuses this subject: the message stays at OVH, the following one comes in.
    arrive('alba@legarec.fr', 'illisible@debiteur.example', { subject: 'Sujet\0illisible' });
    arrive('alba@legarec.fr', 'suivant@debiteur.example', { subject: 'Le message suivant' });
    await read();
    expect((await box()).reading).toMatchObject({ error: null, late: false, skippedOn: expect.any(String) });
    const threads = (await inbox()).threads.map((item) => item.email);
    expect(threads).toContain('suivant@debiteur.example');
    expect(threads).not.toContain('illisible@debiteur.example');
  });

  it('count in the header what its labels say: to handle by category, automatic e-mails of the week (12/12/2026)', async () => {
    // Never read: said as such, never « 0 min ».
    expect((await inbox('officerB')).syncedMinutesAgo).toBeNull();
    const [contact] = await rows<{ id: string }>("SELECT id FROM case_contacts WHERE case_id = $1 AND kind = 'EMAIL' LIMIT 1", [test.s.cases.ofA]);
    const before = await inbox();
    await rows(
      `INSERT INTO sendings (case_id, creditor_id, channel, template, level, contact_id, created_by, created_at)
       VALUES ($1, $2, 'EMAIL', 'FIRM', 2, $3, $4, now() - interval '3 days'), ($1, $2, 'EMAIL', 'FRIENDLY', 1, $3, $4, now() - interval '10 days')`,
      [test.s.cases.ofA, test.s.creditorA, contact!.id, test.s.manager],
    );
    const after = await inbox();
    expect(after.stats.automatic).toBe(before.stats.automatic + 1);
    const firm = () => inbox().then((box) => box.automatic.find((item) => item.subject === 'Relance n°2 — relance ferme')?.status);
    // Delivered only once Resend says so.
    expect(await firm()).toBe('PENDING');
    await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE case_id = $1 AND template = 'FIRM'", [test.s.cases.ofA]);
    expect(await firm()).toBe('UNCERTAIN');
    await rows(
      "UPDATE sendings SET status = 'SENT', sent_at = now(), confirmed_at = now(), provider_ref = 're_test' WHERE case_id = $1 AND template = 'FIRM'",
      [test.s.cases.ofA],
    );
    expect(await firm()).toBe('SENT');
    await rows("UPDATE sendings SET delivered_at = now() WHERE case_id = $1 AND template = 'FIRM'", [test.s.cases.ofA]);
    expect(await firm()).toBe('DELIVERED');
    // « À traiter »: a payment plan asked, a dispute or a bounce, in the inbox; as the tab of the page.
    const thread = await threadFrom(DEBTOR);
    expect(thread).toMatchObject({ archived: false, category: 'PAYMENT' });
    const todo = after.stats.todo;
    expect((await call('officerA', 'PUT', `/${thread.id}/category`, { category: 'DISPUTE' })).status).toBe(204);
    expect((await inbox()).stats.todo).toBe(todo + 1);
    expect((await call('officerA', 'PUT', `/${thread.id}/archive`, { archived: true })).status).toBe(204);
    expect((await inbox()).stats.todo).toBe(todo);
    expect((await call('officerA', 'PUT', `/${thread.id}/archive`, { archived: false })).status).toBe(204);
    expect((await call('officerA', 'PUT', `/${thread.id}/category`, { category: 'PAYMENT' })).status).toBe(204);
    expect((await inbox()).stats.todo).toBe(todo);
  });
});

describe('an e-mail without a case (30/12/2026)', () => {
  const matches = async (as: string, id: string) =>
    (await call(as, 'GET', `/${id}/cases`)).body as {
      linkable: boolean;
      items: { caseId: string; invoices: string[]; byReference: boolean; byAddress: boolean }[];
    };
  const link = (as: string, id: string, caseId: string, addContact = true) => call(as, 'POST', `/${id}/link`, { caseId, addContact });
  const from = async (address: string, text: string, subject = 'Bonjour') => {
    arrive('alba@legarec.fr', address, { subject, text });
    await read();
    return (await threadFrom(address)).id;
  };

  it('is offered the cases it quotes, those acted on only, and whole numbers only', async () => {
    const [invoice] = await rows<{ number: string }>('SELECT number FROM case_invoices WHERE case_id = $1 AND length(number) > 4 LIMIT 1', [test.s.cases.ofA]);
    const quoted = await from('cite@exemple.test', `Au sujet du dossier LGR-2026-00001.${invoice ? ` Facture ${invoice.number}.` : ''}`);
    const found = await matches('officerA', quoted);
    expect(found.linkable).toBe(true);
    expect(found.items).toEqual([
      expect.objectContaining({ caseId: test.s.cases.ofA, byReference: true, byAddress: false, invoices: invoice ? [invoice.number] : [] }),
    ]);
    const longer = await from('plus-long@exemple.test', 'Au sujet du dossier LGR-2026-000019.');
    expect(await matches('officerA', longer)).toEqual({ linkable: true, items: [] });
    // Neither read nor linked by someone else.
    expect((await call('officerB', 'GET', `/${quoted}/cases`)).status).toBe(404);
    expect((await link('officerB', quoted, test.s.cases.ofB)).status).toBe(404);
    // Never to a case the holder of the mailbox does not act on.
    expect((await link('officerA', quoted, test.s.cases.ofB)).status).toBe(404);
    expect((await threadFrom('cite@exemple.test')).caseId).toBe('');
  });

  it('joins the case chosen, without the access code of its debtor, and its sender becomes a contact', async () => {
    const { code } = (await test.call('GET', `/staff/cases/${test.s.cases.ofA}/access-code`, { as: 'officerA' })).body as { code: string };
    const id = await from('comptable@exemple.test', `J'ai tapé ${code} sans succès`, `Accès ${code}`);
    expect((await link('officerA', id, test.s.cases.ofA)).status).toBe(204);
    expect((await link('officerA', id, test.s.cases.ofA)).status).toBe(409);
    await worker.run();
    expect(await rows('SELECT case_id, subject, text FROM exchanges WHERE conversation_id = $1', [id])).toEqual([
      { case_id: test.s.cases.ofA, subject: 'Accès ••••', text: "J'ai tapé •••• sans succès" },
    ]);
    expect(await threadFrom('comptable@exemple.test')).toMatchObject({ caseId: test.s.cases.ofA, subject: 'Accès ••••' });
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'EMAIL_LINKED'", [test.s.cases.ofA])).toHaveLength(1);
    expect(await rows("SELECT is_primary FROM case_contacts WHERE case_id = $1 AND value_normalized = 'comptable@exemple.test'", [test.s.cases.ofA])).toEqual([
      { is_primary: false },
    ]);
  });

  it('may join it without its sender becoming a contact', async () => {
    const id = await from('tiers@exemple.test', 'Bonjour');
    expect((await link('officerA', id, test.s.cases.ofA, false)).status).toBe(204);
    expect(await rows("SELECT 1 FROM case_contacts WHERE value_normalized = 'tiers@exemple.test'")).toEqual([]);
  });

  it('is never linked when it comes from a creditor, a colleague or a mail server', async () => {
    await rows("INSERT INTO creditor_contacts (creditor_id, name, email) VALUES ($1, 'Contact Lien', 'lien@creancier-a.example')", [test.s.creditorA]);
    for (const address of ['lien@creancier-a.example', 'alba@legarec.fr', 'mailer-daemon@exemple.test']) {
      const id = await from(address, 'Dossier LGR-2026-00001');
      expect(await matches('officerA', id)).toEqual({ linkable: false, items: [] });
      expect((await link('officerA', id, test.s.cases.ofA)).status).toBe(409);
    }
  });
});

describe('the messages of a case that ends', () => {
  it('go with their case when it is anonymized', async () => {
    const [{ count: before }] = (await rows<{ count: number }>('SELECT count(*)::int AS count FROM conversations WHERE case_id = $1', [test.s.cases.ofA])) as [
      { count: number },
    ];
    expect(before).toBeGreaterThan(0);
    await rows('UPDATE cases SET anonymized_at = now() WHERE id = $1', [test.s.cases.ofA]);
    expect(await rows('SELECT 1 FROM conversations WHERE case_id = $1 UNION ALL SELECT 1 FROM exchanges WHERE case_id = $1', [test.s.cases.ofA])).toEqual([]);
  });
});
