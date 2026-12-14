import { SERVICE_STATUS_IDS, type ServicesStatus } from '@legarec/contracts';
import { focusManager } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, openAs } from '../../testing';
import { ErrorPage } from '../error/ErrorPage';
import { SERVICES_STATUS_ANCHOR } from './ServicesStatusCard';

const server = mockApi();
type Services = ServicesStatus['services'];
const card = async () => within((await screen.findByRole('heading', { name: 'État des services' })).closest(`#${SERVICES_STATUS_ANCHOR}`) as HTMLElement);
/** The line of a service: its name, its state, and its reason when it has one. */
const line = (place: ReturnType<typeof within>, name: string) => place.getByText(name, { selector: '.name, .name a' }).closest('li') as HTMLElement;
const answer = (services: Services, checkedAt = '2026-12-13T16:42:00.000Z') =>
  server.use(http.get('/api/services-status', () => HttpResponse.json({ checkedAt, services } satisfies ServicesStatus)));
const all = (state: Services[number]['state'], reason: Services[number]['reason'] = null) => SERVICE_STATUS_IDS.map((id) => ({ id, state, reason }));
/** The summary at the head of the card: its tone, its title and the count of the others. */
const summary = (place: ReturnType<typeof within>) => {
  const box = place.getByText(/^(Tous les services|\d+ services?) /u).closest('[data-tone]') as HTMLElement;
  return { tone: box.getAttribute('data-tone'), role: box.getAttribute('role'), text: box.textContent, icon: box.querySelector('svg') !== null };
};
/** Each family and its services, in the order of the card. */
const families = (place: ReturnType<typeof within>) =>
  place.getAllByRole('heading', { level: 3 }).map((heading: HTMLElement) => [
    heading.textContent,
    within(place.getByRole('list', { name: heading.textContent ?? '' }))
      .getAllByRole('listitem')
      .map((item) => item.querySelector('.name')?.textContent),
  ]);

afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
});

describe('« État des services »', () => {
  it('says what the API knows of each service, by family, incidents first, with the time it was checked', async () => {
    answer([
      { id: 'APP', state: 'OPERATIONAL', reason: null },
      { id: 'EMAILS', state: 'SIMULATED', reason: 'NOT_IN_PRODUCTION' },
      { id: 'MAILBOXES', state: 'INCIDENT', reason: 'MAILBOX_NOT_READ' },
      { id: 'SMS', state: 'NOT_CONFIGURED', reason: 'NO_KEY' },
      { id: 'TELEPHONY', state: 'SIMULATED', reason: 'TEST_SERVER' },
      { id: 'LETTERS', state: 'SIMULATED', reason: 'DIRECTOR_CHOICE' },
      { id: 'EMAIL_CHECKS', state: 'OFF', reason: 'MONTH_LIMIT' },
      { id: 'AI', state: 'OFF', reason: 'TURNED_OFF' },
      { id: 'ANTIVIRUS', state: 'INCIDENT', reason: 'FILES_WAITING' },
    ]);
    openAs('hb', '/aide');
    const place = await card();
    expect(await place.findByText('Vérifié à 17:42')).toBeVisible();
    // At a glance: the incidents by name, then how many are in each other state; its icon besides its colour.
    expect(summary(place)).toEqual({
      tone: 'danger',
      role: 'alert',
      text: '2 services en incident : Messagerie (OVH), Antivirus (ClamAV)1 non configuré · 3 simulés · 2 coupés · 1 en service',
      icon: true,
    });
    expect(families(place)).toEqual([
      ['Application', ['Application']],
      ['Messages', ['Messagerie (OVH)', 'Envoi des SMS (SMS Partner)', 'E-mails automatiques (Resend)', 'Téléphonie 3CX']],
      ['Courriers', ['Courriers et LRAR (MySendingBox)']],
      ['Outils', ['Antivirus (ClamAV)', 'Assistant IA', 'Vérification des adresses (Hunter.io)']],
    ]);
    const said = (name: string) => {
      const row = line(place, name);
      const state = within(row).getByText(/^(En service|Simulé|Non configuré|Incident|Coupé)$/u);
      const badge = state.closest('[data-tone]') as HTMLElement;
      expect(badge.querySelector('svg'), name).not.toBeNull();
      return { state: state.textContent, tone: badge.getAttribute('data-tone'), reason: row.querySelector('.reason')?.textContent ?? null };
    };
    expect(said('Application')).toEqual({ state: 'En service', tone: 'success', reason: null });
    expect(said('E-mails automatiques (Resend)')).toEqual({ state: 'Simulé', tone: 'info', reason: 'Pas en production : rien ne part vraiment' });
    expect(said('Messagerie (OVH)')).toEqual({ state: 'Incident', tone: 'danger', reason: 'Une boîte e-mail n’est plus relevée depuis 30 minutes' });
    expect(said('Envoi des SMS (SMS Partner)')).toEqual({ state: 'Non configuré', tone: 'warning', reason: 'Clé du prestataire absente' });
    expect(said('Téléphonie 3CX')).toEqual({ state: 'Simulé', tone: 'info', reason: 'Serveur de test' });
    expect(said('Courriers et LRAR (MySendingBox)')).toEqual({
      state: 'Simulé',
      tone: 'info',
      reason: 'Production non choisie par le Directeur : rien ne part vraiment',
    });
    expect(said('Vérification des adresses (Hunter.io)')).toEqual({
      state: 'Coupé',
      tone: 'neutral',
      reason: 'Limite du mois atteinte : reprise le mois prochain',
    });
    expect(said('Assistant IA')).toEqual({ state: 'Coupé', tone: 'neutral', reason: 'Coupé dans Paramètres techniques' });
    expect(said('Antivirus (ClamAV)')).toEqual({ state: 'Incident', tone: 'danger', reason: 'Fichiers reçus en attente d’analyse depuis 15 minutes' });
    expect(place.getAllByRole('listitem')).toHaveLength(SERVICE_STATUS_IDS.length);
    expect(place.queryByText(/Opérationnel/u)).toBeNull();
  });

  it('sums up in one sentence: all in service, the services simulated, or the incidents counted when there are many', async () => {
    // A reason said with a service in service is not shown: the reason is for the others only.
    answer(all('OPERATIONAL', 'TEST_SERVER'));
    const first = openAs('cl', '/aide');
    let place = await card();
    await place.findByText('Vérifié à 17:42');
    expect(summary(place)).toEqual({ tone: 'success', role: 'status', text: 'Tous les services sont en service', icon: true });
    expect(document.querySelectorAll(`#${SERVICES_STATUS_ANCHOR} .reason`)).toHaveLength(0);
    expect(place.queryByText('Serveur de test')).toBeNull();
    first.unmount();

    answer(SERVICE_STATUS_IDS.map((id): Services[number] => ({ id, state: id === 'EMAILS' || id === 'SMS' ? 'SIMULATED' : 'OPERATIONAL', reason: null })));
    const second = openAs('cl', '/aide');
    place = await card();
    await place.findByText('Vérifié à 17:42');
    expect(summary(place)).toEqual({ tone: 'info', role: 'status', text: '2 services simulés7 en service', icon: true });
    second.unmount();

    answer(SERVICE_STATUS_IDS.map((id, index): Services[number] => ({ id, state: index < 4 ? 'INCIDENT' : 'OFF', reason: null })));
    openAs('cl', '/aide');
    place = await card();
    await place.findByText('Vérifié à 17:42');
    expect(summary(place)).toEqual({ tone: 'danger', role: 'alert', text: '4 services en incident5 coupés', icon: true });
  });

  it('shows a skeleton while it reads, and nothing it does not know', async () => {
    let answered = () => {};
    const held = new Promise<void>((resolve) => (answered = resolve));
    server.use(
      http.get('/api/services-status', async () => {
        await held;
        return HttpResponse.json({ checkedAt: '2026-12-13T16:42:00.000Z', services: all('OPERATIONAL') } satisfies ServicesStatus);
      }),
    );
    openAs('cl', '/aide');
    const place = await card();
    expect(place.getByRole('status')).toHaveTextContent('Chargement en cours…');
    expect(place.queryByText('En service')).toBeNull();
    expect(place.queryByText(/^Vérifié à/u)).toBeNull();
    expect(place.queryByRole('button', { name: 'Actualiser' })).toBeNull();
    answered();
    expect(await place.findByText('Vérifié à 17:42')).toBeVisible();
    expect(place.queryByText('Chargement en cours…')).toBeNull();
  });

  it('says that the state is unavailable when the API does not answer, then reads it again on « Réessayer »', async () => {
    server.use(http.get('/api/services-status', () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 })));
    openAs('cl', '/aide');
    const place = await card();
    expect(await place.findByText('État indisponible')).toBeVisible();
    expect(place.getByText('Réessayez dans un instant.')).toBeVisible();
    expect(place.queryByText(/En service|en service|Opérationnel|Vérifié à/u)).toBeNull();
    server.resetHandlers();
    answer(all('OPERATIONAL'));
    await userEvent.click(place.getByRole('button', { name: 'Réessayer' }));
    expect(await place.findByText('Vérifié à 17:42')).toBeVisible();
    expect(place.getAllByText('En service')).toHaveLength(SERVICE_STATUS_IDS.length);
  });

  it('reads the state again on « Actualiser », asked by the person, and in the background when the page comes back', async () => {
    const sent: (string | null)[] = [];
    let checkedAt = '2026-12-13T16:42:00.000Z';
    let services: Services = all('OPERATIONAL');
    server.use(
      http.get('/api/services-status', ({ request }) => {
        sent.push(request.headers.get('x-background'));
        return HttpResponse.json({ checkedAt, services } satisfies ServicesStatus);
      }),
    );
    openAs('cl', '/aide');
    const place = await card();
    expect(await place.findByText('Vérifié à 17:42')).toBeVisible();
    checkedAt = '2026-12-13T16:43:00.000Z';
    services = SERVICE_STATUS_IDS.map((id): Services[number] => ({
      id,
      state: id === 'EMAILS' ? 'INCIDENT' : 'OPERATIONAL',
      reason: id === 'EMAILS' ? 'KEY_REFUSED' : null,
    }));
    await userEvent.click(place.getByRole('button', { name: 'Actualiser' }));
    expect(await place.findByText('Vérifié à 17:43')).toBeVisible();
    expect(summary(place).text).toBe('1 service en incident : E-mails automatiques (Resend)8 en service');
    checkedAt = '2026-12-13T16:44:00.000Z';
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await place.findByText('Vérifié à 17:44')).toBeVisible();
    expect(sent).toEqual([null, null, '1']);
  });

  it('leads the Director and the Developer to each section of Paramètres techniques, and nobody else', async () => {
    answer(all('OPERATIONAL'));
    const links = async (account: string) => {
      const view = openAs(account, '/aide');
      const place = await card();
      await place.findByText('Vérifié à 17:42');
      const found = place.queryAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
      view.unmount();
      return found;
    };
    const sections = [
      ['E-mails automatiques (Resend)', '/parametres/techniques/emails'],
      ['Envoi des SMS (SMS Partner)', '/parametres/techniques/smspartner'],
      ['Messagerie (OVH)', '/parametres/techniques/boites'],
      ['Téléphonie 3CX', '/parametres/techniques/telephonie'],
      ['Courriers et LRAR (MySendingBox)', '/parametres/techniques/courriers'],
      ['Assistant IA', '/parametres/techniques/assistant'],
      ['Vérification des adresses (Hunter.io)', '/parametres/techniques/verification'],
    ];
    expect(await links('ad')).toEqual(sections);
    expect(await links('dev')).toEqual(sections);
    expect(await links('cl')).toEqual([]);
    expect(await links('hb')).toEqual([]);
  });

  it('is where « État des services » of the error page leads', async () => {
    const error = render(
      <MemoryRouter>
        <ErrorPage code={500} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'État des services' })).toHaveAttribute('href', `/aide#${SERVICES_STATUS_ANCHOR}`);
    error.unmount();
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
    openAs('cl', `/aide#${SERVICES_STATUS_ANCHOR}`);
    await card();
    expect(scrolled.mock.contexts.map((element) => (element as Element).id)).toContain(SERVICES_STATUS_ANCHOR);
  });
});
