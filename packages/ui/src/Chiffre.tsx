import css from './Chiffre.module.css';

/** A unit at the end of a figure: euros (thousands and millions too) or per cent, with or without tax. */
const UNIT = /^(.*\d)([\s\u00a0\u202f]*)((?:[kM]?€|%)(?:[\s\u00a0\u202f]+(?:HT|TTC))?|HT|TTC)$/u;

/** A figure and its unit (`48 200 € HT` → `48 200`, `€ HT`), with the space that keeps them together; null without a unit. */
export function splitUnit(value: string): { figure: string; space: string; unit: string } | null {
  const match = UNIT.exec(value.trim());
  if (!match) return null;
  const [, figure = '', space = '', unit = ''] = match;
  return {
    // The thousands of an amount written with plain spaces never part at the end of a line (23/12/2026).
    figure: figure.replace(/(\d) (?=\d)/gu, '$1\u202f'),
    // Never at the end of a line without its figure: a space that does not break, thin when there was none.
    space: space === '' ? '\u202f' : space.replace(/ /gu, '\u00a0'),
    unit: unit.replace(/[\s\u00a0\u202f]+/gu, '\u00a0'),
  };
}

export interface ChiffreProps {
  /** The figure as written: `48 200 €`, `12 %`, `1 250 € HT`. */
  value: string;
}

/**
 * A figure with its unit written smaller after it, on the same line (13/12/2026): euros, per cent, HT and TTC. The
 * size of the unit follows its place (`--chiffre-unite`); a text without a unit is written as it is.
 */
export function Chiffre({ value }: ChiffreProps) {
  const parts = splitUnit(value);
  if (!parts) return <>{value}</>;
  return (
    <>
      {parts.figure}
      <span className={css.unite}>
        {parts.space}
        {parts.unit}
      </span>
    </>
  );
}
