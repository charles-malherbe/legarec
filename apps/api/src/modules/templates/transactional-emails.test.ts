import {
  AUTOMATIC_SENDER,
  isFirmOnlyEmail,
  REMINDER_EMAILS,
  SECURITY_EMAILS,
  TRANSACTIONAL_EMAILS,
  transactionalEmailDetail,
  transactionalEmailDraft,
  transactionalEmailPreview,
  transactionalEmailsData,
} from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { TEMPLATES_DIR } from '../../emails/renderer';
import { SIGNED_FILE_NAME } from '../payments/plan-signatures.jobs';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const act = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/transactional-emails${path}`, { as, body, headers: { 'idempotency-key': randomUUID() } });
const detail = async (as: string, id: string) => transactionalEmailDetail.parse((await get(as, `/${id}`)).body);
/** The files of the kit, as they are on disk: never rewritten, whatever the firm publishes. */
const kitFiles = () =>
  ['subjects.json', 'templates/delegation-changed.hbs', 'templates/case-closed.hbs'].map((file) => readFileSync(join(TEMPLATES_DIR, file), 'utf8'));
const get = (as: string | undefined, path: string) => test.call('GET', `/staff/transactional-emails${path}`, { as });
const list = async (as: string) => transactionalEmailsData.parse((await get(as, '')).body).items;
const preview = async (as: string, id: string) => {
  const answer = await get(as, `/${id}/preview`);
  expect(answer.status, JSON.stringify(answer.body).slice(0, 200)).toBe(200);
  return transactionalEmailPreview.parse(answer.body);
};
const setFirm = (field: string, value: string) =>
  test.database.admin.query(
    'INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [`firm.cabinet.${field}`, value, test.s.director],
  );

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« E-mails transactionnels » of Paramètres › Modèles (13/12/2026)', () => {
  it('lists each e-mail once, with its subject as it leaves with the demonstration', async () => {
    const items = await list('officerA');
    expect(items.map((item) => item.id)).toEqual(TRANSACTIONAL_EMAILS.map((item) => item.id));
    expect(items.find((item) => item.id === 'case-closed')).toMatchObject({ subject: 'Dossier LGR-2026-04812 soldé', from: AUTOMATIC_SENDER, group: 'DEBTOR' });
    expect(items.find((item) => item.id === 'installment-reminder')?.subject.replace(/[\u00a0\u202f]/gu, ' ')).toBe(
      'Rappel : échéance de 12 362.10 € le 05/01/2027',
    );
    // The reminders by e-mail are templates of « Recouvrement »: neither listed nor shown here.
    for (const id of [...REMINDER_EMAILS, 'inconnu', 'layout']) expect((await get('officerA', `/${id}/preview`)).status).toBe(404);
  });

  it('renders an e-mail as it leaves, with the values of the firm and the portals of this API, never a case', async () => {
    const { subject, html } = await preview('developer', 'plan-signed');
    expect(subject).toBe('Échéancier signé : dossier LGR-2026-04812');
    expect(html).toContain(SIGNED_FILE_NAME);
    expect(html).toContain(`href="${test.config.DEBTOR_PORTAL_URL}"`);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    const reset = await preview('director', 'staff-password-reset');
    expect(reset.html).toContain(`${test.config.STAFF_PORTAL_URL}/reinitialisation/exemple`);
    // What the firm types in Paramètres › Cabinet is what leaves; what it has not typed stays between brackets.
    await setFirm('name', 'LEGAREC TEST');
    expect((await list('manager')).find((item) => item.id === 'staff-invitation')?.subject).toBe("Invitation à rejoindre l'espace collaborateurs LEGAREC TEST");
    expect((await preview('officerA', 'case-closed')).html).toContain('[SIREN]');
  });

  it('stops at a value of the firm that cannot be read, as the e-mails would', async () => {
    await setFirm('phone', 'bientôt');
    try {
      for (const path of ['', '/case-closed/preview']) expect((await get('officerA', path)).body).toEqual({ code: 'FIRM_INCOMPLETE' });
    } finally {
      await setFirm('phone', '01 87 88 02 98');
    }
    expect((await get('officerA', '')).status).toBe(200);
  });

  it('logs nothing of what the e-mails say', () => {
    expect(test.logs.join('\n')).not.toMatch(/LGR-2026-04812|Bâtiplus|Garnier|Matériaux Delta/u);
  });

  it('opens each e-mail to the firm but those of security, at the version of the kit', async () => {
    const items = await list('officerA');
    expect(items.filter((item) => !item.editable).map((item) => item.id)).toEqual(
      TRANSACTIONAL_EMAILS.filter((item) => SECURITY_EMAILS.includes(item.id as never) || isFirmOnlyEmail(item.id)).map((item) => item.id),
    );
    expect(items.every((item) => item.version === 1 && item.status === 'PUBLISHED')).toBe(true);
    const shown = await detail('officerA', 'case-closed');
    expect(shown).toMatchObject({
      editable: true,
      version: 1,
      author: 'Legarec',
      canImport: false,
      canValidate: false,
      pending: null,
      fileName: 'case-closed-v1.hbs',
    });
    // « Télécharger le modèle »: the subject of subjects.json on the first line, then the file of the kit, unchanged.
    expect(shown.source).toBe(`{{!-- Objet : Dossier {{case.reference}} soldé --}}\n${readFileSync(join(TEMPLATES_DIR, 'templates/case-closed.hbs'), 'utf8')}`);
    expect(shown.fields).toContain('case.reference');
    expect(shown.fields).not.toContain('case.access_code');
    expect(await detail('manager', 'case-closed')).toMatchObject({ canImport: true, canValidate: true });
    expect(await detail('director', 'staff-password-reset')).toMatchObject({ editable: false, canImport: false, canValidate: false });
    expect((await get('officerA', '/reminder-1')).status).toBe(404);
  });

  it('keeps those of security as in the kit, whoever asks, down to PostgreSQL', async () => {
    const file = (await detail('director', 'staff-password-reset')).source;
    for (const id of SECURITY_EMAILS)
      expect((await act('director', 'POST', `/${id}/import`, { source: file, fileName: 'x.hbs' })).body).toEqual({ code: 'EMAIL_LOCKED' });
    expect((await act('director', 'POST', '/staff-invitation/restore', {})).status).toBe(409);
    await expect(
      rows(
        "INSERT INTO template_versions (template_code, source, file_name, accepted, checks, has_warnings, state, imported_by) VALUES ('email:staff-password-reset', 'x', 'x.hbs', true, '[]', false, 'IMPORTED', $1)",
        [test.s.director],
      ),
    ).rejects.toThrow(/template_versions_template_code_check/u);
    expect(await rows("SELECT count(*)::int AS n FROM template_versions WHERE template_code LIKE 'email:%'")).toEqual([{ n: 0 }]);
  });

  it('a file is checked, submitted, published by the Director, sent, then back to the kit: the kit is never rewritten', async () => {
    const before = kitFiles();
    const kit = (await detail('manager', 'delegation-changed')).source;
    const mine = kit.replace(/^\{\{!-- Objet : /u, '{{!-- Objet : [Cabinet] ').replace(/(<p[^>]*>)/u, '$1Message du cabinet. ');
    expect((await act('officerA', 'POST', '/delegation-changed/import', { source: mine, fileName: 'delegation.hbs' })).status).toBe(403);
    expect((await act('manager', 'POST', '/delegation-changed/import', { source: mine, fileName: 'delegation.hbs' })).status).toBe(204);
    const imported = await detail('manager', 'delegation-changed');
    expect(imported).toMatchObject({ status: 'IMPORTED', version: 1, pending: { fileName: 'delegation.hbs', accepted: true } });
    // The file waiting is previewed as it would leave; the version in service stays the kit's.
    const waiting = transactionalEmailPreview.parse((await get('officerA', '/delegation-changed/preview?version=pending')).body);
    expect(waiting.subject).toMatch(/^\[Cabinet\] Délégation /u);
    expect(waiting.html).toContain('Message du cabinet.');
    expect((await preview('officerA', 'delegation-changed')).html).not.toContain('Message du cabinet.');
    expect((await act('director', 'POST', '/delegation-changed/review', { approved: true })).status).toBe(409);
    expect((await act('manager', 'POST', '/delegation-changed/submit', { acknowledged: true })).status).toBe(204);
    expect((await list('officerA')).find((item) => item.id === 'delegation-changed')?.status).toBe('WAITING');
    expect((await act('officerA', 'POST', '/delegation-changed/review', { approved: true })).status).toBe(403);
    expect((await act('director', 'POST', '/delegation-changed/review', { approved: true })).status).toBe(204);
    const published = await detail('officerA', 'delegation-changed');
    expect(published).toMatchObject({ version: 2, status: 'PUBLISHED', pending: null, source: mine, author: 'Remi Test' });
    expect(published.versions.map((version) => [version.number, version.state, version.what])).toEqual([
      [2, 'PUBLISHED', 'Version en service'],
      [1, 'ARCHIVED', 'Modèle du kit'],
    ]);
    expect((await list('officerA')).find((item) => item.id === 'delegation-changed')).toMatchObject({
      version: 2,
      subject: expect.stringMatching(/^\[Cabinet\] /u),
    });
    expect((await get('officerA', '/delegation-changed/preview?version=1')).body).toMatchObject({ subject: expect.not.stringContaining('[Cabinet]') });

    // What leaves now: the version published, for this e-mail alone; an invitation keeps the kit.
    expect((await test.call('PUT', '/staff/delegations/manager/administrative', { as: 'director', body: { active: false } })).status).toBe(204);
    expect((await test.call('PUT', '/staff/delegations/manager/administrative', { as: 'director', body: { active: true } })).status).toBe(204);
    const sent = (await worker.run()).filter((mail) => mail.name === 'delegation-changed');
    expect(sent).toHaveLength(2);
    for (const mail of sent) {
      expect(mail.subject).toMatch(/^\[Cabinet\] Délégation /u);
      expect(mail.html).toContain('Message du cabinet.');
    }

    // « Revenir au modèle du kit »: a new version, the file of the kit, validated as any other.
    expect((await act('manager', 'POST', '/delegation-changed/restore', {})).status).toBe(204);
    expect(await detail('manager', 'delegation-changed')).toMatchObject({
      status: 'RESTORED',
      pending: { fileName: 'delegation-changed-v1.hbs', accepted: true },
    });
    expect((await act('manager', 'POST', '/delegation-changed/submit', { acknowledged: false })).status).toBe(204);
    expect((await act('developer', 'POST', '/delegation-changed/review', { approved: true })).status).toBe(204);
    expect(await detail('officerA', 'delegation-changed')).toMatchObject({ version: 3, source: kit });
    expect((await preview('officerA', 'delegation-changed')).subject).not.toContain('[Cabinet]');
    expect(kitFiles()).toEqual(before);
    expect(await rows("SELECT action FROM audit_log WHERE action LIKE 'TEMPLATE_%' ORDER BY occurred_at, id")).toEqual(
      ['TEMPLATE_IMPORTED', 'TEMPLATE_SUBMITTED', 'TEMPLATE_PUBLISHED', 'TEMPLATE_RESTORED', 'TEMPLATE_SUBMITTED', 'TEMPLATE_PUBLISHED'].map((action) => ({
        action,
      })),
    );
  });

  it('never submits a file the checks refuse, and cancels an import', async () => {
    const kit = (await detail('manager', 'receipt')).source;
    const refused = kit.replace('{{#*inline "content"}}', '{{#*inline "content"}}<script>alert(1)</script>{{case.access_code}}');
    expect((await act('manager', 'POST', '/receipt/import', { source: refused, fileName: 'quittance.hbs' })).status).toBe(204);
    const report = (await detail('manager', 'receipt')).pending!;
    expect(report.accepted).toBe(false);
    expect(report.checks.filter((check) => check.level === 'ERROR').map((check) => check.label)).toEqual([
      expect.stringMatching(/^Champ inconnu, ligne \d+$/u),
      expect.stringMatching(/^Script, formulaire ou ressource externe, ligne \d+$/u),
    ]);
    expect((await get('manager', '/receipt/preview?version=pending')).status).toBe(404);
    expect((await act('manager', 'POST', '/receipt/submit', { acknowledged: true })).status).toBe(409);
    expect((await act('manager', 'DELETE', '/receipt/import')).status).toBe(204);
    expect((await detail('manager', 'receipt')).status).toBe('PUBLISHED');
    expect((await act('manager', 'POST', '/receipt/import', { source: 'x'.repeat(500_001), fileName: 'gros.hbs' })).status).toBe(413);
    expect((await act('manager', 'POST', '/inconnu/import', { source: kit, fileName: 'x.hbs' })).status).toBe(404);
  });

  it('checks and previews the text of the editor, keeps nothing, and never for an e-mail of security (14/12/2026)', async () => {
    const kit = (await detail('manager', 'payment-plan-decision')).source;
    const draft = async (as: string, id: string, source: string) => {
      const answer = await act(as, 'POST', `/${id}/draft`, { source });
      return { status: answer.status, body: answer.status === 200 ? transactionalEmailDraft.parse(answer.body) : null };
    };
    // A field of the e-mail inside the loop over the installments: said how to write it, and read once written so.
    const inLoop = kit.replace('{{number}}', '{{number}} avant le {{case.deadline}}');
    const refused = await draft('manager', 'payment-plan-decision', inLoop);
    expect(refused.body).toMatchObject({ accepted: false, preview: null });
    expect(refused.body?.checks[0]?.detail).toContain('{{@root.case.deadline}}');
    const rooted = await draft('manager', 'payment-plan-decision', inLoop.replace('{{case.deadline}}', '{{@root.case.deadline}}'));
    expect(rooted.body?.accepted).toBe(true);
    expect(rooted.body?.preview?.html).toContain(' avant le ');
    expect(rooted.body?.preview?.html).not.toContain('{{');
    expect((await detail('manager', 'payment-plan-decision')).pending).toBeNull();
    expect((await draft('officerA', 'payment-plan-decision', kit)).status).toBe(403);
    expect((await draft('manager', SECURITY_EMAILS[0], kit)).status).toBe(409);
    expect((await draft('manager', 'payment-plan-decision', 'x'.repeat(500_001))).status).toBe(413);
  });
});
