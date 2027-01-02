import { reportsData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const once = () => ({ 'idempotency-key': randomUUID() });
const add = (as: string, body: Record<string, unknown>) => test.call('POST', '/staff/reports/scheduled', { as, body, headers: once() });
const settle = (as: string, id: string, body: Record<string, unknown>) =>
  test.call('PUT', `/staff/reports/scheduled/${id}/settings`, { as, body, headers: once() });
const toggle = (as: string, id: string, active: boolean) => test.call('PUT', `/staff/reports/scheduled/${id}`, { as, body: { active }, headers: once() });
const read = async (as: string) => {
  const answer = await test.call('GET', '/staff/reports', { as });
  expect(answer.status).toBe(200);
  return reportsData.parse(answer.body);
};
const made = async (body: Record<string, unknown>, as = 'director') => {
  const answer = await add(as, body);
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  return (answer.body as { id: string }).id;
};
/** The clock of the worker, at a chosen time. */
const clock = async (at: string) =>
  (await worker.asWorker((tx) => tx.$queryRaw<{ queued: number }[]>`SELECT app.queue_scheduled_reports(${at}::timestamptz) AS queued`))[0]!.queued;
const emailOf = async (id: string) => (await rows<{ email: string }>('SELECT email FROM users WHERE id = $1', [id]))[0]!.email;

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('scheduled reports', () => {
  it('are set by the Director, the Developer (19/12/2026) and the manager, for members of the team who read figures only', async () => {
    const body = { title: 'Synthèse hebdomadaire équipe', frequency: 'WEEKLY', recipients: [test.s.manager, test.s.officerA] };
    for (const as of ['officerA', 'liar']) expect((await add(as, body)).status, as).toBe(403);
    // The Developer sets one as the Director, in his own name.
    const his = await made({ ...body, title: 'Synthèse du développeur' }, 'developerAlone');
    expect(await rows('SELECT created_by FROM scheduled_reports WHERE id = $1', [his])).toEqual([{ created_by: test.s.developer }]);
    await rows('DELETE FROM scheduled_reports WHERE id = $1', [his]);
    // Sent to the Developer too (19/12/2026); never to an account of a creditor, an unknown one, nor twice the same.
    const toDeveloper = await made({ ...body, title: 'Pour le développeur', recipients: [test.s.developer] }, 'director');
    await rows('DELETE FROM scheduled_reports WHERE id = $1', [toDeveloper]);
    for (const recipients of [[test.s.partnerA], [randomUUID()], [test.s.manager, test.s.manager], []])
      expect((await add('director', { ...body, recipients })).status, JSON.stringify(recipients)).toBe(422);
    expect((await add('director', { ...body, title: 'Deux\nlignes' })).status).toBe(422);
    expect((await add('director', { ...body, title: 'x'.repeat(81) })).status).toBe(422);
    expect((await add('director', { ...body, recipients: Array.from({ length: 21 }, () => randomUUID()) })).status).toBe(422);

    const id = await made(body);
    const manager = await read('manager');
    expect(manager.scheduled.find((item) => item.id === id)).toEqual({
      id,
      title: 'Synthèse hebdomadaire équipe',
      meta: 'Chaque lundi à 8:00 · 2 destinataires · PDF et CSV par e-mail',
      active: true,
      frequency: 'WEEKLY',
      recipients: [test.s.manager, test.s.officerA],
      template: null,
    });
    const offered = manager.scheduledRecipients?.map((item) => item.id) ?? [];
    expect(offered).toEqual(expect.arrayContaining([test.s.director, test.s.manager, test.s.officerA, test.s.officerB]));
    expect(offered).toContain(test.s.developer);
    // A recipient sees the figures of the screen, not the settings of the reports.
    const officer = await read('officerA');
    expect(officer.scheduled).toEqual([]);
    expect(officer.scheduledRecipients).toBeUndefined();
    expect(await rows("SELECT params FROM audit_log WHERE action = 'SCHEDULED_REPORT_ADDED' AND entity_id = $1", [id])).toEqual([{ params: { count: 2 } }]);
  });

  it('are changed and switched by those who set them; nobody else finds them', async () => {
    const id = await made({ title: 'Rapport mensuel', frequency: 'WEEKLY', recipients: [test.s.director] });
    expect((await settle('manager', id, { title: 'Rapport mensuel', frequency: 'MONTHLY', recipients: [test.s.director, test.s.officerB] })).status).toBe(204);
    expect((await read('director')).scheduled.find((item) => item.id === id)?.meta).toBe('Le 1er du mois à 8:00 · 2 destinataires · PDF et CSV par e-mail');
    expect((await settle('officerB', id, { title: 'x', frequency: 'MONTHLY', recipients: [test.s.officerB] })).status).toBe(403);
    expect((await settle('manager', randomUUID(), { title: 'x', frequency: 'MONTHLY', recipients: [test.s.officerB] })).status).toBe(404);
    expect((await toggle('officerB', id, false)).status).toBe(403);
    expect((await toggle('manager', id, false)).status).toBe(204);
    expect((await read('director')).scheduled.find((item) => item.id === id)?.active).toBe(false);
    expect((await toggle('director', 'r1', true)).status).toBe(404);
    expect((await toggle('director', randomUUID(), true)).status).toBe(404);
  });

  it('leave on their day from 8:00, once, to each recipient with the figures their own rights read', async () => {
    await rows('UPDATE scheduled_reports SET active = false');
    const weekly = await made({ title: 'Synthèse de la semaine', frequency: 'WEEKLY', recipients: [test.s.manager, test.s.officerA] });
    const monthly = await made({ title: 'Rapport du mois', frequency: 'MONTHLY', recipients: [test.s.director] });
    const quarterly = await made({ title: 'Rapport du trimestre', frequency: 'QUARTERLY', recipients: [test.s.manager] });
    // Made today: they wait for their next day, whichever it is.
    await rows('UPDATE scheduled_reports SET last_run_on = $1 WHERE id = ANY ($2)', ['2020-01-01', [weekly, monthly, quarterly]]);

    // Monday 1 March 2027: the weekly and the monthly ones, not before 8:00, and once that day.
    expect(await clock('2027-03-01T07:59:00+01:00')).toBe(0);
    expect(await clock('2027-03-01T09:00:00+01:00')).toBe(3);
    expect(await clock('2027-03-01T16:00:00+01:00')).toBe(0);
    // Each task is in the name of its recipient, and carries identifiers and a day only.
    const tasks = await rows<{ actor_id: string; payload: Record<string, string> }>(
      "SELECT actor_id, payload FROM outbox WHERE name = 'scheduled-report' ORDER BY actor_id",
    );
    expect(tasks.map((task) => task.actor_id).sort()).toEqual([test.s.director, test.s.manager, test.s.officerA].sort());
    expect(tasks.every((task) => task.payload.until === '2027-02-28' && Object.keys(task.payload).sort().join() === 'report,until')).toBe(true);

    await worker.run();
    const sent = worker.scheduledReports.splice(0);
    expect(sent).toHaveLength(3);
    const to = async (id: string) => {
      const address = await emailOf(id);
      const found = sent.find((item) => item.message.to === address);
      expect(found, id).toBeDefined();
      // The PDF of the charte first, then the CSV of the screen (question 253).
      const [pdf, csv] = found!.attachments;
      return { ...found!, pdf: pdf!, csvName: csv!.filename, csv: new TextDecoder().decode(csv!.content) };
    };
    const officer = await to(test.s.officerA);
    expect(officer.message.subject).toBe('Rapport programmé : Synthèse de la semaine');
    expect(officer.message.html).toContain('Février 2027 (au 28/02)');
    expect(officer.message.html).toContain('Le rapport est joint en PDF (rapport-2027-02-28.pdf), et le détail au format CSV (rapports-2027-02-28.csv)');
    expect(officer.attachments).toHaveLength(2);
    expect(officer.csvName).toBe('rapports-2027-02-28.csv');
    expect(officer.pdf.filename).toBe('rapport-2027-02-28.pdf');
    expect(Buffer.from(officer.pdf.content).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    // An officer: their own results, never the fees nor the other officers.
    expect(officer.csv).toContain('Vos résultats');
    expect(officer.csv).not.toContain('Honoraires');
    const manager = await to(test.s.manager);
    expect(manager.csv).toContain('Performance des collaborateurs');
    expect(manager.csv).toContain('Honoraires');
    expect((await to(test.s.director)).message.subject).toBe('Rapport programmé : Rapport du mois');

    // Thursday 1 April 2027: the monthly one, and the quarterly one unless it is switched off.
    expect((await toggle('director', quarterly, false)).status).toBe(204);
    expect(await clock('2027-04-01T08:30:00+02:00')).toBe(1);
    await worker.run();
    expect(worker.scheduledReports.splice(0).map((item) => item.message.subject)).toEqual(['Rapport programmé : Rapport du mois']);
  });

  it('send nothing to a recipient taken off the report, or who left the team, meanwhile', async () => {
    await rows('UPDATE scheduled_reports SET active = false');
    const id = await made({ title: 'Synthèse', frequency: 'WEEKLY', recipients: [test.s.officerB, test.s.manager] });
    await rows('UPDATE scheduled_reports SET last_run_on = $1 WHERE id = $2', ['2020-01-01', id]);
    expect(await clock('2027-03-08T09:00:00+01:00')).toBe(2);
    // Taken off before the task runs: it finds no report for them.
    expect((await settle('director', id, { title: 'Synthèse', frequency: 'WEEKLY', recipients: [test.s.manager] })).status).toBe(204);
    await worker.run();
    const sent = worker.scheduledReports.splice(0);
    expect(sent.map((item) => item.message.to)).toEqual([await emailOf(test.s.manager)]);
    expect(
      await rows("SELECT failure FROM outbox WHERE name = 'scheduled-report' AND actor_id = $1 AND payload ->> 'report' = $2", [test.s.officerB, id]),
    ).toEqual([{ failure: 'NOT_ALLOWED' }]);
  });

  it('take the template chosen for them (17/12/2026): its sheets in the CSV', async () => {
    await rows('UPDATE scheduled_reports SET active = false');
    const [template] = await rows<{ id: string }>(
      `INSERT INTO report_templates (name, period, sections, sheets, created_by, updated_by)
       VALUES ('Synthèse courte', 'month', ARRAY['KEY_FIGURES'], '[{"sheet":"OUTCOMES","columns":["SHARE","OUTCOME"]}]', $1, $1) RETURNING id`,
      [test.s.director],
    );
    const id = await made({ title: 'Synthèse modèle', frequency: 'WEEKLY', recipients: [test.s.manager], template: template!.id });
    await rows('UPDATE scheduled_reports SET last_run_on = $1 WHERE id = $2', ['2020-01-01', id]);
    expect(await clock('2027-03-15T09:00:00+01:00')).toBe(1);
    await worker.run();
    const [sent] = worker.scheduledReports.splice(0);
    const csv = new TextDecoder().decode(sent!.attachments[1]!.content);
    expect(csv).toContain('Issue des dossiers clos · Mars 2027');
    expect(csv).toContain('Part (%);Issue');
    expect(csv).not.toContain('Performance des collaborateurs');
    expect(Buffer.from(sent!.attachments[0]!.content).subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
