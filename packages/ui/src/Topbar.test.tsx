import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Topbar } from './Topbar';

type Props = ComponentProps<typeof Topbar>;
const show = (items: Props['notifications']['items']) =>
  render(
    <MemoryRouter>
      <Topbar
        trail={[{ label: 'Portefeuille' }, { label: 'Débiteurs' }]}
        account={{ name: 'Camille Laurent', email: 'cl@legarec.fr', roleLabel: 'Responsable', extension: null }}
        presence={{ value: 'dispo', onChange: vi.fn() }}
        search={{ hits: [], query: '', onQuery: vi.fn(), onOpen: vi.fn() }}
        createItems={[{ group: 'Portefeuille', label: 'Débiteur', href: '/debiteurs/nouveau', icon: 'user-plus', key: 'D' }]}
        notifications={{ items, onRead: vi.fn(), onReadAll: vi.fn(), href: '/notifications', preferencesHref: '/compte' }}
        accountLinks={[]}
        display={{ value: { theme: 'light', display: { lowVision: false } } as Props['display']['value'], onChange: vi.fn() }}
        helpHref="/aide"
        keyGroups={[]}
        onGoTo={() => false}
        onLogout={vi.fn()}
      />
    </MemoryRouter>,
  );
const payment = { id: 'n1', text: 'Nordis a versé 12 500 €', meta: 'il y a 10 min', href: '/', icon: 'euro', tone: 'success', unread: true } as const;

describe('the top bar (20/12/2026)', () => {
  it('draws each notification with the icon of its kind, never a letter', async () => {
    show([payment]);
    await userEvent.click(screen.getByRole('button', { name: 'Notifications, 1 non lues' }));
    const item = screen.getByRole('link', { name: /Nordis a versé/u });
    expect(item.querySelector('[data-icone="euro"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Tout marquer comme lu' })).toBeVisible();
  });
  it('says that there is no notification, with nothing to mark as read', async () => {
    show([]);
    await userEvent.click(screen.getByRole('button', { name: /^Notifications/u }));
    const panel = within(screen.getByRole('region', { name: 'Notifications' }));
    expect(panel.getByText('Aucune notification')).toBeVisible();
    expect(panel.queryByRole('button', { name: 'Tout marquer comme lu' })).toBeNull();
    await userEvent.click(panel.getByRole('button', { name: /^Non lues/u }));
    expect(panel.getByText('Aucune notification non lue')).toBeVisible();
  });
  it('names the person beside the avatar, inside the name of the button', () => {
    show([]);
    expect(screen.getByRole('button', { name: 'Compte de Camille LAURENT, statut Disponible' })).toHaveTextContent('Camille LAURENT');
  });
});
