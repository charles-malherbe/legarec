import { describe, expect, it } from 'vitest';
import { Chiffre, splitUnit } from './Chiffre';
import { renderUi } from './testing';

describe('the unit of a figure (13/12/2026)', () => {
  it('is split from its figure, with a space that keeps them together', () => {
    expect(splitUnit('48\u202f200\u00a0€')).toEqual({ figure: '48\u202f200', space: '\u00a0', unit: '€' });
    expect(splitUnit('1 250 € HT')).toEqual({ figure: '1\u202f250', space: '\u00a0', unit: '€\u00a0HT' });
    expect(splitUnit('12\u202f%')).toEqual({ figure: '12', space: '\u202f', unit: '%' });
    expect(splitUnit('9,2 % HT')).toEqual({ figure: '9,2', space: '\u00a0', unit: '%\u00a0HT' });
    expect(splitUnit('186 k€')).toEqual({ figure: '186', space: '\u00a0', unit: 'k€' });
    expect(splitUnit('2.18 M€')).toEqual({ figure: '2.18', space: '\u00a0', unit: 'M€' });
    expect(splitUnit('13\u202f547.25\u00a0€')).toEqual({ figure: '13\u202f547.25', space: '\u00a0', unit: '€' });
    expect(splitUnit('-3,5%')).toEqual({ figure: '-3,5', space: '\u202f', unit: '%' });
    expect(splitUnit('2 400 TTC')).toEqual({ figure: '2\u202f400', space: '\u00a0', unit: 'TTC' });
  });

  it('leaves a text without a unit at its end as it is', () => {
    expect(splitUnit('—')).toBeNull();
    expect(splitUnit('12 dossiers')).toBeNull();
    expect(splitUnit('48 200 € (12 %) · ce mois')).toBeNull();
    expect(splitUnit('€')).toBeNull();
  });

  it('writes the unit apart, the whole figure read as before', () => {
    const { container } = renderUi(<Chiffre value="1 250 € HT" />);
    expect(container).toHaveTextContent('1 250 € HT');
    expect(container.querySelector('span')).toHaveTextContent(/^€ HT$/u);
  });
});
