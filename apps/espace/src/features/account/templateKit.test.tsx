import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as platform from '@legarec/platform';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../../testing';
import { wordFileName } from './TemplateKit';

const server = mockApi();
vi.mock('@legarec/platform', async (original) => ({ ...(await original<typeof platform>()), saveFile: vi.fn() }));
afterEach(() => vi.mocked(platform.saveFile).mockClear());

describe('template kit (29/12/2026)', () => {
  it('follows the media kit in Mon compte, open to a Gestionnaire, and hands each template as a Word file', async () => {
    openAs('cl', '/compte?onglet=kit-modeles');
    expect(await screen.findByRole('tab', { name: 'Kit modèles', selected: true })).toBeVisible();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs[tabs.indexOf('Kit média') + 1]).toBe('Kit modèles');
    const buttons = await screen.findAllByRole('button', { name: /^Télécharger en Word : / });
    const names = buttons.map((button) => button.getAttribute('aria-label')?.replace('Télécharger en Word : ', ''));
    expect(names).toEqual(expect.arrayContaining(['Facture', 'Avoir', 'Relance amiable', 'Mise en demeure']));
    // An e-mail or an SMS is not a sheet of paper.
    expect(names.join()).not.toMatch(/SMS|e-mail/iu);
    for (const button of buttons) expect(button).toHaveAttribute('data-variant', 'word');
    expect(await axeViolations(within(document.body).getByRole('main'))).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Télécharger en Word : Mise en demeure' }));
    expect(await screen.findByText('Fichier Word téléchargé.')).toBeVisible();
    const [blob, name] = vi.mocked(platform.saveFile).mock.calls[0]!;
    expect(name).toBe('modele-mise-en-demeure.docx');
    expect(blob.size).toBeGreaterThan(2_000);
  });

  it('shows a template in a window, in read only, before it is downloaded', async () => {
    openAs('cl', '/compte?onglet=kit-modeles');
    const words = await screen.findAllByRole('button', { name: /^Télécharger en Word : / });
    expect(screen.getAllByRole('button', { name: /^Aperçu : / })).toHaveLength(words.length);
    const opener = screen.getByRole('button', { name: 'Aperçu : Mise en demeure' });
    await userEvent.click(opener);
    const shown = await screen.findByRole('dialog', { name: 'Aperçu : Mise en demeure' });
    expect(await within(shown).findByRole('region', { name: 'Aperçu en lecture seule' })).toBeVisible();
    expect(await within(shown).findByText(/avec les valeurs d’exemple/)).toBeVisible();
    expect(within(shown).queryByText(/^Masqu/)).toBeNull();
    // Downloaded from there too, once read.
    expect(within(shown).getByRole('button', { name: 'Télécharger en Word : Mise en demeure' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(opener).toHaveFocus();
    expect(platform.saveFile).not.toHaveBeenCalled();
  });

  it('says so when the file cannot be written', async () => {
    openAs('cl', '/compte?onglet=kit-modeles');
    const button = await screen.findByRole('button', { name: 'Télécharger en Word : Facture' });
    server.use(http.get('*/templates/fac-com', () => HttpResponse.json({}, { status: 500 })));
    await userEvent.click(button);
    expect(await screen.findByText(/n’a pas pu être préparé/)).toBeVisible();
    expect(platform.saveFile).not.toHaveBeenCalled();
  });

  it('names a file without accents or spaces', () => {
    expect(wordFileName('Proposition d’échéancier')).toBe('modele-proposition-d-echeancier.docx');
  });
});
