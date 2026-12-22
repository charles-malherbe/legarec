import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bulle } from './Bulle';
import { Tableau } from './Tableau';
import { axeViolations, renderUi } from './testing';

const rows = [
  { id: 'a', name: 'Bâtiplus SAS', amount: '48 200 €' },
  { id: 'b', name: '', amount: '12 €' },
];
function setup() {
  const opened = vi.fn();
  const acted = vi.fn();
  const picked = vi.fn();
  const view = renderUi(
    <Tableau
      caption="Dossiers"
      rows={rows}
      rowId={(row) => row.id}
      rowLabel={(row) => row.name}
      opens="name"
      selection={{ selected: [], onChange: picked }}
      columns={[
        {
          key: 'name',
          label: 'Débiteur',
          render: (row) =>
            row.name ? (
              <a
                href="#dossier"
                onClick={(event) => {
                  event.preventDefault();
                  opened(row.id);
                }}
              >
                {row.name}
              </a>
            ) : (
              'Inconnu'
            ),
        },
        { key: 'amount', label: 'Montant', value: (row) => row.amount },
        { key: 'invoices', label: 'Factures', render: (row) => <Bulle label={`Factures ${row.id}`} title="Factures" children={<p>Dans la bulle</p>} /> },
        {
          key: 'action',
          label: 'Action',
          render: (row) => (
            <button type="button" onClick={acted}>
              Agir {row.id}
            </button>
          ),
        },
      ]}
    />,
  );
  return { opened, acted, picked, ...view };
}

describe('ligneCliquable (22/12/2026)', () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    vi.restoreAllMocks();
  });

  it('opens the row from anywhere on it, once, and from its link', async () => {
    const { opened, container } = setup();
    await userEvent.click(screen.getByText('48 200 €'));
    expect(opened).toHaveBeenCalledExactlyOnceWith('a');
    await userEvent.click(screen.getByRole('link', { name: 'Bâtiplus SAS' }));
    expect(opened).toHaveBeenCalledTimes(2);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('leaves the buttons, the box, the bubble and a row without a link alone', async () => {
    const { opened, acted, picked } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Agir a' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Sélectionner Bâtiplus SAS' }));
    expect(acted).toHaveBeenCalledOnce();
    expect(picked).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByText('12 €'));
    expect(acted).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: /Factures a/ }));
    await userEvent.click(await screen.findByText('Dans la bulle'));
    expect(opened).not.toHaveBeenCalled();
    // The click beside an open bubble closes it, and only that; the next one opens the row.
    await userEvent.click(screen.getByText('48 200 €'));
    expect(opened).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('48 200 €'));
    expect(opened).toHaveBeenCalledOnce();
  });

  it('opens nothing when text was selected, and a new tab with Ctrl or the middle button', () => {
    const { opened } = setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const amount = screen.getByText('48 200 €');
    window.getSelection()!.selectAllChildren(amount);
    fireEvent.click(amount);
    expect(opened).not.toHaveBeenCalled();
    window.getSelection()!.removeAllRanges();
    fireEvent.click(amount, { ctrlKey: true });
    fireEvent(amount, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith(expect.stringContaining('#dossier'), '_blank', 'noopener');
    expect(opened).not.toHaveBeenCalled();
  });
});
