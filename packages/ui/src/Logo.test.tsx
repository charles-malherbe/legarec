import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo';

describe('Logo (set again from the media kit, 18/12/2026)', () => {
  it('draws the emblem, the name and the slogan as text, without the rule of the kit, named once for screen readers', () => {
    const { container, getByRole } = render(<Logo height={36} />);
    const svg = getByRole('img', { name: 'Legarec, cabinet de recouvrement' });
    expect(svg.tagName).toBe('svg');
    expect(svg.getAttribute('viewBox')).toBe('0 0 2103 668');
    expect(svg.getAttribute('width')).toBe('113');
    expect([...container.querySelectorAll('text')].map((text) => text.textContent)).toEqual(['LEGAREC', 'CABINET DE RECOUVREMENT']);
    expect(container.querySelectorAll('path')).toHaveLength(3);
    expect(container.querySelector('rect')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
  });
  it('is hidden from screen readers when what holds it already names the firm', () => {
    const { container } = render(<Logo label="" />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});
