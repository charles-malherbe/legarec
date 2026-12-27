import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAccounting, setMatching } from '../../mocks/routes/accounting';
import { mockApi, openAs, showStatistics } from '../../testing';

mockApi();
beforeEach(resetAccounting);
const inDialog = async () => within(await screen.findByRole('alertdialog'));

describe('Trésorerie: commission and bank (17/12/2026)', () => {
  beforeEach(() => setMatching('OFF'));

  it('sits in « Finances », after « Facturation », Reversements and Comptabilité being its sections (22/12/2026)', async () => {
    openAs('ad', '/tresorerie?onglet=commission');
    expect(await screen.findByRole('heading', { name: 'Trésorerie', level: 1 })).toBeVisible();
    const links = screen.getAllByRole('link').map((link) => link.textContent ?? '');
    const billing = links.findIndex((text) => text.startsWith('Facturation'));
    expect(links[billing + 1]).toMatch(/^Trésorerie/u);
    expect(links.filter((text) => /^(?:Reversements|Comptabilité)/u.test(text))).toEqual([]);
    const sections = within(screen.getByRole('tablist', { name: 'Sections de la trésorerie' }));
    expect(sections.getAllByRole('tab').map((item) => item.textContent?.replace(/\d+$/u, ''))).toEqual(['Reversements', 'Banque', 'Commission']);
  });

  it('issues the commission draft of a creditor, as confirmed with its totals', async () => {
    openAs('ad', '/tresorerie?onglet=commission');
    const draft = await screen.findByRole('table', { name: 'Brouillon de commission de Matériaux Delta' });
    expect(within(draft).getAllByText('LGR-2026-00142')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Émettre la facture' }));
    const dialog = await inDialog();
    expect(dialog.getByText('TVA 20 %')).toBeVisible();
    expect(dialog.getByText('30 jours')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Émettre la facture' }));
    expect(await screen.findByText(/émise : elle est dans Facturation/u)).toBeVisible();
    expect(await screen.findByRole('row', { name: /FA-2026-0088/u })).toBeVisible();
  });

  it('shows the bank: one credit associated by itself, one proposed, one without a case', async () => {
    openAs('ad', '/comptabilite?onglet=banque');
    expect(await screen.findByText('Connexion à la banque')).toBeVisible();
    const table = await screen.findByRole('table', { name: /à associer/u });
    expect(within(table).getByText('GROUPE HELIO')).toBeVisible();
    expect(within(table).getByText(/Montant d’une échéance, Nom proche du débiteur/u)).toBeVisible();
    expect(within(table).getByText('M OU MME LEROY')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /^Rapproché/u }));
    expect(await screen.findByText('Rapproché automatiquement')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/SEPA|Carte bancaire/u);
  });

  it('associates a proposed credit, then cancels it from the message', async () => {
    openAs('cl', '/comptabilite?onglet=banque');
    await userEvent.click(await screen.findByRole('button', { name: 'Associer au dossier LGR-2026-00151' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Associer' }));
    expect(await screen.findByText(/^Crédit associé à/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name: 'Associer au dossier LGR-2026-00151' })).toBeVisible();
  });

  it('is refused to a claims officer', async () => {
    openAs('hb', '/tresorerie?onglet=commission');
    expect(await screen.findByRole('heading', { name: 'Accès réservé' })).toBeVisible();
  });
});

describe('« Propositions » de Banque (18/12/2026)', () => {
  it('is absent while « Pointage des virements » is off', async () => {
    setMatching('OFF');
    openAs('ad', '/comptabilite?onglet=banque&etat=propositions');
    expect(await screen.findByRole('table', { name: /à associer/u })).toBeVisible();
    expect(screen.queryByRole('tab', { name: /^Propositions/u })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Synchroniser maintenant' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Exporter le rapprochement' })).toBeNull();
  });

  it('lists each proposal with its invoices and why, and leaves the rest in « À associer »', async () => {
    openAs('ad', '/comptabilite?onglet=banque');
    const table = await screen.findByRole('table', { name: 'Propositions de pointage' });
    expect(within(table).getByText('Sûr')).toBeVisible();
    expect(within(table).getByText(/Numéro de facture dans le libellé/u)).toBeVisible();
    expect(within(table).getByText('Plusieurs pointages possibles : vérifiez avant de valider.')).toBeVisible();
    expect(within(table).getByText(/Paiement partiel · 1.500.€ de moins que le reste dû/u)).toBeVisible();
    // A case read only offers no action.
    expect(within(table).queryByRole('button', { name: /LGR-2026-00163/u })).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: /^À associer/u }));
    const rest = await screen.findByRole('table', { name: /à associer/u });
    expect(within(rest).getByText('M OU MME LEROY')).toBeVisible();
    expect(within(rest).queryByText('GROUPE HELIO')).toBeNull();
  });

  it('validates a proposal once confirmed, then cancels it from the message', async () => {
    openAs('cl', '/comptabilite?onglet=banque');
    const name = 'Valider le pointage sur LGR-2026-00151, 2026-118';
    await userEvent.click(await screen.findByRole('button', { name }));
    const dialog = await inDialog();
    expect(dialog.getByText('Égal au reste dû')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Valider' }));
    expect(await screen.findByText('Virement pointé sur LGR-2026-00151.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(await screen.findByRole('button', { name })).toBeVisible();
  });

  it('rejects a proposal: the credit goes back to « À associer »', async () => {
    openAs('cl', '/comptabilite?onglet=banque');
    await userEvent.click(await screen.findByRole('button', { name: 'Rejeter le pointage sur LGR-2026-00151, 2026-118' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Rejeter' }));
    expect(await screen.findByText('LGR-2026-00151 ne sera plus proposé pour ce virement.')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: /^À associer/u }));
    expect(within(await screen.findByRole('table', { name: /à associer/u })).getByText('GROUPE HELIO')).toBeVisible();
  });

  it('asks for a reading, and exports a period for the accountant', async () => {
    const saved = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:rapprochement');
    openAs('ad', '/comptabilite?onglet=banque');
    await userEvent.click(await screen.findByRole('button', { name: 'Synchroniser maintenant' }));
    expect(await screen.findByText(/^Lecture du compte demandée/u)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Exporter le rapprochement' }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    saved.mockRestore();
  });
});

it('opens a section from what is left to do, among the key figures (22/12/2026)', async () => {
  openAs('ad', '/tresorerie');
  await showStatistics();
  const figures = within(await screen.findByRole('region', { name: 'Chiffres clés' }));
  await userEvent.click(await figures.findByRole('button', { name: /^Virements à associer/ }));
  expect(screen.getByRole('tab', { name: /^Banque/ })).toHaveAttribute('aria-selected', 'true');
  await userEvent.click(figures.getByRole('button', { name: /^Commission à facturer/ }));
  expect(screen.getByRole('tab', { name: /^Commission/ })).toHaveAttribute('aria-selected', 'true');
  await userEvent.click(figures.getByRole('button', { name: /^À verser aux créanciers/ }));
  expect(await screen.findByRole('table', { name: 'Reversements du lot à valider' })).toBeVisible();
});

it.each([
  ['/facturation/reversements', /^Reversements/],
  ['/comptabilite', /^Commission/],
  ['/comptabilite?onglet=banque&ref=accord', /^Banque/],
])('leads the former address %s to its section', async (path, section) => {
  openAs('ad', path);
  expect(await screen.findByRole('heading', { name: 'Trésorerie', level: 1 })).toBeVisible();
  expect(screen.getByRole('tab', { name: section })).toHaveAttribute('aria-selected', 'true');
});
