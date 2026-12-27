import type { CaseDetail } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCases } from '../../mocks/routes/cases';
import { resetMessages, subjectAssistant } from '../../mocks/routes/messages';
import { mockApi, openAs } from '../../testing';
import { recapTable } from './recap';

const server = mockApi();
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
    expect(offered()).toEqual(['Proposition d’échéancier', 'Prise de contact', 'Demande de justificatif', 'Tableau récapitulatif']);
    await userEvent.click(screen.getByRole('button', { name: 'Proposition d’échéancier' }));
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Proposition d’échéancier');
    await userEvent.click(screen.getByRole('button', { name: 'Demande de justificatif' }));
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Justificatif de votre paiement');
    expect(screen.getByRole('button', { name: 'Demande de justificatif' })).toHaveAttribute('aria-pressed', 'true');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds the amounts of the case in a table, after what is written, and undoes it (22/12/2026)', async () => {
    const { to } = await compose('cl');
    // No debtor yet: no amounts to put.
    expect(offered()).not.toContain('Tableau récapitulatif');
    expect(screen.getByText(/^Tableau récapitulatif : choisissez d’abord un débiteur/)).toBeVisible();
    await userEvent.type(to, 'bati');
    await userEvent.click((await screen.findAllByRole('option', { name: /Débiteur/ }))[0]!);
    await userEvent.click(screen.getByRole('button', { name: 'Tableau récapitulatif' }));
    const box = screen.getByRole('textbox', { name: 'Message' });
    const table = await within(box).findByRole('table');
    expect(
      within(table)
        .getAllByRole('row')
        .map((item) => item.firstElementChild?.textContent),
    ).toEqual(['Récapitulatif', 'Factures', 'Montant principal', 'Intérêts', 'Frais', 'Total à payer', 'Total payé', 'Reste à payer']);
    expect(within(table).getByText('Reste à payer').tagName).toBe('STRONG');
    expect(within(box).getByText('Voici le récapitulatif de votre dossier :')).toBeVisible();
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Récapitulatif de votre dossier');
    await userEvent.click(within(screen.getByText(/^Tableau récapitulatif ajouté/).parentElement!).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(within(box).queryByRole('table')).toBeNull());
  });

  it('writes the amounts as the page of the case adds them up, exact to the cent', () => {
    const totals = { principal: 100_000, interest: 1_234, fees: 4_000, total: 105_234, paid: 20_000, left: 85_234 };
    const invoices = (count: number) => Array.from({ length: count }, (_, index) => ({ number: `F|${index + 1}` }) as CaseDetail['invoices'][number]);
    const lines = recapTable({ invoices: invoices(2), totals })
      .replace(/[^\S\n]/gu, ' ')
      .split('\n');
    expect(lines).toEqual([
      '| Récapitulatif | Montant |',
      '| Factures | F\\|1, F\\|2 |',
      '| Montant principal | 1 000.00 € |',
      '| Intérêts | 12.34 € |',
      '| Frais | 40.00 € |',
      '| **Total à payer** | **1 052.34 €** |',
      '| Total payé | 200.00 € |',
      '| **Reste à payer** | **852.34 €** |',
    ]);
    expect(recapTable({ invoices: invoices(1), totals })).toContain('| Facture | F\\|1 |');
    expect(recapTable({ invoices: invoices(60), totals })).toContain('| Factures | 60 factures |');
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
    await userEvent.click(screen.getByRole('button', { name: 'Proposition d’échéancier' }));
    await userEvent.click(screen.getByRole('button', { name: 'Proposer un objet avec l’IA' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Appliquer' }));
    expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Suite à notre échange sur votre dossier');
    await userEvent.click(within(screen.getByText('Objet appliqué.').parentElement!).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: /^Objet/ })).toHaveValue('Proposition d’échéancier'));
  });

  it('says that the assistant is off', async () => {
    subjectAssistant.on = false;
    await compose('cl');
    expect(screen.getByRole('button', { name: 'Proposer un objet avec l’IA' })).toBeDisabled();
    expect(screen.getByText(/« Objet des e-mails » s’active dans/)).toBeVisible();
  });
});

describe('the writing and the search of the e-mails (26/12/2026)', () => {
  const bodies = (path: string) => {
    const sent: Record<string, unknown>[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith(path) && request.method === 'POST')
        void request
          .clone()
          .json()
          .then((body) => sent.push(body as Record<string, unknown>));
    });
    return sent;
  };

  it('finds an address by several words, says what is missing and takes the place of the list', async () => {
    const { to } = await compose('cl');
    expect(screen.queryByRole('region', { name: 'Liste des e-mails' })).toBeNull();
    expect(screen.getByText('À compléter : une adresse complète, l’objet, le message.')).toBeVisible();
    await userEvent.type(to, 'compta bati');
    await userEvent.click((await screen.findAllByRole('option', { name: /Débiteur/ }))[0]!);
    expect(screen.getByText('À compléter : l’objet, le message.')).toBeVisible();
    await userEvent.type(screen.getByRole('textbox', { name: /^Objet/ }), 'Point');
    await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Bonjour');
    expect(screen.queryByText(/^À compléter/)).toBeNull();
    // Ctrl + Entrée asks for the confirmation: nothing leaves without it.
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Envoyer ce message ?');
  });

  it('keeps by itself what is written, and « Annuler » takes it away, undone from the message', async () => {
    const saved = bodies('/emails/drafts');
    await compose('cl');
    await userEvent.type(screen.getByRole('textbox', { name: /^Objet/ }), 'Point de dossier');
    expect(await screen.findByText(/^Brouillon enregistré à \d{2}:\d{2}$/, undefined, { timeout: 5_000 })).toBeVisible();
    expect(saved.at(-1)).toMatchObject({ subject: 'Point de dossier' });
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    const gone = await screen.findByText('Message abandonné.');
    await userEvent.click(within(gone.parentElement!).getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByText('Message remis dans « Brouillons ».')).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: /^Brouillons/ }));
    expect(await screen.findByRole('button', { name: 'Reprendre : Point de dossier' })).toBeVisible();
  });

  it('keeps an answer while another message is read', async () => {
    openAs('cl', '/e-mails');
    await userEvent.type(await screen.findByLabelText('Votre réponse'), 'Merci de votre retour');
    const list = within(screen.getByRole('region', { name: 'Liste des e-mails' }));
    const [first, second] = list.getAllByRole('button').filter((item) => item.dataset.id);
    await userEvent.click(second!);
    expect(await screen.findByLabelText('Votre réponse')).not.toHaveTextContent('Merci de votre retour');
    await userEvent.click(first!);
    expect(await screen.findByLabelText('Votre réponse')).toHaveTextContent('Merci de votre retour');
  });

  it('asks the database as one types, and chooses the label in one place only', async () => {
    const asked = bodies('/emails/search');
    const { container } = openAs('cl', '/e-mails');
    const list = within(await screen.findByRole('region', { name: 'Liste des e-mails' }));
    await list.findAllByRole('listitem');
    expect(screen.getAllByText('Toutes les étiquettes')).toHaveLength(1);
    expect(within(screen.getByRole('navigation', { name: 'Dossiers de messagerie' })).queryByText('Litige')).toBeNull();
    await userEvent.type(screen.getByPlaceholderText('Débiteur, SIRET, objet…'), 'mistral contestons');
    expect(await list.findByText(/dans toute la messagerie$/)).toBeVisible();
    expect(asked).toEqual([{ query: 'mistral contestons' }]);
    // The rows alone: the pages under them are a list too.
    expect(within(list.getByRole('list', { name: 'Messages' })).getAllByRole('listitem')).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });
});
