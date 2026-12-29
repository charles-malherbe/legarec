import type { CaseDetail } from '@legarec/contracts';
import { needsFirstLetter } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { call, mockApi, openAs } from '../testing';

// Question 83: the first letter is always a registered letter, and no reminder leaves before it.
const server = mockApi();
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const REGISTERED = 'Lettre recommandée avec AR (MySendingBox)';

describe('what waits for the first letter of a case', () => {
  it('is everything but the friendly reminder by registered letter, and its PDF alone', () => {
    for (const template of ['FIRM', 'FORMAL_NOTICE'] as const)
      for (const channel of ['EMAIL_PDF', 'REGISTERED_LETTER', 'LETTER', 'DOWNLOAD'] as const) expect(needsFirstLetter(template, channel)).toBe(true);
    expect(needsFirstLetter('FRIENDLY', 'EMAIL_PDF')).toBe(true);
    expect(needsFirstLetter('FRIENDLY', 'LETTER')).toBe(true);
    expect(needsFirstLetter('FRIENDLY', 'REGISTERED_LETTER')).toBe(false);
    expect(needsFirstLetter('FRIENDLY', 'DOWNLOAD')).toBe(false);
    expect(needsFirstLetter('PAYMENT_PLAN', 'EMAIL_SIGNATURE')).toBe(true);
    expect(needsFirstLetter('PAYMENT_PLAN', 'LETTER')).toBe(false);
    for (const channel of ['EMAIL_PDF', 'LETTER', 'DOWNLOAD'] as const) expect(needsFirstLetter('CLEARANCE', channel)).toBe(false);
  });
});

describe('a reminder from the case', () => {
  it('without a first letter, offers the friendly one by registered letter, and nothing else', async () => {
    const detail = (await (await call('cl', '/cases/demo')).json()) as CaseDetail;
    server.use(http.get('/api/cases/demo', () => HttpResponse.json({ ...detail, path: 'demo', firstLetter: null })));
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
    expect(await screen.findByLabelText('Canal')).toHaveValue('REGISTERED_LETTER');
    expect(screen.getByLabelText('Modèle')).toHaveValue('FRIENDLY');
    expect(screen.getByLabelText('Destinataire')).toHaveValue(detail.mainContact.address);
    expect(screen.queryByText(/Aucun premier courrier/u)).toBeNull();
    const send = screen.getByRole('button', { name: 'Envoyer la relance' });
    expect(send).toBeEnabled();
    // Neither an e-mail nor a text before it, whatever the template.
    for (const channel of ['EMAIL', 'SMS']) {
      await userEvent.selectOptions(screen.getByLabelText('Canal'), channel);
      expect(screen.getByText(/aucun e-mail ni SMS ne part avant lui/u)).toBeVisible();
      expect(send).toBeDisabled();
    }
    // Nor a registered letter that quotes it.
    await userEvent.selectOptions(screen.getByLabelText('Canal'), 'REGISTERED_LETTER');
    await userEvent.selectOptions(screen.getByLabelText('Modèle'), 'FIRM');
    expect(send).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Modèle'), 'FRIENDLY');
    await userEvent.click(send);
    const dialog = await inDialog();
    expect(dialog.getByText('Courrier recommandé')).toBeVisible();
    expect(dialog.getByText('Cette relance')).toBeVisible();
  });
  it('with a first letter, opens on the e-mail and the firm reminder, as before', async () => {
    openAs('cl', '/debiteurs/demo');
    await userEvent.click(await screen.findByRole('button', { name: 'Envoyer une relance' }));
    expect(await screen.findByLabelText('Canal')).toHaveValue('EMAIL');
    expect(screen.getByLabelText('Modèle')).toHaveValue('FIRM');
    expect(screen.queryByText(/Aucun premier courrier/u)).toBeNull();
    expect(screen.getByRole('button', { name: 'Envoyer la relance' })).toBeEnabled();
  });
});

/** A sending channel of « Rédaction », a card whose name starts with its label. */
const channelCard = (label: string) => screen.getByRole('radio', { name: new RegExp(`^${label.replace(/[()]/gu, '\\$&')}`, 'u') });

describe('Rédaction', () => {
  it('sends a friendly reminder before the first letter by registered letter only, and still writes its PDF', async () => {
    openAs('cl', '/documents/rediger');
    await userEvent.click(await screen.findByRole('button', { name: /Paul MEUNIER/u }));
    await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/u }));
    const send = screen.getByRole('button', { name: 'Générer et envoyer' });
    // Proposed registered at once (28/12/2026): the first letter always is.
    expect(channelCard(REGISTERED)).toBeChecked();
    await userEvent.click(channelCard('E-mail avec PDF joint'));
    expect(screen.getByText(/rien ne part par e-mail ni par courrier simple avant lui/u)).toBeVisible();
    expect(send).toBeDisabled();
    // The PDF alone is sent to nobody.
    expect(screen.getByRole('button', { name: 'Générer' })).toBeEnabled();
    await userEvent.click(channelCard('Courrier simple (MySendingBox)'));
    expect(send).toBeDisabled();
    await userEvent.click(channelCard(REGISTERED));
    expect(screen.queryByText(/Aucun premier courrier/u)).toBeNull();
    expect(send).toBeEnabled();
    // The firm reminder quotes the first letter: neither sent nor written.
    await userEvent.click(screen.getByRole('radio', { name: /Relance ferme/u }));
    await userEvent.click(channelCard('Télécharger seulement'));
    expect(screen.getByRole('button', { name: 'Générer' })).toBeDisabled();
  });
  it('leaves out of a batch by e-mail whoever has no first letter, with the count of the API', async () => {
    openAs('cl', '/documents/rediger');
    await userEvent.click(await screen.findByRole('tab', { name: 'Envoi groupé' }));
    await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/u }));
    expect(await screen.findByText('3 débiteurs n’ont aucun premier courrier enregistré : ils sont exclus de cet envoi.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Générer et envoyer (35)' }));
    const dialog = await inDialog();
    expect(dialog.getByText('3 débiteurs sans premier courrier')).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Envoyer les 35 documents' }));
    expect(await screen.findByText('35 documents générés et mis en file d’envoi.')).toBeVisible();
  });
  it('keeps everyone in a batch of PDFs, or of registered letters', async () => {
    openAs('cl', '/documents/rediger');
    await userEvent.click(await screen.findByRole('tab', { name: 'Envoi groupé' }));
    await userEvent.click(screen.getByRole('radio', { name: /Relance amiable/u }));
    await screen.findByText(/ils sont exclus de cet envoi/u);
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }));
    const dialog = await inDialog();
    expect(dialog.queryByText(/sans premier courrier/u)).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Générer' }));
    expect(await screen.findByText('38 documents générés, sans envoi.')).toBeVisible();
    await userEvent.click(channelCard(REGISTERED));
    expect(screen.queryByText(/ils sont exclus de cet envoi/u)).toBeNull();
    expect(screen.getByRole('button', { name: 'Générer et envoyer (38)' })).toBeEnabled();
  });
});
