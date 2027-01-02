import { letterAmount, letterTotals, type LetterRecipient } from '@legarec/contracts';
import { PUBLIC_DATA, setNativeHost, type MenuEntry, type NativeHost } from '@legarec/platform';
import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { axeViolations, wholeText } from '../../../../../packages/ui/src/testing';
import { resetDocuments } from '../../mocks/routes/documents';
import { call, mockApi, openAs } from '../../testing';

const server = mockApi();
// jsdom draws nothing: « Retour à la liste » scrolls nowhere.
Element.prototype.scrollIntoView = vi.fn();
// The viewer draws on a canvas jsdom has not: a stand-in keeps the file it was given.
const viewer = vi.hoisted(() => ({ opened: [] as Uint8Array[] }));
vi.mock('@legarec/ui/VisionneuseMoteur.tsx', () => ({
  default: ({ bytes, url, name }: { bytes?: Uint8Array; url?: string; name: string }) => {
    if (bytes) viewer.opened.push(bytes);
    return <div role="region" aria-label={name} data-image={url} />;
  },
}));
afterEach(() => {
  // A document filed by a test is to be filed again for the next one.
  resetDocuments();
  vi.restoreAllMocks();
  viewer.opened.length = 0;
});
/** As a browser that draws: jsdom gives no canvas context. */
const drawing = () => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const model = (name: RegExp) => screen.findByRole('radio', { name });
/** « Rédaction » of Bâtiplus SAS, whose first letter left, with its formal notice: nobody and no such letter is chosen before. */
const formalNotice = async () => {
  openAs('cl', '/documents/rediger?dossier=demo');
  await screen.findByLabelText('Destinataire choisi');
  await userEvent.click(await model(/^Mise en demeure/));
};

it('never adds the 40 € indemnity for an individual', () => {
  const recipient = { isIndividual: false, interest: 100, invoices: [{ amount: 1000 }, { amount: 2000 }] } as LetterRecipient;
  expect(letterTotals(recipient, true)).toEqual({ principal: 3000, interest: 100, indemnity: 8000, total: 11100 });
  expect(letterTotals({ ...recipient, isIndividual: true }, true).indemnity).toBe(0);
});
it('confirms the very amount of the letter', async () => {
  const recipient = { isIndividual: false, interest: 100, invoices: [{ amount: 1000 }] } as LetterRecipient;
  expect(letterAmount('FORMAL_NOTICE', recipient, true)).toBe(5100);
  expect(letterAmount('FIRM', recipient, true)).toBe(5000);
  for (const template of ['FRIENDLY', 'PAYMENT_PLAN', 'CLEARANCE'] as const) expect(letterAmount(template, recipient, true)).toBe(1000);
  openAs('cl', '/documents/rediger?dossier=demo');
  await screen.findByLabelText('Destinataire choisi');
  // A plan is proposed, and its debtor told of it, from the plan (24/12/2026).
  expect(screen.queryByRole('radio', { name: /échéancier|espace paiement/i })).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  expect((await inDialog()).getByText(/^48.200.€$/)).toBeVisible();
});
it('says what a paid sending costs and when the last one left, with amounts to the euro (29/12/2026)', async () => {
  openAs('cl', '/documents/rediger?dossier=demo');
  const facts = within(await screen.findByLabelText('Destinataire choisi'));
  expect(facts.getByText('12/11/2026, e-mail')).toBeVisible();
  expect(screen.getByRole('radio', { name: /^Lettre recommandée.*à partir de 7\.00.€/ })).toBeVisible();
  expect(screen.getByRole('radio', { name: /^Courrier simple.*à partir de 1\.50.€/ })).toBeVisible();
  expect(screen.getByRole('radio', { name: /^E-mail/ })).not.toHaveTextContent('à partir de');
  await userEvent.click(screen.getByRole('radio', { name: /^Lettre recommandée/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  expect((await inDialog()).getByText(/^À partir de 7\.00.€ \(MySendingBox, prix du 27\/11\/2026\)$/)).toBeVisible();
});
it('holds a reminder after a recent sending, not its PDF, and never makes a price up (29/12/2026)', async () => {
  const data = (await (await call('cl', '/documents/compose', undefined, 'GET')).json()) as { recipients: LetterRecipient[] };
  const recipients = data.recipients.map((item) => ({ ...item, lastSending: { channel: 'LETTER', on: '2026-12-27', freeOn: '2027-01-03' } }));
  server.use(http.get('/api/documents/compose', () => HttpResponse.json({ ...data, recipients, postage: { LETTER: null, REGISTERED_LETTER: null } })));
  openAs('cl', '/documents/rediger?dossier=demo');
  expect(await screen.findByText(/Dernier envoi le 27\/12\/2026 \(courrier simple\).*peut partir le 03\/01\/2027\./)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Générer' })).toBeEnabled();
  expect(screen.getByRole('radio', { name: /^Lettre recommandée.*payant/ })).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});
it('finds the debtor by name, creditor, reference or invoice (19/12/2026)', async () => {
  openAs('cl', '/documents/rediger');
  const search = await screen.findByRole('searchbox', { name: 'Rechercher un débiteur' });
  await userEvent.type(search, 'energies durand');
  expect(screen.getByRole('button', { name: /Fromagerie Durand/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Bâtiplus SAS/ })).toBeNull();
  await userEvent.clear(search);
  await userEvent.type(search, 'personne');
  expect(await screen.findByText('Aucun débiteur ne correspond à cette recherche.')).toBeVisible();
});
it('goes through the examples of a batch, without any draft', async () => {
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('tab', { name: 'Envoi groupé' }));
  for (let index = 0; index < 4; index += 1) await userEvent.click(screen.getByRole('button', { name: 'Destinataire suivant' }));
  expect(screen.getByText('Exemple 5 sur 5')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Enregistrer le brouillon' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /Générer et envoyer/ }));
  expect((await inDialog()).getByText(/débiteurs sélectionnés$/)).toBeVisible();
});
it('never sends a clearance certificate for an unpaid case', async () => {
  openAs('cl', '/documents/rediger?dossier=demo');
  await userEvent.click(await model(/^Attestation de solde/));
  // Never registered: the API refuses it.
  expect(screen.queryByRole('radio', { name: /^Lettre recommandée/ })).toBeNull();
  expect(screen.getAllByText(/n’est pas soldé/)[0]).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  expect((await call('cl', '/documents/compose', { caseIds: ['demo'], template: 'CLEARANCE' })).status).toBe(422);
});
it('confirms a registered letter and recalls the first letter', async () => {
  await formalNotice();
  expect(screen.getAllByText('LR-2026-0142')[0]).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  const dialog = await inDialog();
  expect(dialog.getByText(/ne peut plus être annulée/)).toBeVisible();
  expect(dialog.queryByText(/refacturable/)).toBeNull();
  await userEvent.click(dialog.getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText('Document généré et envoyé à Bâtiplus SAS.')).toBeVisible();
  // The sheet waits for the next debtor: a second click never sends the same letter again.
  expect(screen.queryByLabelText('Destinataire choisi')).toBeNull();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
});
it('compares the address with the Sirene register in the confirmation of a registered letter to one debtor (question 342)', async () => {
  const asked: string[] = [];
  server.use(
    http.get(PUBLIC_DATA.companies, ({ request }) => {
      asked.push(new URL(request.url).searchParams.get('q') ?? '');
      const place = {
        siret: '51233487100088',
        etat_administratif: 'A',
        numero_voie: '3',
        type_voie: 'RUE',
        libelle_voie: 'DES LILAS',
        code_postal: '75011',
        libelle_commune: 'PARIS',
      };
      return HttpResponse.json({
        results: [{ siren: '512334871', nom_complet: 'BATIPLUS', etat_administratif: 'A', siege: place, matching_etablissements: [place] }],
      });
    }),
  );
  await formalNotice();
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  const dialog = await inDialog();
  expect(dialog.getByText('Répertoire Sirene').parentElement?.textContent).toMatch(
    /^Répertoire SireneAdresse différente du répertoire : 3 rue des Lilas, 75011 Paris$/iu,
  );
  expect(asked).toEqual(['51233487100088']);
  await userEvent.keyboard('{Escape}');
  // A plain letter, or an individual: no line.
  await userEvent.click(screen.getByRole('radio', { name: /^Courrier simple/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer' }));
  expect((await inDialog()).queryByText('Répertoire Sirene')).toBeNull();
});
it('blocks a reminder without a first letter', async () => {
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('button', { name: /Paul MEUNIER/ }));
  // What the case asks for is chosen: the friendly reminder, registered.
  expect(await model(/^Relance amiable/)).toBeChecked();
  expect(screen.getByRole('radio', { name: /^Lettre recommandée avec AR/ })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeEnabled();
  await userEvent.click(await model(/^Mise en demeure/));
  expect(screen.getByText(/Aucun premier courrier/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/ }));
  // Before the first letter, the friendly reminder leaves by registered letter only (question 83).
  await userEvent.click(screen.getByRole('radio', { name: /^Lettre recommandée avec AR/ }));
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeEnabled();
});
it('shows where the letter goes and sums it up before sending', async () => {
  openAs('cl', '/documents/rediger');
  await userEvent.click(await screen.findByRole('button', { name: /Paul MEUNIER/ }));
  const chosen = screen.getByLabelText('Destinataire choisi');
  expect(within(chosen).getByText('Adressé à')).toBeVisible();
  expect(within(chosen).getByText('Aucun enregistré')).toBeVisible();
  const bar = within(screen.getByRole('region', { name: 'Envoi du courrier' }));
  expect(bar.getByText('Relance amiable · Paul MEUNIER')).toBeVisible();
  // The channel advised is marked, and choosing another one shows in the bar.
  expect(screen.getByRole('radio', { name: /^Lettre recommandée avec AR.*conseillé/ })).toBeChecked();
  await userEvent.click(screen.getByRole('radio', { name: /^Télécharger seulement/ }));
  expect(bar.getByText(/^Télécharger seulement/)).toBeVisible();
  // « Changer » gives the list back, and the keyboard with it.
  await userEvent.click(screen.getByRole('button', { name: 'Changer de débiteur' }));
  expect(screen.getByRole('searchbox', { name: 'Rechercher un débiteur' })).toHaveFocus();
});
it('chooses nobody for the user, and shows the template until then (28/12/2026)', async () => {
  openAs('cl', '/documents/rediger');
  expect(await model(/^Relance amiable/)).toBeChecked();
  expect(screen.queryByLabelText('Destinataire choisi')).toBeNull();
  expect(screen.getByText(/débiteur à choisir/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Générer' })).toBeDisabled();
  expect(await screen.findByTitle('Aperçu de « Relance amiable »')).toBeVisible();
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
it('takes its templates from « Modèles de documents »: their names and channels, none hidden (28/12/2026)', async () => {
  const list = (await (await call('cl', '/templates')).json()) as { items: { id: string; name: string; hidden: boolean }[] };
  const items = list.items.map((item) =>
    item.id === 'ferme' ? { ...item, name: 'Relance ferme du cabinet' } : item.id === 'attestation' ? { ...item, hidden: true } : item,
  );
  server.use(http.get('/api/templates', () => HttpResponse.json({ ...list, items })));
  openAs('cl', '/documents/rediger?dossier=demo');
  // The first letter of the case left: the firm reminder is proposed.
  expect(await model(/^Relance ferme du cabinet.*Courrier/)).toBeChecked();
  const models = within(screen.getByRole('radiogroup', { name: 'Modèle' }));
  expect(models.getAllByRole('radio')).toHaveLength(3);
  expect(models.getByRole('radio', { name: /^Mise en demeure.*LRAR/ })).toBeVisible();
  // A grouped sending takes the two first reminders alone.
  await userEvent.click(screen.getByRole('tab', { name: 'Envoi groupé' }));
  expect(models.getAllByRole('radio')).toHaveLength(2);
});
it('keeps the access code and bank details as placeholders', async () => {
  await formalNotice();
  const page = await letterShown();
  expect(page).toContain('[IBAN DU COMPTE DÉDIÉ]');
  expect(page).not.toMatch(/KXPM|FR76/);
});
/** The page of the letter, as the frame receives it. */
const letterShown = async () => (await screen.findByTitle<HTMLIFrameElement>(/^Courrier «/)).srcdoc;
it('shows the very letter written by the API, asked again at each choice, its words never in the address (26/12/2026)', async () => {
  const asked: Record<string, unknown>[] = [];
  const addresses: string[] = [];
  server.events.on('request:start', ({ request }) => {
    addresses.push(request.url);
    if (request.url.endsWith('/documents/compose/preview'))
      void request
        .clone()
        .json()
        .then((body) => asked.push(body as Record<string, unknown>));
  });
  await formalNotice();
  expect(await letterShown()).toContain('Bâtiplus SAS');
  await userEvent.click(screen.getByRole('button', { name: 'Changer de débiteur' }));
  await userEvent.click(screen.getByRole('button', { name: /Groupe Hélio/ }));
  await waitFor(async () => expect(await letterShown()).toContain('F-2026-0655'));
  await userEvent.click(screen.getByRole('button', { name: '15 j' }));
  await waitFor(() => expect(asked.at(-1)).toMatchObject({ caseId: 'helio', delay: 15, template: 'FORMAL_NOTICE', channel: 'REGISTERED_LETTER' }));
  expect(addresses.join(' ')).not.toMatch(/helio|H%C3%A9lio/u);
  server.events.removeAllListeners();
});
it('stops a letter the API says cannot leave, with its reason (26/12/2026)', async () => {
  server.use(http.post('/api/documents/compose/preview', () => HttpResponse.json({ html: null, refusal: 'PROMISE_PENDING', amount: null })));
  openAs('cl', '/documents/rediger?dossier=demo');
  expect((await screen.findAllByText(/Ce courrier ne peut pas partir : une promesse de paiement/)).length).toBe(2);
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
});
it('shows the e-mail the letter is joined to (30/12/2026)', async () => {
  openAs('cl', '/documents/rediger?dossier=demo');
  await letterShown();
  await userEvent.click(screen.getByRole('radio', { name: /^E-mail avec PDF joint/ }));
  await userEvent.click(await screen.findByRole('tab', { name: 'E-mail' }));
  expect(await screen.findByText('Deuxième rappel : dossier en voie de contentieux')).toBeVisible();
  expect(screen.getByTitle(/^E-mail de relance à /u).getAttribute('srcdoc')).toContain('Total facture');
  await userEvent.click(screen.getByRole('tab', { name: 'Courrier joint' }));
  await letterShown();
});
it('still sends when the preview cannot be read', async () => {
  server.use(http.post('/api/documents/compose/preview', () => new HttpResponse(null, { status: 404 })));
  openAs('cl', '/documents/rediger?dossier=demo');
  expect(await screen.findByText('Aperçu indisponible')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeEnabled();
});
it('finds a debtor beyond the most recent ones, by the API (26/12/2026)', async () => {
  const { items } = (await (await call('cl', '/documents/compose/recipients', { query: 'batiplus' })).json()) as { items: LetterRecipient[] };
  const first = items[0]!;
  server.use(http.post('/api/documents/compose/recipients', () => HttpResponse.json({ items: [{ ...first, caseId: 'ancien', name: 'Verrerie Lointaine' }] })));
  openAs('cl', '/documents/rediger');
  await userEvent.type(await screen.findByRole('searchbox', { name: 'Rechercher un débiteur' }), 'verrerie');
  await userEvent.click(await screen.findByRole('button', { name: /Verrerie Lointaine/ }));
  expect(within(screen.getByRole('region', { name: 'Envoi du courrier' })).getByText(/Verrerie Lointaine/)).toBeVisible();
});
it('opens the confirmation with Ctrl+Entrée, and sends nothing by itself', async () => {
  openAs('cl', '/documents/rediger?dossier=demo');
  await letterShown();
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  expect((await inDialog()).getByRole('button', { name: 'Envoyer' })).toBeVisible();
});
it('lists receipts and scopes documents by role', async () => {
  openAs('cl', '/documents');
  await userEvent.click(await screen.findByRole('button', { name: /^Quittances/ }));
  expect((await screen.findAllByText(/Quittance 12 500 €/))[0]).toBeVisible();
  const { items } = (await (await call('hb', '/documents/search', { query: '' })).json()) as { items: { id: string }[] };
  expect(items.map((item) => item.id)).toEqual(['d5']);
  // As the API: a document of a case one cannot read is not there for whoever asks (row security).
  expect((await call('hb', '/documents/d2/send', {})).status).toBe(404);
  const options = { table: true, pay: true, indemnity: false };
  const letter = { template: 'FRIENDLY', caseIds: ['demo'], filters: null, expected: 1, channel: 'LETTER', delay: 8, months: 4, options };
  expect((await call('ad', '/documents/compose', letter)).status).toBe(403);
  expect((await call('dev', '/documents/search', { query: '' })).status).toBe(200);
});

it('filters the documents by the active creditor of the menu alone (04/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await screen.findByRole('region', { name: 'Liste des documents' });
  expect(within(list).queryByRole('combobox', { name: /Créancier/u })).toBeNull();
});
it('says why « Envoyer » was refused, under the document (question 210)', async () => {
  openAs('cl', '/documents');
  server.use(http.post('/api/documents/:id/send', () => HttpResponse.json({ code: 'CONTACT_CAP' }, { status: 409 })));
  await userEvent.click(await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText(/^Le document n’est pas parti : /)).toBeVisible();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});
it('acts on several documents for the Director alone, sharing after a confirmation (06/12/2026)', async () => {
  openAs('ad', '/documents');
  const boxes = await within(await screen.findByRole('region', { name: 'Liste des documents' })).findAllByRole('checkbox', { name: /^Sélectionner / });
  await userEvent.click(boxes[0]!);
  await userEvent.click(boxes[1]!);
  const bar = screen.getByRole('region', { name: 'Actions groupées' });
  expect(within(bar).getByText('2 sélectionnés')).toBeVisible();
  await userEvent.click(within(bar).getByRole('button', { name: 'Partager au créancier' }));
  expect(await screen.findByRole('alertdialog', { name: 'Partager 2 documents au créancier ?' })).toBeVisible();
});
it('offers no group action to the manager (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await screen.findByRole('region', { name: 'Liste des documents' });
  await within(list).findAllByText('Mise en demeure – Charpentes Bellet.pdf');
  expect(within(list).queryAllByRole('checkbox')).toEqual([]);
});
it('opens the original of a letter with the access code for the Director alone, after a confirmation (question 118)', async () => {
  openAs('ad', '/documents');
  // The latest documents come first (06/12/2026): the formal notice is picked in the list.
  await userEvent.click(await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Mise en demeure – Charpentes Bellet/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Original avec code' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Ouvrir l’original avec le code d’accès ?' });
  expect(within(dialog).getByText('Mise en demeure – Charpentes Bellet.pdf')).toBeVisible();
});
it('never shows the original to the manager (question 118)', async () => {
  openAs('cl', '/documents');
  await userEvent.click(await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Mise en demeure – Charpentes Bellet/ }));
  expect(await screen.findByRole('complementary', { name: 'Aperçu du document' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Original avec code' })).toBeNull();
});

const listed = async () => within(await screen.findByRole('region', { name: 'Liste des documents' }));
/** The window of the document, closed before another line is picked: nothing behind it is reached. */
const close = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull());
};
const detail = (name: string) => screen.findByRole('heading', { level: 2, name });
it('has no search field of its own, the one of the top bar is enough (28/12/2026)', async () => {
  const addresses: string[] = [];
  const seen = ({ request }: { request: Request }) => void addresses.push(request.url);
  server.events.on('request:start', seen);
  try {
    openAs('cl', '/documents');
    const list = await listed();
    await list.findAllByText('Mise en demeure – Charpentes Bellet.pdf');
    expect(list.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByPlaceholderText('Nom, débiteur, n° de facture…')).toBeNull();
    // The list is still asked to the API, page by page.
    expect(addresses.filter((address) => address.includes('/documents/search'))).not.toEqual([]);
  } finally {
    server.events.removeListener('request:start', seen);
  }
});
it('filters by « Statut », counts each category under it, and says when nothing is left (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await list.findAllByText('Mise en demeure – Charpentes Bellet.pdf');
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Statut' }), 'TO_FILE');
  // The five documents to file, the latest first.
  expect(await list.findAllByText('PV saisie-attribution – Transports Lemaire.pdf')).not.toEqual([]);
  const categories = screen.getByRole('navigation', { name: 'Catégories de documents' });
  expect(within(categories).getByRole('button', { name: /^Tous les documents/ })).toHaveTextContent(/^Tous les documents\s*5$/);
  expect(within(categories).getByRole('button', { name: /^Quittances/ })).toHaveTextContent(/^Quittances\s*0$/);
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Statut' }), 'BLOCKED');
  expect(await list.findByText('Aucun document pour ces filtres')).toBeVisible();
  await userEvent.click(list.getByRole('button', { name: 'Revenir à tous les documents' }));
  expect(await list.findAllByText('Mise en demeure – Charpentes Bellet.pdf')).not.toEqual([]);
  expect(list.getByRole('combobox', { name: 'Statut' })).toHaveValue('all');
});
it('sorts by name, and opens the document picked in a window that gives the focus back (02/01/2027)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  // Nothing is open before a line is picked.
  await list.findAllByRole('button', { name: /^Aperçu de / });
  expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull();
  const line = list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ });
  await userEvent.click(line);
  expect(await detail('Relance n°2 – Bâtiplus SAS.pdf')).toBeVisible();
  const aside = within(screen.getByRole('complementary', { name: 'Aperçu du document' }));
  expect(aside.getByRole('button', { name: 'Télécharger' })).toBeEnabled();
  // The next one without closing.
  await userEvent.click(aside.getByRole('button', { name: 'Document suivant' }));
  expect(screen.queryByRole('heading', { level: 2, name: 'Relance n°2 – Bâtiplus SAS.pdf' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Document précédent' }));
  expect(await detail('Relance n°2 – Bâtiplus SAS.pdf')).toBeVisible();
  await close();
  await waitFor(() => expect(line).toHaveFocus());
  await userEvent.selectOptions(list.getByRole('combobox', { name: 'Trier par' }), 'name');
  await waitFor(() =>
    expect(list.getAllByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*\.(pdf|docx)/ })[0]).toHaveAccessibleName(
      /Avis de virement 20-11-2026/,
    ),
  );
});
it('answers one page at a time, and the last one for a page beyond it (06/12/2026)', async () => {
  const page = async (filters: string) =>
    (await (await call('cl', `/documents/search?${filters}`, { query: '' })).json()) as { items: { id: string }[]; found: number; page: number; total: number };
  expect(await page('page=9')).toMatchObject({ found: 11, page: 1, total: 3630 });
  expect((await page('category=RECEIPT')).items.map((item) => item.id)).toEqual(['d11']);
  expect((await page('state=SHARED&sort=name')).items.map((item) => item.id)).toEqual(['d11']);
  expect((await call('cl', '/documents/search?size=10', { query: '' })).status).toBe(422);
  expect((await call('cl', '/documents/search', { query: 'x'.repeat(201) })).status).toBe(422);
});
it('says the last sending of a document under « Suivi », and nothing before one (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Quittance 12 500 €/ }));
  // Its last step on the row, all of it in the detail.
  expect(await screen.findByText('Courrier simple · envoyé le 20/11/2026')).toBeVisible();
  expect(list.getByText('Envoyé le 20/11/2026')).toBeVisible();
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*F-2026-0712/ }));
  await detail('F-2026-0712.pdf');
  expect(screen.queryByText('Suivi')).toBeNull();
});
it('has no axe violation, with its filters and the detail of a document (06/12/2026)', async () => {
  const { container } = openAs('ad', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Mise en demeure – Charpentes Bellet/ }));
  await userEvent.click(screen.getByRole('button', { name: /^Historique/ }));
  await screen.findByRole('list', { name: 'Historique du document' });
  expect(await axeViolations(container)).toEqual([]);
});

it('offers no action the API would refuse, and says why (11/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  const actions = () =>
    within(screen.getByRole('complementary', { name: 'Aperçu du document' }))
      .queryAllByRole('button', { name: /^(Partager au créancier|Envoyer)$/ })
      .map((button) => button.textContent);
  // Of a case one acts on: both.
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  await detail('Relance n°2 – Bâtiplus SAS.pdf');
  expect(actions()).toEqual(['Partager au créancier', 'Envoyer']);
  expect(screen.getByText('Non partagé')).toBeVisible();
  // To be filed: neither.
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Mise en demeure – Charpentes Bellet/ }));
  expect(await screen.findByText('Rattachez ce document à un dossier pour le partager ou l’envoyer.')).toBeVisible();
  expect(actions()).toEqual([]);
  // A Word file is shared, never posted; one under analysis waits; one already shared is not shared again.
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Proposition d’échéancier – Bâtiplus SAS/ }));
  expect(await screen.findByText('Seul un PDF part par courrier.')).toBeVisible();
  expect(actions()).toEqual(['Partager au créancier']);
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Avis de virement 20-11-2026/ }));
  expect(await screen.findByText('Le téléchargement, le partage et l’envoi attendent la fin de l’analyse antivirus.')).toBeVisible();
  expect(actions()).toEqual([]);
  expect(screen.getByRole('button', { name: 'Télécharger' })).toBeDisabled();
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Quittance 12 500 €/ }));
  expect(await screen.findByText('Créancier · le 20/11/2026, Débiteur')).toBeVisible();
  expect(actions()).toEqual(['Envoyer']);
});
it('offers the Director no action on the document of a case he only reads (11/12/2026)', async () => {
  openAs('ad', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*BL-2026-10-02/ }));
  expect(await screen.findByText('Lecture seule : ce dossier est suivi par un autre collaborateur.')).toBeVisible();
  const aside = within(screen.getByRole('complementary', { name: 'Aperçu du document' }));
  expect(aside.queryByRole('button', { name: 'Partager au créancier' })).toBeNull();
  expect(aside.queryByRole('button', { name: 'Envoyer' })).toBeNull();
  expect(aside.getByRole('button', { name: 'Télécharger' })).toBeEnabled();
});
it('opens the history on a line of its own, never squeezed beside the buttons (11/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  await userEvent.click(await screen.findByRole('button', { name: /^Historique/ }));
  const panel = (await screen.findByRole('list', { name: 'Historique du document' })).parentElement!;
  // jsdom lays nothing out: the class that gives it the whole line.
  expect(panel).toHaveClass('panel');
});
it('reads a long history page by page, 10 events at a time (14/12/2026)', async () => {
  const at = (index: number) => new Date(Date.UTC(2026, 10, 1, 8, index)).toISOString();
  server.use(
    http.get('/api/documents/:id/history', () =>
      HttpResponse.json({
        items: Array.from({ length: 30 }, (_, index) => ({ at: at(index), title: `Téléchargé n°${index + 1}`, who: 'Claire Lambert', tone: 'neutral' })),
      }),
    ),
  );
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Historique (30)' }));
  const history = await screen.findByRole('list', { name: 'Historique du document' });
  expect(within(history).getAllByRole('listitem')).toHaveLength(10);
  const pages = within(screen.getByRole('navigation', { name: 'Pagination de l’historique du document' }));
  expect(pages.getByText('1–10 sur 30 événements')).toBeVisible();
  expect(pages.getAllByRole('option').map((option) => option.textContent)).toEqual(['10', '25', '50']);
  await userEvent.click(pages.getByRole('button', { name: 'Page 3' }));
  expect(
    within(screen.getByRole('list', { name: 'Historique du document' }))
      .getAllByRole('listitem')
      .map((item) => item.querySelector('strong')!.textContent),
  ).toEqual(Array.from({ length: 10 }, (_, index) => `Téléchargé n°${index + 21}`));
  expect(await axeViolations(document.body)).toEqual([]);
});
it('shows the document shared as soon as it is (11/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Partager au créancier' }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Partager' }));
  const aside = within(screen.getByRole('complementary', { name: 'Aperçu du document' }));
  expect(await aside.findByText(/^Créancier · le /)).toBeVisible();
  expect(aside.queryByRole('button', { name: 'Partager au créancier' })).toBeNull();
});

it('reads a PDF in the viewer, from its file alone (06/12/2026, 11/12/2026)', async () => {
  drawing();
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  expect(await screen.findByRole('region', { name: 'Relance n°2 – Bâtiplus SAS.pdf' })).toBeVisible();
  expect(new TextDecoder().decode(viewer.opened.at(-1)).startsWith('%PDF-1.4')).toBe(true);
});
it('opens two documents in windows, to compare them (11/12/2026)', async () => {
  drawing();
  openAs('cl', '/documents');
  const list = await listed();
  for (const name of [/^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/, /^(?!Aperçu de |Télécharger |Supprimer ).*F-2026-0712/]) {
    await userEvent.click(await list.findByRole('button', { name }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ouvrir dans une fenêtre' }));
  }
  const first = screen.getByRole('dialog', { name: 'Relance n°2 – Bâtiplus SAS.pdf' });
  expect(await within(first).findByRole('region', { name: 'Relance n°2 – Bâtiplus SAS.pdf' })).toBeVisible();
  expect(screen.getByRole('dialog', { name: 'F-2026-0712.pdf' })).toBeVisible();
  await userEvent.click(within(first).getByRole('button', { name: /^Fermer/ }));
  expect(screen.queryByRole('dialog', { name: 'Relance n°2 – Bâtiplus SAS.pdf' })).toBeNull();
});
it('opens on demand the preview of a document outside one’s cases, noted in the audit as a download (06/12/2026)', async () => {
  drawing();
  const files: string[] = [];
  const seen = ({ request }: { request: Request }) => void (request.url.endsWith('/file') && files.push(request.url));
  server.events.on('request:start', seen);
  try {
    openAs('cl', '/documents');
    const list = await listed();
    // To be filed, on no case.
    await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Mise en demeure – Charpentes Bellet/ }));
    expect(await screen.findByText(/l’ouverture de son aperçu est inscrite au journal d’audit, comme un téléchargement/)).toBeVisible();
    expect(files).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Afficher l’aperçu' }));
    expect(await screen.findByRole('region', { name: /^Mise en demeure – Charpentes Bellet\.pdf/ })).toBeVisible();
    expect(files).toHaveLength(1);
  } finally {
    server.events.removeListener('request:start', seen);
  }
});
it('says why a Word file, a file under analysis or a browser that draws nothing shows no preview (06/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await listed();
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Proposition d’échéancier – Bâtiplus SAS/ }));
  expect(await screen.findByText('Un fichier Word ne s’affiche pas ici : téléchargez-le pour l’ouvrir.')).toBeVisible();
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Avis de virement 20-11-2026/ }));
  expect(await screen.findByText('Aperçu disponible après l’analyse')).toBeVisible();
  // jsdom, as a browser without canvas.
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  expect(await screen.findByText('Ce navigateur ne dessine pas les aperçus : téléchargez le document.')).toBeVisible();
});
it('gives the file once analysed, and says whose reading the audit notes (06/12/2026)', async () => {
  expect((await call('cl', '/documents/d10/file')).status).toBe(409);
  expect(await (await call('cl', '/documents/d2/file')).text()).toMatch(/^%PDF-1\.4\n[\s\S]*%%EOF\n$/u);
  const audited = async (account: string) =>
    Object.fromEntries(
      ((await (await call(account, '/documents/search?size=100', { query: '' })).json()) as { items: { id: string; auditedReading: boolean }[] }).items.map(
        (item) => [item.id, item.auditedReading],
      ),
    );
  expect(await audited('cl')).toMatchObject({ d1: true, d2: false });
  expect(await audited('hb')).toEqual({ d5: false });
});

it('files a document « À classer » in an open case one acts on, after a confirmation that sums it up (06/12/2026)', async () => {
  const { container } = openAs('cl', '/documents');
  const list = await listed();
  // A document of a case joins no other.
  await userEvent.click(await list.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS/ }));
  await detail('Relance n°2 – Bâtiplus SAS.pdf');
  expect(screen.queryByRole('button', { name: 'Rattacher à un dossier' })).toBeNull();
  await close();
  await userEvent.click(list.getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*PV saisie-attribution – Transports Lemaire/ }));
  await userEvent.click(await screen.findByRole('button', { name: 'Rattacher à un dossier' }));
  await userEvent.type(screen.getByRole('searchbox', { name: 'Dossier' }), 'Bâtiplus');
  const offered = await screen.findByRole('list', { name: 'Dossiers proposés' });
  expect(within(offered).getByText(wholeText('SIRET 512 334 871 00088 · Matériaux Delta'))).toBeVisible();
  expect(await axeViolations(container)).toEqual([]);
  await userEvent.click(within(offered).getByRole('button', { name: 'Rattacher à Bâtiplus SAS' }));
  const dialog = within(await screen.findByRole('alertdialog', { name: 'Rattacher ce document au dossier Bâtiplus SAS ?' }));
  expect(dialog.getByText('PV saisie-attribution – Transports Lemaire.pdf')).toBeVisible();
  expect(dialog.getByText(wholeText('Bâtiplus SAS · SIRET 512 334 871 00088'))).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Rattacher' }));
  expect(await screen.findByText('Document rattaché au dossier Bâtiplus SAS.')).toBeVisible();
  // Filed: the detail leads to its case, and offers no other.
  const aside = within(screen.getByRole('complementary', { name: 'Aperçu du document' }));
  expect(await aside.findByRole('link', { name: 'Bâtiplus SAS' })).toHaveAttribute('href', '/debiteurs/demo');
  expect(aside.queryByRole('button', { name: 'Rattacher à un dossier' })).toBeNull();
});
it('offers the open cases one acts on alone, and files a document once, as the API (06/12/2026)', async () => {
  const offered = async (account: string, query: string) =>
    ((await (await call(account, '/documents/d9/cases', { query })).json()) as { items: { id: string }[] }).items.map((item) => item.id);
  expect(await offered('cl', 'Castel')).toEqual([]);
  expect(await offered('cl', 'B')).toEqual([]);
  expect(await offered('cl', 'Bâtiplus')).toEqual(['demo']);
  // A claims officer sees no document to file.
  expect((await call('hb', '/documents/d9/cases', { query: 'Bâtiplus' })).status).toBe(404);
  expect((await call('cl', '/documents/d9/attach', { caseId: 'castel' })).status).toBe(409);
  expect((await call('cl', '/documents/d9/attach', { caseId: 'demo' })).status).toBe(204);
  expect((await call('cl', '/documents/d9/attach', { caseId: 'demo' })).status).toBe(409);
  const { items } = (await (await call('cl', '/documents/d9/history')).json()) as { items: { title: string; who: string | null }[] };
  expect(items.at(-1)).toMatchObject({ title: 'Rattaché au dossier' });
});
it('puts a document in the trash, gives it back, and keeps a proof (17/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = await screen.findByRole('region', { name: 'Liste des documents' });
  // A letter sent by registered post is a proof: no button, the reason instead.
  await userEvent.click(await within(list).findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Relance n°2 – Bâtiplus SAS\.pdf/ }));
  const aside = within(screen.getByRole('complementary', { name: 'Aperçu du document' }));
  expect(aside.queryByRole('button', { name: 'Supprimer' })).toBeNull();
  expect(aside.getByText(/Ne peut pas être supprimé : le document sert de preuve/)).toBeVisible();
  await close();
  await userEvent.click(within(list).getByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Échéancier 4 mois – SCI Les Tilleuls\.pdf/ }));
  await userEvent.click(within(screen.getByRole('complementary', { name: 'Aperçu du document' })).getByRole('button', { name: 'Supprimer' }));
  const dialog = await inDialog();
  expect(dialog.getByText(/pendant 30 jours/)).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Supprimer' }));
  expect(await screen.findByText('Document supprimé, gardé dans la corbeille.')).toBeVisible();
  await waitFor(() =>
    expect(within(list).queryByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Échéancier 4 mois – SCI Les Tilleuls\.pdf/ })).toBeNull(),
  );
  // « Corbeille »: the document, who put it there, the day it is erased; « Restaurer » puts it back.
  await userEvent.click(screen.getByRole('button', { name: 'Corbeille' }));
  const trash = within(await screen.findByRole('table', { name: 'Documents dans la corbeille' }));
  expect(await trash.findByText('Échéancier 4 mois – SCI Les Tilleuls.pdf')).toBeVisible();
  expect(trash.getByText('Camille Laurent')).toBeVisible();
  await userEvent.click(trash.getByRole('button', { name: 'Restaurer « Échéancier 4 mois – SCI Les Tilleuls.pdf »' }));
  expect(await screen.findByText('La corbeille est vide')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /^Tous les documents/ }));
  expect(await screen.findByRole('button', { name: /^(?!Aperçu de |Télécharger |Supprimer ).*Échéancier 4 mois – SCI Les Tilleuls\.pdf/ })).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});
it('deletes from the line, once confirmed; a proof says why it stays (23/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = within(await screen.findByRole('region', { name: 'Liste des documents' }));
  const proof = (await list.findAllByRole('button', { name: /^Supprimer .*Relance n°2 – Bâtiplus SAS\.pdf/ }))[0]!;
  expect(proof).toBeDisabled();
  await userEvent.click(list.getByRole('button', { name: 'Supprimer Échéancier 4 mois – SCI Les Tilleuls.pdf' }));
  const dialog = await inDialog();
  expect(dialog.getByText('Échéancier 4 mois – SCI Les Tilleuls.pdf')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Supprimer' }));
  expect(await screen.findByText('Document supprimé, gardé dans la corbeille.')).toBeVisible();
  await waitFor(() => expect(list.queryByRole('button', { name: 'Supprimer Échéancier 4 mois – SCI Les Tilleuls.pdf' })).toBeNull());
  // « Annuler » puts it back at once.
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(await list.findByRole('button', { name: 'Supprimer Échéancier 4 mois – SCI Les Tilleuls.pdf' })).toBeEnabled();
});
it('never shows the trash to a claims officer', async () => {
  openAs('hb', '/documents');
  await screen.findByRole('region', { name: 'Liste des documents' });
  expect(screen.queryByRole('button', { name: 'Corbeille' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Supprimer/ })).toBeNull();
});
it('previews from the line and opens the case from the debtor (22/12/2026)', async () => {
  openAs('cl', '/documents');
  const list = within(await screen.findByRole('region', { name: 'Liste des documents' }));
  expect((await list.findAllByRole('link', { name: 'Bâtiplus SAS' }))[0]).toHaveAttribute('href', expect.stringMatching(/^\/debiteurs\//u));
  expect(list.getByRole('button', { name: 'Aperçu de BL-2026-10-02 (contestation).pdf' })).toBeEnabled();
  // A Word file has no preview: it is saved at once.
  expect(list.getByRole('button', { name: 'Télécharger Proposition d’échéancier – Bâtiplus SAS.docx' })).toBeEnabled();
});
it('writes to the debtor of the case one comes from (26/12/2026)', async () => {
  openAs('cl', '/documents/rediger?dossier=helio');
  expect(within(await screen.findByLabelText('Destinataire choisi')).getByText('Adressé à')).toBeVisible();
  expect(screen.queryByRole('searchbox', { name: 'Rechercher un débiteur' })).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/ }));
  expect(within(screen.getByRole('region', { name: 'Envoi du courrier' })).getByText(/Relance amiable · Groupe Hélio/)).toBeVisible();
});
it('puts nobody in the place of a debtor the list does not hold', async () => {
  openAs('cl', '/documents/rediger?dossier=ancien');
  expect(await screen.findByText(/n’a pas été trouvé parmi vos dossiers/)).toBeVisible();
  expect(screen.queryByRole('button', { pressed: true, name: /Bâtiplus SAS/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Générer' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: /Bâtiplus SAS/ }));
  expect(screen.queryByText(/n’a pas été trouvé parmi vos dossiers/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Générer et envoyer' })).toBeEnabled();
});
it('goes from one document to the next with the arrows, and opens it with Entrée', async () => {
  openAs('cl', '/documents');
  const list = within(await screen.findByRole('table', { name: 'Documents' }));
  const rows = () => list.getAllByRole('button').filter((item) => item.dataset.document);
  await waitFor(() => expect(rows().length).toBeGreaterThan(2));
  rows()[0]!.focus();
  await userEvent.keyboard('{ArrowDown}');
  expect(rows()[1]).toHaveFocus();
  await userEvent.keyboard('{End}');
  expect(rows().at(-1)).toHaveFocus();
  await userEvent.keyboard('{Home}{ArrowUp}');
  expect(rows()[0]).toHaveFocus();
  expect(screen.queryByRole('complementary', { name: 'Aperçu du document' })).toBeNull();
  await userEvent.keyboard('{Enter}');
  expect(await screen.findByRole('complementary', { name: 'Aperçu du document' })).toBeVisible();
});
it('takes a file dropped anywhere on the page, once', async () => {
  openAs('cl', '/documents');
  const title = await screen.findByRole('heading', { name: 'Bibliothèque', level: 1 });
  const file = new File(['%PDF-1.4'], 'facture.pdf', { type: 'application/pdf' });
  const carried = { dataTransfer: { files: [file], types: ['Files'] } };
  fireEvent.dragOver(title, carried);
  expect(screen.getByText('Relâchez pour ajouter les fichiers')).toBeInTheDocument();
  fireEvent.drop(title, carried);
  expect(screen.queryByText('Relâchez pour ajouter les fichiers')).toBeNull();
  expect(await screen.findByRole('button', { name: 'Importer (1)' })).toBeVisible();
  // Over the zone, the zone receives it: never twice.
  const second = new File(['%PDF-1.4 b'], 'facture-2.pdf', { type: 'application/pdf' });
  fireEvent.drop(screen.getByText('Déposez vos fichiers ici'), {
    dataTransfer: { files: [second], items: [{ kind: 'file', type: second.type, getAsFile: () => second }], types: ['Files'] },
  });
  expect(await screen.findByRole('button', { name: 'Importer (2)' })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('opens a document with the program of the computer and the menu of the system, in the desktop application (26/12/2026)', async () => {
  const opened: string[] = [];
  const menus: MenuEntry[][] = [];
  let choice = 'open';
  setNativeHost({
    send: (path, init) => fetch(`/api${path}`, init),
    identifier: () => null,
    openFile: async (_blob, name) => void opened.push(name),
    menu: async (entries) => {
      menus.push(entries);
      return choice;
    },
  } as Partial<NativeHost> as NativeHost);
  try {
    openAs('cl', '/documents');
    const list = within(await screen.findByRole('table', { name: 'Documents' }));
    await waitFor(() => expect(list.getAllByRole('row').length).toBeGreaterThan(2));
    const line = list.getAllByRole('row').find((row) =>
      within(row)
        .queryByRole('button', { name: /^Télécharger/ })
        ?.matches(':enabled'),
    )!;
    const document = within(line)
      .getAllByRole('button')
      .find((item) => item.dataset.document)!;
    fireEvent.contextMenu(within(line).getAllByRole('cell').at(-2)!);
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(menus[0]!.map((entry) => entry.label).filter(Boolean)).toEqual(expect.arrayContaining(['Ouvrir', 'Télécharger', 'Voir le dossier du débiteur']));
    expect(document).toHaveAttribute('aria-pressed', 'true');
    await userEvent.dblClick(document);
    await waitFor(() => expect(opened).toHaveLength(2));
    document.focus();
    await userEvent.keyboard('{Control>}o{/Control}');
    await waitFor(() => expect(opened).toHaveLength(3));
    // On its buttons, a double click opens nothing.
    choice = 'none';
    await userEvent.dblClick(list.getAllByRole('columnheader')[0]!);
    expect(opened).toHaveLength(3);
    expect(within(screen.getByRole('complementary', { name: 'Aperçu du document' })).getByRole('button', { name: 'Ouvrir' })).toBeEnabled();
  } finally {
    setNativeHost(null);
  }
});
it('keeps the browser its own menu, and no « Ouvrir »', async () => {
  openAs('cl', '/documents');
  const list = within(await screen.findByRole('table', { name: 'Documents' }));
  await waitFor(() => expect(list.getAllByRole('row').length).toBeGreaterThan(2));
  expect(fireEvent.contextMenu(list.getAllByRole('cell')[1]!)).toBe(true);
  expect(screen.queryByRole('button', { name: 'Ouvrir' })).toBeNull();
});
