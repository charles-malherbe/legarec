import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EcranApplication, LigneSections, Onglets, PageHeader, Toolbar, type EntreeDuMenu, type PageHeaderProps } from './index';

const show = (menu: EntreeDuMenu, head: Partial<PageHeaderProps> = {}, bar = true) => {
  const onFacts = vi.fn();
  const view = render(
    <EcranApplication menu={menu} onFacts={onFacts}>
      <PageHeader
        title="Débiteurs"
        description="248 débiteurs"
        actions={[{ label: 'Nouveau débiteur', primary: true }]}
        stats={[{ label: 'Encours', value: '12 €' }]}
        {...head}
      />
      {bar && <Toolbar main label="Filtrer les débiteurs" />}
    </EcranApplication>,
  );
  return { onFacts, ...view };
};
const MENU = { label: 'Débiteurs', exact: true };

describe('a page in the desktop application (26/12/2026)', () => {
  it('leaves its name to the menu, its count to the status bar and its buttons to the bar of filters', async () => {
    const { onFacts } = show(MENU);
    // Still there for who moves from title to title with a screen reader.
    expect(screen.getByRole('heading', { level: 1, name: 'Débiteurs' })).toHaveClass(/hidden/);
    expect(screen.queryByText('248 débiteurs')).toBeNull();
    expect(onFacts).toHaveBeenLastCalledWith({ text: '248 débiteurs', status: undefined });
    const bar = screen.getByRole('toolbar', { name: 'Filtrer les débiteurs' });
    expect(within(bar).getByRole('button', { name: /Nouveau débiteur/ })).toBeVisible();
    // Asked for by their button, in the bar as the others (27/12/2026).
    expect(screen.queryByText('Encours')).toBeNull();
    await userEvent.click(within(bar).getByRole('button', { name: 'Statistiques' }));
    // The figures come after the bar, in the order of the keyboard too.
    expect(bar.compareDocumentPosition(screen.getByText('Encours')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('writes nowhere a subtitle that only explains the page', () => {
    const { onFacts } = show(MENU, { description: 'Messages reçus et envoyés par le cabinet' });
    expect(screen.queryByText('Messages reçus et envoyés par le cabinet')).toBeNull();
    expect(onFacts).toHaveBeenLastCalledWith(null);
  });
  it('gives the state of the service to the status bar, and takes it back when the page closes', () => {
    const { onFacts, unmount } = show(MENU, { description: ' ', status: { label: 'Synchronisée il y a 1 min', tone: 'success' } });
    expect(onFacts).toHaveBeenLastCalledWith({ text: '', status: { label: 'Synchronisée il y a 1 min', tone: 'success' } });
    unmount();
    expect(onFacts).toHaveBeenLastCalledWith(null);
  });
  it('puts its buttons at the end of the line of its sections, and leaves the web application as it is (27/12/2026)', async () => {
    const page = (
      <>
        <PageHeader title="Débiteurs" description="248 débiteurs" stats={[{ label: 'Encours', value: '12 €' }]} />
        <LigneSections>
          <Onglets label="Sections" variant="underline" items={[{ label: 'Banque', selected: true, pick: vi.fn() }]} />
        </LigneSections>
      </>
    );
    const { unmount } = render(
      <EcranApplication menu={MENU} onFacts={vi.fn()}>
        {page}
      </EcranApplication>,
    );
    const line = within(screen.getByRole('tablist', { name: 'Sections' }).parentElement!);
    await userEvent.click(line.getByRole('button', { name: 'Statistiques' }));
    expect(screen.getByText('Encours')).toBeVisible();
    unmount();
    render(page);
    expect(within(screen.getByRole('tablist', { name: 'Sections' }).parentElement!).getByRole('heading', { level: 1 })).toBeVisible();
  });
  it('keeps its count beside its buttons without a bar', () => {
    const { onFacts } = show(MENU, {}, false);
    expect(screen.getByText('248 débiteurs')).toBeVisible();
    expect(screen.getByRole('button', { name: /Nouveau débiteur/ })).toBeVisible();
    expect(onFacts).toHaveBeenLastCalledWith(null);
  });
  it.each([
    ['a page the menu does not name', { label: 'Débiteurs', exact: false }, { title: 'Importer des factures' }],
    ['a step inside a page of the menu', MENU, { title: 'Réglages de la boîte', titled: true }],
  ])('keeps the title and the subtitle of %s', (_, menu, head) => {
    show(menu, head);
    expect(screen.getByRole('heading', { level: 1, name: head.title })).not.toHaveClass(/hidden/);
    expect(screen.getByText('248 débiteurs')).toBeVisible();
  });
});
