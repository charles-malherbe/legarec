import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { NonLus } from './NonLus';

it('counts what is not read, up to « 99+ », and leaves once all is read', () => {
  const { container, rerender } = render(<NonLus count={7} label="non lus" />);
  expect(container).toHaveTextContent('7 non lus');
  rerender(<NonLus count={99} />);
  expect(screen.getByText('99')).toHaveAttribute('data-tone', 'new');
  rerender(<NonLus count={100} tone="alert" corner />);
  expect(screen.getByText('99+')).toHaveAttribute('data-tone', 'alert');
  for (const none of [0, undefined]) {
    rerender(<NonLus count={none} label="non lus" />);
    expect(container).toBeEmptyDOMElement();
  }
});
