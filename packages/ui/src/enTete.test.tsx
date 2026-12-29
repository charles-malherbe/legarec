import { MemoryRouter } from 'react-router';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LigneChiffres } from './LigneChiffres';
import { Bouton } from './Bouton';
import { AffichageCompact } from './compact';
import { PageHeader, useStatistiques } from './PageHeader';

// The head of every page and its row of figures (24/12/2026).
describe('the head of a page', () => {
  it('reads the title, the subtitle, the state of the service, then the buttons', () => {
    render(
      <PageHeader
        title="E-mails"
        description="Messages du cabinet"
        status={{ label: 'Synchronisée', tone: 'success' }}
        actions={[{ label: 'Rédiger', primary: true }]}
      />,
    );
    const head = screen.getByRole('heading', { level: 1, name: 'E-mails' }).parentElement!;
    expect(head.textContent).toBe('E-mailsMessages du cabinetSynchroniséeRédiger');
    // Cut on a narrow screen, it stays whole in its title.
    expect(within(head).getByText('Messages du cabinet')).toHaveAttribute('title', 'Messages du cabinet');
  });

  it('keeps the line of the subtitle while it is awaited', () => {
    render(<PageHeader title="Débiteurs" description=" " />);
    const line = screen.getByRole('heading', { level: 1 }).nextElementSibling!.firstElementChild!;
    expect(line.textContent).not.toBe('');
    expect(line).not.toHaveAttribute('title');
  });
});

describe('the row of figures', () => {
  afterEach(() => vi.unstubAllGlobals());
  const drawn = (scrollWidth: number) => {
    let measure = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          measure = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const { container } = render(
      <LigneChiffres label="Chiffres clés">
        <div>
          <span>12</span>
        </div>
      </LigneChiffres>,
    );
    const row = screen.getByRole('region', { name: 'Chiffres clés' });
    Object.defineProperties(row, { clientWidth: { value: 358 }, scrollWidth: { value: scrollWidth } });
    act(() => measure());
    return { row, dots: () => [...container.querySelectorAll('[aria-hidden] > span')].map((dot) => dot.hasAttribute('data-on')) };
  };

  it('has neither a dot nor a stop of the keyboard when every figure shows', () => {
    const { row, dots } = drawn(358);
    expect(dots()).toEqual([]);
    expect(row).not.toHaveAttribute('tabindex');
  });

  it('counts the views of a row that slides, and follows the one shown', () => {
    const { row, dots } = drawn(717);
    expect(row).toHaveAttribute('tabindex', '0');
    expect(dots()).toEqual([true, false]);
    row.scrollLeft = 359;
    act(() => void row.dispatchEvent(new Event('scroll')));
    expect(dots()).toEqual([false, true]);
  });
});

describe('« Statistiques » (27/12/2026)', () => {
  const stats = [{ label: 'Encours total', value: '1 200 €' }];

  it('keeps the figures of a page away until they are asked for, then puts them away again', async () => {
    render(<PageHeader title="Débiteurs" description="248 débiteurs" stats={stats} actions={[{ label: 'Importer' }]} />);
    const button = screen.getByRole('button', { name: 'Statistiques' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Encours total')).toBeNull();
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('region', { name: 'Chiffres clés' })).getByText('Encours total')).toBeVisible();
    await userEvent.click(button);
    expect(screen.queryByText('Encours total')).toBeNull();
  });

  it('shows its icon alone in the desktop application, wherever it stands, and keeps its name (28/12/2026)', () => {
    const Lower = () => <Bouton {...useStatistiques().action} variant="secondary" size="sm" />;
    render(
      <AffichageCompact value>
        <PageHeader title="Débiteurs" description="248 débiteurs" stats={stats} />
        <Lower />
      </AffichageCompact>,
    );
    const buttons = screen.getAllByRole('button', { name: 'Statistiques' });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toHaveAttribute('data-icon-only');
      expect(button).toHaveAttribute('title', 'Statistiques');
      expect(button.querySelector('span:not([data-icon-label])')).toBeNull();
    }
  });
  it('shows words or an icon alone at the top of a page of the web application (29/12/2026)', () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Débiteurs"
          description="248 débiteurs"
          stats={stats}
          actions={[
            { label: 'Exporter', icon: 'download', iconOnly: true, items: [{ label: 'Fichier CSV' }] },
            { label: 'Changer de campagne', icon: 'transfer' },
            { label: 'Nouveau', primary: true },
          ]}
        />
      </MemoryRouter>,
    );
    // The buttons met on every page: an icon, whose name stays for screen readers and in the tooltip.
    expect(screen.getByRole('button', { name: 'Statistiques' })).toHaveAttribute('data-icon-only');
    expect(screen.getByRole('button', { name: 'Exporter' })).toHaveAttribute('title', 'Exporter');
    expect(screen.getByRole('button', { name: 'Exporter' }).querySelector('span:not([data-icon-label])')).toBeNull();
    // The others keep their words; on a phone the main one alone does.
    expect(screen.getByRole('button', { name: 'Changer de campagne' })).toHaveAttribute('data-phone-icon');
    expect(screen.getByRole('button', { name: 'Nouveau' })).not.toHaveAttribute('data-phone-icon');
  });

  it('has no such button on a page without figures', () => {
    render(<PageHeader title="Mon compte" description="Votre profil" />);
    expect(screen.queryByRole('button', { name: 'Statistiques' })).toBeNull();
  });
});
