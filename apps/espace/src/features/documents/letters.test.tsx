import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { axeViolations, wholeText } from '../../../../../packages/ui/src/testing';
import { resetCases } from '../../mocks/routes/cases';
import { resetLetterImports, setLetterImportRun } from '../../mocks/routes/letterImports';
import { call, mockApi, openAs, showStatistics } from '../../testing';

mockApi();
// The viewer draws on a canvas jsdom has not: a stand-in keeps the file it was given.
const viewer = vi.hoisted(() => ({ opened: [] as Uint8Array[] }));
vi.mock('@legarec/ui/VisionneuseMoteur.tsx', () => ({
  default: ({ bytes, name }: { bytes?: Uint8Array; name: string }) => {
    if (bytes) viewer.opened.push(bytes);
    return <div role="region" aria-label={name} />;
  },
}));
afterEach(() => {
  viewer.opened.length = 0;
  resetLetterImports();
  resetCases();
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
/** The tabs of the page: the letters sent, and those imported that wait for their case. */
const section = async (name: RegExp) =>
  userEvent.click(within(await screen.findByRole('tablist', { name: 'Sections des courriers' })).getByRole('tab', { name }));
const pending = () => screen.findByRole('list', { name: 'Courriers importés à rattacher' });

/** « Importer depuis MySendingBox », as the manager: the recap of the confirmation, then what the import found. */
async function importAs(account: string) {
  openAs(account, '/documents/courriers');
  await userEvent.click(await screen.findByRole('button', { name: 'Importer' }));
  expect(screen.getByRole('textbox', { name: /Depuis le/ })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Importer…' }));
  const dialog = await inDialog();
  expect(dialog.getByText('Envoyés en production seulement : courriers simples et LRAR')).toBeVisible();
  expect(dialog.getByText('Jamais repris : ni ceux envoyés par Legarec, ni ceux déjà importés')).toBeVisible();
  expect(dialog.getByText('Clé de production de MySendingBox (Paramètres techniques › Secrets)')).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Importer' }));
  expect(await screen.findByText(/Import demandé/)).toBeVisible();
}

it('imports the letters sent outside Legarec after a confirmation, and matches by itself the one of a single case', async () => {
  await importAs('cl');
  expect(await screen.findByRole('heading', { name: 'Courriers importés à rattacher (2)' })).toBeVisible();
  // Where it stands: what it read, what was new, what joined its case by itself.
  expect(screen.getByText('Dernier import')).toBeVisible();
  expect(
    screen.getByText(
      /^Le \d{2}\/\d{2}\/\d{4} à \d{2}:\d{2} : 3 courriers lus depuis le \d{2}\/\d{2}\/\d{4}, dont 3 nouveaux : 1 rattaché seul à son dossier, 2 à rattacher ci-dessous\.$/u,
    ),
  ).toBeVisible();
  const waiting = within(await pending());
  expect(waiting.getByText('Ets Valmont')).toBeVisible();
  expect(waiting.getByText('8 avenue Jean Jaurès, 69007 Lyon')).toBeVisible();
  expect(waiting.getByText('Société Nouvelle de Transports')).toBeVisible();
  // The number La Poste tracks it by, as plain text: never a call link of the click-to-call extension (14/12/2026).
  const number = waiting.getByText('1A09876543210');
  expect(number.tagName).toBe('CODE');
  expect(number.parentElement!.textContent).toBe('Envoyé le 22/09/2026 · distribué le 25/09/2026 · N° de suivi 1A09876543210 · courrier simulé');
  // Apart from the letters sent, whose list and filters are on the other tab.
  expect(screen.getByRole('tab', { name: /^À rattacher\s*2$/u })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByRole('table', { name: 'Courriers envoyés' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Exporter' })).toBeNull();
  expect(await axeViolations(document.body)).toEqual([]);
  await section(/^Envoyés/u);
  expect(screen.queryByRole('heading', { name: /Courriers importés à rattacher/ })).toBeNull();
  // Bâtiplus SAS, alone of its name at that postal code: in the list, with its badge and « Dissocier ».
  const row = (await screen.findByRole('button', { name: /Dissocier du dossier Bâtiplus SAS/ })).closest('tr')!;
  expect(within(row).getByText('Importé')).toBeVisible();
  expect(within(row).getByText('Courrier recommandé importé de MySendingBox')).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('matches a letter with a case proposed, after a confirmation, and ignores another until « Annuler »', async () => {
  await importAs('cl');
  const waiting = within(await pending());
  await userEvent.click(waiting.getByRole('button', { name: 'Rattacher à un dossier : courrier à Ets Valmont du 04/11/2026' }));
  const proposed = within(await screen.findByRole('list', { name: 'Dossiers proposés' }));
  await userEvent.click(proposed.getAllByRole('button')[0]!);
  const dialog = await inDialog();
  expect(dialog.getByText('Courrier simple du 04/11/2026')).toBeVisible();
  expect(dialog.getByText('Ets Valmont · 69007 Lyon')).toBeVisible();
  expect(dialog.getByText(wholeText('Garage Valmont · SIRET 193 786 571 00094'))).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Rattacher' }));
  expect(await screen.findByText('Courrier rattaché au dossier Garage Valmont.')).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Courriers importés à rattacher (1)' })).toBeVisible();
  await section(/^Envoyés/u);
  expect(await screen.findByRole('button', { name: /Dissocier du dossier Garage Valmont/ })).toBeVisible();
  await section(/^À rattacher/u);
  // « Ignorer », then « Annuler »: back among those to match.
  await userEvent.click(screen.getByRole('button', { name: 'Ignorer : courrier à Société Nouvelle de Transports du 22/09/2026' }));
  expect(await screen.findByText('Courrier à Société Nouvelle de Transports ignoré : il n’est plus proposé.')).toBeVisible();
  expect(await screen.findByText('Aucun courrier à rattacher')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(await screen.findByRole('heading', { name: 'Courriers importés à rattacher (1)' })).toBeVisible();
});

it('finds another case one acts on, and dissociates a letter until « Annuler »', async () => {
  await importAs('cl');
  const waiting = within(await pending());
  await userEvent.click(waiting.getByRole('button', { name: 'Rattacher à un dossier : courrier à Société Nouvelle de Transports du 22/09/2026' }));
  expect(await screen.findByText('Aucun de vos dossiers n’a ce code postal : cherchez le dossier.')).toBeVisible();
  await userEvent.type(screen.getByRole('searchbox', { name: /Autre dossier/ }), 'Nordis');
  const found = within(await screen.findByRole('list', { name: 'Dossiers trouvés' }));
  await userEvent.click(found.getByRole('button', { name: /Rattacher au dossier Nordis Logistique/ }));
  await userEvent.click((await inDialog()).getByRole('button', { name: 'Rattacher' }));
  expect(await screen.findByText('Courrier rattaché au dossier Nordis Logistique.')).toBeVisible();
  // « Dissocier », then « Annuler »: matched again with the same case.
  await section(/^Envoyés/u);
  await userEvent.click(await screen.findByRole('button', { name: /Dissocier du dossier Nordis Logistique/ }));
  expect(await screen.findByText('Courrier dissocié du dossier Nordis Logistique : il attend de nouveau d’être rattaché.')).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('button', { name: /Dissocier du dossier Nordis Logistique/ })).toBeNull());
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(await screen.findByRole('button', { name: /Dissocier du dossier Nordis Logistique/ })).toBeVisible();
});

it('sums up the letters of the period in key figures, which are not buttons; the filter « Statut » filters (14/12/2026)', async () => {
  openAs('cl', '/documents/courriers');
  await showStatistics();
  const figures = within(await screen.findByRole('region', { name: 'Courriers de la période' }));
  const table = () => within(screen.getByRole('table', { name: 'Courriers envoyés' }));
  expect(await figures.findByText(wholeText(/^Courriers\s*2\s*90 derniers jours$/u))).toBeVisible();
  expect(figures.getByText(wholeText(/^En cours d’acheminement\s*1/u))).toBeVisible();
  expect(figures.getByText(wholeText(/^Distribués\s*1\s*dont 1 avec accusé de réception$/u))).toBeVisible();
  expect(figures.getByText(wholeText(/^À vérifier\s*0\s*non distribués, incertains ou en erreur$/u))).toBeVisible();
  expect(figures.queryAllByRole('button')).toEqual([]);
  // « En cours d'acheminement » from the filter: the letter sent, without the one whose acknowledgment came back.
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Statut' }), 'ON_THE_WAY');
  await waitFor(() => expect(table().queryByText('Accusé de réception reçu')).toBeNull());
  expect(table().getByText('Envoyé')).toBeVisible();
  // The same figures whatever the filter.
  expect(figures.getByText(wholeText(/^Courriers\s*2/u))).toBeVisible();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('opens the signed acknowledgment of a registered letter in a window, to copy its link or download it (19/12/2026)', async () => {
  const saved: string[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:acknowledgment');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  try {
    openAs('cl', '/documents/courriers');
    const opener = await screen.findByRole('button', { name: /^Voir l’accusé de réception : courrier à Bâtiplus SAS du 15\/09\/2026$/u });
    expect(opener).toHaveAttribute('aria-haspopup', 'dialog');
    await user.click(opener);
    const dialog = within(await screen.findByRole('dialog', { name: /^Accusé de réception · LGR-/u }));
    // The proof itself, read once: the PDF given by the API, drawn by the viewer.
    expect(await dialog.findByRole('region', { name: 'Accusé de réception signé' })).toBeVisible();
    expect(viewer.opened).toHaveLength(1);
    // « Copier le lien »: the page of the espace that opens it, by its opaque id alone.
    await user.click(dialog.getByRole('button', { name: 'Copier le lien' }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/documents/courriers?accuse=ar-0142`);
    expect(await screen.findByText(/^Lien copié\./u)).toBeVisible();
    // « Télécharger »: the very file shown, under a neutral name.
    await user.click(dialog.getByRole('button', { name: 'Télécharger' }));
    expect(saved).toEqual(['accuse-de-reception.pdf']);
    expect(await axeViolations(document.body)).toEqual([]);
    // Escape closes it, and the focus goes back to the button that opened it.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  } finally {
    vi.restoreAllMocks();
  }
});

it('opens the acknowledgment the copied link names, and says when it cannot be read', async () => {
  openAs('cl', '/documents/courriers?accuse=ar-0142');
  const dialog = within(await screen.findByRole('dialog', { name: /^Accusé de réception/u }));
  expect(await dialog.findByRole('region', { name: 'Accusé de réception signé' })).toBeVisible();
  await userEvent.click(dialog.getByRole('button', { name: 'Fermer' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Another one, or one of a case the account does not read: the API answers 404, and nothing of it is shown.
  openAs('cl', '/documents/courriers?accuse=inconnu');
  expect(await screen.findByText('Accusé de réception introuvable')).toBeVisible();
});

const RUN = { since: '13/12/2025', askedAt: '13/12/2026 à 23:05', finishedAt: null, read: 0, added: 0, matched: 0, earlier: 0, failure: null };

it('says an import is running, with what it read so far, and waits for it before another one', async () => {
  setLetterImportRun({ ...RUN, state: 'RUNNING', read: 42 });
  openAs('cl', '/documents/courriers');
  expect(await screen.findByText('Import en cours')).toBeVisible();
  expect(screen.getByText('Courriers envoyés depuis le 13/12/2025, demandé le 13/12/2026 à 23:05 : 42 courriers lus pour l’instant.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Importer' }));
  expect(screen.getByText('Un import est en cours : attendez qu’il se termine.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Importer…' })).toBeDisabled();
  expect(await axeViolations(document.body)).toEqual([]);
});

it('says why the last import failed, with the way to Secrets et clés for whoever may open them, and one that stalled', async () => {
  setLetterImportRun({ ...RUN, state: 'FAILED', finishedAt: '13/12/2026 à 23:05', failure: 'NO_PROVIDER_KEY' });
  openAs('ad', '/documents/courriers');
  const failed = (await screen.findByText('L’import du 13/12/2026 à 23:05 n’a pas abouti')).closest<HTMLElement>('[role="alert"]')!;
  expect(
    within(failed).getByText(
      'La clé de production de MySendingBox n’est pas saisie : le Directeur ou le Développeur l’ajoute dans Paramètres techniques › Secrets, puis relancez l’import.',
    ),
  ).toBeVisible();
  expect(within(failed).getByRole('link', { name: 'Ouvrir Secrets et clés' })).toHaveAttribute('href', '/parametres/techniques/secrets');
  expect(await axeViolations(document.body)).toEqual([]);
});

it('gives the manager what to ask, without a way to Secrets she may not open, and says an import stalled', async () => {
  setLetterImportRun({ ...RUN, state: 'FAILED', finishedAt: '13/12/2026 à 23:05', failure: 'PROVIDER_KEY_REFUSED' });
  const refused = openAs('cl', '/documents/courriers');
  expect(await screen.findByText(/^MySendingBox a refusé la clé de production/u)).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Ouvrir Secrets et clés' })).toBeNull();
  refused.unmount();
  setLetterImportRun({ ...RUN, state: 'STALLED', read: 12 });
  openAs('cl', '/documents/courriers');
  expect(await screen.findByText('L’import ne s’est pas terminé')).toBeVisible();
  expect(screen.getByText('Demandé le 13/12/2026 à 23:05, il s’est arrêté en route : relancez-le. Les courriers déjà lus restent.')).toBeVisible();
});

it('offers neither the import nor the letters to match to a claims officer, and the Director acts on his cases only', async () => {
  await call('cl', '/letters/imports', { since: '2026-01-01' });
  openAs('hb', '/documents/courriers');
  expect(await screen.findByRole('heading', { name: 'Courriers envoyés' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Importer' })).toBeNull();
  expect(screen.queryByRole('tab', { name: /^À rattacher/u })).toBeNull();
  expect(screen.queryByRole('heading', { name: /Courriers importés à rattacher/ })).toBeNull();
  expect((await call('hb', '/letters/imports')).status).toBe(403);
  // The Director reads the letter matched with a case of the manager, without « Dissocier ».
  const { items } = (await (await call('ad', '/cases/exchanges?channel=POSTAL', { query: '' })).json()) as {
    items: { imported?: boolean; importId?: string }[];
  };
  expect(items.filter((item) => item.imported)).toEqual([expect.not.objectContaining({ importId: expect.anything() })]);
  const [waiting] = ((await (await call('ad', '/letters/imports')).json()) as { items: { id: string }[] }).items;
  expect((await call('ad', `/letters/imports/${waiting!.id}`, { caseId: 'demo' }, 'PUT')).status).toBe(403);
});
