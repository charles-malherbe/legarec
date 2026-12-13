import { creditorDetail, type MandateForm } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { resetCreditors } from '../../mocks/routes/creditors';
import { resetScenarios } from '../../mocks/routes/scenarios';
import { call, mockApi, openAs } from '../../testing';

mockApi();
beforeEach(() => {
  resetCreditors();
  resetScenarios();
});

/** The card « Convention de mandat » of the tab « Convention et contacts ». */
const mandateCard = async () => within((await screen.findByRole('heading', { name: 'Convention de mandat' })).closest('section') ?? document.body);
/** The value written against a term, spaces as they are read. */
const termOf = (card: ReturnType<typeof within>, label: string) =>
  (card.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? '').replace(/\s+/gu, ' ').trim();
const terms = (some: Partial<MandateForm>): MandateForm => ({
  startsOn: '2026-11-20',
  endsOn: null,
  amicableRateBp: 750,
  litigationRateBp: 1200,
  openingFeeCents: 0,
  planMonthsWithoutConsent: 12,
  discountMaxBp: 300,
  litigationNeedsConsent: false,
  deferSmallRemittances: true,
  interestMode: 'CONTRACT',
  contractRateBp: 1000,
  fixedIndemnity: false,
  reportingDay: 10,
  scenario: 'BUSINESS',
  scenarioId: null,
  ...some,
});

/** « Améliorer section mandat » (13/12/2026): the terms of the mandate in force, by theme, with their dates. */
describe('the mandate of a creditor, on its page', () => {
  it('groups its terms by theme under its dates, beside the signed agreement, the remittances and the contact', async () => {
    const { container } = openAs('cl', '/creanciers/md?onglet=convention');
    const card = await mandateCard();
    expect(card.getByText('En vigueur')).toBeVisible();
    expect(card.getByText('Depuis le 12/03/2024 · durée indéterminée')).toBeVisible();
    expect(card.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Rémunération',
      'Accords du créancier',
      'Sommes réclamées au débiteur',
      'Suivi',
    ]);
    expect(
      Object.fromEntries(
        [
          'Honoraires amiable',
          'Honoraires judiciaire',
          'Frais d’ouverture',
          'Échéancier sans accord',
          'Remise autorisée',
          'Passage en contentieux',
          'Report des reversements sous 100 €',
          'Intérêts de retard',
          'Indemnité forfaitaire',
          'Scénario de relance',
          'Reporting',
        ].map((label) => [label, termOf(card, label)]),
      ),
    ).toEqual({
      'Honoraires amiable': '8 % HT du recouvré',
      'Honoraires judiciaire': '12 % HT',
      'Frais d’ouverture': '15,00 € HT par dossier',
      'Échéancier sans accord': '≤ 6 mois',
      'Remise autorisée': '≤ 5 %',
      'Passage en contentieux': 'Sur accord écrit',
      'Report des reversements sous 100 €': 'Non : reversé chaque mois',
      'Intérêts de retard': 'Taux BCE majoré de 10 points',
      'Indemnité forfaitaire': '40 € / facture (professionnels)',
      'Scénario de relance': 'Professionnels (B2B), standard',
      Reporting: 'Mensuel, le 5',
    });
    // The contract rate only when the contract sets the interest.
    expect(card.queryByText('Taux du contrat')).toBeNull();
    // « Modifier » stays at the top of the page alone (06/12/2026).
    expect(card.queryByRole('link', { name: 'Modifier' })).toBeNull();
    for (const title of ['Convention signée', 'Reversements au créancier', 'Interlocuteur créancier'])
      expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(await screen.findByText('PDF · 412 Ko · déposée le 12/03/2024')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('follows an amendment: its terms, the scenario of the firm it names, and the day of the next one', async () => {
    const scenario = (await (
      await call('ad', '/reminder-scenarios', {
        name: 'Grands comptes BTP',
        audience: 'BUSINESS',
        steps: [{ day: 10, channel: 'CALL', title: 'Appel du gestionnaire', active: true }],
      })
    ).json()) as { id: string };
    // In force since the 20th (an effective date may be past), then amended again from 2027.
    expect((await call('ad', '/creditors/md/amendments', { amends: 'md-m1', mandate: terms({ scenarioId: scenario.id }) })).status).toBe(204);
    expect((await call('ad', '/creditors/md/amendments', { amends: 'md-m2', mandate: terms({ startsOn: '2027-01-01' }) })).status).toBe(204);
    openAs('hb', '/creanciers/md?onglet=convention');
    const card = await mandateCard();
    expect(card.getByText('Du 20/11/2026 au 31/12/2026')).toBeVisible();
    expect(
      card.getByText(
        'Un avenant prend effet le 01/01/2027 : les dossiers ouverts à partir de cette date suivent ses conditions ; les dossiers en cours gardent les leurs.',
      ),
    ).toBeVisible();
    expect(await card.findByText('Grands comptes BTP')).toBeVisible();
    expect(termOf(card, 'Honoraires amiable')).toBe('7,5 % HT du recouvré');
    expect(termOf(card, 'Frais d’ouverture')).toBe('Aucun');
    expect(termOf(card, 'Report des reversements sous 100 €')).toBe('Prévu par la convention');
    expect(termOf(card, 'Intérêts de retard')).toBe('Taux prévu au contrat du créancier');
    expect(termOf(card, 'Taux du contrat')).toBe('10 %');
    expect(termOf(card, 'Indemnité forfaitaire')).toBe('Non réclamée');
    expect(termOf(card, 'Passage en contentieux')).toBe('Sans accord écrit');
    expect(termOf(card, 'Reporting')).toBe('Mensuel, le 10');
  });

  it('is read the same by every reader of the creditor, never with a bank account', async () => {
    const read = async (account: string) => creditorDetail.parse(await (await call(account, '/creditors/md')).json());
    const mandate = (await read('ad')).mandate;
    expect(mandate).toMatchObject({ startsOn: '2024-03-12', endsOn: null, scenario: 'BUSINESS', state: 'CURRENT' });
    for (const account of ['cl', 'hb', 'dev']) {
      const detail = await read(account);
      expect(detail.mandate).toEqual(mandate);
      // The Developer, even with the administrative delegation, never reads an account (question 275).
      expect(JSON.stringify(detail)).not.toMatch(/iban|bankAccount|4521/iu);
    }
    openAs('hb', '/creanciers/md?onglet=convention');
    const card = await mandateCard();
    expect(termOf(card, 'Honoraires amiable')).toBe('8 % HT du recouvré');
    // An officer reads the agreement, never replaces it.
    expect(await screen.findByText('PDF · 412 Ko · déposée le 12/03/2024')).toBeVisible();
    expect(screen.queryByText('Remplacer par un nouveau PDF')).toBeNull();
  });

  it('says when no mandate is in force', async () => {
    const created = (await (
      await call('ad', '/creditors', {
        siren: '732829007',
        identity: {
          legalName: 'Boulangeries Rivaud SAS',
          name: 'Boulangeries Rivaud',
          sector: '',
          vatNumber: '',
          address: '6 rue du Four',
          postalCode: '69100',
          city: 'Villeurbanne',
          managerId: null,
          portalEnabled: true,
        },
        contacts: [{ name: 'Élodie Rivaud', title: '', email: 'e.rivaud@exemple.test', phone: '', isMain: true }],
        mandate: terms({ startsOn: '2027-02-01' }),
      })
    ).json()) as { id: string };
    openAs('cl', `/creanciers/${created.id}?onglet=convention`);
    const card = await mandateCard();
    expect(card.getByText('Aucun mandat en vigueur. Le prochain prend effet le 01/02/2027 : aucun dossier ne s’ouvre avant.')).toBeVisible();
    expect(card.queryByRole('heading', { level: 3 })).toBeNull();
  });
});

describe('the mandate of a creditor, in its form', () => {
  it('shows the same terms by theme above the versions', async () => {
    openAs('cl', '/creanciers/md/modifier');
    const card = within((await screen.findByRole('heading', { name: '3. Mandat' })).closest('section') ?? document.body);
    expect(card.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Rémunération',
      'Accords du créancier',
      'Sommes réclamées au débiteur',
      'Suivi',
    ]);
    expect(termOf(card, 'Scénario de relance')).toBe('Professionnels (B2B), standard');
    expect(termOf(card, 'Report des reversements sous 100 €')).toBe('Non : reversé chaque mois');
    expect(card.getByRole('table', { name: 'Versions du mandat' })).toBeVisible();
  });
});
