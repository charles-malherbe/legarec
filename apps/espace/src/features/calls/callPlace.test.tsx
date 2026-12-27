import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
/** A window of this width and height, for the questions the page asks: jsdom answers none. */
const windowOf = (width: number, height: number) => {
  window.innerWidth = width;
  vi.stubGlobal('matchMedia', (query: string) => {
    const holds = (part: string) =>
      [...part.matchAll(/\((min|max)-(width|height): (\d+)px\)/gu)].every(([, side, axis, value]) => {
        const size = axis === 'width' ? width : height;
        return side === 'min' ? size >= Number(value) : size <= Number(value);
      });
    const matches = /(?:width|height)/u.test(query) && query.split(',').some(holds);
    return { matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined };
  });
};
beforeEach(() => {
  resetCalls();
  resetCases();
});
afterEach(() => vi.unstubAllGlobals());
const tab = (name: RegExp) => screen.findByRole('tab', { name });
const sheet = () => screen.queryByRole('heading', { name: "Qualifier l'appel" });
const queue = () => screen.queryByRole('region', { name: "File d'appels" });

describe('« Appels » on the room it has (27/12/2026)', () => {
  it('on a laptop, keeps the sheet and shows one part at a time beside it', async () => {
    windowOf(1366, 728);
    callState.active = false;
    openAs('cl', '/appels');
    expect(await tab(/^File/u)).toHaveAttribute('aria-selected', 'true');
    expect(sheet()).toBeVisible();
    expect(queue()).toBeVisible();
    // The call leaves: the script takes the place of the queue.
    await userEvent.click(screen.getByRole('button', { name: 'Appeler' }));
    expect(await tab(/^Script/u)).toHaveAttribute('aria-selected', 'true');
    expect(queue()).toBeNull();
    await userEvent.click(await tab(/^Coordonnées/u));
    expect(screen.getByRole('region', { name: '3. Coordonnées du débiteur' })).toBeVisible();
    expect(sheet()).toBeVisible();
  });

  it('puts what the result asks for and the notes under two tabs, and keeps what was typed', async () => {
    windowOf(1366, 728);
    openAs('cl', '/appels');
    const notes = await screen.findByRole('textbox', { name: "Notes d'appel" });
    await userEvent.type(notes, ' Rappeler mardi.');
    await userEvent.click(screen.getByRole('button', { name: /Promesse$/u }));
    expect(screen.getByRole('textbox', { name: 'Montant promis' })).toBeVisible();
    expect(notes).not.toBeVisible();
    await userEvent.click(await tab(/^Paiement/u));
    expect(screen.getByRole('combobox', { name: 'Moyen de paiement' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Montant promis' })).toBeNull();
    await userEvent.click(await tab(/^Notes/u));
    expect(notes).toBeVisible();
    expect((notes as HTMLTextAreaElement).value).toMatch(/Rappeler mardi\.$/u);
  });

  it('in a smaller window, the sheet is a tab too: a key of a result opens it', async () => {
    windowOf(1093, 574);
    openAs('cl', '/appels');
    const parts = within(await screen.findByRole('tablist', { name: 'Parties de l’appel' }));
    expect(parts.getByRole('tab', { name: /^Script/u })).toHaveAttribute('aria-selected', 'true');
    expect(sheet()).toBeNull();
    await userEvent.keyboard('2');
    expect(parts.getByRole('tab', { name: /^Fiche/u })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Échéancier$/u })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(parts.getByRole('tab', { name: /^File/u }));
    expect(queue()).toBeVisible();
  });

  it('shows everything together on a large screen', async () => {
    windowOf(1920, 1040);
    openAs('cl', '/appels');
    await screen.findByRole('heading', { name: "Qualifier l'appel" });
    expect(queue()).toBeVisible();
    expect(screen.getByRole('region', { name: '3. Coordonnées du débiteur' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: /^Coordonnées/u })).toBeNull();
  });
});
