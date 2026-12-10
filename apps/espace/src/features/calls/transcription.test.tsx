import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { resetCases } from '../../mocks/routes/cases';
import { mockApi, openAs } from '../../testing';

// Question 72: a call is transcribed after it has ended, never while it goes on. Question 362: only once « Résumer » is
// pressed, never at the hang-up.
vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  resetCases();
});

it('shows nothing of the call while it goes on, then proposes its transcription with the summary', async () => {
  openAs('cl', '/appels');
  expect(await screen.findByText('Assistant IA · après l’appel')).toBeVisible();
  expect(screen.getByText('Une fois l’appel terminé, « Résumer » demande sa transcription et son résumé à l’assistant.')).toBeVisible();
  expect(screen.queryByText(/gros retard de chantier/u)).toBeNull();
  expect(screen.queryByText(/en direct/u)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Appliquer à la fiche' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Résumer' }));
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

// Question 362: the summary is asked by « Résumer », never at the hang-up; the screen says while it is prepared.
it('asks the summary on « Résumer » alone, and says while it is being prepared', async () => {
  callState.summary = 'pending';
  openAs('cl', '/appels');
  expect(await screen.findByText('Assistant IA · après l’appel')).toBeVisible();
  expect(callState.summaries).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
  expect(await screen.findByText('L’assistant peut transcrire l’enregistrement de l’appel et vous proposer la fiche.')).toBeVisible();
  expect(callState.summaries).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Résumer' }));
  expect(await screen.findByText('Transcription et résumé de l’appel en préparation…')).toBeVisible();
  await waitFor(() => expect(callState.summaries).toEqual(['demo']));
  expect(screen.getByText('Transcription et résumé de l’appel en préparation…')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Appliquer à la fiche' })).toBeNull();
});

it('says when the summary could not be prepared, and leaves the sheet to fill', async () => {
  callState.summary = 'failed';
  openAs('cl', '/appels');
  await userEvent.click(await screen.findByRole('button', { name: 'Raccrocher' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Résumer' }));
  expect(await screen.findByText('Le résumé de l’appel n’a pas pu être préparé. Qualifiez l’appel vous-même.')).toBeVisible();
  expect(screen.queryByRole('list', { name: 'Transcription de l’appel' })).toBeNull();
  expect(screen.getByText('À qualifier')).toBeVisible();
});

it('offers « Résumer » when the announcement is confirmed after the call, and asks nothing before (question 362)', async () => {
  openAs('cl', '/appels');
  await userEvent.click(await screen.findByLabelText(/Annonce de l’enregistrement/u));
  await userEvent.click(screen.getByRole('button', { name: 'Raccrocher' }));
  expect(screen.getByText('Assistant IA · en attente du consentement')).toBeVisible();
  expect(callState.summaries).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'L’annonce a été faite' }));
  expect(callState.summaries).toEqual([]);
  await userEvent.click(await screen.findByRole('button', { name: 'Résumer' }));
  expect(await screen.findByText('Assistant IA · résumé de l’appel')).toBeVisible();
  expect(callState.summaries).toEqual(['demo']);
});

it('asks nothing when the assistant is off', async () => {
  callState.aiEnabled = false;
  openAs('cl', '/appels');
  await userEvent.click(await screen.findByRole('button', { name: 'Raccrocher' }));
  await screen.findByRole('heading', { name: "Qualifier l'appel" });
  expect(screen.queryByText(/Assistant IA/u)).toBeNull();
  expect(callState.summaries).toEqual([]);
});
