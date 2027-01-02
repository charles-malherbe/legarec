import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetSettings, setFirmText } from '../../mocks/routes/settings';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs, pick, sheetText } from '../../testing';
import { wholeText } from '../../../../../packages/ui/src/testing';

mockApi();
beforeEach(() => {
  resetSteering();
  resetSettings();
  setFirmText('address', '10 rue de la Paix, 75002 Paris');
  setFirmText('siren', '732829007');
  setFirmText('vat', 'FR44732829007');
  setFirmText('rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007');
});
const inDialog = async () => within(await screen.findByRole('alertdialog'));
const list = async () => screen.findByRole('table', { name: 'Documents' });

describe('quotes and contracts, the answer noted by hand (question 299)', () => {
  it('saves a quote to a prospect as a draft, issues it, then notes its acceptance once', async () => {
    openAs('ad', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Devis/u }));
    await pick(screen.getByRole('combobox', { name: 'Choisir le client' }), 'Nouveau prospect');
    await userEvent.type(screen.getByLabelText(/^Raison sociale/u), 'Fromageries Vidal');
    await userEvent.type(screen.getByLabelText(/^SIREN/u), '51238');
    expect(screen.getByText('Le SIREN compte 9 chiffres.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Émettre le devis' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/^SIREN/u), '4920');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
    expect(await screen.findByText(/Brouillon enregistré pour Fromageries Vidal\. Vous seul le voyez\./u)).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: /^Devis/u }));
    const draft = await within(await list()).findByRole('row', { name: /Brouillon/u });
    await userEvent.click(within(draft).getByRole('button', { name: 'Reprendre le brouillon de devis pour Fromageries Vidal' }));
    expect(await screen.findByDisplayValue('Fromageries Vidal')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Émettre le devis' }));
    const dialog = await inDialog();
    expect(dialog.getByText(wholeText('Émettre le devis DE-2026-0043 pour Fromageries Vidal ?'))).toBeVisible();
    expect(dialog.getByText('Valable jusqu’au')).toBeVisible();
    expect(dialog.queryByText(/signature électronique/u)).toBeNull();
    await userEvent.click(dialog.getByRole('button', { name: 'Émettre le devis' }));
    expect(await screen.findByText(wholeText('Devis DE-2026-0043 émis.'))).toBeVisible();

    const row = await within(await list()).findByRole('row', { name: /DE-2026-0043/u });
    expect(row).toHaveTextContent('Prospect · SIREN 512 384 920');
    expect(row).toHaveTextContent('En attente');
    expect(within(await list()).queryByRole('row', { name: /Brouillon/u })).toBeNull();
    await userEvent.click(within(row).getByRole('button', { name: 'Marquer accepté DE-2026-0043' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Marquer accepté' }));
    const accept = await inDialog();
    expect(accept.getByText(wholeText('Marquer accepté le devis DE-2026-0043 ?'))).toBeVisible();
    await userEvent.click(accept.getByRole('button', { name: 'Marquer accepté' }));
    expect(await screen.findByText(wholeText('Devis DE-2026-0043 marqué accepté.'))).toBeVisible();
    const accepted = await within(await list()).findByRole('row', { name: /DE-2026-0043/u });
    expect(await within(accepted).findByText('Accepté')).toBeVisible();
    expect(within(accepted).queryByRole('button', { name: /^Marquer/u })).toBeNull();
  });

  it('issues a contract to a creditor, without electronic signature, and notes the day of its second signature', async () => {
    openAs('cl', '/facturation');
    await userEvent.click(await screen.findByRole('radio', { name: /^Contrat/u }));
    // Signed on paper: one box for each of the two.
    await waitFor(() => expect(sheetText().match(/Date et signature/gu)).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Émettre le contrat' }));
    const dialog = await inDialog();
    expect(dialog.getByText(wholeText('Émettre le contrat CT-2026-0010 ?'))).toBeVisible();
    expect(dialog.getByText(/Marquer signé/u)).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Émettre le contrat' }));
    expect(await screen.findByText(wholeText('Contrat CT-2026-0010 émis.'))).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: /^Contrats/u }));
    const row = await within(await list()).findByRole('row', { name: /CT-2026-0010/u });
    expect(row).toHaveTextContent('En attente de signature');
    expect(row).toHaveTextContent('12 mois, reconductible');
    await userEvent.click(within(row).getByRole('button', { name: 'Marquer signé CT-2026-0010' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Marquer signé' }));
    await userEvent.click((await inDialog()).getByRole('button', { name: 'Marquer signé' }));
    expect(await screen.findByText(wholeText('Contrat CT-2026-0010 marqué signé.'))).toBeVisible();
    expect(await within(await within(await list()).findByRole('row', { name: /CT-2026-0010/u })).findByText('Signé')).toBeVisible();
    expect((await call('hb', '/billing/CT-2026-0010/decision', { decision: 'SIGNED', decidedOn: '2026-12-01' })).status).toBe(403);
  });

  it('prints a quote or a contract in PDF, and sends a contract to its creditor; a quote to a prospect, its PDF only (question 300)', async () => {
    openAs('ad', '/facturation');
    await userEvent.click(await screen.findByRole('tab', { name: /^Devis/u }));
    const prospect = await within(await list()).findByRole('row', { name: /DE-2026-0042/u });
    expect(within(prospect).getByRole('button', { name: 'Aperçu de DE-2026-0042' })).toBeEnabled();
    expect(within(prospect).getByRole('button', { name: 'Envoyer DE-2026-0042 au créancier' })).toBeDisabled();
    const quote = await within(await list()).findByRole('row', { name: /DE-2026-0040/u });
    expect(within(quote).getByRole('button', { name: 'Envoyer DE-2026-0040 au créancier' })).toBeEnabled();

    await userEvent.click(screen.getByRole('tab', { name: /^Contrats/u }));
    const contract = await within(await list()).findByRole('row', { name: /CT-2026-0009/u });
    expect(within(contract).getByRole('button', { name: 'Aperçu de CT-2026-0009' })).toBeEnabled();
    await userEvent.click(within(contract).getByRole('button', { name: 'Envoyer CT-2026-0009 au créancier' }));
    expect(await screen.findByDisplayValue('Contrat CT-2026-0009')).toBeVisible();
    expect(screen.getByText(/Pièce jointe : contrat-CT-2026-0009\.pdf\./u)).toBeVisible();
  });

  it('answers the requests of PDF and recipients of a quote or a contract as the API does', async () => {
    expect(await (await call('ad', '/billing/DE-2026-0042/recipients')).json()).toMatchObject({ fileName: 'devis-DE-2026-0042.pdf', contacts: [] });
    expect(await (await call('ad', '/billing/CT-2026-0009/recipients')).json()).toMatchObject({ fileName: 'contrat-CT-2026-0009.pdf' });
    expect((await call('hb', '/billing/CT-2026-0009/pdf', undefined, 'POST')).status).toBe(403);
  });
});
