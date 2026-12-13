import { AUTOMATIC_SENDER, REMINDER_EMAILS, TRANSACTIONAL_EMAILS, transactionalEmailPreview, transactionalEmailsData } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { SIGNED_FILE_NAME } from '../payments/plan-signatures.jobs';

let test: TestApp;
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
});
afterAll(() => test.stop());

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
});
