import { screen } from '@testing-library/react';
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

  it('is a list of the system drawn as the pill, in the colour of the status chosen', async () => {
    const onChange = vi.fn();
    const { container } = renderUi(<ChoixPastille label="Statut de la facture F-1" value="TO_PROCESS" options={options} onChange={onChange} />);
    const list = screen.getByRole('combobox', { name: 'Statut de la facture F-1' });
    expect(list.closest('[data-tone]')).toHaveAttribute('data-tone', 'warning');
    await userEvent.selectOptions(list, 'SETTLED');
    expect(onChange).toHaveBeenCalledWith('SETTLED');
    expect(await axeViolations(container)).toEqual([]);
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
