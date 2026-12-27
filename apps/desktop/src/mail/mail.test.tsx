import { firmSignatureHtml } from '@legarec/contracts';
import { ConfirmProvider, ToastProvider } from '@legarec/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answers, asked as commands, forgetNative } from '../testing/native';
import { OwnMailbox } from './OwnMailbox';
import { isMicrosoft, providerOf } from './providers';
import { SignaturePage } from './SignaturePage';
import { useWatchUnread } from './unread';

vi.mock('@legarec/espace/src/app/session', () => ({ useCurrentUser: () => ({ userId: 'u-1', firstName: 'Camille', lastName: 'Laurent' }) }));
vi.mock('@tauri-apps/api/core', async () => ({ invoke: (await import('../testing/native')).invoke }));
const asked = (command: string) => commands.filter((call) => call.command === command).map((call) => call.args);
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <ConfirmProvider>
          <OwnMailbox />
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
const good = { imap: null, smtp: null };
/** As the register answers. */
const COMPANY = {
  siren: '130025265',
  nom_complet: 'DIRECTION INTERMINISTERIELLE DU NUMERIQUE',
  siege: { siret: '13002526500013', numero_voie: '20', type_voie: 'AVENUE', libelle_voie: 'DE SEGUR', code_postal: '75007', libelle_commune: 'PARIS' },
};
const account = (address: string, more: object = {}) => ({
  address,
  firstName: 'Camille',
  lastName: 'LAURENT',
  imap: `imap.${address.split('@')[1]!}`,
  smtp: `smtp.${address.split('@')[1]!}`,
  signature: '',
  signReplies: false,
  card: null,
  ...more,
});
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
    answers.mail_accounts = () => [account('moi@exemple.fr')];
    answers.mail_page = ({ page }: { page: number }) => (page === 2 ? { total: 3, rows: [row(8), row(7)] } : { total: 3, rows: [row(9, true), row(8)] });
    answers.mail_message = () => message;
    answers.mail_add = answers.mail_change = () => good;
  });

  it('is added once both servers took it, under who is signed in', async () => {
    answers.mail_accounts = () => [];
    let refused = true;
    answers.mail_test = answers.mail_add = () => (refused ? { imap: null, smtp: 'REFUSED' } : good);
    show();
    await userEvent.type(await screen.findByLabelText(/Adresse e-mail/), 'Moi@Gmail.com');
    await userEvent.type(screen.getByLabelText(/Mot de passe/), 'abcd efgh');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter ma boîte' }));
    // Which server refuses is said, and nothing is added.
    const result = await screen.findByRole('status', { name: 'Résultat du test' });
    expect(result).toHaveTextContent('Réception (IMAP) : connexion réussie.');
    expect(result).toHaveTextContent('Envoi (SMTP) : l’adresse ou le mot de passe est refusé par votre fournisseur.');
    expect(screen.getByText('Boîte non ajoutée')).toBeVisible();
    // Another password: what was tried says nothing of it.
    await userEvent.type(screen.getByLabelText(/Mot de passe/), ' ');
    expect(screen.queryByRole('status', { name: 'Résultat du test' })).toBeNull();
    refused = false;
    await userEvent.click(screen.getByRole('button', { name: 'Tester la connexion' }));
    expect(await screen.findByText(/^Envoi/)).toBeVisible();
    expect(screen.getAllByText(/connexion réussie/)).toHaveLength(2);
    expect(screen.queryByText('Boîte non ajoutée')).toBeNull();
    expect(asked('mail_test')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter ma boîte' }));
    expect(await screen.findByText('Objet 9')).toBeVisible();
    expect(asked('mail_add').at(-1)).toEqual({
      owner: 'u-1',
      account: { address: 'moi@gmail.com', firstName: 'Camille', lastName: 'LAURENT', password: 'abcd efgh', imap: 'imap.gmail.com', smtp: 'smtp.gmail.com' },
    });
  });

  it('writes the name in capitals and the first name with one, wherever the caret is', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Réglages de la boîte' }));
    const [last, first] = [screen.getByLabelText('Nom'), screen.getByLabelText('Prénom')] as HTMLInputElement[];
    await userEvent.clear(last!);
    await userEvent.type(last!, 'lefèvre  du bois');
    expect(last).toHaveValue('LEFÈVRE DU BOIS');
    await userEvent.type(last!, 'x', { initialSelectionStart: 1, initialSelectionEnd: 1 });
    expect(last).toHaveValue('LXEFÈVRE DU BOIS');
    expect(last!.selectionStart).toBe(2);
    await userEvent.clear(first!);
    await userEvent.type(first!, 'jEAN-pierre ');
    expect(screen.getByText('Vos correspondants verront « Jean-Pierre LXEFÈVRE DU BOIS » à côté de votre adresse.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(asked('mail_change')).toMatchObject([{ change: { firstName: 'Jean-Pierre', lastName: 'LXEFÈVRE DU BOIS' } }]));
  });

  it('says that Outlook is not possible, before any password', async () => {
    answers.mail_accounts = () => [];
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
    const form = screen.getByRole('form', { name: 'Nouveau message' });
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
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Nouveau message' })).toBeNull());
    expect(asked('mail_send').at(-1)).toMatchObject({
      owner: 'u-1',
      address: 'moi@exemple.fr',
      outgoing: { to: 'bureau@exemple.fr', inReplyTo: '1@exemple.fr' },
    });
  });

  it('holds several: the one to read is chosen, and the one that sends', async () => {
    answers.mail_accounts = () => ['moi@exemple.fr', 'asso@exemple.org'].map((address) => account(address));
    answers.mail_page = ({ address }: { address: string }) => ({ total: 1, rows: [row(address === 'moi@exemple.fr' ? 9 : 4)] });
    answers.mail_remove = () => true;
    show();
    await screen.findByText('Objet 9');
    await userEvent.click(screen.getByRole('button', { name: 'asso@exemple.org' }));
    expect(await screen.findByText('Objet 4')).toBeVisible();
    expect(screen.queryByText('Objet 9')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Rédiger/ }));
    const from = screen.getByLabelText('De');
    expect(from).toHaveValue('asso@exemple.org');
    await userEvent.selectOptions(from, 'moi@exemple.fr');
    await userEvent.type(screen.getByLabelText(/Destinataire/), 'ami@exemple.fr');
    await userEvent.type(screen.getByLabelText(/Objet/), 'Dimanche');
    await userEvent.type(screen.getByRole('textbox', { name: /Message/ }), 'À midi.');
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('moi@exemple.fr')).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(asked('mail_send')).toMatchObject([{ owner: 'u-1', address: 'moi@exemple.fr' }]));
    // Taken away, the other one opens.
    await userEvent.click(screen.getByRole('button', { name: 'Réglages de la boîte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retirer cette boîte' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Retirer' }));
    expect(await screen.findByText('Objet 9')).toBeVisible();
    expect(asked('mail_remove')).toEqual([{ owner: 'u-1', address: 'asso@exemple.org' }]);
    expect(screen.queryByRole('button', { name: 'asso@exemple.org' })).toBeNull();
  });

  it('opens the mailbox just added, and replaces the password of one already there', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter une boîte/ }));
    await userEvent.type(screen.getByLabelText(/Adresse e-mail/), 'moi@exemple.fr');
    expect(screen.getByRole('button', { name: 'Remplacer le mot de passe' })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText(/Adresse e-mail/));
    await userEvent.type(screen.getByLabelText(/Adresse e-mail/), 'asso@gmail.com');
    await userEvent.type(screen.getByLabelText(/Mot de passe/), 'abcd');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter ma boîte' }));
    expect(await screen.findByRole('button', { name: 'asso@gmail.com' })).toHaveAttribute('aria-current', 'true');
    expect(asked('mail_page').at(-1)).toMatchObject({ address: 'asso@gmail.com', page: 1 });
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

  it('signs what each mailbox writes, the answers only when asked', async () => {
    answers.mail_accounts = () => [
      account('moi@exemple.fr', { signature: 'Camille\n06 00 00 00 00' }),
      account('asso@exemple.org', { signature: 'La trésorière', signReplies: true }),
    ];
    show();
    await screen.findByText('Objet 9');
    await userEvent.click(screen.getByRole('button', { name: /^Rédiger/ }));
    const text = () => screen.getByRole('textbox', { name: /Message/ });
    expect(text()).toHaveValue('\n\nCamille\n06 00 00 00 00');
    await userEvent.type(screen.getByLabelText(/Destinataire/), 'ami@exemple.fr');
    await userEvent.type(screen.getByLabelText(/Objet/), 'Dimanche');
    // A signature alone is not a message.
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    await userEvent.type(text(), 'À midi.', { initialSelectionStart: 0, initialSelectionEnd: 0 });
    await userEvent.selectOptions(screen.getByLabelText('De'), 'asso@exemple.org');
    expect(text()).toHaveValue('À midi.\n\nLa trésorière');
    await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Fermer sans envoyer' }));
    await userEvent.click(screen.getByRole('button', { name: /Personne 9/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Répondre' }));
    expect((text() as HTMLTextAreaElement).value).not.toContain('06 00 00 00 00');
    await userEvent.selectOptions(screen.getByLabelText('De'), 'asso@exemple.org');
    expect((text() as HTMLTextAreaElement).value).toMatch(/^\n\nLa trésorière\n\nLe .* a écrit :/u);
  });

  it('keeps the settings of a mailbox, its password staying where it is unless another is typed', async () => {
    let refused = true;
    answers.mail_change = () => (refused ? { imap: 'REFUSED', smtp: null } : good);
    answers.mail_test = () => good;
    show();
    await screen.findByText('Objet 9');
    await userEvent.click(screen.getByRole('button', { name: 'Réglages de la boîte' }));
    expect(screen.queryByRole('button', { name: 'Reprendre les serveurs proposés' })).toBeNull();
    await userEvent.type(screen.getByLabelText(/^Signature/), 'Camille');
    await userEvent.click(screen.getByLabelText('Ajouter aussi la signature aux réponses'));
    await userEvent.clear(screen.getByLabelText(/Serveur d’envoi/));
    await userEvent.type(screen.getByLabelText(/Serveur d’envoi/), 'Mail.exemple.fr');
    expect(screen.getByRole('button', { name: 'Reprendre les serveurs proposés' })).toBeVisible();
    // The password kept serves for the test: the screen never has it.
    await userEvent.click(screen.getByRole('button', { name: 'Tester la connexion' }));
    expect(await screen.findAllByText(/connexion réussie/)).toHaveLength(2);
    expect(asked('mail_test')).toMatchObject([{ account: { address: 'moi@exemple.fr', smtp: 'mail.exemple.fr', password: '' } }]);
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText(/est refusé par votre fournisseur/)).toBeVisible();
    expect(screen.getByText('Réglages non enregistrés')).toBeVisible();
    refused = false;
    await userEvent.type(screen.getByLabelText(/Nouveau mot de passe/), 'abcd');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Objet 9')).toBeVisible();
    const change = {
      firstName: 'Camille',
      lastName: 'LAURENT',
      imap: 'imap.exemple.fr',
      smtp: 'mail.exemple.fr',
      signature: 'Camille',
      signReplies: true,
      card: null,
    };
    expect(asked('mail_change')).toEqual([
      { owner: 'u-1', address: 'moi@exemple.fr', change: { ...change, password: null } },
      { owner: 'u-1', address: 'moi@exemple.fr', change: { ...change, password: 'abcd' } },
    ]);
    // What was kept serves at once.
    await userEvent.click(screen.getByRole('button', { name: /^Rédiger/ }));
    expect(screen.getByRole('textbox', { name: /Message/ })).toHaveValue('\n\nCamille');
  });

  it('makes a signature with colours, seen before it is kept, and sends it drawn', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Réglages de la boîte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Créer ma signature' }));
    // A page, not a window over the settings: these leave the screen, and come back.
    expect(await screen.findByRole('heading', { level: 1, name: 'Créer ma signature' })).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Réglages de la boîte' })).toBeNull();
    const window = within(screen.getByRole('form', { name: 'Signature' }));
    const seen = () => window.getByTitle<HTMLIFrameElement>('Aperçu de la signature').srcdoc;
    expect(seen()).toContain('Camille LAURENT');
    // A function of the list, or one that is written.
    await userEvent.selectOptions(window.getByLabelText(/^Fonction/), 'Gérante');
    expect(seen()).toContain('Gérante');
    expect(window.queryByLabelText('Votre fonction')).toBeNull();
    await userEvent.selectOptions(window.getByLabelText(/^Fonction/), 'Autre…');
    expect(seen()).not.toContain('Gérante');
    await userEvent.type(window.getByLabelText('Votre fonction'), 'Paysagiste');
    expect(seen()).toContain('Paysagiste');
    await userEvent.selectOptions(window.getByLabelText(/^Fonction/), 'Aucune');
    expect(seen()).not.toContain('Paysagiste');
    await userEvent.type(window.getByLabelText(/^Téléphone/), '0639');
    expect(window.getByText('Ce numéro n’est pas complet.')).toBeVisible();
    expect(window.getByRole('button', { name: 'Enregistrer la signature' })).toBeDisabled();
    await userEvent.type(window.getByLabelText(/^Téléphone/), '981234');
    await userEvent.type(window.getByLabelText(/^Poste/), 'n° 12');
    // Where they are, as the register says it; no site.
    expect(window.queryByLabelText(/^Site web/)).toBeNull();
    await userEvent.type(window.getByLabelText(/^SIREN/), '130025266');
    expect(window.getByText(/^Ce SIREN n’est pas valide/)).toBeVisible();
    await userEvent.clear(window.getByLabelText(/^SIREN/));
    await userEvent.type(window.getByLabelText(/^SIREN/), '130025265');
    const register = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ results: [COMPANY] }));
    await userEvent.click(window.getByRole('button', { name: 'Chercher dans le répertoire Sirene' }));
    await userEvent.click(await window.findByRole('button', { name: /^Reprendre cette adresse/ }));
    register.mockRestore();
    expect(window.getByLabelText(/^Adresse(?! e-mail)/)).toHaveValue('20 Avenue de Segur, 75007 Paris');
    // The SIREN is written only when asked for.
    expect(seen()).not.toContain('SIREN');
    await userEvent.click(window.getByRole('checkbox', { name: 'Afficher le SIREN dans la signature' }));
    expect(seen()).toContain('SIREN 130 025 265');
    await userEvent.clear(window.getByRole('textbox', { name: 'Couleur principale' }));
    await userEvent.type(window.getByRole('textbox', { name: 'Couleur principale' }), 'fcbe03');
    expect(window.getByText(/^Trop claire/)).toBeVisible();
    expect(seen()).toContain('color:#FCBE03">Camille LAURENT');
    // No picture in a signature.
    expect(seen()).not.toContain('<img');
    expect(window.queryByLabelText('Logo')).toBeNull();
    await userEvent.click(window.getByRole('button', { name: 'Enregistrer la signature' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Réglages de la boîte' })).toBeVisible();
    const signature = 'Camille LAURENT\nTél. 06 39 98 12 34, poste 12\nmoi@exemple.fr\n20 Avenue de Segur, 75007 Paris\nSIREN 130 025 265';
    expect(asked('mail_change')).toMatchObject([
      { address: 'moi@exemple.fr', change: { signature, card: { extension: '12', siren: '130025265', main: '#FCBE03', accent: '#FCBE03' }, password: null } },
    ]);
    // Back in the settings, with the signature drawn.
    expect(screen.getByTitle('Aperçu de la signature')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await userEvent.click(await screen.findByRole('button', { name: /^Rédiger/ }));
    await userEvent.type(screen.getByLabelText(/Destinataire/), 'ami@exemple.fr');
    await userEvent.type(screen.getByLabelText(/Objet/), 'Dimanche');
    const text = screen.getByRole('textbox', { name: /Message/ });
    expect(text).toHaveValue(`\n\n${signature}`);
    await userEvent.type(text, 'À midi.', { initialSelectionStart: 0, initialSelectionEnd: 0 });
    expect(screen.getByText('Votre signature partira avec ses couleurs.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Envoyer/ }));
    await waitFor(() => expect(asked('mail_send')).toHaveLength(1));
    expect(asked('mail_send')).toMatchObject([{ outgoing: { text: `À midi.\n\n${signature}`, html: expect.stringContaining('À midi.<br><br><table') } }]);
  });

  it('signs an address of the firm with its one model, filled in with what the firm knows', async () => {
    const answer = { drafts: [], automatic: [], templates: [], subjectAi: false, syncedMinutesAgo: null, syncedAt: null, threads: [], total: 0 };
    const sender = { name: 'Camille LAURENT', address: 'cl@legarec.fr', roleLabel: 'Gestionnaire', phone: '01 87 88 02 98', extension: '101' };
    const mailbox = {
      ...answer,
      sender: { ...sender, firmAddress: '42 rue Monge, 75005 Paris', website: 'www.legarec.fr', sentThisHour: 0, hourlyQuota: 180 },
      folders: { inbox: 0, drafts: 0, automatic: 0 },
      stats: { unread: 0, todo: 0, delay: '', automatic: 0 },
    };
    const register = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(Response.json(mailbox)));
    const onSave = vi.fn(() => Promise.resolve(true));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SignaturePage address="cl@legarec.fr" start={{ name: { firstName: 'Camille', lastName: 'LAURENT' }, card: null }} onSave={onSave} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
    const seen = () => screen.getByTitle<HTMLIFrameElement>('Aperçu de la signature').srcdoc;
    await waitFor(() => expect(screen.getByLabelText(/^Adresse(?! e-mail)/)).toHaveValue('42 rue Monge, 75005 Paris'));
    register.mockRestore();
    // The very drawing of the e-mails, without a picture.
    const drawn = (extension: string) =>
      firmSignatureHtml({
        ...sender,
        name: 'Camille LAURENT',
        jobTitle: 'Gestionnaire',
        phoneHref: '+33187880298',
        extension,
        email: 'cl@legarec.fr',
        address: '42 rue Monge, 75005 Paris',
      });
    expect(seen()).toContain(drawn('101'));
    for (const name of [/^SIREN/, /^Site web/, /^Couleur/, /^Logo/]) expect(screen.queryByLabelText(name)).toBeNull();
    // What is typed wins over what the firm knows.
    await userEvent.clear(screen.getByLabelText(/^Poste/));
    await userEvent.type(screen.getByLabelText(/^Poste/), '102');
    expect(seen()).toContain(drawn('102'));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la signature' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ card: expect.objectContaining({ extension: '102', role: 'Gestionnaire' }) as unknown }));
  });

  it('goes back to a signature in words', async () => {
    const card = { role: '', phone: '', extension: '', postal: '', siren: '', main: '#002B74', accent: '#FCBE03' };
    answers.mail_accounts = () => [account('moi@exemple.fr', { signature: 'Camille LAURENT\nmoi@exemple.fr', card })];
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Réglages de la boîte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revenir à une signature en texte' }));
    expect(screen.getByLabelText(/^Signature/)).toHaveValue('Camille LAURENT\nmoi@exemple.fr');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(asked('mail_change')).toMatchObject([{ change: { signature: 'Camille LAURENT\nmoi@exemple.fr', card: null } }]));
  });

  it('counts what is not read on each mailbox, and brings what has just come', async () => {
    answers.mail_accounts = () => ['moi@exemple.fr', 'asso@exemple.org'].map((address) => account(address));
    let [mine, theirs] = [1, 120];
    answers.mail_unread = () => [
      { address: 'moi@exemple.fr', unread: mine },
      { address: 'asso@exemple.org', unread: theirs },
    ];
    const Watch = () => {
      useWatchUnread('u-1');
      return <OwnMailbox />;
    };
    render(
      <ToastProvider>
        <ConfirmProvider>
          <Watch />
        </ConfirmProvider>
      </ToastProvider>,
    );
    expect(await screen.findByRole('button', { name: /^moi@exemple.fr\s*1\s*non lu$/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /^asso@exemple.org\s*99\+\s*non lus$/ })).toBeVisible();
    await userEvent.click(await screen.findByRole('button', { name: /Personne 9/ }));
    expect(screen.getByRole('button', { name: 'moi@exemple.fr' })).toBeVisible();
    // One came while the list is open: it goes above, once.
    answers.mail_page = () => ({ total: 4, rows: [row(10, true), row(9), row(8)] });
    [mine, theirs] = [1, 0];
    await userEvent.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByText('Objet 10')).toBeVisible();
    expect(screen.getAllByText('Objet 9', { selector: 'button *' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'asso@exemple.org' })).toBeVisible();
  });
});
