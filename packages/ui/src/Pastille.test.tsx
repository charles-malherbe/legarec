import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChoixPastille, FiltrePastilles, Pastille } from './Pastille';
import { axeViolations, renderUi } from './testing';

const options = [
  { value: 'TO_PROCESS', label: 'À traiter', tone: 'warning' as const },
  { value: 'SETTLED', label: 'Facture réglée', tone: 'success' as const },
];

describe('Pastille (17/12/2026)', () => {
  it('shows a status in the colour of its kind', () => {
    renderUi(<Pastille label="Facture réglée" tone="success" />);
    expect(screen.getByText('Facture réglée').closest('[data-tone]')).toHaveAttribute('data-tone', 'success');
  });

  it('is the pill of the status, in its colour, opening a menu of the statuses with the current one ticked (20/12/2026)', async () => {
    const onChange = vi.fn();
    const { container } = renderUi(<ChoixPastille label="Statut de la facture F-1" value="TO_PROCESS" options={options} onChange={onChange} />);
    const pill = screen.getByRole('button', { name: 'Statut de la facture F-1 : À traiter' });
    expect(pill).toHaveAttribute('data-tone', 'warning');
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(pill);
    const menu = await screen.findByRole('menu', { name: /^Statut de la facture F-1/u });
    expect(within(menu).getByRole('menuitemradio', { name: 'À traiter' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(menu).getByRole('menuitemradio', { name: 'Facture réglée' }));
    expect(onChange).toHaveBeenCalledWith('SETTLED');
  });

  it('changes nothing when the current status is picked again', async () => {
    const onChange = vi.fn();
    renderUi(<ChoixPastille label="Statut de la facture F-1" value="TO_PROCESS" options={options} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: /^Statut de la facture F-1/u }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'À traiter' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('filters with pills, one pressed at a time, « Tous » first', async () => {
    const onChange = vi.fn();
    const { container } = renderUi(
      <FiltrePastilles label="Statut des factures" allLabel="Tous les statuts" value="SETTLED" options={options} onChange={onChange} />,
    );
    expect(screen.getByRole('button', { name: 'Facture réglée' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Tous les statuts' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'À traiter' }));
    expect(onChange).toHaveBeenLastCalledWith('TO_PROCESS');
    await userEvent.click(screen.getByRole('button', { name: 'Facture réglée' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(await axeViolations(container)).toEqual([]);
  });
});
