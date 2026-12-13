import { monthText, todayInParis } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { figureText } from '../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../testing';

mockApi();
const today = todayInParis();
const figures = async (name: string) => within(await screen.findByRole('region', { name }));

/** Months, years, rates and colleagues come from today and from the firm: none of the mockup's November 2026 (06/12/2026). */
describe('the figures say the period the API counts', () => {
  it('Débiteurs: recovered since the 1st of this month', async () => {
    openAs('cl', '/debiteurs');
    const region = await figures('Indicateurs du portefeuille');
    expect(await region.findByText(`Recouvré en ${monthText(today, 0, { year: false })}`)).toBeVisible();
  });

  it('Échéanciers: the installments of the next month, and the share of those due that were paid', async () => {
    openAs('cl', '/echeanciers');
    const region = await figures('Indicateurs des échéanciers');
    expect(await region.findByText(`À percevoir en ${monthText(today, 1, { year: false })}`)).toBeVisible();
    expect(region.getByText('sur les échéances échues')).toBeVisible();
    expect(region.queryByText(/▲/u)).toBeNull();
  });

  it('SMS: the last 30 days, and an answer rate that is one', async () => {
    openAs('cl', '/sms');
    const region = await figures('Indicateurs SMS');
    expect(await region.findByText('Envoyés')).toBeVisible();
    expect(region.getByText(figureText('18 %'))).toBeVisible();
    expect(region.getAllByText('sur 30 jours')).toHaveLength(3);
    expect(region.getByText('8 numéros sur 30 jours')).toBeVisible();
    expect(region.queryByText(/novembre|automatiques|▲/u)).toBeNull();
  });

  it('Tableau de bord: the current year, and what each creditor recovered since its first mandate', async () => {
    openAs('ad', '/');
    expect(await screen.findByRole('tab', { name: today.slice(0, 4) })).toBeVisible();
    await waitFor(() => expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toContain('Recouvré'));
  });

  it('Facturation: the commission model names the month before', async () => {
    openAs('ad', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Facture de commission mensuelle/u }));
    const month = monthText(today, -1);
    expect(screen.getByText(`Objet : Facture de commission mensuelle · ${month}`)).toBeVisible();
    expect(screen.getByDisplayValue(new RegExp(`encaissés en ${month}$`, 'u'))).toBeVisible();
  });
});

describe('the « Gestionnaire » filter of Relances', () => {
  it('offers the active colleagues of the firm to the manager', async () => {
    openAs('cl', '/relances');
    const filter = await screen.findByRole('combobox', { name: 'Gestionnaire' });
    const options = () =>
      within(filter)
        .getAllByRole('option')
        .map((option) => option.textContent ?? '');
    await waitFor(() => expect(options().length).toBeGreaterThan(2));
    expect(options()[0]).toBe('Tous les gestionnaires');
    expect(options()[1]).toMatch(/^Moi-même \(Camille /u);
    expect(options().join(' | ')).toMatch(/Hugo/u);
    expect(options().join(' | ')).not.toMatch(/Giraud|GIRAUD/u);
  });

  it('is not offered to an officer, who sees their own', async () => {
    openAs('hb', '/relances');
    expect(await screen.findByRole('group', { name: 'Affichage' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Gestionnaire' })).toBeNull();
  });
});
