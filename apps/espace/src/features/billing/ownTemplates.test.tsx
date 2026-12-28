import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCreditNotes } from '../../mocks/routes/creditNotes';
import { resetSettings, setFirmText } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { resetTemplates } from '../../mocks/routes/templates';
import { call, mockApi, openAs } from '../../testing';
import { axeViolations } from '../../../../../packages/ui/src/testing';

mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
  resetTemplates();
  resetCreditNotes();
  setFirmText('address', '10 rue de la Paix, 75002 Paris');
  setFirmText('siren', '732829007');
  setFirmText('vat', 'FR44732829007');
  setFirmText('rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007');
});

describe('one template for each document of Facturation (24/12/2026)', () => {
  it('lists an invoice, a quote, a contract and a credit note in Modèles, and adds none', async () => {
    openAs('cl', '/parametres/modeles?onglet=facturation');
    for (const name of ['Facture', 'Devis recouvrement amiable', 'Convention de recouvrement amiable', 'Avoir'])
      expect(await screen.findByRole('link', { name: `Modifier : ${name}` }), name).toBeVisible();
    expect(screen.queryByText(/Refacturation|forfaitaire|judiciaire/u)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ajouter un modèle' })).toBeNull();
    expect((await call('cl', '/templates', { name: 'Facture de formation', kind: 'INVOICE' })).status).toBe(422);
  });

  it('adds a letter, a registered letter, an e-mail or a text message, as before', async () => {
    openAs('cl', '/parametres/modeles');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un modèle' }));
    const window = await screen.findByRole('dialog', { name: 'Ajouter un modèle' });
    const types = within(window).getAllByRole('radio');
    expect(types.map((type) => type.querySelector('strong')?.textContent)).toEqual(['Courrier', 'LRAR', 'E-mail', 'SMS']);
    expect(await axeViolations(window)).toEqual([]);
  });

  it('writes a credit note without a template to choose', async () => {
    openAs('cl', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Avoir/u }));
    expect(await screen.findByRole('combobox', { name: 'Facture à corriger' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Modèle' })).toBeNull();
  });
});
