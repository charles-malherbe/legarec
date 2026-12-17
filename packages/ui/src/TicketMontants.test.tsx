import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TicketMontants } from './TicketMontants';
import { axeViolations, renderUi } from './testing';

const lines = [
  { label: 'Montant principal', value: '18 600.00 €' },
  { label: 'Intérêts', value: '512.30 €', sign: '+' as const },
  { label: 'Frais', value: '40.00 €', sign: '+' as const },
  { label: 'Total à payer', value: '19 152.30 €', sign: '=' as const, total: true },
  { label: 'Total payé', value: '2 000.00 €', sign: '−' as const },
  { label: 'Reste à payer', value: '17 152.30 €', sign: '=' as const, total: true },
];

describe('TicketMontants (17/12/2026)', () => {
  it('is a table: each label heads its row, its amount beside it, with its sign', () => {
    renderUi(<TicketMontants caption="Montants de la facture F-1" lines={lines} />);
    const table = screen.getByRole('table', { name: 'Montants de la facture F-1' });
    expect(screen.getByRole('rowheader', { name: 'Intérêts' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(6);
    expect(rows[1]).toHaveTextContent('Intérêts+512.30 €');
    expect(rows[4]).toHaveTextContent('Total payé−2 000.00 €');
    expect(table.querySelectorAll('tr[data-total]')).toHaveLength(2);
  });

  it('says its caption when it is hidden, and passes axe', async () => {
    const { container } = renderUi(<TicketMontants caption="Montants du dossier" hideCaption lines={lines} />);
    expect(screen.getByRole('table', { name: 'Montants du dossier' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
