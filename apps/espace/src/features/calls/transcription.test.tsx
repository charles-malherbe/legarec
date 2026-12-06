import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

// Question 72: a call is transcribed after it has ended, never while it goes on.
vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
});

it('shows nothing of the call while it goes on, then proposes its transcription with the summary', async () => {
  openAs('cl', '/appels');
  expect(await screen.findByText('Assistant IA · après l’appel')).toBeVisible();
  expect(screen.getByText('La transcription et le résumé de l’appel vous seront proposés ici une fois l’appel terminé.')).toBeVisible();
  expect(screen.queryByText(/gros retard de chantier/u)).toBeNull();
  expect(screen.queryByText(/en direct/u)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Appliquer à la fiche' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
  expect(await screen.findByText('Assistant IA · résumé de l’appel')).toBeVisible();
  const transcript = screen.getByRole('list', { name: 'Transcription de l’appel' });
  expect(within(transcript).getByText(/gros retard de chantier/u)).toBeVisible();
  expect(screen.getByText('Promesse 18 600 €')).toBeVisible();
  // Still a suggestion: nothing is applied without a click.
  expect(screen.getByText('À qualifier')).toBeVisible();
  expect(callState.decisions).toEqual([]);
});

it('records and transcribes nothing until the recording is announced', async () => {
  openAs('cl', '/appels');
  await userEvent.click(await screen.findByLabelText(/Annonce de l’enregistrement/u));
  expect(screen.getByText('Assistant IA · en attente du consentement')).toBeVisible();
  expect(screen.getByText('Rien n’est enregistré ni transcrit tant que l’annonce de l’enregistrement n’a pas été faite au débiteur.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
  expect(screen.queryByRole('list', { name: 'Transcription de l’appel' })).toBeNull();
});
