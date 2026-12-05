import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { usePages } from './Pagination';

function List({ count }: { count: number }) {
  const [filter, setFilter] = useState('');
  const rows = Array.from({ length: count }, (_, index) => `Ligne ${index + 1}`).filter((row) => row.includes(filter));
  const pages = usePages(rows, 'lignes', 'Pagination des lignes', filter);
  return (
    <MantineProvider>
      <button type="button" onClick={() => setFilter('1')}>
        Filtrer
      </button>
      <ul>
        {pages.shown.map((row) => (
          <li key={row}>{row}</li>
        ))}
      </ul>
      {pages.bar}
    </MantineProvider>
  );
}

it('shows no bar while a list fits on one page', () => {
  render(<List count={25} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(25);
  expect(screen.queryByRole('navigation', { name: 'Pagination des lignes' })).not.toBeInTheDocument();
});

it('cuts a long list into pages, and goes back to the first one when a filter changes', async () => {
  const user = userEvent.setup();
  render(<List count={60} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(25);
  expect(screen.getByText('1–25 sur 60 lignes')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Page 3' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(10);
  expect(screen.getByText('Ligne 51')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Filtrer' }));
  expect(screen.getByText('Ligne 1')).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Pagination des lignes' })).not.toBeInTheDocument();
});
