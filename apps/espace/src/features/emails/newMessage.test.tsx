import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCases } from '../../mocks/routes/cases';
import { resetMessages, subjectAssistant } from '../../mocks/routes/messages';
import { mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => {
  resetCases();
  resetMessages();
  subjectAssistant.on = true;
});
const compose = async (account: string) => {
  const page = openAs(account, '/e-mails');
  await userEvent.click(await screen.findByRole('button', { name: /Rédiger/ }));
  return { ...page, to: await screen.findByLabelText(/^Destinataire/) };
};
const offered = () =>
  within(screen.getByRole('group', { name: 'Modèles proposés' }))
    .getAllByRole('button')
    .map((item) => item.textContent);

describe('a new message (22/12/2026)', () => {
  it('offers the templates of whom it is written to, and changes the subject with the template', async () => {
    const { container, to } = await compose('cl');
    expect(offered()).toContain('Point sur les dossiers');
    expect(offered()).not.toContain('Relance ferme');
    await userEvent.type(to, 'bati');
    await userEvent.click((await screen.findAllByRole('option', { name: /Débiteur/ }))[0]!);
    expect(offered()).toEqual(['Relance amiable n°1', 'Confirmation de promesse', 'Proposition d’échéancier', 'Prise de contact', 'Demande de justificatif']);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmation de promesse' }));
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Confirmation de votre engagement');
    await userEvent.click(screen.getByRole('button', { name: 'Demande de justificatif' }));
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Justificatif de votre paiement');
    expect(screen.getByRole('button', { name: 'Demande de justificatif' })).toHaveAttribute('aria-pressed', 'true');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says why no address is offered', async () => {
    const { to } = await compose('ad');
    await userEvent.type(to, 'bati');
    expect((await screen.findAllByText(/dans des dossiers que vous ne suivez pas/))[0]).toBeVisible();
    await userEvent.clear(to);
    await userEvent.type(to, 'introuvable');
    expect((await screen.findAllByText(/^Aucune adresse connue pour cette recherche/))[0]).toBeVisible();
  });

  it('proposes a subject for the message of a case, applied by a click and undone', async () => {
    const { to } = await compose('cl');
    expect(screen.getByRole('button', { name: 'Proposer un objet avec l’IA' })).toBeDisabled();
    await userEvent.type(to, 'bati');
    await userEvent.click((await screen.findAllByRole('option', { name: /Débiteur/ }))[0]!);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmation de promesse' }));
    await userEvent.click(screen.getByRole('button', { name: 'Proposer un objet avec l’IA' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Appliquer' }));
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Suite à notre échange sur votre dossier');
    await userEvent.click(within(screen.getByText('Objet appliqué.').parentElement!).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Confirmation de votre engagement'));
  });

  it('says that the assistant is off', async () => {
    subjectAssistant.on = false;
    await compose('cl');
    expect(screen.getByRole('button', { name: 'Proposer un objet avec l’IA' })).toBeDisabled();
    expect(screen.getByText(/« Objet des e-mails » s’active dans/)).toBeVisible();
  });
});
