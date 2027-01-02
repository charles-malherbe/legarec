import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { legalNoticeOf } from '@legarec/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Alerte,
  Avatar,
  Badge,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampCases,
  DepotFichiers,
  EditeurTexte,
  Embleme,
  EtatListe,
  Icone,
  Indicateur,
  Interrupteur,
  LigneChiffres,
  keptOf,
  Onglets,
  PageConnexion,
  PageLegale,
  PageHeader,
  Pagination,
  PiedDePage,
  PortailContext,
  Progression,
  RechercheUnique,
  Reglage,
  Statut,
  Sidebar,
  SuggestionIA,
  Tableau,
  Toolbar,
  Tuile,
  useConfirm,
  useToast,
  type SidebarCreditor,
  type SidebarProps,
} from './index';
import { axeViolations, renderUi } from './testing';

const noop = () => {};

it('has no axe violation across the library', async () => {
  const { container } = renderUi(
    <main>
      <PageHeader
        title="Débiteurs"
        description="Tous les dossiers"
        stats={[{ label: 'Encours', value: '48 200 €', sub: 'Détail' }]}
        actions={[{ label: 'Nouveau', primary: true, kbd: 'N', onPress: noop }]}
        status={{ label: 'Synchronisé', tone: 'success' }}
      />
      <Toolbar
        tabs={[{ label: 'Tous', count: 24, selected: true, pick: noop }]}
        filters={[{ label: 'Statut', value: 'Tous', options: ['Tous'], onChange: noop }]}
        views={[{ label: 'Liste', selected: true, pick: noop }]}
        period={{ label: 'Novembre 2026', prev: noop, next: noop, today: noop }}
        scope={{ name: 'Médiatel', onReset: noop }}
        note="Note"
      />
      <Badge label="Litige" tone="violet" dot icon="alert" /> <Statut label="Actif" tone="success" pulse /> <Avatar title="Camille Laurent" presence="dispo" />{' '}
      <Embleme /> <Icone icon="euro" label="Euro" />
      <Bouton label="Enregistrer" onPress={noop} /> <Bouton label="Chercher" icon="search" iconOnly onPress={noop} />{' '}
      <Bouton label="Voir" href="/x" variant="link" />
      <Champ label="Adresse" value="" error="Adresse invalide" onChange={noop} />{' '}
      <Champ label="Type" type="select" value="a" options={['a', 'b']} onChange={noop} />{' '}
      <Champ label="Note" type="textarea" value="" help="Aide" onChange={noop} />
      <Interrupteur label="Activer" checked onToggle={noop} /> <Interrupteur label="Imposé" checked locked />{' '}
      <Case label="Accepter" checked description="Texte" onToggle={noop} />
      <Reglage label="Relances" description="Texte" checked onToggle={noop} first /> <Reglage label="Nom" kind="text" value="x" onChange={noop} />
      <Onglets
        items={[
          { label: 'A', selected: true, pick: noop },
          { label: 'B', selected: false, pick: noop },
        ]}
        variant="underline"
        label="Sections"
      />
      <Carte title="Carte" footer="Pied">
        Contenu
      </Carte>{' '}
      <Tuile title="Comptes" description="Texte" status="Actif" href="/y" />
      <Alerte title="Titre" text="Texte" onDismiss={noop} /> <Progression value={40} showValue /> <Indicateur label="Total" value="4" />
      <EtatListe kind="loading" /> <EtatListe kind="error" onAction={noop} /> <Pagination total={248} page={2} size={25} onPage={noop} onSize={noop} />
      <Tableau
        caption="Débiteurs"
        columns={[{ key: 'n', label: 'Nom', value: (row: { id: string }) => row.id, sortValue: (row) => row.id }]}
        rows={[{ id: 'a' }]}
        rowId={(row) => row.id}
        selection={{ selected: [], onChange: noop }}
      />
      <SuggestionIA title="Synthèse" facts={[{ k: 'Montant', v: '1 €' }]} onApply={noop} onIgnore={noop} /> <PiedDePage />
    </main>,
  );
  expect(await axeViolations(container)).toEqual([]);
});

describe('Bouton', () => {
  it('does not fire while loading or disabled', async () => {
    const press = vi.fn();
    renderUi(
      <>
        <Bouton label="A" loading onPress={press} />
        <Bouton label="B" disabled onPress={press} />
      </>,
    );
    for (const button of screen.getAllByRole('button')) await userEvent.click(button);
    expect(press).not.toHaveBeenCalled();
  });
  it('keeps a part to come reachable: greyed, described, and saying why instead of acting', async () => {
    const press = vi.fn();
    const { container } = renderUi(
      <main>
        <Bouton label="Exporter" soon onPress={press} />
        <Bouton label="Envoyer" variant="secondary" disabled soon="l’envoi n’est pas encore relié à l’espace." onPress={press} />
        <Bouton label="Appeler" href="/appels" soon="la téléphonie n’est pas encore reliée à l’espace." />
        <Tuile title="Boîtes e-mail" href="/boites" soon />
      </main>,
    );
    const exporter = screen.getByRole('button', { name: 'Exporter' });
    expect(exporter).toHaveAccessibleDescription('Bientôt disponible.');
    expect(exporter).toHaveAttribute('title', 'Bientôt disponible.');
    // Never disabled: it is reached with the keyboard, and pressed.
    const send = screen.getByRole('button', { name: 'Envoyer' });
    expect(send).toBeEnabled();
    send.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Bientôt disponible : l’envoi n’est pas encore relié à l’espace.', { selector: '[role="status"] span' })).toBeVisible();
    expect(press).not.toHaveBeenCalled();
    // A link still leads to its page.
    const call = screen.getByRole('link', { name: 'Appeler' });
    expect(call).toHaveAttribute('href', '/appels');
    expect(call).toHaveAccessibleDescription('Bientôt disponible : la téléphonie n’est pas encore reliée à l’espace.');
    expect(screen.getByRole('link', { name: /Boîtes e-mail/ })).toHaveTextContent('Bientôt');
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Champ', () => {
  it('links label, help and error', () => {
    renderUi(<Champ label="E-mail" value="" help="Aide" error="Adresse invalide" onChange={noop} />);
    const input = screen.getByLabelText('E-mail');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Adresse invalide');
  });
  it('draws its action inside the field, after it in the tab order', async () => {
    const show = vi.fn();
    renderUi(
      <Champ label="Mot de passe" type="password" value="" onChange={noop} action={<Bouton variant="ghost" size="sm" label="Afficher" onPress={show} />} />,
    );
    const input = screen.getByLabelText('Mot de passe');
    const button = screen.getByRole('button', { name: 'Afficher' });
    expect(input).toHaveAttribute('data-action');
    expect(input.closest('.row')).toContainElement(button);
    input.focus();
    await userEvent.tab();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(show).toHaveBeenCalledOnce();
  });
});

describe('ChampCases', () => {
  function Reference({ initial = '' }: { initial?: string }) {
    const [value, setValue] = useState(initial);
    return <ChampCases label="Référence" motif={['LGR-202', 1, '-', 5]} accept="digits" value={value} help="Sur le courrier" onChange={setValue} />;
  }
  const all = () => screen.getAllByLabelText(/^Référence, chiffre \d sur 6$/u);
  const read = () =>
    all()
      .map((box) => (box as HTMLInputElement).value)
      .join('');
  it('keeps the printed texts out of what is pasted or typed', () => {
    expect(keptOf('lgr-2026-00181', ['LGR-202', 1, '-', 5], 'digits')).toBe('600181');
    expect(keptOf('512 334 871', [3, 3, 3], 'digits')).toBe('512334871');
    expect(keptOf('k1o x-pIm', [4], 'letters')).toBe('KXPM');
  });
  it('moves to the next box, goes back with Retour arrière and fills every box from a paste', async () => {
    renderUi(<Reference />);
    expect(screen.getByRole('group', { name: 'Référence' })).toHaveAccessibleDescription('Sur le courrier');
    await userEvent.type(all()[0]!, '6x00');
    expect(read()).toBe('600');
    expect(all()[3]).toHaveFocus();
    await userEvent.keyboard('{Backspace}');
    expect(read()).toBe('60');
    expect(all()[2]).toHaveFocus();
    await userEvent.click(all()[0]!);
    await userEvent.paste('LGR-2027-12345');
    expect(read()).toBe('712345');
  });
  it('shows the printed texts one fixed box per character, never focused', () => {
    renderUi(<ChampCases label="Dossier" motif={['LGR-', 4, '-', 5]} accept="digits" value="2026" printedBoxes onChange={noop} />);
    const group = screen.getByRole('group', { name: 'Dossier' });
    expect(within(group).getAllByRole('textbox')).toHaveLength(9);
    expect(group).toHaveTextContent('LGR--');
    expect(screen.getAllByLabelText(/^Dossier, chiffre \d sur 9$/u)[3]).toHaveValue('6');
  });
  it('draws a SIREN as three groups of three boxes, typed and pasted as one number', async () => {
    function Siren() {
      const [value, setValue] = useState('');
      return <ChampCases label="SIREN" motif={[3, 3, 3]} accept="digits" value={value} help="9 chiffres" groups centered onChange={setValue} />;
    }
    renderUi(<Siren />);
    const group = screen.getByRole('group', { name: 'SIREN' });
    expect(group).toHaveAttribute('data-groups');
    expect(group.parentElement).toHaveAttribute('data-centered');
    expect(Array.from(group.children, (run) => run.querySelectorAll('input').length)).toEqual([3, 3, 3]);
    const boxes = () => screen.getAllByLabelText(/^SIREN, chiffre \d sur 9$/u);
    const read = () =>
      boxes()
        .map((box) => (box as HTMLInputElement).value)
        .join('');
    await userEvent.type(boxes()[0]!, '5123');
    expect(read()).toBe('5123');
    expect(boxes()[4]).toHaveFocus();
    await userEvent.keyboard('{Backspace}');
    expect(boxes()[3]).toHaveFocus();
    await userEvent.click(boxes()[0]!);
    await userEvent.paste('512 334 871');
    expect(read()).toBe('512334871');
    await userEvent.click(boxes()[0]!);
    await userEvent.paste('732829320');
    expect(read()).toBe('732829320');
  });
  it('keeps one run of boxes without the wider space when not grouped', () => {
    renderUi(<ChampCases label="SIREN" motif={[3, 3, 3]} accept="digits" value="" onChange={noop} />);
    expect(screen.getByRole('group', { name: 'SIREN' })).not.toHaveAttribute('data-groups');
  });
  it('has no accessibility violation', async () => {
    const { container } = renderUi(<Reference initial="6" />);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Champ, password', () => {
  it('says that Caps Lock is on while typing a password, and announces it', async () => {
    renderUi(<Champ label="Mot de passe" type="password" value="" onChange={noop} />);
    const input = screen.getByLabelText('Mot de passe');
    const status = document.getElementById(`${input.id}-caps`);
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toBeEmptyDOMElement();
    // One keyboard for the whole test: Caps Lock stays on between two calls, as on a real one.
    const user = userEvent.setup();
    await user.click(input);
    await user.keyboard('{CapsLock}a');
    expect(status).toHaveTextContent('Majuscules activées');
    expect(input.getAttribute('aria-describedby')).toContain(`${input.id}-caps`);
    await user.keyboard('{CapsLock}b');
    expect(status).toBeEmptyDOMElement();
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('keeps the warning off the other fields', () => {
    renderUi(<Champ label="Nom" value="" onChange={noop} />);
    expect(document.getElementById(`${screen.getByLabelText('Nom').id}-caps`)).toBeNull();
  });
});

describe('PageLegale', () => {
  const notice = (answer: () => Response, path?: string) => {
    const asked = vi.fn((_url: string) => Promise.resolve(answer()));
    vi.stubGlobal('fetch', asked);
    return {
      asked,
      ...renderUi(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <PageLegale page="mentions" noticePath={path} />
        </QueryClientProvider>,
      ),
    };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('says who publishes the site from the settings of the firm, and keeps between brackets what is missing', async () => {
    const { container, asked } = notice(
      () =>
        Response.json(
          legalNoticeOf({
            name: 'EXEMPLE',
            legalForm: 'SARL au capital de [MONTANT DU CAPITAL] €',
            address: '1 rue de l’Exemple, 75001 Paris',
            siren: '732829320',
            rcs: 'RCS Paris 732 829 320',
            vat: 'FR44732829320',
            publisher: 'Camille Exemple, gérant',
            host: '[NOM DE L’HÉBERGEUR]',
          }),
        ),
      '/debtor/legal-notice',
    );
    expect(await screen.findByText('Camille Exemple, gérant.')).toBeVisible();
    expect(asked.mock.calls[0]?.[0]).toMatch(/\/debtor\/legal-notice$/u);
    const text = container.textContent;
    expect(text).toContain('EXEMPLE, SARL au capital de [MONTANT DU CAPITAL] €, cabinet de recouvrement amiable');
    expect(text).toContain('Siège : 1 rue de l’Exemple, 75001 Paris. SIREN : 732 829 320. RCS Paris 732 829 320. TVA intracommunautaire : FR 44 732 829 320.');
    expect(text).toContain('[NOM DE L’HÉBERGEUR], [ADRESSE DE L’HÉBERGEUR]. Téléphone : [TÉLÉPHONE DE L’HÉBERGEUR].');
    // Out of reach of the click-to-call extension of the firm.
    expect(container.querySelectorAll('code')).toHaveLength(3);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('says so when the notice cannot be read, instead of an empty one', async () => {
    notice(() => Response.json({ code: 'UNAVAILABLE' }, { status: 503 }));
    expect(await screen.findByText(/Ces informations ne peuvent pas être affichées pour le moment/u)).toBeVisible();
    expect(screen.queryByText(/\[SIREN\]/u)).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Activité' })).toBeVisible();
  });

  it('credits the maker of the sites on « Mentions légales » only (26/12/2026)', () => {
    const { unmount } = notice(() => Response.json(legalNoticeOf({})));
    expect(screen.getByText(/^© \d{4} Tous droits réservés\. Application web réalisée par Charles MALHERBE$/)).toBeVisible();
    // No link while the address does not answer.
    expect(screen.queryByRole('link', { name: 'Charles MALHERBE' })).toBeNull();
    unmount();
    renderUi(<PageLegale page="cookies" />);
    expect(screen.queryByText(/Charles MALHERBE/)).toBeNull();
  });
  it('lays out a legal page like the sign-in help, in the frame of the sign-in pages', () => {
    renderUi(<PageLegale page="confidentialite" connexion />);
    expect(screen.getByRole('region', { name: 'Présentation' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Confidentialité (RGPD)' })).toBeVisible();
    expect(screen.getByText('Comment Legarec traite vos données personnelles, et comment exercer vos droits.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute('href', '/connexion');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((item) => item.textContent);
    expect(headings).toContain('Vos droits');
    // Completed on 07/12/2026 (proposition 30): every time of keeping, and what the providers tell of a message.
    expect(headings).toContain('Suivi des e-mails et des courriers');
    expect(screen.getByText(/Fichiers de créances importés mais jamais confirmés : 30 jours\./u)).toBeVisible();
    // Question 349: the sign-in to the payment space noted in the history of the cases.
    expect(headings).toContain('Consultation de l’espace de paiement');
    expect(screen.getByText(/le créancier ne la voit pas/u)).toBeVisible();
    // Question 530: the representatives of a company debtor, read in the public registers.
    expect(screen.getByText(/le nom et la qualité de ses représentants inscrits au registre, sans leur date de naissance/u)).toBeVisible();
    expect(screen.getByText(/noms des représentants : tant qu’un débiteur le porte\./u)).toBeVisible();
  });

  it('stays a page of its own without the frame, its way back to the home of the portal', () => {
    renderUi(<PageLegale page="cookies" homeHref="/acces" />);
    expect(screen.queryByRole('region', { name: 'Présentation' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Cookies' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Retour' })).toHaveAttribute('href', '/acces');
  });
});

describe('PageConnexion', () => {
  it('shows the firm by the emblem and its name, large (19/12/2026)', async () => {
    const { container } = renderUi(
      <PageConnexion>
        <h1>Connexion</h1>
      </PageConnexion>,
    );
    const intro = screen.getByRole('region', { name: 'Présentation' });
    const logo = within(intro).getByRole('img', { name: 'Legarec, cabinet de recouvrement' });
    expect(logo).toBeVisible();
    expect(logo.dataset.size).toBe('lg');
    expect(logo.querySelector('svg[data-logo]')).not.toBeNull();
    expect(logo.textContent).toBe('Legarec');
    expect(within(intro).queryByText('Cabinet de recouvrement')).toBeNull();
    // One title for the page, the one of the form: the line on the portal is not a heading.
    expect(screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)).toEqual(['Connexion']);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('leads to help that opens without an account: the sign-in help of the staff, the help of the creditors', () => {
    const { unmount } = renderUi(
      <PageConnexion>
        <h1>Connexion</h1>
      </PageConnexion>,
    );
    expect(screen.getByRole('link', { name: 'Aide à la connexion' })).toHaveAttribute('href', '/aide-connexion');
    unmount();
    renderUi(
      <PortailContext.Provider value="partenaires">
        <PageConnexion>
          <h1>Connexion</h1>
        </PageConnexion>
      </PortailContext.Provider>,
    );
    expect(screen.getByRole('link', { name: 'Aide à la connexion' })).toHaveAttribute('href', '/aide');
  });

  it('does not link the help page to itself', () => {
    renderUi(
      <PageConnexion help={false}>
        <h1>Aide à la connexion</h1>
      </PageConnexion>,
    );
    expect(screen.queryByText(/Besoin d.aide/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Aide à la connexion' })).toBeNull();
  });
});

describe('Onglets', () => {
  it('moves with the arrow keys', async () => {
    const pick = vi.fn();
    renderUi(
      <Onglets
        items={[
          { label: 'A', selected: true, pick: noop },
          { label: 'B', selected: false, pick },
        ]}
      />,
    );
    screen.getByRole('tab', { name: 'A' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(pick).toHaveBeenCalledOnce();
  });
});

describe('Tableau', () => {
  const rows = [
    { id: 'b', n: 2 },
    { id: 'a', n: 1 },
  ];
  const columns = [{ key: 'id', label: 'Nom', value: (row: (typeof rows)[number]) => row.id, sortValue: (row: (typeof rows)[number]) => row.id }];
  it('sorts and selects rows', async () => {
    const onChange = vi.fn();
    renderUi(<Tableau columns={columns} rows={rows} rowId={(row) => row.id} selection={{ selected: [], onChange }} />);
    await userEvent.click(screen.getByRole('button', { name: /Nom/ }));
    expect(
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[1]?.textContent),
    ).toEqual(['a', 'b']);
    await userEvent.click(screen.getByLabelText('Sélectionner b'));
    expect(onChange).toHaveBeenCalledWith(['b']);
  });
  it('reads a short table as cards when its box is narrow, without an inner scroll box', () => {
    const { unmount } = renderUi(<Tableau caption="Court" columns={columns} rows={rows} rowId={(row) => row.id} sticky={false} narrowCards />);
    const box = screen.getByRole('group', { name: 'Court' });
    expect(box).toHaveAttribute('data-narrow-cards', '');
    expect(box).not.toHaveAttribute('data-table-scroll');
    unmount();
    const wide = renderUi(<Tableau caption="Chargé" columns={columns} rows={rows} rowId={(row) => row.id} narrowCards="wide" />);
    expect(screen.getByRole('group', { name: 'Chargé' })).toHaveAttribute('data-narrow-cards', 'wide');
    wide.unmount();
    renderUi(<Tableau caption="Imbriqué" columns={columns} rows={rows} rowId={(row) => row.id} narrowCards="medium" />);
    expect(screen.getByRole('group', { name: 'Imbriqué' })).toHaveAttribute('data-narrow-cards', 'medium');
  });
  it('shows the requested state instead of rows', () => {
    renderUi(<Tableau columns={columns} rows={rows} rowId={(row) => row.id} state={{ kind: 'error', onAction: noop }} />);
    expect(screen.getByText('Chargement impossible')).toBeVisible();
    expect(screen.queryByText('a')).toBeNull();
  });
});

function Asker({
  run,
  ...request
}: {
  run: () => Promise<unknown>;
  details?: { k: string; v: string }[];
  reasonLabel?: string;
  typeToConfirm?: { label: string; expected: string };
}) {
  const ask = useConfirm();
  return (
    <Bouton
      label="Ouvrir"
      onPress={() => ask({ title: 'Envoyer ?', body: 'Texte', confirmLabel: 'Envoyer', details: [{ k: 'Montant', v: '1 €' }], onConfirm: run, ...request })}
    />
  );
}

describe('Confirm', () => {
  it('stands two amounts or more under each other, never a lone one (19/12/2026)', async () => {
    const lines = [
      { k: 'Créancier', v: 'Matériaux Delta' },
      { k: 'Commission HT', v: '2\u202f037.16\u00a0€' },
      { k: 'TVA 20 %', v: '407.43\u00a0€' },
      { k: 'Commentaire', v: '12 € par mois' },
    ];
    const { unmount } = renderUi(<Asker run={async () => undefined} details={lines} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    const list = (await screen.findByRole('alertdialog')).querySelector('dl')!;
    expect(list).toHaveAttribute('data-amounts');
    expect([...list.querySelectorAll('dd[data-amount]')].map((one) => one.textContent)).toEqual([lines[1]!.v, lines[2]!.v]);
    unmount();
    renderUi(<Asker run={async () => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    expect((await screen.findByRole('alertdialog')).querySelector('dl')).not.toHaveAttribute('data-amounts');
  });
  it('shows the summary, requires the reason and returns focus', async () => {
    const run = vi.fn(async () => undefined);
    renderUi(<Asker run={run} reasonLabel="Motif" />);
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('1 €')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Motif'), 'Accord reçu');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    expect(run).toHaveBeenCalledWith('Accord reçu', false);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ouvrir' })).toHaveFocus());
  });
  it('requires the exact text for irreversible actions', async () => {
    renderUi(<Asker run={async () => undefined} typeToConfirm={{ label: 'Adresse', expected: 'xx@legarec.fr' }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.type(within(dialog).getByLabelText('Adresse'), 'xx@legarec');
    expect(within(dialog).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Adresse'), '.fr');
    expect(within(dialog).getByRole('button', { name: 'Envoyer' })).toBeEnabled();
  });
  it('stays open with an error when the action fails', async () => {
    renderUi(
      <Asker
        run={async () => {
          throw new Error('500');
        }}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Rien n’a été enregistré');
  });
  it('cancels with Escape', async () => {
    const run = vi.fn(async () => undefined);
    renderUi(<Asker run={run} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    await screen.findByRole('alertdialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(run).not.toHaveBeenCalled();
  });
});

it('offers Annuler in toasts for reversible actions', async () => {
  const undo = vi.fn();
  const Show = () => {
    const toast = useToast();
    return <Bouton label="Archiver" onPress={() => toast({ message: 'Archivé', undo })} />;
  };
  renderUi(<Show />);
  await userEvent.click(screen.getByRole('button', { name: 'Archiver' }));
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(undo).toHaveBeenCalledOnce();
});

it('ignores shortcuts while typing', async () => {
  const pick = vi.fn();
  renderUi(<Toolbar tabs={[{ label: 'A', selected: false, pick }]} query="" onQuery={noop} />);
  await userEvent.type(screen.getByRole('searchbox'), '1');
  expect(pick).not.toHaveBeenCalled();
  (document.activeElement as HTMLElement).blur();
  await userEvent.keyboard('1');
  expect(pick).toHaveBeenCalledOnce();
});

it('draws no search field under « RechercheUnique », and no bar that held its field alone (28/12/2026)', () => {
  const { container } = renderUi(
    <RechercheUnique value>
      <Toolbar label="Filtrer les débiteurs" tabs={[{ label: 'Tous', selected: true, pick: noop }]} query="" onQuery={noop} />
      <Toolbar label="Recherche" placeholder="Champ, description…" query="" onQuery={noop} />
    </RechercheUnique>,
  );
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(container.querySelector('kbd')).toBeNull();
  // The tabs stay; the bar that had nothing else is not drawn at all.
  expect(screen.getAllByRole('toolbar').map((bar) => bar.getAttribute('aria-label'))).toEqual(['Filtrer les débiteurs']);
});

it('only names the creditor in the footer when it is given', () => {
  renderUi(<PiedDePage />);
  // The credit of the maker of the sites is on « Mentions légales » only (26/12/2026).
  expect(screen.queryByText(/Charles MALHERBE/)).toBeNull();
  expect(screen.queryByText(/pour le compte de/)).toBeNull();
  expect(document.body.textContent).not.toMatch(/carte/i);
  // The foot of a page leads to the firm's site (02/01/2027), like its own foot.
  expect(screen.getByRole('link', { name: 'www.legarec.fr' })).toHaveAttribute('href', 'https://www.legarec.fr');
});

describe('Sidebar', () => {
  const NAMES = [
    'Matériaux Delta',
    'Énergies Rhône',
    'Médiatel',
    'TransAlp Leasing',
    'Crédit Horizon',
    'Bâtiplus',
    'Garage Valmont',
    'Nordis Logistique',
    'Atelier Mistral',
  ];
  const creditors = (count: number): SidebarCreditor[] => [
    { id: 'all', name: 'Tous les créanciers', initials: '∗', count: 248 },
    ...NAMES.slice(0, count).map((name, index) => ({
      id: `c${index}`,
      name,
      initials: name.slice(0, 2).toUpperCase(),
      siren: `40122897${index}`,
      count: index + 1,
    })),
  ];
  const Menu = (props: Partial<SidebarProps>) => {
    const [active, setActive] = useState(props.active ?? '/');
    return (
      <>
        <h1>Page</h1>
        <button type="button" onClick={() => setActive('/relances')}>
          Aller aux relances
        </button>
        <Sidebar
          groups={[
            { id: 'pil', label: 'Pilotage', items: [{ href: '/', label: 'Tableau de bord', icon: 'dashboard' }] },
            {
              id: 'rec',
              label: 'Recouvrement',
              items: [
                { href: '/relances', label: 'Relances', icon: 'agenda' },
                { href: '/echeanciers', label: 'Échéanciers', icon: 'plan' },
              ],
            },
          ]}
          footer={[{ href: '/parametres', label: 'Paramètres', icon: 'sliders' }]}
          creditors={creditors(3)}
          creditorId="all"
          creditorsHref="/creanciers"
          onCreditor={noop}
          {...props}
          active={active}
        />
      </>
    );
  };
  const nav = () => screen.getByRole('navigation', { name: 'Navigation principale' });

  it('opens the group of the current page, and gives what the person closes or reduces to be remembered', async () => {
    const onClosedGroups = vi.fn();
    const onCollapsed = vi.fn();
    renderUi(<Menu closedGroups={['rec']} onClosedGroups={onClosedGroups} onCollapsed={onCollapsed} />);
    expect(within(nav()).getByRole('button', { name: 'Recouvrement' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(nav()).queryByRole('link', { name: 'Relances' })).toBeNull();
    // Arriving on one of its pages opens it: the menu shows where one is.
    await userEvent.click(screen.getByRole('button', { name: 'Aller aux relances' }));
    expect(within(nav()).getByRole('link', { name: 'Relances' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(within(nav()).getByRole('button', { name: 'Pilotage' }));
    expect(onClosedGroups).toHaveBeenLastCalledWith(['pil']);
    await userEvent.click(within(nav()).getByRole('button', { name: 'Réduire le menu' }));
    expect(onCollapsed).toHaveBeenLastCalledWith(true);
    expect(nav()).toHaveAttribute('data-collapsed');
    expect(within(nav()).getByRole('link', { name: 'Relances' })).toBeVisible();
  });

  it('opens as remembered, the group of the current page open whatever was kept', () => {
    const { unmount } = renderUi(<Menu active="/relances" closedGroups={['rec', 'pil']} />);
    expect(within(nav()).getByRole('link', { name: 'Relances' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav()).getByRole('button', { name: 'Pilotage' })).toHaveAttribute('aria-expanded', 'false');
    unmount();
    renderUi(<Menu collapsed />);
    expect(nav()).toHaveAttribute('data-collapsed');
    expect(within(nav()).getByRole('button', { name: 'Agrandir le menu' })).toBeVisible();
  });

  it('marks in gold only what waits for the firm, and names each page beside its icon once reduced (20/12/2026)', async () => {
    const items: SidebarProps['groups'][number]['items'] = [
      { href: '/relances', label: 'Relances', icon: 'agenda', count: 7, countTone: 'action', countLabel: 'relances aujourd’hui' },
      { href: '/appels', label: 'Appels', icon: 'phone', count: 24, countLabel: 'appels en file' },
    ];
    renderUi(<Menu groups={[{ id: 'rec', label: 'Recouvrement', items }]} />);
    // The figure is part of the name of the link, whatever its look.
    const badge = (name: RegExp) => within(nav()).getByRole('link', { name }).querySelector('[data-slot="sidebar-menu-badge"] > [data-tone]');
    expect(badge(/^Relances\s*7\s*relances aujourd’hui$/u)).toHaveAttribute('data-tone', 'action');
    expect(badge(/^Appels\s*24\s*appels en file$/u)).toBeNull();
    await userEvent.click(within(nav()).getByRole('button', { name: 'Réduire le menu' }));
    // Folded, the number stays over the icon (26/12/2026); a plain figure leaves.
    expect(within(nav()).getByRole('link', { name: 'Relances, 7 relances aujourd’hui' })).toHaveTextContent('7');
    expect(within(nav()).getByRole('link', { name: 'Appels, 24 appels en file' })).not.toHaveTextContent('24');
    // The same button, still with the focus, now unfolds.
    expect(within(nav()).getByRole('button', { name: 'Agrandir le menu' })).toHaveFocus();
    await userEvent.hover(within(nav()).getByRole('link', { name: 'Appels, 24 appels en file' }));
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('Appels'));
    expect(await axeViolations(nav())).toEqual([]);
  });

  it('lets the creditor be chosen with the keyboard, as in a select', async () => {
    const onCreditor = vi.fn();
    renderUi(<Menu creditorId="c1" onCreditor={onCreditor} />);
    const button = within(nav()).getByRole('button', { name: /changer de créancier/ });
    const option = (name: RegExp) => within(screen.getByRole('listbox', { name: 'Créanciers' })).getByRole('option', { name });
    button.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    // On the creditor shown, then the arrows, Home, End and the first letters.
    expect(option(/Énergies Rhône/)).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(option(/Médiatel/)).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(option(/Tous les créanciers/)).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(option(/Médiatel/)).toHaveFocus();
    await userEvent.keyboard('m');
    expect(option(/Matériaux Delta/)).toHaveFocus();
    // Escape closes the list and gives the focus back.
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{ArrowUp}{Enter}');
    expect(onCreditor).toHaveBeenLastCalledWith('c0');
    expect(button).toHaveFocus();
    // A click elsewhere closes it too.
    await userEvent.click(button);
    expect(screen.getByRole('listbox')).toBeVisible();
    await userEvent.click(screen.getByRole('heading', { name: 'Page' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(await axeViolations(nav())).toEqual([]);
  });

  it('offers a search among many creditors, without the accents', async () => {
    const onCreditor = vi.fn();
    renderUi(<Menu creditors={creditors(9)} onCreditor={onCreditor} />);
    await userEvent.click(within(nav()).getByRole('button', { name: /changer de créancier/ }));
    const field = screen.getByRole('searchbox', { name: 'Rechercher un créancier' });
    expect(field).toHaveFocus();
    await userEvent.type(field, 'energie');
    const list = screen.getByRole('listbox', { name: 'Créanciers' });
    expect(
      within(list)
        .getAllByRole('option')
        .map((item) => item.dataset.name),
    ).toEqual(['Énergies Rhône']);
    await userEvent.keyboard('{ArrowDown}');
    expect(within(list).getByRole('option', { name: /Énergies Rhône/ })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.type(field, 'zzz');
    expect(screen.getByText('Aucun créancier ne correspond à « zzz ».')).toBeVisible();
    await userEvent.clear(field);
    await userEvent.type(field, 'valmont{Enter}');
    expect(onCreditor).toHaveBeenLastCalledWith('c6');
    expect(await axeViolations(nav())).toEqual([]);
  });

  it('keeps the focus in the mobile drawer, the page behind out of reach until it closes', async () => {
    renderUi(
      <div>
        <Menu />
        <main>
          <button type="button">Dans la page</button>
        </main>
      </div>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    await waitFor(() => expect(nav()).toContainElement(document.activeElement as HTMLElement));
    expect(screen.getByText('Dans la page').closest('main')).toHaveAttribute('inert');
    for (let step = 0; step < 12; step += 1) {
      await userEvent.tab();
      expect(nav()).toContainElement(document.activeElement as HTMLElement);
    }
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Ouvrir le menu' })).toHaveFocus();
    expect(screen.getByText('Dans la page').closest('main')).not.toHaveAttribute('inert');
  });
});

describe('date field', () => {
  // The calendar opens with the focus: never the real register in a test. A year is asked once, and the other tests open
  // the calendar on the current one: this one is later, whatever the day the tests run.
  const later = new Date().getFullYear() + 2;
  const fetch = vi.fn(async (_url: string) => Response.json({ [`${later}-12-25`]: 'Jour de Noël' }));
  beforeEach(() => {
    fetch.mockClear();
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => vi.unstubAllGlobals());
  function DateField({ initial = '' }: { initial?: string }) {
    const [value, setValue] = useState(initial);
    return (
      <>
        <Champ label="Date de réception" type="date" value={value} onChange={setValue} />
        <output aria-label="Valeur">{value}</output>
      </>
    );
  }

  it('reads a day typed the French way or as ISO, and refuses a day that does not exist', async () => {
    renderUi(<DateField />);
    const field = screen.getByLabelText('Date de réception');
    await userEvent.type(field, '05/12/2026');
    expect(screen.getByLabelText('Valeur')).toHaveTextContent('2026-12-05');
    await userEvent.clear(field);
    await userEvent.type(field, '2026-02-03');
    expect(screen.getByLabelText('Valeur')).toHaveTextContent('2026-02-03');
    await userEvent.clear(field);
    await userEvent.type(field, '31/02/2026');
    expect(screen.getByLabelText('Valeur')).toHaveTextContent('');
  });

  it('names the public holidays of the State in its calendar, asking only for the year', async () => {
    renderUi(<DateField initial={`${later}-12-05`} />);
    await userEvent.click(screen.getByLabelText('Date de réception'));
    expect(await screen.findByRole('button', { name: new RegExp(`25 décembre ${later}, Jour de Noël, jour férié`, 'u') })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(`https://calendrier.api.gouv.fr/jours-feries/metropole/${later}.json`);
  });
});

describe('DepotFichiers', () => {
  function Drop() {
    const [files, setFiles] = useState<File[]>([]);
    return <DepotFichiers label="Déposez vos factures" hint="PDF, 10 Mo maximum" accept=".pdf" multiple files={files} onChange={setFiles} />;
  }
  it('takes a PDF picked, says why another file is refused, and removes a file', async () => {
    renderUi(<Drop />);
    const input = screen.getByLabelText('Déposez vos factures');
    expect(input).toHaveAttribute('accept', '.pdf');
    await userEvent.upload(input, new File(['x'], 'F-2026-0712.pdf', { type: 'application/pdf' }));
    expect(within(screen.getByRole('list', { name: 'Fichiers choisis' })).getByText('F-2026-0712.pdf')).toBeVisible();
    await userEvent.upload(input, new File(['x'], 'outil.exe', { type: 'application/octet-stream' }), { applyAccept: false });
    expect(screen.getByRole('alert')).toHaveTextContent('« outil.exe » refusé : format non accepté (PDF).');
    await userEvent.click(screen.getByRole('button', { name: 'Retirer F-2026-0712.pdf' }));
    expect(screen.queryByRole('list', { name: 'Fichiers choisis' })).toBeNull();
  });
  it('says why each file is refused, never lists a file twice, and counts what is listed', async () => {
    renderUi(<Drop />);
    const input = screen.getByLabelText('Déposez vos factures');
    const invoice = new File(['x'.repeat(2_400_000)], 'F-2026-0712.pdf', { type: 'application/pdf', lastModified: 1 });
    const big = new File(['x'.repeat(10_500_000)], 'scan.pdf', { type: 'application/pdf' });
    await userEvent.upload(input, [invoice, new File(['x'], 'avoir.pdf', { type: 'application/pdf' })]);
    expect(screen.getByText('2 fichiers · 2,4 Mo')).toBeVisible();
    expect(screen.getByText('2,4 Mo')).toBeVisible();
    await userEvent.upload(input, [invoice, big], { applyAccept: false });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('« F-2026-0712.pdf » est déjà dans la liste.');
    expect(alert).toHaveTextContent('« scan.pdf » refusé : 10,5 Mo, au-delà de 10 Mo.');
    expect(within(screen.getByRole('list', { name: 'Fichiers choisis' })).getAllByRole('listitem')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Tout retirer' }));
    expect(screen.queryByRole('list', { name: 'Fichiers choisis' })).toBeNull();
  });
  it('shows where each file stands and keeps a sent file in the list', () => {
    const files = [new File(['x'], 'a.pdf'), new File(['x'], 'b.pdf')];
    renderUi(
      <DepotFichiers
        label="Déposez vos factures"
        accept=".pdf"
        multiple
        files={files}
        onChange={() => undefined}
        states={[
          { label: 'Rattaché au dossier', tone: 'success', locked: true },
          { label: 'Échec', tone: 'danger' },
        ]}
      />,
    );
    expect(screen.getByText('Rattaché au dossier')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retirer a.pdf' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Retirer b.pdf' })).toBeVisible();
  });
});

it('writes a phone number the way of the firm once typed', async () => {
  function Phone() {
    const [value, setValue] = useState('');
    return <Champ label="Téléphone" type="tel" value={value} onChange={setValue} />;
  }
  renderUi(<Phone />);
  await userEvent.type(screen.getByLabelText('Téléphone'), '+33612345678');
  await userEvent.tab();
  expect(screen.getByLabelText('Téléphone')).toHaveValue('06 12 34 56 78');
});

it('draws only the rows near the screen in a long table, and still says how many it has', () => {
  const rows = Array.from({ length: 500 }, (_, index) => ({ id: `d${index}`, name: `Dossier ${index + 1}` }));
  renderUi(<Tableau caption="Dossiers" rowId={(row) => row.id} rows={rows} columns={[{ key: 'name', label: 'Débiteur', value: (row) => row.name }]} />);
  const table = screen.getByRole('table');
  expect(table).toHaveAttribute('aria-rowcount', '501');
  const drawn = within(table)
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('aria-rowindex'));
  expect(drawn.length).toBeGreaterThan(10);
  expect(drawn.length).toBeLessThan(100);
  expect(screen.getByText('Dossier 1')).toBeVisible();
  expect(screen.queryByText('Dossier 500')).toBeNull();
});

it('draws every row of a short table', () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ id: `d${index}`, name: `Dossier ${index + 1}` }));
  renderUi(<Tableau caption="Dossiers" rowId={(row) => row.id} rows={rows} columns={[{ key: 'name', label: 'Débiteur', value: (row) => row.name }]} />);
  expect(screen.getByRole('table')).not.toHaveAttribute('aria-rowcount');
  expect(screen.getByText('Dossier 30')).toBeInTheDocument();
});

describe('EditeurTexte', () => {
  function Message({ initial = '' }: { initial?: string }) {
    const [value, setValue] = useState(initial);
    return (
      <>
        <EditeurTexte label="Message" required value={value} onChange={setValue} help="Une ligne vide sépare deux paragraphes." />
        <output aria-label="Texte">{value}</output>
        <button type="button" onClick={() => setValue('Modèle inséré')}>
          Insérer
        </button>
      </>
    );
  }
  it('is a labelled text box, with a toolbar in French', async () => {
    const { container } = renderUi(<Message />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    expect(box).toHaveAttribute('aria-describedby');
    expect(box).toHaveAttribute('aria-required', 'true');
    for (const name of ['Gras', 'Italique', 'Liste à puces', 'Liste numérotée', 'Tableau', 'Lien']) expect(screen.getByRole('button', { name })).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });
  it('shows a text with marks formatted, and gives back what it is given', () => {
    renderUi(<Message initial={'Le solde : **4 320 €**.\n\n- F-1\n- F-2'} />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    expect(within(box).getByText('4 320 €').tagName).toBe('STRONG');
    expect(within(box).getAllByRole('listitem')).toHaveLength(2);
  });
  it('takes a text put from outside', async () => {
    renderUi(<Message initial="Bonjour" />);
    await userEvent.click(screen.getByRole('button', { name: 'Insérer' }));
    expect(within(screen.getByRole('textbox', { name: 'Message' })).getByText('Modèle inséré')).toBeInTheDocument();
  });
  it('puts a link, changes it and takes it away (22/12/2026)', async () => {
    const { container } = renderUi(<Message initial="Bonjour" />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    await userEvent.click(screen.getByRole('button', { name: 'Lien' }));
    const form = within(screen.getByRole('group', { name: 'Lien : Message' }));
    expect(form.getByLabelText('Adresse du lien')).toHaveFocus();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(form.getByLabelText('Texte affiché'), 'notre site');
    await userEvent.type(form.getByLabelText('Adresse du lien'), 'javascript:x{Enter}');
    expect(form.getByRole('alert')).toHaveTextContent('Indiquez une adresse complète');
    await userEvent.clear(form.getByLabelText('Adresse du lien'));
    await userEvent.type(form.getByLabelText('Adresse du lien'), 'legarec.fr{Enter}');
    expect(screen.queryByRole('group', { name: 'Lien : Message' })).toBeNull();
    expect(within(box).getByText('notre site')).toHaveAttribute('href', 'https://legarec.fr');
    expect(screen.getByLabelText('Texte')).toHaveTextContent('[notre site](https://legarec.fr)');
    // The cursor in it: the same form changes it, or takes it away and leaves the words.
    await userEvent.click(screen.getByRole('button', { name: 'Lien' }));
    expect(screen.getByLabelText('Adresse du lien')).toHaveValue('https://legarec.fr');
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le lien' }));
    expect(within(box).queryByRole('link')).toBeNull();
    expect(screen.getByLabelText('Texte')).toHaveTextContent('notre site');
    expect(screen.getByLabelText('Texte')).not.toHaveTextContent('https');
  });
  it('writes what is typed, in bold once asked', async () => {
    renderUi(<Message />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    await userEvent.click(box);
    await userEvent.type(box, 'Bonjour ');
    await userEvent.click(screen.getByRole('button', { name: 'Gras' }));
    await userEvent.type(box, 'urgent');
    expect(screen.getByLabelText('Texte')).toHaveTextContent('Bonjour **urgent**');
  });
  it('shows a table written in the text, with its headers (22/12/2026)', async () => {
    const { container } = renderUi(<Message initial={'| Facture | Montant |\n| F-1 | 120 € |'} />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    expect(
      within(box)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Facture', 'Montant']);
    expect(within(box).getByRole('cell', { name: 'F-1' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
  it('puts a table in the text, whose rows and columns are added and removed (22/12/2026)', async () => {
    // Selection.modify, which the editor calls beside an empty cell, is missing from jsdom.
    Object.assign(Selection.prototype, { modify: noop });
    renderUi(<Message />);
    const box = screen.getByRole('textbox', { name: 'Message' });
    await userEvent.click(box);
    await userEvent.click(screen.getByRole('button', { name: 'Tableau' }));
    const tools = within(await screen.findByRole('toolbar', { name: 'Tableau : Message' }));
    expect(within(box).getAllByRole('row')).toHaveLength(3);
    await userEvent.click(tools.getByRole('button', { name: 'Ajouter une ligne' }));
    expect(within(box).getAllByRole('row')).toHaveLength(4);
    await userEvent.click(tools.getByRole('button', { name: 'Ajouter une colonne' }));
    expect(within(box).getAllByRole('columnheader')).toHaveLength(4);
    await userEvent.click(tools.getByRole('button', { name: 'Supprimer la ligne' }));
    await userEvent.click(tools.getByRole('button', { name: 'Supprimer la colonne' }));
    expect(within(box).getAllByRole('row')).toHaveLength(3);
    // Pressed again inside a table, « Tableau » adds none.
    await userEvent.click(screen.getByRole('button', { name: 'Tableau' }));
    expect(within(box).getAllByRole('table')).toHaveLength(1);
    await userEvent.click(tools.getByRole('button', { name: 'Supprimer le tableau' }));
    expect(within(box).queryByRole('table')).toBeNull();
  });
});

it('ignores shortcuts while typing in the editor of a message', async () => {
  const pick = vi.fn();
  renderUi(
    <>
      <Toolbar tabs={[{ label: 'A', selected: false, pick }]} query="" onQuery={noop} />
      <EditeurTexte label="Message" value="" onChange={noop} />
    </>,
  );
  const box = screen.getByRole('textbox', { name: 'Message' });
  await userEvent.click(box);
  await userEvent.type(box, '1');
  expect(pick).not.toHaveBeenCalled();
});
it('lets the keyboard reach a row of figures as soon as they overflow, without any box changing size', () => {
  const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(0);
  const { rerender } = renderUi(<LigneChiffres label="Chiffres clés">…</LigneChiffres>);
  expect(screen.getByRole('region', { name: 'Chiffres clés' })).not.toHaveAttribute('tabindex');
  wide.mockReturnValue(900);
  rerender(<LigneChiffres label="Chiffres clés">1 284 560 €</LigneChiffres>);
  expect(screen.getByRole('region', { name: 'Chiffres clés' })).toHaveAttribute('tabindex', '0');
  wide.mockRestore();
});

it('sets what comes from the assistant apart: its violet, on its own buttons only (24/12/2026)', () => {
  renderUi(
    <SuggestionIA title="Brouillon IA" onApply={() => {}} onIgnore={() => {}}>
      Texte
    </SuggestionIA>,
  );
  expect(screen.getByRole('button', { name: 'Appliquer' })).toHaveAttribute('data-variant', 'ai-solid');
  expect(screen.getByRole('button', { name: 'Ignorer' })).toHaveAttribute('data-variant', 'ghost');
});
