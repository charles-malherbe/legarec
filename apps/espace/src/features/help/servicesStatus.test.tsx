import { SERVICE_STATUS_IDS, type ServicesStatus } from '@legarec/contracts';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, openAs } from '../../testing';
import { ErrorPage } from '../error/ErrorPage';
import { SERVICES_STATUS_ANCHOR } from './ServicesStatusCard';

const server = mockApi();
const card = async () => within((await screen.findByRole('heading', { name: 'État des services' })).closest(`#${SERVICES_STATUS_ANCHOR}`) as HTMLElement);
/** The line of a service: its name, its state, and its reason when it has one. */
const line = (place: ReturnType<typeof within>, name: string) => place.getByText(name, { selector: 'dt, dt a' }).closest('div') as HTMLElement;
const answer = (services: ServicesStatus['services'], checkedAt = '2026-12-13T16:42:00.000Z') =>
  server.use(http.get('/api/services-status', () => HttpResponse.json({ checkedAt, services } satisfies ServicesStatus)));
const all = (state: ServicesStatus['services'][number]['state'], reason: ServicesStatus['services'][number]['reason'] = null) =>
  SERVICE_STATUS_IDS.map((id) => ({ id, state, reason }));

afterEach(() => vi.restoreAllMocks());

describe('« État des services »', () => {
  it('says what the API knows of each service, with the time it was checked, and never « Opérationnel »', async () => {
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
    const said = (name: string) => {
      const row = line(place, name);
      const state = within(row).getByText(/^(En service|Simulé|Non configuré|Incident|Coupé)$/u);
      return { state: state.textContent, tone: state.getAttribute('data-tone'), reason: row.querySelector('.reason')?.textContent ?? null };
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
    expect(place.queryByText('Opérationnel')).toBeNull();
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
    answered();
    expect(await place.findByText('Vérifié à 17:42')).toBeVisible();
    expect(place.queryByRole('status')).toBeNull();
  });

  it('says that the state is unavailable when the API does not answer, then reads it again on « Réessayer »', async () => {
    server.use(http.get('/api/services-status', () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 })));
    openAs('cl', '/aide');
    const place = await card();
    expect(await place.findByText('État indisponible')).toBeVisible();
    expect(place.getByText('Réessayez dans un instant.')).toBeVisible();
    expect(place.queryByText(/En service|Opérationnel|Vérifié à/u)).toBeNull();
    server.resetHandlers();
    answer(all('OPERATIONAL'));
    await userEvent.click(place.getByRole('button', { name: 'Réessayer' }));
    expect(await place.findByText('Vérifié à 17:42')).toBeVisible();
    expect(place.getAllByText('En service')).toHaveLength(SERVICE_STATUS_IDS.length);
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
      ['Messagerie (OVH)', '/parametres/techniques/boites'],
      ['Envoi des SMS (SMS Partner)', '/parametres/techniques/smspartner'],
      ['Téléphonie 3CX', '/parametres/techniques/telephonie'],
      ['Courriers et LRAR (MySendingBox)', '/parametres/techniques/courriers'],
      ['Vérification des adresses (Hunter.io)', '/parametres/techniques/verification'],
      ['Assistant IA', '/parametres/techniques/assistant'],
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
