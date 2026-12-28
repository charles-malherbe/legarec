import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetSettings } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
});
/** The words of the page shown now by the window of « Voir le document », without its styles. */
const shown = () => {
  const frame = within(screen.getByRole('dialog')).getByTitle<HTMLIFrameElement>(/^(?:Facture|Devis|Contrat|Avoir) /u);
  const { body } = new DOMParser().parseFromString(frame.srcdoc, 'text/html');
  body.querySelectorAll('style').forEach((item) => item.remove());
  return body.textContent.replace(/\s+/gu, ' ');
};
const see = async () => {
  const button = screen.getByRole('button', { name: 'Voir le document' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
};

describe('the document of Facturation follows what is typed (28/12/2026)', () => {
  it('rewrites the window left open, without a second press, and closes it with the sheet', async () => {
    openAs('ad', '/facturation');
    const name = await screen.findByLabelText('Désignation, ligne 1');
    await see();
    expect(shown()).toContain('Prestation');
    expect(shown()).not.toContain('Frais de greffe');
    // The window blocks nothing: the sheet is typed on while it stays open.
    await userEvent.clear(name);
    await userEvent.type(name, 'Frais de greffe');
    await userEvent.clear(screen.getByLabelText('Prix unitaire HT, ligne 1'));
    await userEvent.type(screen.getByLabelText('Prix unitaire HT, ligne 1'), '35.21');
    await waitFor(() => expect(shown()).toContain('Frais de greffe'), { timeout: 5_000 });
    await waitFor(() => expect(shown()).toMatch(/Net à payer TTC ?42\.25/u), { timeout: 5_000 });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: /^Fermer la feuille/u }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('prints a quote as a quote and a contract as a contract', async () => {
    openAs('ad', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Devis/u }));
    await screen.findByRole('button', { name: 'Émettre le devis' });
    await see();
    await waitFor(() => expect(shown()).toMatch(/^ ?Devis ?Proposition chiffrée/u), { timeout: 5_000 });
    expect(shown()).toContain('N° de devis');
    expect(shown()).toContain('Valable jusqu’au');
    expect(shown()).not.toContain('N° de facture');
    await userEvent.click(screen.getByRole('radio', { name: /^Contrat/u }));
    await screen.findByRole('button', { name: 'Émettre le contrat' });
    if (!screen.queryByRole('dialog')) await see();
    await waitFor(() => expect(shown()).toContain('N° de contrat'), { timeout: 5_000 });
  });
});

describe('« Attestation de solde », offered with the documents of Facturation (28/12/2026)', () => {
  it('leads to the letter, already chosen, and says what it is', async () => {
    // The manager, who bills under the administrative delegation and writes the letters of the cases.
    openAs('cl', '/facturation');
    const types = await screen.findByRole('radiogroup', { name: 'Type de document' });
    expect(
      within(types)
        .getAllByRole('radio')
        .map((item) => item.querySelector('strong')?.textContent),
    ).toEqual(['Facture', 'Devis', 'Contrat', 'Avoir', 'Attestation de solde']);
    await userEvent.click(within(types).getByRole('radio', { name: /^Attestation de solde/u }));
    const card = await screen.findByRole('region', { name: 'Attestation de solde' });
    expect(card).toHaveTextContent('Un courrier pour le débiteur d’un dossier soldé.');
    // No sheet of an invoice stays under it.
    expect(screen.queryByRole('button', { name: /^Émettre/u })).toBeNull();
    await userEvent.click(within(card).getByRole('link', { name: 'Rédiger l’attestation' }));
    expect(await screen.findByRole('radio', { name: /Attestation de solde/u }, { timeout: 10_000 })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Mise en demeure/u })).not.toBeChecked();
  });
});
