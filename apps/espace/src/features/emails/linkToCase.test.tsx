import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCases } from '../../mocks/routes/cases';
import { resetMessages, unlinkedMail } from '../../mocks/routes/messages';
import { mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => {
  resetCases();
  resetMessages();
});
const open = async () => {
  const page = openAs('cl', '/e-mails');
  await userEvent.click(await screen.findByRole('button', { name: /Facture F-2026-0712/ }));
  return page;
};

describe('an e-mail without a case (30/12/2026)', () => {
  it('is offered the case of the invoice it quotes, and joins it after a confirmation', async () => {
    unlinkedMail();
    const { container } = await open();
    const card = await screen.findByRole('region', { name: 'Rattacher à un dossier' });
    expect(card).toHaveTextContent('Trouvé par : facture F-2026-0712');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(within(card).getByRole('button', { name: /^Rattacher à Bâtiplus/i }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('ses prochains e-mails rejoindront ce dossier');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rattacher' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Rattacher à un dossier' })).toBeNull());
    expect(await screen.findByRole('link', { name: 'Voir les échanges' })).toHaveAttribute('href', expect.stringMatching(/^\/debiteurs\/.*onglet=echanges$/));
  });

  it('says that its sender stays out of the contacts when the box is cleared', async () => {
    unlinkedMail();
    await open();
    const card = await screen.findByRole('region', { name: 'Rattacher à un dossier' });
    await userEvent.click(within(card).getByRole('checkbox', { name: 'Ajouter l’adresse aux contacts du débiteur' }));
    await userEvent.click(within(card).getByRole('button', { name: /^Rattacher à Bâtiplus/i }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('L’adresse n’est pas ajoutée');
  });

  it('is offered nothing when it is linked to a creditor', async () => {
    unlinkedMail({ creditorId: 'md', creditor: 'Matériaux Delta' });
    await open();
    expect(await screen.findByText(/Créancier lié/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Rattacher à un dossier' })).toBeNull();
  });
});
