import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { LienEmail, LienTelephone } from './Contact';

it('links an e-mail address, in lower case', () => {
  render(<LienEmail address="Marie.Dubreuil@Exemple.FR" subject="Dossier 2026-0142" />);
  const link = screen.getByRole('link', { name: 'marie.dubreuil@exemple.fr' });
  expect(link).toHaveAttribute('href', 'mailto:marie.dubreuil@exemple.fr?subject=Dossier%202026-0142');
});

it('links a phone number, written as in France or abroad', () => {
  render(
    <>
      <LienTelephone number="0187880298" />
      <LienTelephone number="+3221234567" />
    </>,
  );
  expect(screen.getByRole('link', { name: '01 87 88 02 98' })).toHaveAttribute('href', 'tel:+33187880298');
  expect(screen.getByRole('link', { name: '+32 2 123 45 67' })).toHaveAttribute('href', 'tel:+3221234567');
});

it('shows nothing without a value', () => {
  const { container } = render(
    <>
      <LienEmail address="" />
      <LienTelephone number={null} />
    </>,
  );
  expect(container).toBeEmptyDOMElement();
});

it('does not link a value still between brackets', () => {
  render(<LienTelephone number="[TÉLÉPHONE DU CABINET]" />);
  expect(screen.getByText('[TÉLÉPHONE DU CABINET]')).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();
});
