import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCases } from '../../mocks/routes/cases';
import { call, mockApi, openAs } from '../../testing';

// The BODACC of the debtors (17/12/2026), simulated: Garage Valmont in receivership, Nordis Logistique removed from the
// register, Bâtiplus SAS in good health.
mockApi();
beforeEach(resetCases);

const card = async () => within((await screen.findByRole('heading', { name: 'Score de risque' })).closest<HTMLElement>('section')!);

describe('the score BODACC', () => {
  it('is on the figures of the case, with its level, and detailed factor by factor in the section « Score de risque »', async () => {
    openAs('cl', '/debiteurs/valmont?onglet=bodacc');
    const figures = (await screen.findByText('Score BODACC')).closest('div')!;
    expect(within(figures as HTMLElement).getByText(/\/100$/u)).toBeVisible();
    expect(within(figures as HTMLElement).getByText('Élevé')).toBeVisible();
    const shown = await card();
    expect(shown.getByText(/^Indicatif, aucune décision automatique\./u)).toBeVisible();
    // What the scale means is behind the « i » of the card (26/12/2026).
    await userEvent.click(shown.getByRole('button', { name: 'Informations : Score de risque' }));
    expect(screen.getByRole('dialog', { name: 'Score de risque' })).toHaveTextContent('0 = aucun signe, 100 = risque maximal');
    await userEvent.keyboard('{Escape}');
    for (const factor of ['Procédure collective', 'Radiation', 'Comptes non déposés', 'Changements récents', 'Ancienneté de l’entreprise'])
      expect(shown.getAllByText(factor)[0]).toBeInTheDocument();
    expect(shown.getByText('60 / 90')).toBeVisible();
    // The score on the scale of the four levels (20/12/2026); each factor once, those that count first, the others folded.
    expect(shown.getByRole('img', { name: /^Score BODACC \d+ sur 100, risque élevé$/u })).toBeInTheDocument();
    // In its own tab, with the gauge of Recharts (20/12/2026).
    expect(screen.getByRole('tab', { name: 'Score', selected: true })).toBeVisible();
    expect(shown.getByRole('img', { name: /^Jauge du score BODACC : \d+ sur 100$/u })).toBeInTheDocument();
    expect(shown.getByRole('region', { name: 'Détail du score BODACC' })).toHaveTextContent(/^Ce qui fait le scoreProcédure collective60 \/ 90/u);
    expect(shown.getByText(/^\d+ facteurs? sans point$/u)).toBeVisible();
    expect(shown.getAllByText(/Mandataire : SELARL Exemple Mandataires/u)[0]).toBeVisible();
    expect(shown.getAllByRole('button', { name: /Voir l’avis du/u }).length).toBeGreaterThan(0);
  });

  it('is critical for a company removed from the register, and « Non applicable (particulier) » for a person', async () => {
    openAs('cl', '/debiteurs/nordis');
    const figures = (await screen.findByText('Score BODACC')).closest('div')!;
    expect(within(figures as HTMLElement).getByText('Critique')).toBeVisible();
    const people = (
      (await (await call('cl', '/cases/search?creditor=all&status=all&officer=all&score=NONE', { query: '' })).json()) as {
        items: { id: string; identifier: string; bodaccScore: number | null }[];
      }
    ).items;
    expect(people.length).toBeGreaterThan(0);
    expect(people.every((item) => item.bodaccScore === null)).toBe(true);
    const particulier = people.find((item) => item.identifier === 'Particulier');
    if (particulier) {
      const { bodacc } = (await (await call('cl', `/cases/${particulier.id}`)).json()) as { bodacc: { status: string } };
      expect(bodacc.status).toBe('INDIVIDUAL');
    }
  });

  it('is read again on « Actualiser » by whoever acts on the case', async () => {
    openAs('cl', '/debiteurs/demo?onglet=bodacc');
    await userEvent.click((await card()).getByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByText('Lecture du BODACC demandée : le score se met à jour dans une minute ou deux.')).toBeVisible();
  });

  it('stands beside the filter « Fiche », which finds the cases to complete and says what they lack (23/12/2026)', async () => {
    openAs('cl', '/debiteurs');
    const list = within(await screen.findByRole('table', { name: 'Dossiers' }));
    await list.findByRole('link', { name: 'Garage Valmont' });
    expect(list.queryByText(/^À compléter :/u)).toBeNull();
    const answer = (await (await call('cl', '/cases/search?creditor=all&status=all&officer=all&missing=ADDRESS', { query: '' })).json()) as {
      items: { id: string; missing: string[] }[];
    };
    expect(answer.items.map((item) => [item.id, item.missing])).toEqual([['valmont', ['ADDRESS', 'EMAIL']]]);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fiche' }), 'Sans adresse');
    expect(await list.findByText('À compléter : adresse, e-mail')).toBeVisible();
    expect(list.queryByRole('link', { name: 'Bâtiplus SAS' })).toBeNull();
  });

  it('is a column and a filter of Débiteurs', async () => {
    openAs('cl', '/debiteurs');
    expect(await screen.findByRole('columnheader', { name: /Score de risque/u })).toBeVisible();
    // The pill of the level alone: the score out of 100 is on the debtor page (22/12/2026).
    const list = within(screen.getByRole('table', { name: 'Dossiers' }));
    expect((await list.findAllByText('Critique')).length).toBeGreaterThan(0);
    expect(list.queryByText(/\/100/u)).toBeNull();
    const critical = (
      (await (await call('cl', '/cases/search?creditor=all&status=all&officer=all&score=CRITICAL', { query: '' })).json()) as {
        items: { id: string }[];
      }
    ).items;
    expect(critical.map((item) => item.id)).toEqual(['nordis']);
  });
});
