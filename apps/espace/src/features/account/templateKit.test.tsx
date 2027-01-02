import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as platform from '@legarec/platform';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../../testing';

const server = mockApi();
vi.mock('@legarec/platform', async (original) => ({ ...(await original<typeof platform>()), saveFile: vi.fn() }));
afterEach(() => vi.mocked(platform.saveFile).mockClear());

describe('template kit (29/12/2026)', () => {
  it('follows the media kit in Mon compte, open to a Gestionnaire, and hands each template as a Word file', async () => {
    openAs('cl', '/compte?onglet=kit-modeles');
    expect(await screen.findByRole('tab', { name: 'Kit modèles', selected: true })).toBeVisible();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs[tabs.indexOf('Kit média') + 1]).toBe('Kit modèles');
    const buttons = await screen.findAllByRole('button', { name: /^Télécharger : / });
    const names = buttons.map((button) => button.getAttribute('aria-label')?.replace('Télécharger : ', ''));
    expect(names).toEqual(expect.arrayContaining(['Facture', 'Avoir', 'Relance amiable', 'Mise en demeure', 'Contrat de travail']));
    expect(names).toHaveLength(20);
    for (const button of buttons) expect(button).toHaveAttribute('data-variant', 'word');
    expect(await axeViolations(within(document.body).getByRole('main'))).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger : Mise en demeure' }));
    expect(await screen.findByText('Fichier Word téléchargé.')).toBeVisible();
    const [blob, name] = vi.mocked(platform.saveFile).mock.calls[0]!;
    expect(name).toBe('modele-mise-en-demeure.docx');
    expect(blob.size).toBeGreaterThan(2_000);
  });

  it('shows a template in a window, in read only, before it is downloaded', async () => {
    openAs('cl', '/compte?onglet=kit-modeles');
    const words = await screen.findAllByRole('button', { name: /^Télécharger : / });
    expect(screen.getAllByRole('button', { name: /^Aperçu : / })).toHaveLength(words.length);
    const opener = screen.getByRole('button', { name: 'Aperçu : Mise en demeure' });
    await userEvent.click(opener);
    const shown = await screen.findByRole('dialog', { name: 'Aperçu : Mise en demeure' });
    const sheet = await within(shown).findByRole('region', { name: 'Mise en demeure, en lecture seule' });
    await waitFor(() => expect(sheet.shadowRoot?.textContent).toContain('nous vous mettons en demeure'));
    // White paper, in dark mode too.
    expect(sheet.closest('[data-feuille]')).not.toBeNull();
    // Downloaded from there too, once read.
    expect(within(shown).getByRole('button', { name: 'Télécharger : Mise en demeure' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
    expect(platform.saveFile).not.toHaveBeenCalled();
  });

  it('says so when the file cannot be written', async () => {
    openAs('cl', '/compte?onglet=kit-modeles');
    const button = await screen.findByRole('button', { name: 'Télécharger : Facture' });
    server.use(http.get('*/settings/firm/cabinet', () => HttpResponse.json({}, { status: 500 })));
    await userEvent.click(button);
    expect(await screen.findByText(/n’a pas pu être préparé/)).toBeVisible();
    expect(platform.saveFile).not.toHaveBeenCalled();
  });
});
