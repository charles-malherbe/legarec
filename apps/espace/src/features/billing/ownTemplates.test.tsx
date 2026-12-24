import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCreditNotes } from '../../mocks/routes/creditNotes';
import { resetSettings, setFirmText } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { resetTemplates } from '../../mocks/routes/templates';
import { call, mockApi, openAs } from '../../testing';
import { axeViolations, wholeText } from '../../../../../packages/ui/src/testing';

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
const inDialog = async () => within(await screen.findByRole('alertdialog'));

describe('templates of Facturation added by the firm (24/12/2026)', () => {
  it('adds one in a window, publishes its first words as they are, then writes an invoice from it', async () => {
    openAs('cl', '/parametres/modeles?onglet=facturation');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un modèle' }));
    const window = await screen.findByRole('dialog', { name: 'Ajouter un modèle' });
    const types = within(window).getAllByRole('radio');
    expect(types.map((type) => type.querySelector('strong')?.textContent)).toEqual([
      'Courrier',
      'LRAR',
      'E-mail',
      'SMS',
      'Facture',
      'Devis',
      'Contrat',
      'Avoir',
    ]);
    // Opened from « Facturation »: an invoice is chosen.
    expect(within(window).getByRole('radio', { name: /^Facture/u })).toBeChecked();
    expect(within(window).getByText('Texte prêt à adapter')).toBeVisible();
    expect(await axeViolations(window)).toEqual([]);
    await userEvent.click(within(window).getByRole('radio', { name: /^LRAR/u }));
    expect(within(window).getByText('Texte à écrire')).toBeVisible();
    await userEvent.click(within(window).getByRole('radio', { name: /^Facture/u }));
    await userEvent.type(within(window).getByRole('textbox', { name: /Nom du modèle/u }), 'Facture de formation');
    await userEvent.click(within(window).getByRole('button', { name: 'Ajouter le modèle' }));
    expect(await screen.findByRole('heading', { name: 'Facture de formation', level: 1 })).toBeVisible();
    expect(screen.getByText('Pas encore publié')).toBeVisible();
    expect((await screen.findByTitle('Aperçu du modèle')).getAttribute('srcdoc')).toContain('le détail de nos prestations');
    // Its words are complete: saved unchanged, submitted, published.
    await userEvent.click(screen.getByRole('button', { name: 'Modifier dans l’espace' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Enregistrer et contrôler' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Soumettre pour validation' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Soumettre' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Valider et publier' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Valider et publier' }));
    await waitFor(() => expect(screen.queryByText('Pas encore publié')).toBeNull());

    cleanup();
    openAs('cl', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Facture de formation/u }));
    const price = screen.getByLabelText('Prix unitaire HT, ligne 1');
    await userEvent.clear(price);
    await userEvent.type(price, '500');
    await userEvent.click(screen.getByRole('button', { name: 'Émettre la facture' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(wholeText('Facture FA-2026-0118 émise.'))).toBeVisible();
  });

  it('offers a credit note template once published, and none before', async () => {
    const { id } = (await (await call('cl', '/templates', { name: 'Avoir commercial', kind: 'CREDIT_NOTE' })).json()) as { id: string };
    openAs('cl', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Avoir/u }));
    expect(await screen.findByRole('combobox', { name: '2. Facture à corriger' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: '7. Modèle' })).toBeNull();
    const shown = (await (await call('cl', `/templates/${id}`)).json()) as { zones: { name: string; text: string }[] };
    const zones = Object.fromEntries(shown.zones.map((zone) => [zone.name, zone.text]));
    for (const [step, body] of [
      ['import', { zones, fileName: 'avoir.txt' }],
      ['submit', { acknowledged: true }],
      ['review', { approved: true }],
    ] as const)
      expect((await call('cl', `/templates/${id}/${step}`, body)).status, step).toBe(204);
    cleanup();
    openAs('cl', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Avoir/u }));
    const model = await screen.findByRole('combobox', { name: '7. Modèle' });
    expect(model).toHaveDisplayValue('Celui de la facture corrigée');
    await userEvent.selectOptions(model, 'Avoir commercial');
    expect(model).toHaveDisplayValue('Avoir commercial');
  });
});
