import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLignesEgales } from './lignesEgales';

function List({ heights, keep }: { heights: (number | 'under' | 'spacer')[]; keep?: boolean }) {
  const lines = useLignesEgales<HTMLUListElement>(keep);
  return (
    <ul ref={lines}>
      {heights.map((height, index) => (
        <li
          key={index}
          data-height={typeof height === 'number' ? height : 300}
          data-hors-ligne={height === 'under' ? '' : undefined}
          aria-hidden={height === 'spacer' || undefined}
        />
      ))}
    </ul>
  );
}
const heightOf = (view: ReturnType<typeof render>) => view.container.querySelector('ul')!.style.getPropertyValue('--ligne');
let wide = true;

describe('rows of one height (26/12/2026)', () => {
  beforeEach(() => {
    wide = true;
    vi.stubGlobal('matchMedia', () => ({ matches: wide }));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: Number(this.dataset.height ?? 0) } as DOMRect;
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  it('gives every row the height of the tallest, and follows the list', () => {
    const view = render(<List heights={[40, 61.2, 40]} />);
    expect(heightOf(view)).toBe('62px');
    view.rerender(<List heights={[40, 48]} />);
    expect(heightOf(view)).toBe('48px');
    view.rerender(<List heights={[40, 40]} />);
    expect(heightOf(view)).toBe('');
  });
  it('counts neither what opens under a row nor the room of the rows not drawn', () => {
    expect(heightOf(render(<List heights={[40, 'under', 50, 'spacer']} />))).toBe('50px');
  });
  it('never shrinks a long table, whose rows come and go as it scrolls', () => {
    const view = render(<List keep heights={[40, 60]} />);
    view.rerender(<List keep heights={[40, 40]} />);
    expect(heightOf(view)).toBe('60px');
  });
  it('leaves the cards of a phone as tall as what they hold', () => {
    wide = false;
    expect(heightOf(render(<List heights={[40, 90]} />))).toBe('');
  });
});
