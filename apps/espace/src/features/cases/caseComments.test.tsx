import { caseComments } from '@legarec/contracts';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetCaseComments } from '../../mocks/routes/caseComments';
import { setAccount } from '../../mocks/state';
import { mockApi, openAs } from '../../testing';

mockApi();
afterEach(() => resetCaseComments());
const read = async (account: string, caseId = 'demo') => {
  setAccount(account);
  const answer = await fetch(`/api/cases/${caseId}/comments`);
  return { status: answer.status, body: answer.ok ? caseComments.parse(await answer.json()) : null };
};

/** No tab « Commentaires » since 20/12/2026; the comments written stay with the case, for the file of the creditor. */
describe('internal comments of a case', () => {
  it('have no tab any more: an old address opens the overview, and nothing on an invoice leads to them', async () => {
    openAs('cl', '/debiteurs/demo?onglet=commentaires');
    expect(await screen.findByRole('tab', { name: /^Vue d’ensemble/u, selected: true })).toBeVisible();
    expect(screen.queryByRole('tab', { name: /^Commentaires/u })).toBeNull();
    expect(screen.queryByRole('button', { name: /commentaires? sur la facture/u })).toBeNull();
    // Kept with the case, read as before by whoever reads it.
    expect((await read('cl')).body?.items.length).toBeGreaterThan(0);
    expect((await read('hb')).status).toBe(404);
  });
});
