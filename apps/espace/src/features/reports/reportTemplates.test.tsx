import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEntries, resetAudit } from '../../mocks/audit';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs } from '../../testing';

mockApi();
let saved: string[] = [];
let asked: string[] = [];
beforeEach(() => {
  resetSteering();
  resetAudit();
  saved = [];
  asked = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:report');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
  const fetch = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (init?.body && typeof init.body === 'string') asked.push(init.body);
    return fetch(input, init);
  });
});
afterEach(() => vi.restoreAllMocks());

const card = async () => within((await screen.findByRole('heading', { name: 'Modèles de rapport' })).closest('section') as HTMLElement);

/** Templates of the reports (17/12/2026): proposed by the AI or written by hand, saved only on a click. */
describe('the templates of the reports', () => {
  it('are proposed by the AI from a sentence, checked, changed, then saved by a click', async () => {
    openAs('hb', '/rapports');
    const templates = await card();
    await userEvent.click(templates.getByRole('button', { name: /Créer un modèle avec l’IA/u }));
    await userEvent.type(
      templates.getByLabelText(/Décrivez le rapport souhaité/u),
      'Rapport trimestriel avec la performance des gestionnaires et la balance âgée',
    );
    await userEvent.click(templates.getByRole('button', { name: /^Proposer un modèle/u }));
    await templates.findByText('Rapport trimestriel');
    expect(templates.getByText('Proposé par l’IA, à vérifier : relisez et modifiez le modèle avant de l’enregistrer.')).toBeTruthy();
    // Question 471: the aged balance is a part of the PDF and a sheet, no longer « Pas encore disponible ».
    expect(templates.getByText(/Performance des gestionnaires, Balance âgée$/u)).toBeTruthy();
    expect(templates.queryByText('Pas encore disponible')).toBeNull();
    // Nothing is saved by the proposal.
    expect(templates.queryAllByRole('button', { name: /^Modifier le modèle Rapport trimestriel/u })).toHaveLength(0);
    await userEvent.click(templates.getByRole('button', { name: 'Appliquer' }));
    const name = templates.getByLabelText(/Nom du modèle/u);
    expect((name as HTMLInputElement).value).toBe('Rapport trimestriel');
    await userEvent.clear(name);
    await userEvent.type(name, 'Équipe du trimestre');
    // Reordered: the team first.
    await userEvent.click(templates.getByRole('button', { name: 'Monter « Performance des gestionnaires »' }));
    await userEvent.click(templates.getByRole('button', { name: 'Enregistrer le modèle' }));
    await templates.findByText('Équipe du trimestre');
    expect(auditEntries().some((entry) => entry.what === 'Modèle de rapport créé')).toBe(true);
    const sent = asked.find((body) => body.includes('Équipe du trimestre'));
    expect(JSON.parse(sent!).sections).toEqual(['KEY_FIGURES', 'AMOUNTS', 'TEAM', 'OUTCOMES', 'AGED_BALANCE']);
  });

  it('shape « Générer le PDF » and « Exporter Excel » once chosen in « Modèle »', async () => {
    openAs('hb', '/rapports');
    await card();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Modèle' }), 'Synthèse mensuelle de l’équipe');
    await userEvent.click(screen.getByRole('button', { name: /^Exporter Excel/u }));
    await waitFor(() => expect(asked.some((url) => url.includes('/reports/export?creditor=all&period=month&template='))).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: /^Générer le PDF/u }));
    await waitFor(() => expect(asked.some((body) => body.includes('"template":"0193f2a0-7c00-7000-8000-000000000001"'))).toBe(true));
  });

  it('are changed and removed by their author, who directs or the manager only', async () => {
    openAs('hb', '/rapports');
    const templates = await card();
    await templates.findByText('Synthèse mensuelle de l’équipe');
    expect(templates.queryByRole('button', { name: /^Supprimer le modèle/u })).toBeNull();
    expect((await call('hb', '/report-templates/0193f2a0-7c00-7000-8000-000000000001', undefined, 'DELETE')).status).toBe(403);
    // The Developer reads and removes them as the Director (19/12/2026).
    expect((await call('dev', '/report-templates')).status).toBe(200);
    expect((await call('dev', '/report-templates/0193f2a0-7c00-7000-8000-000000000001', undefined, 'DELETE')).status).toBe(204);
  });
});
