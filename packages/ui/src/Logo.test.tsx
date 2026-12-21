import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo';
import { Marque } from './Marque';

describe('Logo (emblem and name of the firm, 19/12/2026)', () => {
  it('draws the emblem of the kit, then writes the name of the firm as text, named once for screen readers', () => {
    const { container, getByRole } = render(<Logo />);
    const logo = getByRole('img', { name: 'Legarec, cabinet de recouvrement' });
    expect(logo.dataset.size).toBe('md');
    const emblem = container.querySelector('svg[data-logo]');
    expect(emblem?.getAttribute('viewBox')).toBe('86 83 434 500');
    expect(emblem?.getAttribute('aria-hidden')).toBe('true');
    expect(emblem?.querySelectorAll('path')).toHaveLength(3);
    expect(container.querySelector('img')).toBeNull();
    expect(logo.textContent).toBe('Legarec');
  });
  it('sets the size of the place, and shows the emblem alone where the name has no room', () => {
    const { container, rerender } = render(<Logo size="sm" label="" />);
    expect(container.firstElementChild?.getAttribute('data-size')).toBe('sm');
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    rerender(<Logo iconOnly label="" />);
    expect(container.querySelector('svg[data-logo]')).not.toBeNull();
    expect(container.textContent).toBe('');
  });
  it('is large on the sign-in pages, through Marque', () => {
    const { getByRole } = render(<Marque size="lg" />);
    expect(getByRole('img', { name: 'Legarec, cabinet de recouvrement' }).dataset.size).toBe('lg');
  });
});
