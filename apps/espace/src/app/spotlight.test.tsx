import type { Notification } from '@legarec/contracts';
import { ToastProvider } from '@legarec/ui';
import { MantineProvider } from '@mantine/core';
import { renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, openAs } from '../testing';
import { useNewNotifications } from './useNewNotifications';

mockApi();
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
const options = async (account: string, typed = '') => {
  openAs(account, '/compte');
  await screen.findByRole('tab', { name: 'Profil' });
  await userEvent.keyboard('/');
  const field = await screen.findByPlaceholderText('Débiteur, SIRET, SIREN, facture…');
  if (typed) await userEvent.type(field, typed);
  await screen.findByRole('group', { name: typed ? 'Pages' : 'Accès rapide' });
  return screen.getAllByRole('option').map((option) => option.textContent ?? '');
};

describe('the moves of the search', () => {
  it('lists every screen of the role, and what it may create', async () => {
    const found = (await options('ad')).join('\n');
    for (const text of ['Nouveau débiteur', 'Nouveau créancier', 'Importer des factures', 'Facturation', 'Équipe', 'Centre d’aide'])
      expect(found).toContain(text);
  });
  it('offers an officer nothing they cannot open', async () => {
    const found = (await options('hb')).join('\n');
    for (const text of ['Nouveau débiteur', 'Nouveau créancier', 'Importer des factures', 'Équipe', 'Paramètres techniques']) expect(found).not.toContain(text);
    expect(found).toContain('Débiteurs');
  });
  it('offers the Developer every screen of the Director, a new debtor too (19/12/2026)', async () => {
    const found = (await options('dev')).join('\n');
    for (const text of ['Nouveau débiteur', 'Nouveau créancier', 'Importer des factures', 'Facturation', 'Équipe', 'Relances', 'Contentieux'])
      expect(found).toContain(text);
    expect(found).toContain('Paramètres techniques');
  });
  it('opens what it is asked to create', async () => {
    openAs('cl', '/');
    await screen.findByRole('heading', { name: 'Bonjour Camille' });
    await userEvent.keyboard('/');
    await userEvent.type(await screen.findByPlaceholderText('Débiteur, SIRET, SIREN, facture…'), 'nouveau deb');
    await userEvent.click(await within(await screen.findByRole('group', { name: 'Actions' })).findByRole('option', { name: /^.?Nouveau débiteur/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Nouveau débiteur' })).toBeVisible();
  });
});

describe('the notifications received', () => {
  const item = (id: string, unread = true): Notification => ({
    id,
    kind: 'PAYMENT',
    text: `Paiement ${id}`,
    meta: 'Maintenant',
    href: `/debiteurs/${id}`,
    unread,
  });
  const follow = (first: Notification[] | undefined) => {
    const open = vi.fn();
    const hook = renderHook(({ items }: { items: Notification[] | undefined }) => useNewNotifications(items, open), {
      wrapper: ({ children }) => (
        <MantineProvider env="test">
          <ToastProvider>{children}</ToastProvider>
        </MantineProvider>
      ),
      initialProps: { items: first },
    });
    return { open, receive: (items: Notification[]) => hook.rerender({ items }) };
  };
  it('says the new ones alone, once, and opens them', async () => {
    const { open, receive } = follow(undefined);
    receive([item('a')]);
    expect(screen.queryByText('Paiement a')).toBeNull();
    receive([item('b'), item('c', false), item('a')]);
    expect(await screen.findByText('Paiement b')).toBeVisible();
    expect(screen.queryByText('Paiement c')).toBeNull();
    receive([item('b'), item('a')]);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
    await waitFor(() => expect(screen.queryByText('Paiement b')).toBeNull());
  });
  it('counts them beyond three', async () => {
    const { open, receive } = follow([]);
    receive(['a', 'b', 'c', 'd'].map((id) => item(id)));
    expect(await screen.findByText('4 nouvelles notifications.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
    expect(open).toHaveBeenCalledWith(undefined);
  });
});
