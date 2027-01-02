import '@testing-library/jest-dom/vitest';
import { monthlyReports, todayInParis } from '@legarec/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { axeViolations, clickToCallNumbers, figureText, linkedIdentifiers, wholeText } from '../../../packages/ui/src/testing';
import { App } from './app/App';
import { handlers, resetPortal, setPartner } from './mocks/handlers';

vi.mock('@legarec/ui/VisionneuseMoteur.tsx', () => ({ default: ({ name }: { name: string }) => <div role="region" aria-label={name} /> }));

const server = setupServer(...handlers);
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterAll(() => server.close());
beforeEach(() => resetPortal());
const openAs = (account: string, path = '/') => {
  setPartner(account);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
};
const call = (account: string, path: string, body?: unknown) => {
  setPartner(account);
  return fetch(`/api${path}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
};
const inDialog = async () => within(await screen.findByRole('alertdialog'));

it('isolates each creditor in the API', async () => {
  for (const path of ['/portal/dashboard', '/portal/cases', '/portal/payouts', '/portal/documents', '/portal/requests']) {
    const other = await (await call('pr', path)).text();
    expect(other).not.toMatch(/Bâtiplus|Charpentes|Matériaux Delta|38 420/);
    expect(await (await call('cb', path)).text()).not.toMatch(/Fromagerie Durand|Énergies Rhône/);
    expect((await call('none', path)).status).toBe(401);
  }
  expect((await call('pr', '/portal/cases/f1')).status).toBe(404);
  expect((await call('pr', '/portal/plans/p1/decision', { accepted: true, reason: '' })).status).toBe(404);
  expect((await call('pr', '/portal/requests/q1/answer', { text: 'Voici.', attachments: [] })).status).toBe(404);
  await call('cb', '/portal/imports', {});
  expect((await call('pr', '/portal/imports/i1/confirm', {})).status).toBe(404);
});
/** The file is read in its window first (02/01/2027): « Télécharger » there saves it, then the window is closed. */
const keepFile = async () => {
  const preview = within(await screen.findByRole('dialog'));
  await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
  await userEvent.click(preview.getByRole('button', { name: 'Fermer' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};
it('downloads a shared document, the signed agreement and the statement of a remittance, under names without anyone in them', async () => {
  const saved: string[] = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push(this.download);
  };
  URL.createObjectURL = () => 'blob:demo';
  URL.revokeObjectURL = () => undefined;
  try {
    const view = openAs('cb', '/releves');
    await userEvent.click(await screen.findByRole('button', { name: 'Télécharger : Relevé de reversement – 15/11/2026' }));
    await keepFile();
    await waitFor(() => expect(saved).toEqual(['document.pdf']));
    // The signed mandate agreement (question 198), in its own section.
    await userEvent.click(await screen.findByRole('button', { name: 'Télécharger : Convention de mandat signée' }));
    await keepFile();
    await waitFor(() => expect(saved).toEqual(['document.pdf', 'convention-de-mandat.pdf']));
    expect(screen.getByRole('button', { name: 'Télécharger : Rapport mensuel – novembre 2026' })).toBeDisabled();
    // « Rapports mensuels »: the month before last is always available (on the 5th of the month after it).
    const month = monthlyReports(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }), 5, null)[1]!;
    await userEvent.click(await screen.findByRole('button', { name: `CSV : ${month.name}` }));
    view.unmount();
    openAs('cb', '/reversements');
    // From the day after the remittance before it to its own day.
    await userEvent.click(await screen.findByRole('button', { name: 'CSV : relevé du 15 nov. 2026' }));
    await waitFor(() =>
      expect(saved).toEqual(['document.pdf', 'convention-de-mandat.pdf', `rapport-mensuel-${month.month}.csv`, 'releve-2026-10-16-au-2026-11-15.csv']),
    );
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
  expect((await call('pr', '/portal/documents/o1/file')).status).toBe(404);
  expect((await call('pr', '/portal/agreement/file')).status).toBe(404);
});
it('lists its invoices and credit notes, each in PDF under its number alone', async () => {
  const saved: string[] = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push(this.download);
  };
  URL.createObjectURL = () => 'blob:demo';
  URL.revokeObjectURL = () => undefined;
  try {
    openAs('cb', '/reversements');
    const section = within(await screen.findByRole('region', { name: 'Factures et avoirs' }));
    expect(await section.findByText(wholeText('Avoir sur FA-2026-0097'))).toBeVisible();
    // Each is read first, in a window; « Télécharger » saves it (30/12/2026).
    for (const name of ['avoir AV-2026-0003', 'facture FA-2026-0118']) {
      await userEvent.click(section.getByRole('button', { name: `PDF : ${name}` }));
      const preview = within(await screen.findByRole('dialog'));
      await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
      await userEvent.click(preview.getByRole('button', { name: 'Fermer' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    await waitFor(() => expect(saved).toEqual(['avoir-AV-2026-0003.pdf', 'facture-FA-2026-0118.pdf']));
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
  // Another creditor's: nothing, not even that it exists.
  expect(await (await call('pr', '/portal/billing')).json()).toEqual({ items: [] });
  expect((await call('pr', '/portal/billing/fa3/pdf', {})).status).toBe(404);
});
it('asks for the agreement on a long plan', async () => {
  openAs('cb');
  await userEvent.click(await screen.findByRole('button', { name: 'Accepter : Bâtiplus SAS' }));
  const dialog = await inDialog();
  expect(dialog.getByText(/8 mensualités/)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Accepter l’échéancier' }));
  expect(await screen.findByText('Échéancier accepté.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Accepter : Bâtiplus SAS' })).toBeNull();
});
it('requires a reason to refuse a plan', async () => {
  openAs('cb');
  await userEvent.click(await screen.findByRole('button', { name: 'Refuser : Bâtiplus SAS' }));
  const dialog = await inDialog();
  expect(dialog.getByRole('button', { name: 'Refuser l’échéancier' })).toBeDisabled();
  expect((await call('cb', '/portal/plans/p1/decision', { accepted: false, reason: '' })).status).toBe(422);
});
it('answers a request of the firm in « Demandes », after a confirmation with its summary', async () => {
  openAs('cb');
  const nav = within(await screen.findByRole('navigation', { name: "Sections de l'espace créancier" }));
  await nav.findByRole('link', { name: /^Demandes\s?1\s?demande en attente$/u });
  expect(nav.getAllByRole('link').map((item) => item.textContent)).toEqual([
    'Tableau de bord',
    'Mes dossiers',
    // The requests that wait for an answer, in a badge (question 358): the one of a closed case does not count.
    'Demandes1 demande en attente',
    'Déposer des créances',
    'Reversements',
    'Relevés et rapports',
  ]);
  await userEvent.click(nav.getByRole('link', { name: /^Demandes\s?1\s?demande en attente$/u }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Demandes' })).toBeVisible();
  const waiting = within(screen.getByRole('region', { name: 'En attente de votre réponse' }));
  expect(waiting.getByText('Bâtiplus SAS · Dossier LGR-2026-00142 · demandée le 03/12/2026')).toBeVisible();
  // A case closed since: the request stays, without an answer possible.
  expect(waiting.getByText('Ce dossier est clos : cette demande ne peut plus recevoir de réponse.')).toBeVisible();
  expect(waiting.getAllByRole('form')).toHaveLength(1);
  const answered = within(screen.getByRole('region', { name: 'Demandes répondues' }));
  expect(answered.getByText('Votre réponse du 21/11/2026')).toBeVisible();
  expect(answered.getByText('1 pièce jointe')).toBeVisible();
  const send = waiting.getByRole('button', { name: 'Envoyer la réponse : Pièce manquante · LGR-2026-00142' });
  await userEvent.click(send);
  expect(waiting.getByText('Écrivez votre réponse.')).toBeVisible();
  await userEvent.type(waiting.getByLabelText(/^Votre réponse/), 'Voici le bon de livraison signé.');
  await userEvent.upload(waiting.getByLabelText('Pièces jointes (facultatif)'), new File(['%PDF'], 'bon-livraison.pdf', { type: 'application/pdf' }));
  await userEvent.click(send);
  const dialog = await inDialog();
  expect(dialog.getByText('Bâtiplus SAS · LGR-2026-00142')).toBeVisible();
  expect(dialog.getByText('Voici le bon de livraison signé.')).toBeVisible();
  expect(dialog.getByText('1 pièce jointe')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer la réponse' }));
  expect(await screen.findByText('Réponse envoyée au cabinet.')).toBeVisible();
  await waitFor(() => expect(waiting.queryAllByRole('form')).toHaveLength(0));
  expect(answered.getByText('Voici le bon de livraison signé.')).toBeVisible();
  await waitFor(() => expect(nav.getByRole('link', { name: 'Demandes' })).toBeVisible());
  // Once only, and never on a closed case.
  expect((await call('cb', '/portal/requests/q1/answer', { text: 'Encore.', attachments: [] })).status).toBe(409);
  expect(await (await call('cb', '/portal/requests/q4/answer', { text: 'Oui.', attachments: [] })).json()).toEqual({ code: 'CASE_CLOSED' });
});
it('shows on its case the collective procedure of the debtor, with the day to declare the claim before (question 346)', async () => {
  openAs('cb', '/dossiers');
  await userEvent.click(await screen.findByRole('button', { name: /^Menuiserie Rivoire/ }));
  const detail = within(screen.getByRole('complementary', { name: 'Détail du dossier' }));
  expect(detail.getByText('Le débiteur fait l’objet d’une procédure collective')).toBeVisible();
  expect(detail.getByText(/Redressement judiciaire ouvert le 01\/12\/2026 \(BODACC du 04\/12\/2026\)/)).toBeVisible();
  expect(detail.getByText(/avant le 04\/02\/2027/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /^Bâtiplus SAS/ }));
  expect(detail.queryByText('Le débiteur fait l’objet d’une procédure collective')).toBeNull();
});
it('follows the plan of its case, read only, each installment with its state (17/12/2026)', async () => {
  openAs('cb', '/dossiers');
  await userEvent.click(await screen.findByRole('button', { name: /^SCI Les Tilleuls/ }));
  const detail = within(screen.getByRole('complementary', { name: 'Détail du dossier' }));
  expect(detail.getByRole('heading', { name: 'Échéancier' })).toBeVisible();
  expect(detail.getByText('À jour')).toBeVisible();
  const table = within(detail.getByRole('table', { name: 'Échéances du plan' }));
  expect(table.getAllByText('Payée')).toHaveLength(2);
  expect(table.getAllByText('À venir')).toHaveLength(2);
  expect(detail.queryByRole('button', { name: /Annuler|Modifier/ })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /^Bâtiplus SAS/ }));
  expect(detail.queryByRole('heading', { name: 'Échéancier' })).toBeNull();
});

it('shows on its case the plan its debtor signed online, and gives the signed PDF (question 450)', async () => {
  const saved: string[] = [];
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    saved.push(this.download);
  };
  URL.createObjectURL = () => 'blob:demo';
  URL.revokeObjectURL = () => undefined;
  try {
    openAs('cb', '/dossiers');
    await userEvent.click(await screen.findByRole('button', { name: /^SCI Les Tilleuls/ }));
    const detail = within(screen.getByRole('complementary', { name: 'Détail du dossier' }));
    expect(detail.getByRole('heading', { name: 'Échéancier signé' })).toBeVisible();
    expect(detail.getByText('Signé en ligne le 03/10/2026 à 14:32 par Hélène Garnier.')).toBeVisible();
    await userEvent.click(detail.getByRole('button', { name: 'Télécharger l’échéancier signé' }));
    await keepFile();
    await waitFor(() => expect(saved).toEqual(['document.pdf']));
    await userEvent.click(screen.getByRole('button', { name: /^Bâtiplus SAS/ }));
    expect(detail.queryByRole('heading', { name: 'Échéancier signé' })).toBeNull();
  } finally {
    HTMLAnchorElement.prototype.click = click;
  }
  // Another creditor never gets it.
  expect((await call('pr', '/portal/documents/o5/file')).status).toBe(404);
});
it('creates nothing before the confirmation of an import', async () => {
  openAs('cb', '/depot');
  await userEvent.click(await screen.findByRole('tab', { name: 'En lot (CSV ou Excel)' }));
  await userEvent.upload(screen.getByLabelText('Déposez votre fichier CSV ou Excel'), new File(['x'], 'impayes.csv', { type: 'text/csv' }));
  expect(await screen.findByText(/Montant illisible/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Importer les 22 créances' }));
  const dialog = await inDialog();
  expect(dialog.getByText('Lignes en erreur')).toBeVisible();
  expect(dialog.getByText(/Vos 22 créances sont transmises au cabinet, qui ouvre les dossiers après vérification/)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Confier les 22 créances' }));
  expect(await screen.findByText(/22 créances déposées : le cabinet les vérifie/)).toBeVisible();
});
it('checks a claim, then confirms it', async () => {
  openAs('cb', '/depot');
  await userEvent.click(await screen.findByRole('button', { name: 'Déposer la créance' }));
  expect(screen.getByText('Saisissez le numéro de facture.')).toBeVisible();
  await userEvent.type(screen.getByLabelText(/Nom ou raison sociale/), 'Menuiserie Test');
  await userEvent.type(screen.getByLabelText(/SIRET/), '123');
  await userEvent.type(screen.getByLabelText(/^Adresse/), '1 rue du Test');
  await userEvent.type(screen.getByLabelText(/N° de facture/), 'F-1');
  await userEvent.type(screen.getByLabelText(/Date d'émission/), '2026-09-01');
  await userEvent.type(screen.getByLabelText(/Échéance/), '2026-10-01');
  await userEvent.type(screen.getByLabelText(/Montant TTC/), '1 250,50');
  expect(screen.getByLabelText(/Montant TTC/)).toHaveValue('1\u202f250.50');
  const phone = screen.getByRole('textbox', { name: 'Téléphone' });
  await userEvent.type(phone, '0612345678');
  expect(phone).toHaveValue('06 12 34 56 78');
  await userEvent.click(screen.getByRole('button', { name: 'Déposer la créance' }));
  expect(await screen.findByText('Ce SIRET n’est pas valide (14 chiffres).')).toBeVisible();
  await userEvent.clear(screen.getByLabelText(/SIRET/));
  await userEvent.click(screen.getByRole('button', { name: 'Déposer la créance' }));
  const confirmation = await inDialog();
  expect(confirmation.getByText(/Votre créance est transmise au cabinet, qui ouvre le dossier après vérification/)).toBeVisible();
  await userEvent.click(confirmation.getByRole('button', { name: 'Confier la créance' }));
  expect(await screen.findByText(/Créance déposée. Le cabinet la vérifie avant d’ouvrir le dossier/)).toBeVisible();
});
it('signs in on the creditors’ portal only', async () => {
  openAs('none');
  expect(await screen.findByRole('heading', { name: 'Connexion à votre espace créancier' })).toBeVisible();
  await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'cl@legarec.fr');
  await userEvent.type(screen.getByLabelText('Mot de passe'), 'motdepasse12');
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
  expect(await screen.findByText(/connectez-vous sur espace.legarec.fr/)).toBeVisible();
  await userEvent.clear(screen.getByLabelText('Adresse e-mail'));
  await userEvent.type(screen.getByLabelText('Adresse e-mail'), 'c.besson@materiauxdelta.example');
  await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));
  expect(await screen.findByRole('heading', { name: 'Bonjour Claire' })).toBeVisible();
});
it('never offers online payment', async () => {
  openAs('cb', '/reversements');
  await screen.findByText('15 nov. 2026');
  expect(document.body.textContent).not.toMatch(/SEPA|carte bancaire|PCI/i);
});
it('draws its rate of recovery as a gauge and its cases by status as a ring, each figure written beside them (13/12/2026)', async () => {
  openAs('cb');
  const kpis = within(await screen.findByRole('region', { name: 'Indicateurs' }));
  expect(await kpis.findByRole('img', { name: 'Taux de recouvrement : 54 %' })).toBeInTheDocument();
  expect(kpis.getByText(figureText('54 %'))).toBeVisible();
  // Amounts are no rates: a single gauge.
  expect(kpis.getAllByRole('img')).toHaveLength(1);
  expect(
    screen.getByRole('img', { name: 'Dossiers par statut : Nouveau 6, En relance 31, Échéancier 9, Contentieux 4, Soldé 12, Irrécouvrable 2' }),
  ).toBeInTheDocument();
  // Each count opens the cases it counts.
  expect(screen.getByRole('link', { name: 'En relance 31' })).toHaveAttribute('href', '/dossiers?statut=REMINDING');
  expect(await axeViolations(document.body)).toEqual([]);
});
it('keeps the SIREN of the creditor from the click-to-call extension of the firm, and its phone number within reach (13/12/2026)', async () => {
  openAs('cb');
  expect(await screen.findByText(wholeText('SIREN 401 228 975'))).toBeVisible();
  expect(linkedIdentifiers(document.body)).toEqual([]);
  expect(document.querySelector('a[href^="tel:"]')).not.toBeNull();
});
it('keeps the numbers of its invoices and credit notes from the click-to-call extension, read as they are written (14/12/2026)', async () => {
  openAs('cb', '/reversements');
  const section = within(await screen.findByRole('region', { name: 'Factures et avoirs' }));
  for (const number of ['AV-2026-0003', 'FA-2026-0118', 'FA-2026-0097'])
    for (const code of await section.findAllByText(number)) {
      expect(code.tagName).toBe('CODE');
      expect(code).toHaveAttribute('role', 'none');
    }
  // Read as it is written, as one text.
  expect(section.getByText(wholeText('Avoir sur FA-2026-0097'))).toBeVisible();
  expect(clickToCallNumbers(section.getByRole('table'))).toEqual([]);
});
it('says the current year and the rate of its own mandate', async () => {
  openAs('cb', '/reversements');
  const year = todayInParis().slice(0, 4);
  const kpis = within(await screen.findByRole('region', { name: 'Prochain reversement' }));
  expect(await kpis.findByText(`Reversé en ${year}`)).toBeVisible();
  expect(kpis.getByText(`Commissions ${year}`)).toBeVisible();
  expect(kpis.getByText('8 % HT des sommes recouvrées')).toBeVisible();
});

it('deposits several invoices of one debtor', async () => {
  openAs('cb', '/depot');
  await userEvent.click(await screen.findByRole('button', { name: 'Ajouter une autre facture' }));
  expect(screen.getByLabelText(/N° de facture, facture 2/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /Retirer cette facture/ }));
  expect(screen.queryByLabelText(/facture 2/)).toBeNull();
  const invoice = { number: 'F-1', issuedOn: '2026-09-01', dueOn: '2026-10-01', amount: 100 };
  const claim = { debtor: 'A', siret: '', email: '', phone: '', address: 'B' };
  expect((await call('cb', '/portal/claims', { ...claim, invoices: [invoice, invoice] })).status).toBe(422);
  expect((await call('cb', '/portal/claims', { ...claim, invoices: [invoice, { ...invoice, number: 'F-2' }] })).status).toBe(204);
});
it('helps whoever cannot sign in, as the staff portal does', async () => {
  openAs('none', '/aide');
  expect(await screen.findByRole('heading', { level: 1, name: 'Aide à la connexion' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute('href', '/connexion');
  expect(screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent)).toEqual([
    'Mot de passe oublié',
    'Compte bloqué',
    'Invitation',
    'Une demande du cabinet vous attend',
    'Double authentification',
    'Toujours bloqué ?',
    'Page introuvable ou service indisponible',
    'Déconnexion automatique',
    'Vous êtes collaborateur du cabinet ?',
  ]);
});
it('advises on the address of a debtor, without keeping the claim from being sent (19/12/2026)', async () => {
  openAs('cb', '/depot');
  await userEvent.type(await screen.findByLabelText('E-mail'), 'contact@gmial.com');
  await userEvent.tab();
  await userEvent.click(await screen.findByRole('button', { name: 'Corriger en contact@gmail.com' }));
  expect(screen.getByLabelText('E-mail')).toHaveValue('contact@gmail.com');
  expect((await call('none', '/portal/email-check', { email: 'contact@gmial.com' })).status).toBe(401);
});
it('reads the notes the firm wrote for the creditor in the case (21/12/2026)', async () => {
  openAs('cb', '/dossiers');
  await userEvent.click(await screen.findByRole('button', { name: /Bâtiplus SAS/u }));
  expect(await screen.findByText('Note du cabinet')).toBeVisible();
  expect(screen.getByText(/Le gérant annonce un virement de 18 600 €/u)).toBeVisible();
});
it('filters its cases with the bar of the espace: the statuses in tabs with their counts, and a search that stays out of the address (28/12/2026)', async () => {
  openAs('cb', '/dossiers');
  const bar = within(await screen.findByRole('toolbar', { name: 'Filtrer les dossiers' }));
  const tabs = within(bar.getByRole('tablist', { name: 'Filtrer par statut' }));
  expect(tabs.getByRole('tab', { name: /^Tous\s?64$/u })).toHaveAttribute('aria-selected', 'true');
  const list = () => within(screen.getByRole('region', { name: 'Liste des dossiers' }));
  await userEvent.type(bar.getByRole('searchbox'), 'bellet');
  await waitFor(() => expect(list().queryByText('Bâtiplus SAS')).toBeNull());
  expect(list().getByText('Charpentes Bellet')).toBeVisible();
  await userEvent.click(tabs.getByRole('tab', { name: /^Soldé\s?12$/u }));
  // Nothing of that status under these words: one button brings every case back, the search emptied.
  await userEvent.click(await screen.findByRole('button', { name: 'Voir tous les dossiers' }));
  expect(await list().findByText('Bâtiplus SAS')).toBeVisible();
  expect(bar.getByRole('searchbox')).toHaveValue('');
  // « Déposer des créances » is its tab alone: no second button in the header (28/12/2026).
  expect(screen.getAllByRole('link', { name: 'Déposer des créances' })).toHaveLength(1);
  // The requests that wait, in the pale gold of what waits for an action in the menu of the espace.
  const waiting = screen.getByRole('link', { name: /^Demandes/u }).querySelector('[data-tone]');
  expect(waiting).toHaveAttribute('data-tone', 'action');
});
