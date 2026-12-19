import { screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HistogrammeGroupe } from './HistogrammeGroupe';
import { axeViolations, renderUi } from './testing';

const SERIES = [
  { name: 'Confié', color: 'var(--data-1)' },
  { name: 'Recouvré', color: 'var(--marine)' },
];
const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const thousands = (amount: number) => `${Math.round(amount / 100_000)} k€`;

afterEach(() => vi.restoreAllMocks());

it('draws the series side by side, says every figure, and writes them under the bars after a mark of their colour', async () => {
  renderUi(
    <HistogrammeGroupe
      label="Créances confiées et montants recouvrés"
      series={SERIES}
      data={[
        { label: 'Octobre', values: [22_800_000, 16_600_000] },
        { label: 'Novembre', values: [21_400_000, 18_600_000] },
      ]}
      valueFormatter={thousands}
    />,
  );
  const chart = screen.getByRole('img', {
    name: 'Créances confiées et montants recouvrés : Octobre Confié 228 k€ et Recouvré 166 k€, Novembre Confié 214 k€ et Recouvré 186 k€',
  });
  // The legend names the series; each figure is written in the page.
  expect(within(chart).getByText('Confié')).toBeVisible();
  expect(within(chart).getByText('Recouvré')).toBeVisible();
  expect(within(chart).getByText('Novembre')).toBeVisible();
  expect(within(chart).getByText('186')).toHaveTextContent('186 k€');
  expect(chart.querySelectorAll('[class*="pastille"]')).toHaveLength(2 + 4);
  expect(await axeViolations(document.body)).toEqual([]);
});

it('says a single series without its name nor a legend, its periods as asked', () => {
  renderUi(
    <HistogrammeGroupe
      label="Appels par heure de Camille LAURENT, de 8 h à 18 h"
      series={[{ name: 'Appels', color: 'var(--data-2)' }]}
      data={[2, 3, 0].map((calls, index) => ({ label: String(8 + index), values: [calls] }))}
      valueFormatter={(value) => value.toLocaleString('fr-FR')}
      describePeriod={(hour) => `${hour} h`}
      height={5}
    />,
  );
  const chart = screen.getByRole('img', { name: 'Appels par heure de Camille LAURENT, de 8 h à 18 h : 8 h 2, 9 h 3, 10 h 0' });
  expect(within(chart).queryByText('Appels')).toBeNull();
  expect(chart.querySelectorAll('[class*="pastille"]')).toHaveLength(0);
  expect(within(chart).getByText('10')).toBeVisible();
});

it('writes each period on its own line when a column would be narrower than its text, and in columns otherwise', () => {
  // A chart 400 px wide, whose widest text takes 40 px (and 12 px of text: 4.8 px of air).
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 16));
  const year = renderUi(
    <HistogrammeGroupe
      label="Confié et recouvré"
      series={SERIES}
      data={MONTHS.map((label) => ({ label, values: [18_200_000, 11_800_000] }))}
      valueFormatter={thousands}
    />,
  );
  // Twelve columns of 44.8 px do not fit in 400 px.
  expect(screen.getByRole('img')).toHaveAttribute('data-lignes');
  year.unmount();
  renderUi(
    <HistogrammeGroupe
      label="Confié et recouvré"
      series={SERIES}
      data={MONTHS.slice(0, 3).map((label) => ({ label, values: [18_200_000, 11_800_000] }))}
      valueFormatter={thousands}
    />,
  );
  expect(screen.getByRole('img')).not.toHaveAttribute('data-lignes');
});
