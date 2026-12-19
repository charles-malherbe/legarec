import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo';
import { Marque } from './Marque';

describe('Logo (adaptive icon and name of the firm, 19/12/2026)', () => {
  it('shows the adaptive icon of the kit, then the name of the firm as text, named once for screen readers', () => {
    const { container, getByRole } = render(<Logo />);
    const logo = getByRole('img', { name: 'Legarec, cabinet de recouvrement' });
    expect(logo.dataset.size).toBe('md');
    const icon = container.querySelector('img[data-logo]');
    expect(icon?.getAttribute('src')).toMatch(/icon-maskable-512\.png/u);
    expect(icon?.getAttribute('alt')).toBe('');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(logo.textContent).toBe('Legarec');
    expect(container.querySelector('svg')).toBeNull();
  });
  it('sets the size of the place, and shows the icon alone where the name has no room', () => {
    const { container, rerender } = render(<Logo size="sm" label="" />);
    expect(container.firstElementChild?.getAttribute('data-size')).toBe('sm');
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    rerender(<Logo iconOnly label="" />);
    expect(container.querySelector('img[data-logo]')).not.toBeNull();
    expect(container.textContent).toBe('');
  });
  it('is large on the sign-in pages, through Marque', () => {
    const { getByRole } = render(<Marque size="lg" />);
    expect(getByRole('img', { name: 'Legarec, cabinet de recouvrement' }).dataset.size).toBe('lg');
  });
});
