import type { MemberActivity } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { ActiviteCollaborateur } from './ActiviteCollaborateur';
import { axeViolations, renderUi } from './testing';

const ACTIVITY: MemberActivity = {
  from: '2026-06-15',
  to: '2026-12-11',
  days: [
    { day: '2026-12-01', calls: 3, reminders: 2, messages: 0, payments: 0 },
    { day: '2026-12-11', calls: 1, reminders: 0, messages: 4, payments: 1 },
  ],
  goals: [
    { id: 'calls', done: 84, goal: 120, percent: 70 },
    { id: 'cashed', done: 1_240_000, goal: 4_000_000, percent: 31 },
  ],
};

it('draws the days and the goals, and says both in words and in a table', async () => {
  renderUi(<ActiviteCollaborateur activity={ACTIVITY} />);
  expect(await screen.findByRole('img', { name: '11 actions du 15/06/2026 au 11/12/2026, sur 2 jours' })).toBeVisible();
  expect(await screen.findByRole('img', { name: 'Objectifs atteints : Appels 70 %, Encaissements 31 %' })).toBeInTheDocument();
  expect(screen.getByText('84 sur 120 attendus depuis le début du mois')).toBeVisible();
  expect(screen.getByText(/^12.400.€ sur l’objectif mensuel du cabinet, 40.000.€$/u)).toBeVisible();
  // In French, in the colours of the firm.
  expect(screen.queryByText('Less')).toBeNull();
  expect(screen.getByText('Plus')).toBeInTheDocument();
  await userEvent.click(screen.getByText('Voir les données'));
  const rows = within(screen.getByRole('table', { name: 'Activité jour par jour' })).getAllByRole('row');
  expect(rows[1]).toHaveTextContent('11/12/2026');
  expect(await axeViolations(document.body)).toEqual([]);
});

it('says when nothing was done, and when no goal is set', async () => {
  renderUi(<ActiviteCollaborateur activity={{ ...ACTIVITY, days: [], goals: [] }} />);
  expect(screen.getByText('Aucune activité')).toBeVisible();
  expect(screen.getByText(/^Aucun objectif n’est fixé/)).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
});
