import { ConfirmProvider, ToastProvider } from '@legarec/ui';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, asked as commands, forgetNative } from '../testing/native';
import { OwnMailbox } from './OwnMailbox';
import { isMicrosoft, providerOf } from './providers';

vi.mock('@legarec/espace/src/app/session', () => ({ useCurrentUser: () => ({ userId: 'u-1', firstName: 'Camille', lastName: 'Laurent' }) }));
vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
const asked = (command: string) => commands.filter((call) => call.command === command).map((call) => call.args);
const show = () =>
  render(
    <ToastProvider>
      <ConfirmProvider>
        <OwnMailbox />
      </ConfirmProvider>
    </ToastProvider>,
  );
const row = (uid: number, unread = false) => ({
  uid,
  from: `Personne ${String(uid)}`,
  address: `p${String(uid)}@exemple.fr`,
  subject: `Objet ${String(uid)}`,
  date: 1_798_189_200,
  unread,
});
const message = {
  ...row(9),
  replyTo: 'bureau@exemple.fr',
  to: 'moi@exemple.fr',
  text: 'Bonjour <b>vous</b>',
  pieces: [{ name: 'devis.pdf', size: 4000 }],
  messageId: '1@exemple.fr',
};

describe('the providers', () => {
  it('knows the usual ones, guesses the others, and says which cannot be added', () => {
    expect(providerOf('a@gmail.com')).toMatchObject({ imap: 'imap.gmail.com', known: true });
    expect(providerOf('a@ma-famille.fr')).toMatchObject({ imap: 'imap.ma-famille.fr', smtp: 'smtp.ma-famille.fr', known: false });
    expect(providerOf('a@')).toBeNull();
    expect(['a@outlook.fr', 'a@hotmail.com', 'a@live.fr', 'a@monlive.fr', 'a@gmail.com'].map(isMicrosoft)).toEqual([true, true, true, false, false]);
  });
});

describe('the personal mailbox', () => {
  beforeEach(() => {
    forgetNative();
    answers.mail_account = () => ({ address: 'moi@exemple.fr', name: 'Camille Laurent' });
    answers.mail_page = ({ page }: { page: number }) => (page === 2 ? { total: 3, rows: [row(8), row(7)] } : { total: 3, rows: [row(9, true), row(8)] });
    answers.mail_message = () => message;
  });

  it('is added once both servers took it, under who is signed in', async () => {
    answers.mail_account = () => null;
    let refused = true;
    answers.mail_add = () => {
      if (refused) throw 'REFUSED';
      return null;
    };
    show();
    await userEvent.type(await screen.findByLabelText(/Adresse e-mail/), 'Moi@Gmail.com');
    await userEvent.type(screen.getByLabelText(/Mot de passe/), 'abcd efgh');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter ma boîte' }));
    expect(await screen.findByText(/est refusé par votre fournisseur/)).toBeVisible();
    refused = false;
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter ma boîte' }));
    expect(await screen.findByText('Objet 9')).toBeVisible();
    expect(asked('mail_add').at(-1)).toEqual({
      owner: 'u-1',
      account: { address: 'moi@gmail.com', name: 'Camille Laurent', password: 'abcd efgh', imap: 'imap.gmail.com', smtp: 'smtp.gmail.com' },
    });
  });

  it('says that Outlook is not possible, before any password', async () => {
    answers.mail_account = () => null;
    show();
    await userEvent.type(await screen.findByLabelText(/Adresse e-mail/), 'moi@outlook.fr');
    expect(screen.getByText('Outlook et Hotmail ne sont pas encore possibles')).toBeVisible();
    expect(screen.queryByLabelText(/Mot de passe/)).toBeNull();
  });

  it('shows a message as it was written, and the older ones once', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: /Personne 9\s*\(non lu\)/ }));
    expect(await screen.findByText('Bonjour <b>vous</b>')).toBeVisible();
    expect(screen.queryByText(/non lu/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Messages plus anciens' }));
    await screen.findByText('Objet 7');
    expect(screen.getAllByText('Objet 8')).toHaveLength(1);
  });

  it('answers after a confirmation, and keeps the text when it is not sure that it left', async () => {
    let fails = true;
    answers.mail_send = () => {
      if (fails) throw 'FAILED';
      return null;
    };
    show();
    await userEvent.click(await screen.findByRole('button', { name: /Personne 9/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Répondre' }));
    expect(screen.getByLabelText(/Destinataire/)).toHaveValue('bureau@exemple.fr');
    expect(screen.getByLabelText(/Objet/)).toHaveValue('Re: Objet 9');
    const form = screen.getByRole('form', { name: 'Nouveau message personnel' });
    const send = async () => {
      await userEvent.click(within(form).getByRole('button', { name: 'Envoyer' }));
      const dialog = await screen.findByRole('alertdialog');
      expect(within(dialog).getByText('moi@exemple.fr')).toBeVisible();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    };
    expect(asked('mail_send')).toEqual([]);
    await send();
    expect(await screen.findByText(/Regardez vos messages envoyés avant de recommencer/)).toBeVisible();
    fails = false;
    await send();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Nouveau message personnel' })).toBeNull());
    expect(asked('mail_send').at(-1)).toMatchObject({ owner: 'u-1', outgoing: { to: 'bureau@exemple.fr', inReplyTo: '1@exemple.fr' } });
  });

  it('never drops a message under way without asking', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: /^Rédiger/ }));
    await userEvent.type(screen.getByLabelText(/Objet/), 'Vacances');
    await userEvent.click(screen.getByRole('button', { name: /Personne 8/ }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continuer à écrire' }));
    expect(screen.getByLabelText(/Objet/)).toHaveValue('Vacances');
  });
});
