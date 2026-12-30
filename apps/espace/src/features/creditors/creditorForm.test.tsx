import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { creditorIdentity } from '@legarec/contracts';
import { PUBLIC_DATA } from '@legarec/platform';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { COMPANY } from '../../mocks/publicData';
import { resetAccounts } from '../../mocks/routes/account';
import { resetCreditors } from '../../mocks/routes/creditors';
import { call, mockApi, openAs, showStatistics } from '../../testing';
import { NAF_SUBCLASSES } from '../../../../../packages/platform/src/naf';
import { NAF_2025_SUBCLASSES } from '../../../../../packages/platform/src/naf2025';
import { linkedIdentifiers, wholeText } from '../../../../../packages/ui/src/testing';

/** Example IBAN of the international standard, not a real account. */
const IBAN = 'GB82 WEST 1234 5698 7654 32';
const server = mockApi();
beforeEach(() => {
  resetCreditors();
  resetAccounts();
});
const type = async (label: string, value: string) => {
  const field = await screen.findByLabelText(new RegExp(`^${label}`));
  await userEvent.clear(field);
  await userEvent.type(field, value);
};
const dialog = async () => within(await screen.findByRole('alertdialog'));
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const fill = async () => {
  await type('SIREN', '732 829 007');
  await type('Raison sociale', 'Boulangeries Rivaud SAS');
  await type('Nom affiché', 'Boulangeries Rivaud');
  await type('Adresse', '6 rue du Four');
  await type('Code postal', '69100');
  await type('Ville', 'Villeurbanne');
  await type('Nom(?! affiché)', 'Élodie Rivaud');
  await type('E-mail', 'e.rivaud@exemple.test');
  await type('Date d’effet', '2026-01-01');
  await type('Honoraires amiable', '8');
  await type('Honoraires judiciaire', '12');
};

describe('who opens the screen', () => {
  it('hb (officer) does not, and is not invited to', async () => {
    openAs('hb', '/creanciers/nouveau');
    expect((await screen.findAllByText(/réservé/i))[0]).toBeVisible();
    expect(screen.queryByLabelText(/^SIREN/)).toBeNull();
  });

  it('dev (Developer) does, as the Director (19/12/2026)', async () => {
    openAs('dev', '/creanciers');
    await userEvent.click(await screen.findByRole('link', { name: /^Nouveau/ }));
    expect(await screen.findByRole('heading', { name: 'Nouveau créancier' })).toBeVisible();
    expect(screen.queryByText(/réservé/i)).toBeNull();
  });

  it('an officer sees neither « Nouveau » nor « Modifier »', async () => {
    openAs('hb', '/creanciers/demo');
    expect(await screen.findByText('Honoraires amiable')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Modifier' })).toBeNull();
  });

  it('the manager does, from the list and from the file', async () => {
    openAs('cl', '/creanciers');
    await userEvent.click(await screen.findByRole('link', { name: /^Nouveau/ }));
    expect(await screen.findByRole('heading', { name: 'Nouveau créancier' })).toBeVisible();
  });
});

describe('the list of creditors', () => {
  it('shows its key figures once, in the page header (03/12/2026)', async () => {
    openAs('cl', '/creanciers');
    expect(await screen.findByText(wholeText('SIREN 401 228 975'))).toBeVisible();
    expect(linkedIdentifiers(document.body)).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Indicateurs du portefeuille' })).toBeNull();
    expect(screen.queryByText('À reverser au 15 décembre')).toBeNull();
  });
});

describe('the file of a creditor', () => {
  it('says who it is, opens its form and its own debtors (03/12/2026)', async () => {
    openAs('cl', '/creanciers/md');
    expect(await screen.findByText(wholeText('SIREN 401 228 975'))).toBeVisible();
    // Its figures on request, as on every page (27/12/2026).
    expect(screen.queryByText(`Recouvré en ${new Date().getFullYear()}`)).toBeNull();
    await showStatistics();
    expect(screen.getByText(`Recouvré en ${new Date().getFullYear()}`)).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'Modifier' })[0]).toHaveAttribute('href', expect.stringMatching(/^\/creanciers\/\d{9}\/modifier$/u));
    await userEvent.click(screen.getByRole('link', { name: /Voir tous les débiteurs de ce créancier/ }));
    expect(await screen.findByRole('button', { name: 'Revenir à tous les créanciers' })).toBeVisible();
  });

  it('shows the terms beside the agreement and the contacts, and says when a list is empty', async () => {
    openAs('cl', '/creanciers/md?onglet=convention');
    expect(await screen.findByRole('heading', { name: 'Interlocuteur créancier' })).toBeVisible();
    // The terms in the wide column, the rest beside them (13/12/2026): no longer a column aside the tab.
    expect(screen.getByRole('heading', { name: 'Convention de mandat' }).closest('section')?.parentElement?.className).toMatch(/mandate/u);
    expect(screen.getByRole('heading', { name: 'Convention signée' }).closest('section')?.parentElement?.className).toMatch(/mandateSide/u);
    expect(screen.queryByRole('complementary', { name: 'Mandat et contact' })).toBeNull();
    // « Modifier » stays in the page header alone, not on the card of the mandate (06/12/2026).
    expect(screen.getAllByRole('link', { name: 'Modifier' })).toHaveLength(1);
    openAs('hb', '/creanciers/md?onglet=reversements');
    expect(await screen.findByText('Aucun reversement pour le moment')).toBeVisible();
  });
});

describe('a creditor', () => {
  it('is created after a confirmation, with its account', async () => {
    openAs('cl', '/creanciers/nouveau');
    await fill();
    // Follows the SIREN.
    expect(screen.getByLabelText(/^N° de TVA/)).toHaveValue('FR 75 732 829 007');
    await type('Titulaire', 'Boulangeries Rivaud SAS');
    await type('IBAN(?! confirmé)', IBAN);
    await type('BIC', 'PSSTFRPPXXX');
    await press('Créer le créancier');
    const box = await dialog();
    expect(box.getByText(wholeText('Boulangeries Rivaud · SIREN 732 829 007'))).toBeVisible();
    expect(box.getByText('8 % HT, 12 % HT en judiciaire')).toBeVisible();
    // Masked, and on behalf of the Director.
    expect(box.getByText('•••• 5432, à confirmer par un autre collaborateur')).toBeVisible();
    expect(box.getByText('Marie DUBREUIL, Directeur')).toBeVisible();
    await userEvent.click(box.getByRole('button', { name: 'Créer le créancier' }));
    expect(await screen.findByText('Boulangeries Rivaud créé.')).toBeVisible();
    const file = (await (await call('ad', '/creditors/c1/file')).json()) as { bankAccount: { masked: string }; mandates: { amicableRateBp: number }[] };
    expect(file.bankAccount.masked).toBe('GB82 •••• •••• 5432');
    expect(file.mandates[0]!.amicableRateBp).toBe(800);
  });

  it('shows what is wrong beside each field, and confirms nothing', async () => {
    openAs('cl', '/creanciers/nouveau');
    await screen.findByLabelText(/^SIREN/);
    await type('SIREN', '123 456 789');
    await type('Honoraires amiable', '150');
    await type('Titulaire', 'X');
    await type('IBAN(?! confirmé)', 'GB00');
    await press('Créer le créancier');
    for (const message of ['Ce SIREN n’est pas valide (9 chiffres).', 'Indiquez la raison sociale.', 'Entre 0 et 100 %.', 'Cet IBAN n’est pas valide.'])
      expect(screen.getAllByText(message)[0]).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('is filled from the Sirene register, sector and holder included, and says what is left (05/12/2026)', async () => {
    openAs('ad', '/creanciers/nouveau');
    await type('SIREN', '512384920');
    await userEvent.click(await screen.findByRole('button', { name: 'Chercher dans le répertoire Sirene' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre les informations de Batiplus' }));
    expect(screen.queryByLabelText(/^SIRET/)).toBeNull();
    expect(screen.getByLabelText(/^Secteur/)).toHaveValue('Commerce de gros (commerce interentreprises) de bois et de matériaux de construction');
    expect(screen.getByLabelText(/^Titulaire/)).toHaveValue('BATIPLUS');
    expect(screen.getByLabelText(/^Date d’effet/)).not.toHaveValue('');
    expect(screen.getByText(/champs? à compléter/)).toBeVisible();
  });

  it('takes the sector of a company the register gives in NAF 2025, its longest title included (18/12/2026)', async () => {
    server.use(http.get(PUBLIC_DATA.companies, () => HttpResponse.json({ results: [{ ...COMPANY, activite_principale: '95.40Y' }] })));
    openAs('ad', '/creanciers/nouveau');
    await type('SIREN', '512384920');
    await press('Chercher dans le répertoire Sirene');
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre les informations de Batiplus' }));
    expect(screen.getByLabelText(/^Secteur/)).toHaveValue(NAF_2025_SUBCLASSES['95.40Y']);
    await press('Créer le créancier');
    expect(screen.queryByText(/caractères/)).toBeNull();
    const { sector } = creditorIdentity.shape;
    for (const title of [...Object.values(NAF_SUBCLASSES), ...Object.values(NAF_2025_SUBCLASSES)]) expect(sector.parse(title)).toBe(title);
  });

  it('whose SIREN is taken says so, and keeps what was typed', async () => {
    await call('ad', '/creditors', {
      siren: '732829007',
      identity: {
        legalName: 'X',
        name: 'X',
        sector: '',
        vatNumber: '',
        address: 'x',
        postalCode: '69000',
        city: 'Lyon',
        managerId: null,
        portalEnabled: true,
      },
      contacts: [{ name: 'X', title: '', email: 'x@exemple.test', phone: '', isMain: true }],
      mandate: {
        startsOn: '2026-01-01',
        endsOn: null,
        amicableRateBp: 800,
        litigationRateBp: 1200,
        openingFeeCents: 0,
        planMonthsWithoutConsent: 6,
        discountMaxBp: 500,
        litigationNeedsConsent: true,
        deferSmallRemittances: false,
        interestMode: 'NONE',
        contractRateBp: null,
        fixedIndemnity: true,
        reportingDay: 5,
        scenario: 'BUSINESS',
      },
    });
    openAs('cl', '/creanciers/nouveau');
    await fill();
    await press('Créer le créancier');
    await userEvent.click((await dialog()).getByRole('button', { name: 'Créer le créancier' }));
    expect((await screen.findAllByText('Un créancier porte déjà ce SIREN.'))[0]).toBeVisible();
    expect(screen.getByLabelText(/^Raison sociale/)).toHaveValue('Boulangeries Rivaud SAS');
  });

  it('whose account is refused is created all the same, and its screen asks for the account again', async () => {
    server.use(http.post('/api/creditors/:id/bank-accounts', () => HttpResponse.json({ code: 'UNAVAILABLE' }, { status: 503 })));
    openAs('ad', '/creanciers/nouveau');
    await fill();
    await type('Titulaire', 'X');
    await type('IBAN(?! confirmé)', IBAN);
    await type('BIC', 'PSSTFRPPXXX');
    await press('Créer le créancier');
    await userEvent.click((await dialog()).getByRole('button', { name: 'Créer le créancier' }));
    expect(await screen.findByText(/Le compte n’a pas été enregistré/)).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Saisir le compte' })).toBeVisible();
  });

  it('changes at once, and back with « Annuler »', async () => {
    openAs('cl', '/creanciers/md/modifier');
    await type('Ville', 'Villeurbanne');
    await press('Enregistrer');
    expect(await screen.findByText('Fiche de Matériaux Delta enregistrée.')).toBeVisible();
    // The toast, not the announcement of the page (AnnonceDePage), which is a status too.
    const toast = screen.getAllByRole('status').find((node) => node.hasAttribute('data-tone'))!;
    await userEvent.click(within(toast).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.getByLabelText(/^Ville/)).toHaveValue('Lyon'));
  });

  it('names what is not recorded, gives it all back with « Annuler », and asks before leaving it (30/12/2026)', async () => {
    openAs('cl', '/creanciers/md/modifier');
    await type('SIREN', '512334871');
    await type('Ville', 'Villeurbanne');
    expect(await screen.findByText('SIREN, Ville')).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Fiche du créancier' }));
    const asked = await dialog();
    expect(asked.getByText('Quitter sans enregistrer ?')).toBeVisible();
    await userEvent.click(asked.getByRole('button', { name: 'Continuer la saisie' }));
    expect(screen.getByLabelText(/^Ville/)).toHaveValue('Villeurbanne');
    await press('Annuler');
    expect(screen.getByLabelText(/^SIREN/)).toHaveValue('401 228 975');
    expect(screen.getByLabelText(/^Ville/)).toHaveValue('Lyon');
    expect(screen.queryByText('Modifications non enregistrées')).toBeNull();
    // Nothing left to lose: the link opens the file at once.
    await userEvent.click(screen.getByRole('link', { name: 'Fiche du créancier' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Matériaux Delta' })).toBeVisible();
  });

  it('goes to the first field to correct, its cards in the order of their numbers (30/12/2026)', async () => {
    openAs('cl', '/creanciers/md/modifier');
    await userEvent.clear(await screen.findByLabelText(/^Raison sociale/));
    await press('Enregistrer');
    await waitFor(() => expect(screen.getByLabelText(/^Raison sociale/)).toHaveFocus());
    const numbers = screen
      .getAllByRole('heading', { level: 2 })
      .map((title) => /^(\d)\./u.exec(title.textContent)?.[1])
      .filter(Boolean);
    expect(numbers).toEqual(['1', '2', '3', '4', '5']);
  });

  it('changed by someone else keeps what is typed, and is recorded only once read again', async () => {
    openAs('cl', '/creanciers/md/modifier');
    await type('Ville', 'Villeurbanne');
    const { version, siren, identity, contacts } = (await (await call('ad', '/creditors/md/file')).json()) as {
      version: number;
      siren: string;
      identity: object;
      contacts: object[];
    };
    await call('ad', '/creditors/md', { version, siren, identity: { ...identity, sector: 'Négoce' }, contacts }, 'PUT');
    await call('cl', '/creditors/md/file');
    await press('Enregistrer');
    expect(await screen.findByText('Cette fiche a changé')).toBeVisible();
    expect(screen.getByLabelText(/^Ville/)).toHaveValue('Villeurbanne');
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
    await press('Recharger');
    await press('Enregistrer');
    expect(await screen.findByText('Fiche de Matériaux Delta enregistrée.')).toBeVisible();
  });
});

describe('the SIREN of a creditor', () => {
  it('is corrected from its form, never to one already held (06/12/2026)', async () => {
    openAs('cl', '/creanciers/md/modifier');
    expect(await screen.findByLabelText(/^SIREN/)).toHaveValue('401 228 975');
    await type('SIREN', '626018154');
    await press('Enregistrer');
    expect((await screen.findAllByText('Un créancier porte déjà ce SIREN.'))[0]).toBeVisible();
    await type('SIREN', '732829007');
    await press('Enregistrer');
    expect(await screen.findByText('Fiche de Matériaux Delta enregistrée.')).toBeVisible();
    openAs('cl', '/creanciers/md');
    expect(await screen.findByText(wholeText('SIREN 732 829 007'))).toBeVisible();
  });
});

describe('a mandate', () => {
  it('is changed by a dated amendment, after a confirmation that names what stays', async () => {
    openAs('cl', '/creanciers/md/modifier');
    await userEvent.click(await screen.findByRole('button', { name: 'Préparer un avenant' }));
    await type('Date d’effet', '2027-01-01');
    await type('Honoraires amiable', '7,5');
    await press('Enregistrer l’avenant');
    const box = await dialog();
    expect(box.getByText('8 % → 7,5 % HT')).toBeVisible();
    expect(box.getByText('Dossiers inchangés')).toBeVisible();
    await userEvent.click(box.getByRole('button', { name: 'Enregistrer l’avenant' }));
    expect(await screen.findByText('Avenant enregistré.')).toBeVisible();
    expect(await screen.findByText('Du 12/03/2024 au 31/12/2026')).toBeVisible();
    expect(screen.getByText('À venir')).toBeVisible();
  });

  it('is not amended before it starts', async () => {
    openAs('cl', '/creanciers/md/modifier');
    await userEvent.click(await screen.findByRole('button', { name: 'Préparer un avenant' }));
    await type('Date d’effet', '2024-01-01');
    await press('Enregistrer l’avenant');
    expect(await screen.findByText('La date d’effet doit suivre celle du mandat modifié.')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('the account', () => {
  it('shows its IBAN on demand alone, and hides it again', async () => {
    openAs('cl', '/creanciers/md/modifier');
    expect(await screen.findByText('FR76 •••• •••• 4521')).toBeVisible();
    expect(document.body.textContent).not.toContain('3000 1007');
    await press('Afficher l’IBAN');
    expect(await screen.findByText('FR76 3000 1007 9412 3456 7894 521')).toBeVisible();
    await press('Masquer l’IBAN');
    expect(document.body.textContent).not.toContain('3000 1007');
    expect(await (await call('ad', '/settings/techniques/audit')).text()).toContain('IBAN d’un créancier affiché');
  });

  it('is replaced after a confirmation that shows it whole, then confirmed by telephone by someone else', async () => {
    const first = openAs('cl', '/creanciers/md/modifier');
    await userEvent.click(await screen.findByRole('button', { name: 'Remplacer le compte' }));
    await type('Titulaire', 'Matériaux Delta SAS');
    await type('IBAN(?! confirmé)', IBAN);
    await type('BIC', 'PSSTFRPPXXX');
    await userEvent.click(within(screen.getByRole('form', { name: 'Compte de reversement' })).getByRole('button', { name: 'Remplacer le compte' }));
    const box = await dialog();
    expect(box.getByText(IBAN)).toBeVisible();
    expect(box.getByText('FR76 •••• •••• 4521')).toBeVisible();
    expect(box.getByText('Marie DUBREUIL, Directeur')).toBeVisible();
    await userEvent.click(box.getByRole('button', { name: 'Remplacer le compte' }));
    // Whoever typed it does not confirm it (question 142).
    expect(await screen.findByText('IBAN à confirmer par un autre collaborateur')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirmer le compte' })).toBeNull();
    expect((await call('cl', '/creditors/md/bank-accounts/x/confirm', { confirmedWith: 'Claire Besson' })).status).toBe(409);
    first.unmount();
    openAs('ad', '/creanciers/md/modifier');
    expect(await screen.findByText('Saisi par')).toBeVisible();
    await press('Confirmer le compte');
    expect(await screen.findByText('Indiquez avec qui.')).toBeVisible();
    await type('Confirmé par téléphone avec', 'Claire Besson');
    await press('Confirmer le compte');
    await userEvent.click((await dialog()).getByRole('button', { name: 'Confirmer le compte' }));
    expect(await screen.findByText('Compte confirmé.')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('IBAN à confirmer par téléphone')).toBeNull());
  });

  it('is out of reach of the manager once the delegation is withdrawn', async () => {
    await call('ad', '/delegations/manager/administrative', { active: false }, 'PUT');
    try {
      openAs('cl', '/creanciers/md/modifier');
      expect(await screen.findByText('Réservé au Directeur')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Afficher l’IBAN' })).toBeNull();
      expect(document.body.textContent).not.toContain('4521');
    } finally {
      await call('ad', '/delegations/manager/administrative', { active: true }, 'PUT');
    }
  });
});
