import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AffichageCompact, Avis, BandeauDelegation, Pagination, Toolbar, type ToolbarProps } from './index';
import { axeViolations, renderUi } from './testing';

const noop = () => {};
const compact = (children: ReactNode) => renderUi(<AffichageCompact value>{children}</AffichageCompact>);
const filter = (label: string, value = 'Tous', onChange: (value: string) => void = noop) => ({ label, value, options: ['Tous', 'Un'], onChange });

describe('Toolbar, compact', () => {
  const bar = (props: Partial<ToolbarProps>) => <Toolbar query="" onQuery={noop} {...props} />;

  it('groups three filters behind one button, which counts those in use', async () => {
    const change = vi.fn();
    const { container } = compact(bar({ filters: [filter('Statut', 'Un'), filter('Gestionnaire', 'Tous', change), filter('Mode')] }));
    expect(screen.queryByRole('combobox', { name: 'Statut' })).toBeNull();
    // Its icon and the number in use; the words are in its name and its tooltip.
    const opener = screen.getByRole('button', { name: 'Filtres (1)' });
    expect(opener).toHaveAttribute('title', 'Filtres (1)');
    await userEvent.click(opener);
    const panel = screen.getByRole('dialog', { name: 'Filtres' });
    expect(within(panel).getByRole('combobox', { name: 'Statut' })).toHaveValue('Un');
    await userEvent.selectOptions(within(panel).getByRole('combobox', { name: 'Gestionnaire' }), 'Un');
    expect(change).toHaveBeenCalledWith('Un');
    expect(await axeViolations(container)).toEqual([]);
  });
  it('leaves two filters in the bar, and three on the web', () => {
    const { unmount } = compact(bar({ filters: [filter('Statut'), filter('Mode')] }));
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    unmount();
    renderUi(bar({ filters: [filter('Statut'), filter('Mode'), filter('Gestionnaire')] }));
    expect(screen.getAllByRole('combobox')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Filtres/u })).toBeNull();
  });
  it('names the creditor only while one is chosen', () => {
    const { unmount } = compact(bar({ scope: { name: 'Tous les créanciers' } }));
    expect(screen.queryByText('Tous les créanciers')).toBeNull();
    unmount();
    compact(bar({ scope: { name: 'Médiatel', onReset: noop } }));
    expect(screen.getByRole('button', { name: 'Revenir à tous les créanciers' })).toBeVisible();
  });
});

describe('Pagination, compact', () => {
  it('keeps the count alone when there is nothing to turn', () => {
    const { unmount } = compact(<Pagination total={5} page={1} size={25} unit="conversations" onPage={noop} onSize={noop} />);
    expect(screen.getByText('1–5 sur 5 conversations')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    compact(<Pagination total={248} page={1} size={25} onPage={noop} onSize={noop} />);
    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeVisible();
  });
});

describe('Avis', () => {
  it('opens and closes what it announces', async () => {
    const { container } = renderUi(
      <Avis title="2 envois incertains" text="Sans nouvelle depuis 48 heures" actionLabel="Vérifier">
        <p>Bâtiplus SAS</p>
      </Avis>,
    );
    expect(screen.getByText('Bâtiplus SAS')).not.toBeVisible();
    const open = screen.getByRole('button', { name: 'Vérifier' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(open);
    expect(screen.getByText('Bâtiplus SAS')).toBeVisible();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Masquer' }));
    expect(screen.getByText('Bâtiplus SAS')).not.toBeVisible();
  });
  it('leads to another page', () => {
    renderUi(<Avis tone="info" title="2 dépôts" actionLabel="Voir les dépôts" actionHref="/debiteurs" />);
    expect(screen.getByRole('link', { name: 'Voir les dépôts' })).toHaveAttribute('href', '/debiteurs');
  });
});

it('BandeauDelegation names the Director', () => {
  renderUi(<BandeauDelegation directorName="Marie Dubreuil" kinds="administrative" />);
  expect(screen.getByRole('status')).toHaveTextContent('Pour le compte du DirecteurMarie DUBREUIL · délégation administrative.');
});
