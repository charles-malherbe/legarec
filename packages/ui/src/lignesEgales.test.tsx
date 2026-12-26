import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ElementListe, ListeElements } from './ListeElements';
import { Tableau } from './Tableau';

/* jsdom lays nothing out: a line is as high as its text is long, and never under the height given to it. */
const natural = (row: HTMLElement) => (row.textContent?.length ?? 0) * 10;
function heights() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { height: Math.max(natural(this), parseFloat(this.style.height || this.style.minHeight || '0')) } as DOMRect;
  });
}
afterEach(() => vi.restoreAllMocks());
const given = (rows: HTMLElement[]) => rows.map((row) => row.style.height || row.style.minHeight);

it('gives every row of a table the height of its highest, again when the rows change', async () => {
  heights();
  const table = (names: string[]) => (
    <Tableau
      columns={[{ key: 'name', label: 'Nom', value: (row: { name: string }) => row.name }]}
      rows={names.map((name) => ({ name }))}
      rowId={(row) => row.name}
    />
  );
  const { rerender } = render(table(['Nordis', 'Garage Valmont']));
  const rows = () => screen.getAllByRole('row').slice(1);
  expect(given(rows())).toEqual(['140px', '140px']);
  await act(async () => rerender(table(['Nordis', 'Delta'])));
  expect(given(rows())).toEqual(['60px', '60px']);
});

it('leaves out of it a line that opens on more', () => {
  heights();
  render(
    <ListeElements>
      <ElementListe title="Courte" />
      <ElementListe title="Moyenne" />
      <ElementListe title="Ouverte">Un long texte sous la ligne</ElementListe>
    </ListeElements>,
  );
  expect(given(screen.getAllByRole('listitem'))).toEqual(['70px', '70px', '']);
});
