import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { axeViolations, renderUi } from './testing';
import { useToast, type ToastRequest } from './Toast';

function Say(request: ToastRequest) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast(request)}>
      {request.message} !
    </button>
  );
}
const press = (message: string) => userEvent.click(screen.getByRole('button', { name: `${message} !` }));

it('says a message once to screen readers, undoes it and closes', async () => {
  const undo = vi.fn();
  renderUi(<Say message="Rangé" undo={undo} />);
  await press('Rangé');
  expect(await screen.findByRole('status')).toHaveTextContent('Rangé');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(await axeViolations(document.body)).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(undo).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

it('keeps several messages, each with its own action', async () => {
  const run = vi.fn();
  renderUi(
    <>
      <Say message="Premier" undo={() => undefined} />
      <Say message="Reçu" tone="info" action={{ label: 'Ouvrir', run }} />
      <Say message="Échec" tone="danger" />
    </>,
  );
  await press('Premier');
  await press('Reçu');
  await press('Échec');
  expect(await screen.findAllByRole('status')).toHaveLength(2);
  expect(await screen.findByRole('alert')).toHaveTextContent('Échec');
  await userEvent.click(screen.getByRole('button', { name: 'Ouvrir' }));
  expect(run).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(1));
});

it('shows the latest at once, in the place of the oldest', async () => {
  const messages = ['Un', 'Deux', 'Trois', 'Quatre'];
  renderUi(
    <>
      {messages.map((message) => (
        <Say key={message} message={message} />
      ))}
    </>,
  );
  for (const message of messages) await press(message);
  await waitFor(() => expect(screen.getAllByRole('status').map((item) => item.textContent)).toEqual(['Deux', 'Trois', 'Quatre']));
});

it('offers two actions about the same thing', async () => {
  const [open, show] = [vi.fn(), vi.fn()];
  renderUi(<Say message="Enregistré" action={{ label: 'Ouvrir', run: open }} more={{ label: 'Afficher dans le dossier', run: show }} />);
  await press('Enregistré');
  expect(screen.getByRole('button', { name: 'Ouvrir' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Afficher dans le dossier' }));
  expect(show).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
});

it('counts the same words said again, and keeps apart what can be undone', async () => {
  renderUi(
    <>
      <Say message="Copié" />
      <Say message="Rangé" undo={() => undefined} />
    </>,
  );
  for (const message of ['Copié', 'Copié', 'Copié', 'Rangé', 'Rangé']) await press(message);
  await waitFor(() => expect(screen.getAllByRole('status').map((item) => item.textContent)).toEqual(['Copié 3 fois', 'RangéAnnuler', 'RangéAnnuler']));
});
