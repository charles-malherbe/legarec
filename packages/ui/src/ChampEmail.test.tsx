import type { EmailCheck } from '@legarec/contracts';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ChampEmail } from './index';
import { axeViolations, renderUi } from './testing';

type Check = (email: string) => Promise<EmailCheck | null>;
function Field({ check, detailed, start = '' }: { check?: Check; detailed?: boolean; start?: string }) {
  const [value, setValue] = useState(start);
  return <ChampEmail label="E-mail" value={value} onChange={setValue} check={check} detailed={detailed} />;
}
const field = () => screen.getByLabelText('E-mail');
const answers = (verdict: EmailCheck['verdict'], suggestion: string | null = null) => vi.fn<Check>(async () => ({ verdict, suggestion }));

it('asks once the field is left, never for what is no address, and offers the domain meant', async () => {
  const check = vi.fn<Check>(async (email) =>
    email.endsWith('gmial.com') ? { verdict: 'NO_MAIL', suggestion: 'marie@gmail.com' } : { verdict: 'DOMAIN_OK', suggestion: null },
  );
  const { container } = renderUi(<Field check={check} />);
  await userEvent.type(field(), 'marie');
  await userEvent.tab();
  expect(check).not.toHaveBeenCalled();
  await userEvent.type(field(), '@gmial.com');
  expect(check).not.toHaveBeenCalled();
  await userEvent.tab();
  expect(await screen.findByText('Ce domaine ne reçoit pas d’e-mails : vérifiez l’adresse.')).toBeVisible();
  expect(field()).not.toHaveAttribute('data-invalid');
  expect(await axeViolations(container)).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Corriger en marie@gmail.com' }));
  expect(field()).toHaveValue('marie@gmail.com');
  await waitFor(() => expect(screen.queryByText(/Ce domaine ne reçoit pas/u)).toBeNull());
  expect(check.mock.calls.map(([email]) => email)).toEqual(['marie@gmial.com', 'marie@gmail.com']);
});

it('tells the team what was looked at, and a portal only of a problem', async () => {
  const first = renderUi(<Field check={answers('DOMAIN_OK')} start="a@exemple.fr" />);
  await userEvent.click(field());
  await userEvent.tab();
  expect(screen.queryByText(/reçoit des e-mails/u)).toBeNull();
  first.unmount();
  renderUi(<Field check={answers('DOMAIN_OK')} detailed start="a@exemple.fr" />);
  await userEvent.click(field());
  await userEvent.tab();
  expect(await screen.findByText('Ce domaine reçoit des e-mails. La boîte elle-même n’est pas vérifiée.')).toBeVisible();
});

it.each([answers('UNKNOWN'), vi.fn<Check>(async () => null)])('stays silent when nothing is known', async (check) => {
  const { container } = renderUi(<Field check={check} detailed start="a@exemple.fr" />);
  await userEvent.click(field());
  await userEvent.tab();
  await waitFor(() => expect(check).toHaveBeenCalled());
  expect(container.querySelector('[aria-live]')).toBeEmptyDOMElement();
});

it('drops the answer about an address changed meanwhile', async () => {
  const waiting: ((answer: EmailCheck) => void)[] = [];
  renderUi(<Field check={() => new Promise((resolve) => waiting.push(resolve))} start="a@jetable.example" />);
  await userEvent.click(field());
  await userEvent.tab();
  await userEvent.type(field(), 's');
  await act(async () => waiting[0]!({ verdict: 'DISPOSABLE', suggestion: null }));
  expect(screen.queryByText(/jetable/u)).toBeNull();
});
