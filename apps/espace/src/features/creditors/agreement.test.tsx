import { creditorAgreement } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCreditors } from '../../mocks/routes/creditors';
import { call, mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => resetCreditors());
const card = async () => within((await screen.findByRole('heading', { name: 'Convention signée' })).closest('section') ?? document.body);

/** Signed mandate agreement (question 198): put on the page of the creditor, then shown in its portal. */
describe('the signed agreement of a creditor', () => {
  it('is read by the team, with its date and size, and downloaded', async () => {
    openAs('hb', '/creanciers/md?onglet=convention');
    const box = await card();
    expect(await box.findByText('PDF · 412 Ko · déposée le 12/03/2024')).toBeVisible();
    expect(box.getByRole('button', { name: 'Télécharger la convention de mandat signée' })).toBeEnabled();
    // An officer reads it, never replaces it.
    expect(box.queryByText('Remplacer par un nouveau PDF')).toBeNull();
    // Read by the Developer with the administrative delegation (question 275).
    expect((await call('dev', '/creditors/md/agreement')).status).toBe(200);
  });

  it('is replaced by the Director after a confirmation that recaps it, then waits for the antivirus', async () => {
    openAs('ad', '/creanciers/md?onglet=convention');
    const box = await card();
    await userEvent.upload(
      await box.findByLabelText('Remplacer par un nouveau PDF'),
      new File(['%PDF-1.4'], 'convention-2026.pdf', { type: 'application/pdf' }),
    );
    await userEvent.click(box.getByRole('button', { name: 'Remplacer la convention' }));
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(dialog.getByText('Remplacer la convention signée ?')).toBeVisible();
    expect(dialog.getByText('Matériaux Delta')).toBeVisible();
    expect(dialog.getByText(/^convention-2026\.pdf/)).toBeVisible();
    expect(dialog.getByText('la convention déposée le 12/03/2024')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Remplacer' }));
    expect(await box.findByText(/Nouveau fichier en cours d’analyse antivirus/)).toBeVisible();
    // The former one stays shown meanwhile.
    expect(box.getByText('PDF · 412 Ko · déposée le 12/03/2024')).toBeVisible();
    expect(creditorAgreement.parse(await (await call('ad', '/creditors/md/agreement')).json()).latest?.status).toBe('PENDING');
  });
});
