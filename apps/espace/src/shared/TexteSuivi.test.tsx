import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TexteSuivi } from './TexteSuivi';

it('shows each number La Poste tracks a letter by as plain text, never within reach of the click-to-call extension', () => {
  const { container } = render(<TexteSuivi text="N° 1A01234567890 · Distribué le 21/11/2026 · envoi simulé" />);
  expect([...container.querySelectorAll('code[role="none"]')].map((node) => node.textContent)).toEqual(['1A01234567890']);
  expect(container.textContent).toBe('N° 1A01234567890 · Distribué le 21/11/2026 · envoi simulé');
});

it('leaves alone a text without such a number: dates, references, words in capitals', () => {
  for (const text of ['Distribué le 21/11/2026', 'LGR-2026-00142', 'MYSENDINGBOX', 'Courrier · 1A0123', '—']) {
    const { container, unmount } = render(<TexteSuivi text={text} />);
    expect(container.querySelector('code')).toBeNull();
    expect(container.textContent).toBe(text);
    unmount();
  }
});
