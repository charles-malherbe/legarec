import { useCurrentUser } from '@legarec/espace/src/app/session';
import { Alerte, Bouton, Champ, EtatListe, Onglets, PageHeader, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { native, type MailAccount, type MailMessage, type MailRow } from '../native/bridge';
import { savedHere } from '../native/host';
import css from './OwnMailbox.module.css';
import { isMicrosoft, providerOf, troubleText } from './providers';

const today = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const full = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
const when = (seconds: number | null) => {
  if (seconds === null) return '';
  const date = new Date(seconds * 1000);
  return date.toDateString() === new Date().toDateString() ? today.format(date) : day.format(date);
};
const sizeText = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000)).toLocaleString('fr-FR')} Ko`
    : `${(bytes / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
/** `MOST` of mail.rs. */
const MOST = 8;
const subjectOf = (subject: string) => subject || '(sans objet)';

interface Draft {
  to: string;
  subject: string;
  text: string;
  inReplyTo: string | null;
}
const BLANK: Draft = { to: '', subject: '', text: '', inReplyTo: null };
const answer = (mail: MailMessage): Draft => ({
  to: mail.replyTo,
  subject: /^re\s*:/iu.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`,
  text: `\n\n${mail.date === null ? '' : `Le ${full.format(mail.date * 1000)}, `}${mail.from} a écrit :\n${mail.text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}`,
  inReplyTo: mail.messageId,
});

/**
 * « Boîtes personnelles » (26/12/2026, request of the user), one or several: only in the application, whose native side speaks to the
 * provider directly. Neither the firm, its API nor the assistant sees any of it, and it is never filed with a case.
 */
export function OwnMailbox() {
  const { userId } = useCurrentUser();
  /** Undefined while they are asked for. */
  const [accounts, setAccounts] = useState<MailAccount[]>();
  const [adding, setAdding] = useState(false);
  /** The mailbox just added opens first. */
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    native.mailAccounts(userId).then(
      (found) => live && setAccounts(found),
      () => live && setAccounts([]),
    );
    return () => {
      live = false;
    };
  }, [userId]);
  if (!accounts) return null;
  const others = (address: string) => accounts.filter((account) => account.address !== address);
  return accounts.length === 0 || adding ? (
    <AddAccount
      owner={userId}
      known={accounts}
      onAdded={(account) => {
        setAccounts(others(account.address).length === accounts.length ? [...accounts, account] : accounts);
        setAdded(account.address);
        setAdding(false);
      }}
      onClose={() => setAdding(false)}
    />
  ) : (
    <Boxes
      owner={userId}
      accounts={accounts}
      start={accounts.find((account) => account.address === added) ?? accounts[0]!}
      onAdd={() => setAdding(true)}
      onRemoved={(address) => setAccounts(others(address))}
    />
  );
}

interface AddAccountProps {
  owner: string;
  known: MailAccount[];
  onAdded: (account: MailAccount) => void;
  onClose: () => void;
}
function AddAccount({ owner, known, onAdded, onClose }: AddAccountProps) {
  const user = useCurrentUser();
  const [address, setAddress] = useState('');
  const [name, setName] = useState(`${user.firstName} ${user.lastName}`.trim());
  const [password, setPassword] = useState('');
  /** Typed by hand; else those of the provider. */
  const [servers, setServers] = useState<{ imap?: string; smtp?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const provider = providerOf(address);
  const microsoft = isMicrosoft(address);
  const imap = servers.imap ?? provider?.imap ?? '';
  const smtp = servers.smtp ?? provider?.smtp ?? '';
  /** Already there: its password changed at the provider. */
  const again = known.some((account) => account.address === address.trim().toLowerCase());
  const ready = !!provider && !microsoft && !!password && !!imap && !!smtp;
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || pending) return;
    setFailure(null);
    setPending(true);
    const account = { address: address.trim().toLowerCase(), name: name.trim() };
    try {
      await native.mailAdd(owner, { ...account, password: password.trim(), imap: imap.trim().toLowerCase(), smtp: smtp.trim().toLowerCase() });
      onAdded(account);
    } catch (error) {
      setFailure(troubleText(error));
      setPending(false);
    }
  };
  return (
    <>
      <PageHeader title="Boîtes personnelles" description="Votre messagerie privée, visible de vous seul sur cet ordinateur" />
      <form className={`${layout.card} ${css.add}`} onSubmit={(event) => void add(event)}>
        <h2>{known.length > 0 ? 'Ajouter une autre adresse' : 'Ajouter mon adresse'}</h2>
        <p className={layout.muted}>
          Vos messages viennent directement de votre fournisseur. Ils ne passent pas par les serveurs de Legarec, et le cabinet ne les voit pas. Le mot de passe
          est gardé par le coffre de votre ordinateur.
        </p>
        <Champ label="Adresse e-mail" type="email" required value={address} onChange={setAddress} autocomplete="off" />
        {microsoft ? (
          <Alerte
            tone="warning"
            title="Outlook et Hotmail ne sont pas encore possibles"
            text="Microsoft demande une autorisation propre à chaque application, que Legarec n’a pas encore. Une adresse d’un autre fournisseur fonctionne."
          />
        ) : (
          <>
            <Champ label="Nom affiché" value={name} onChange={setName} maxLength={120} autocomplete="off" />
            <Champ label="Mot de passe" type="password" required value={password} onChange={setPassword} help={provider?.help} autocomplete="off" />
            {provider && !provider.known && (
              <div className={css.servers}>
                <Champ label="Serveur de réception (IMAP)" value={imap} onChange={(value) => setServers({ ...servers, imap: value })} />
                <Champ label="Serveur d’envoi (SMTP)" value={smtp} onChange={(value) => setServers({ ...servers, smtp: value })} />
              </div>
            )}
          </>
        )}
        {again && <Alerte tone="info" compact text="Cette adresse est déjà dans vos boîtes : son mot de passe sera remplacé." />}
        {failure && <Alerte tone="danger" title="Boîte non ajoutée" text={failure} />}
        <div className={css.actions}>
          <Bouton type="submit" label={again ? 'Remplacer le mot de passe' : 'Ajouter ma boîte'} loading={pending} disabled={!ready} />
          {known.length > 0 && <Bouton variant="secondary" label="Annuler" disabled={pending} onPress={onClose} />}
        </div>
      </form>
    </>
  );
}

interface BoxesProps {
  owner: string;
  accounts: MailAccount[];
  start: MailAccount;
  onAdd: () => void;
  onRemoved: (address: string) => void;
}
/** One mailbox read at a time, chosen by its address when there are several. */
function Boxes({ owner, accounts, start, onAdd, onRemoved }: BoxesProps) {
  const confirm = useConfirm();
  const toast = useToast();
  const [address, setAddress] = useState(start.address);
  const [rows, setRows] = useState<MailRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Whether something was typed in the message under way: it is never dropped without asking. */
  const typed = useRef(false);
  /** The last question asked: an answer that comes after another question is left. */
  const asked = useRef(0);
  const ask = (next: number, from = address) => {
    const turn = ++asked.current;
    const current = (then: () => void) => {
      if (turn !== asked.current) return;
      then();
      setLoading(false);
    };
    native.mailPage(owner, from, next).then(
      (found) =>
        current(() => {
          // A message that came meanwhile moves the pages by one: none is shown twice.
          setRows((before) =>
            next === 1 || !before ? found.rows : [...before, ...found.rows.filter((row) => !before.some((known) => known.uid === row.uid))],
          );
          setTotal(found.total);
          setPage(next);
        }),
      (error: unknown) => current(() => setFailure(troubleText(error))),
    );
  };
  const load = (next: number) => {
    setLoading(true);
    setFailure(null);
    ask(next);
  };
  const first = useEffectEvent(() => ask(1));
  useEffect(() => {
    first();
    return () => {
      asked.current += 1;
    };
  }, []);
  const leave = (then: () => void, sure = false) => {
    const go = () => {
      typed.current = false;
      setDraft(null);
      then();
    };
    if (sure || !typed.current) return go();
    confirm({
      title: 'Fermer sans envoyer ?',
      body: 'Ce message n’est pas gardé dans les brouillons.',
      confirmLabel: 'Fermer sans envoyer',
      cancelLabel: 'Continuer à écrire',
      onConfirm: go,
    });
  };
  const open = (next: string) => {
    setAddress(next);
    setRows(null);
    setSelected(null);
    setLoading(true);
    setFailure(null);
    ask(1, next);
  };
  const read = (uid: number) => {
    setSelected(uid);
    setRows((before) => before?.map((row) => (row.uid === uid ? { ...row, unread: false } : row)) ?? null);
  };
  const remove = () =>
    confirm({
      tone: 'danger',
      title: 'Retirer cette boîte ?',
      body: 'Elle disparaît de Legarec sur cet ordinateur. Vos messages restent chez votre fournisseur.',
      confirmLabel: 'Retirer',
      details: [{ k: 'Adresse', v: address }],
      onConfirm: async () => {
        if (!(await native.mailRemove(owner, address))) throw new Error('vault');
        toast({ message: 'Boîte personnelle retirée.' });
        const next = accounts.find((account) => account.address !== address);
        if (next) leave(() => open(next.address), true);
        onRemoved(address);
      },
    });
  return (
    <>
      <PageHeader
        title="Boîtes personnelles"
        description={`${address}, visible de vous seul sur cet ordinateur`}
        actions={[
          { label: 'Actualiser', icon: 'refresh', loading: loading && rows !== null, onPress: () => load(1) },
          ...(accounts.length < MOST ? [{ label: 'Ajouter une boîte', icon: 'plus' as const, onPress: () => leave(onAdd) }] : []),
          { label: 'Retirer cette boîte', onPress: remove },
          { label: 'Rédiger', primary: true, kbd: 'N', onPress: () => setDraft((current) => current ?? BLANK) },
        ]}
      />
      {accounts.length > 1 && (
        <Onglets
          label="Boîte à lire"
          variant="underline"
          items={accounts.map((account) => ({
            label: account.address,
            selected: account.address === address,
            pick: () => account.address !== address && leave(() => open(account.address)),
          }))}
        />
      )}
      {failure && rows && <Alerte tone="danger" title="Messages non relevés" text={failure} actionLabel="Réessayer" onAction={() => load(1)} />}
      <div data-panes="any" className={`${layout.card} ${css.panes}`}>
        <section aria-label="Mes messages" className={css.list}>
          {!rows ? (
            <EtatListe kind={failure ? 'error' : 'loading'} text={failure ?? undefined} onAction={failure ? () => load(1) : undefined} />
          ) : rows.length === 0 ? (
            <EtatListe title="Boîte vide" text="Aucun message pour le moment." />
          ) : (
            <>
              <ul>
                {rows.map((row) => (
                  <li key={row.uid}>
                    <button
                      type="button"
                      className={css.row}
                      aria-current={row.uid === selected && !draft}
                      data-unread={row.unread || undefined}
                      onClick={() => leave(() => read(row.uid))}
                    >
                      <span className={css.head}>
                        <strong>
                          {row.from}
                          {row.unread && <span className={layout.hidden}> (non lu)</span>}
                        </strong>
                        <span className={layout.hint}>{when(row.date)}</span>
                      </span>
                      <span>{subjectOf(row.subject)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {rows.length < total && (
                <div className={css.more}>
                  <Bouton variant="secondary" size="sm" label="Messages plus anciens" loading={loading} onPress={() => load(page + 1)} />
                </div>
              )}
            </>
          )}
        </section>
        {draft ? (
          <Write
            key={draft.inReplyTo ?? 'new'}
            owner={owner}
            accounts={accounts}
            address={address}
            draft={draft}
            onTyped={() => {
              typed.current = true;
            }}
            onSent={() => {
              typed.current = false;
              setDraft(null);
            }}
            onClose={() => leave(() => {})}
          />
        ) : selected === null ? (
          <div className={css.blank}>{rows && rows.length > 0 && 'Choisissez un message pour le lire.'}</div>
        ) : (
          <Read key={`${address} ${String(selected)}`} owner={owner} address={address} uid={selected} onAnswer={(mail) => setDraft(answer(mail))} />
        )}
      </div>
    </>
  );
}

function Read({ owner, address, uid, onAnswer }: { owner: string; address: string; uid: number; onAnswer: (mail: MailMessage) => void }) {
  const [mail, setMail] = useState<MailMessage | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    native.mailMessage(owner, address, uid).then(
      (found) => live && setMail(found),
      (error: unknown) => live && setFailure(troubleText(error)),
    );
    return () => {
      live = false;
    };
  }, [owner, address, uid, attempt]);
  if (!mail)
    return (
      <div className={css.reader}>
        <EtatListe
          kind={failure ? 'error' : 'loading'}
          text={failure ?? undefined}
          onAction={
            failure
              ? () => {
                  setFailure(null);
                  setAttempt(attempt + 1);
                }
              : undefined
          }
        />
      </div>
    );
  const save = async (at: number) => {
    setSaving(at);
    try {
      savedHere(await native.mailPiece(owner, address, uid, at));
    } catch {
      savedHere(undefined);
    }
    setSaving(null);
  };
  return (
    <article className={css.reader} aria-label={subjectOf(mail.subject)}>
      <header className={css.title}>
        <h2>{subjectOf(mail.subject)}</h2>
        <Bouton variant="secondary" size="sm" label="Répondre" onPress={() => onAnswer(mail)} />
      </header>
      <p className={layout.muted}>
        {mail.from}
        {mail.address !== mail.from && ` · ${mail.address}`}
        {mail.date !== null && ` · ${full.format(mail.date * 1000)}`}
      </p>
      {mail.pieces.length > 0 && (
        <ul className={css.pieces} aria-label="Pièces jointes">
          {mail.pieces.map((piece, at) => (
            <li key={at}>
              <Bouton
                variant="secondary"
                size="sm"
                icon="download"
                label={`${piece.name} (${sizeText(piece.size)})`}
                ariaLabel={`Enregistrer ${piece.name}`}
                loading={saving === at}
                onPress={() => void save(at)}
              />
            </li>
          ))}
        </ul>
      )}
      <div className={css.text}>{mail.text || 'Ce message ne contient pas de texte.'}</div>
    </article>
  );
}

function Write({
  owner,
  accounts,
  address,
  draft,
  onTyped,
  onSent,
  onClose,
}: {
  owner: string;
  accounts: MailAccount[];
  /** The mailbox being read: it writes, unless another is chosen. */
  address: string;
  draft: Draft;
  onTyped: () => void;
  onSent: () => void;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const [from, setFrom] = useState(address);
  const [to, setTo] = useState(draft.to);
  const [subject, setSubject] = useState(draft.subject);
  const [text, setText] = useState(draft.text);
  const [failure, setFailure] = useState<{ sure: boolean; text: string } | null>(null);
  const ready = !!providerOf(to) && !!subject.trim() && !!text.trim();
  const send = () =>
    confirm({
      title: 'Envoyer ce message ?',
      body: 'Il part de votre boîte personnelle, pas de celle du cabinet. Il n’est lié à aucun dossier.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'De', v: from },
        { k: 'À', v: to.trim() },
        { k: 'Objet', v: subject },
      ],
      onConfirm: async () => {
        setFailure(null);
        try {
          await native.mailSend(owner, from, { to: to.trim(), subject: subject.trim(), text, inReplyTo: draft.inReplyTo });
        } catch (error) {
          setFailure({ sure: error !== 'FAILED', text: troubleText(error) });
          return;
        }
        toast({ message: 'Message envoyé depuis votre boîte personnelle.' });
        onSent();
      },
    });
  const change = (set: (value: string) => void) => (value: string) => {
    set(value);
    onTyped();
  };
  return (
    <form
      className={css.reader}
      aria-label="Nouveau message personnel"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send();
      }}
    >
      {accounts.length > 1 && <Champ label="De" type="select" value={from} options={accounts.map((account) => account.address)} onChange={setFrom} />}
      <Champ label="Destinataire" type="email" required value={to} onChange={change(setTo)} autocomplete="off" />
      <Champ label="Objet" required value={subject} maxLength={250} onChange={change(setSubject)} />
      <Champ label="Message" type="textarea" rows={12} required value={text} onChange={change(setText)} />
      {failure && (
        <Alerte
          tone="danger"
          title={failure.sure ? 'Message non envoyé' : 'Envoi non confirmé'}
          text={failure.sure ? failure.text : 'Votre fournisseur n’a pas confirmé l’envoi. Regardez vos messages envoyés avant de recommencer.'}
        />
      )}
      <div className={css.actions}>
        <Bouton type="submit" label="Envoyer" icon="send" disabled={!ready} />
        <Bouton variant="secondary" label="Fermer" onPress={onClose} />
      </div>
    </form>
  );
}
