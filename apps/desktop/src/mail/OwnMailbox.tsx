import type { MailPlaceOfFirm } from '@legarec/espace/src/app/host';
import { useCurrentUser } from '@legarec/espace/src/app/session';
import { MailColumn } from '@legarec/espace/src/features/emails/MailColumn';
import mail from '@legarec/espace/src/features/emails/MailWindow.module.css';
import { Alerte, Avatar, Bouton, Champ, EtatListe, PageHeader, useConfirm, useToast, BoutonLibre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { native, type MailAccount, type MailLogin, type MailMessage, type MailRow, type Tried } from '../native/bridge';
import { savedHere } from '../native/host';
import { messageHtml } from './card';
import { MailSettings } from './MailSettings';
import { NameFields, startingName, trimmed } from './NameFields';
import css from './OwnMailbox.module.css';
import { isMicrosoft, providerOf, troubleText } from './providers';
import { isGood, TriedServers } from './Tried';
import { countUnread, forgetUnread, oneRead, useUnread } from './unread';

const today = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const full = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
const when = (seconds: number | null) => {
  if (seconds === null) return '';
  const date = new Date(seconds * 1000);
  return date.toDateString() === new Date().toDateString() ? today.format(date) : day.format(date);
};
/** The heading a message stands under in the list. */
const periodOf = (seconds: number | null) => {
  if (seconds === null) return 'Sans date';
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const days = Math.ceil((start.getTime() - seconds * 1000) / 86_400_000);
  return days <= 0 ? 'Aujourd’hui' : days === 1 ? 'Hier' : days < 7 ? 'Ces derniers jours' : 'Plus ancien';
};
/** The rows as they come, cut where the heading changes. */
const byPeriod = (rows: MailRow[]) => {
  const groups: { period: string; rows: MailRow[] }[] = [];
  for (const row of rows) {
    const period = periodOf(row.date);
    if (groups.at(-1)?.period === period) groups.at(-1)!.rows.push(row);
    else groups.push({ period, rows: [row] });
  }
  return groups;
};
/** « Hélène Martin »: HM; an address alone: its first letter. */
const initialsOf = (from: string) => {
  const words = from.replace(/@.*$/u, '').match(/[\p{L}\d]+/gu) ?? [];
  return (words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : (words[0]?.[0] ?? '?')).toUpperCase();
};
/** What a mailbox adds under a message, above the one answered. */
const signed = (account: MailAccount | undefined, answering: boolean) =>
  account?.signature && (!answering || account.signReplies) ? `\n\n${account.signature}` : '';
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
 * « Mes messageries » (26/12/2026, request of the user), one or several: only in the application, whose native side speaks to the
 * provider directly. Neither the firm, its API nor the assistant sees any of it, and it is never filed with a case.
 */
export function OwnMailbox({ firm }: { firm?: MailPlaceOfFirm }) {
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
  const change = (next: MailAccount) => setAccounts(accounts.map((account) => (account.address === next.address ? next : account)));
  const others = (address: string) => accounts.filter((account) => account.address !== address);
  return accounts.length === 0 || adding ? (
    <AddAccount
      owner={userId}
      firm={firm}
      known={accounts}
      onAdded={(account) => {
        // Already there, it keeps its signature.
        if (accounts.some((known) => known.address === account.address))
          change({ ...accounts.find((known) => known.address === account.address)!, ...account });
        else setAccounts([...accounts, { ...account, signature: '', signReplies: false, card: null }]);
        setAdded(account.address);
        void countUnread(userId);
        setAdding(false);
      }}
      onClose={() => setAdding(false)}
    />
  ) : (
    <Boxes
      owner={userId}
      firm={firm}
      accounts={accounts}
      start={accounts.find((account) => account.address === added) ?? accounts[0]!}
      onAdd={() => setAdding(true)}
      onChanged={change}
      onRemoved={(address) => setAccounts(others(address))}
    />
  );
}

interface AddAccountProps {
  owner: string;
  firm?: MailPlaceOfFirm;
  known: MailAccount[];
  onAdded: (account: Omit<MailLogin, 'password'>) => void;
  onClose: () => void;
}
function AddAccount({ owner, firm, known, onAdded, onClose }: AddAccountProps) {
  const user = useCurrentUser();
  const [address, setAddress] = useState('');
  const [name, setName] = useState(() => startingName(user));
  const [password, setPassword] = useState('');
  /** Typed by hand; else those of the provider. */
  const [servers, setServers] = useState<{ imap?: string; smtp?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [tried, setTried] = useState<Tried | null>(null);
  const [pending, setPending] = useState<'test' | 'add' | null>(null);
  /** What was tried is no longer what is typed. */
  const typing =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setTried(null);
      setFailure(null);
    };
  const provider = providerOf(address);
  const microsoft = isMicrosoft(address);
  const imap = servers.imap ?? provider?.imap ?? '';
  const smtp = servers.smtp ?? provider?.smtp ?? '';
  /** Already there: its password changed at the provider. */
  const again = known.some((account) => account.address === address.trim().toLowerCase());
  const ready = !!provider && !microsoft && !!password && !!imap && !!smtp;
  const ask = async (what: 'test' | 'add') => {
    if (!ready || pending) return;
    setFailure(null);
    setTried(null);
    setPending(what);
    const account = { address: address.trim().toLowerCase(), ...trimmed(name), imap: imap.trim().toLowerCase(), smtp: smtp.trim().toLowerCase() };
    try {
      const answer = await (what === 'add' ? native.mailAdd : native.mailTest)(owner, { ...account, password: password.trim() });
      if (what === 'add' && isGood(answer)) return onAdded(account);
      setTried(answer);
      if (what === 'add') setFailure('Les deux serveurs doivent accepter la connexion avant l’ajout.');
    } catch (error) {
      setFailure(troubleText(error));
    }
    setPending(null);
  };
  return (
    <>
      <PageHeader title="Mes messageries" description="Vos autres adresses e-mail, visibles de vous seul sur cet ordinateur" />
      <div data-panes="any" className={mail.window}>
        <div className={mail.panes} data-wide>
          <Places firm={firm} accounts={known} onOpen={onClose} onAdd={() => undefined} />
          <form
            className={`${layout.card} ${css.add}`}
            aria-label="Ajouter une boîte"
            onSubmit={(event) => {
              event.preventDefault();
              void ask('add');
            }}
          >
            <h2>{known.length > 0 ? 'Ajouter une autre adresse' : 'Ajouter mon adresse'}</h2>
            <p className={layout.muted}>
              Vos messages viennent directement de votre fournisseur. Ils ne passent pas par les serveurs de Legarec, et le cabinet ne les voit pas. Le mot de
              passe est gardé par le coffre de votre ordinateur.
            </p>
            <Champ label="Adresse e-mail" type="email" required value={address} onChange={typing(setAddress)} autocomplete="off" />
            {microsoft ? (
              <Alerte
                tone="warning"
                title="Outlook et Hotmail ne sont pas encore possibles"
                text="Microsoft demande une autorisation propre à chaque application, que Legarec n’a pas encore. Une adresse d’un autre fournisseur fonctionne."
              />
            ) : (
              <>
                <NameFields value={name} onChange={setName} />
                <Champ label="Mot de passe" type="password" required value={password} onChange={typing(setPassword)} help={provider?.help} autocomplete="off" />
                {provider && !provider.known && (
                  <div className={css.servers}>
                    <Champ label="Serveur de réception (IMAP)" value={imap} onChange={typing((value) => setServers({ ...servers, imap: value }))} />
                    <Champ label="Serveur d’envoi (SMTP)" value={smtp} onChange={typing((value) => setServers({ ...servers, smtp: value }))} />
                  </div>
                )}
              </>
            )}
            {again && <Alerte tone="info" compact text="Cette adresse est déjà dans vos boîtes : son mot de passe sera remplacé." />}
            {tried && <TriedServers tried={tried} />}
            {failure && <Alerte tone="danger" title="Boîte non ajoutée" text={failure} />}
            <div className={css.actions}>
              <Bouton
                type="submit"
                label={again ? 'Remplacer le mot de passe' : 'Ajouter ma boîte'}
                loading={pending === 'add'}
                disabled={!ready || pending === 'test'}
              />
              <Bouton
                variant="secondary"
                label="Tester la connexion"
                loading={pending === 'test'}
                disabled={!ready || pending === 'add'}
                onPress={() => void ask('test')}
              />
              {known.length > 0 && <Bouton variant="secondary" label="Annuler" disabled={pending !== null} onPress={onClose} />}
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

interface PlacesProps {
  firm?: MailPlaceOfFirm;
  accounts: MailAccount[];
  /** The address read; none while one is added. */
  current?: string;
  onOpen: (address: string) => void;
  onAdd?: () => void;
}
/** The mailbox of the firm, then one's own, each with what is not read there. */
function Places({ firm, accounts, current, onOpen, onAdd }: PlacesProps) {
  const unread = useUnread();
  return (
    <MailColumn
      label="Messageries"
      groups={[
        ...(firm ? [{ places: [{ label: 'Messagerie du cabinet', icon: 'inbox' as const, ...firm }] }] : []),
        {
          title: 'Mes messageries',
          places: [
            ...accounts.map(({ address }) => ({
              label: address,
              icon: 'mail' as const,
              unread: unread[address],
              current: address === current,
              onOpen: () => onOpen(address),
            })),
            ...(onAdd ? [{ label: 'Ajouter une boîte', icon: 'plus' as const, current: current === undefined, onOpen: onAdd }] : []),
          ],
        },
      ]}
    />
  );
}

interface BoxesProps {
  owner: string;
  firm?: MailPlaceOfFirm;
  accounts: MailAccount[];
  start: MailAccount;
  onAdd: () => void;
  onChanged: (account: MailAccount) => void;
  onRemoved: (address: string) => void;
}
/** One mailbox read at a time, chosen by its address when there are several. */
function Boxes({ owner, firm, accounts, start, onAdd, onChanged, onRemoved }: BoxesProps) {
  const confirm = useConfirm();
  const toast = useToast();
  const unread = useUnread();
  const [address, setAddress] = useState(start.address);
  const [rows, setRows] = useState<MailRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [setting, setSetting] = useState(false);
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
  /** The latest, put above those already there: what is being read, and the older ones asked for, stay. */
  const renew = useEffectEvent(() => {
    const turn = asked.current;
    native.mailPage(owner, address, 1).then(
      (found) => {
        if (turn !== asked.current) return;
        setRows((before) => before && [...found.rows.filter((row) => !before.some((known) => known.uid === row.uid)), ...before]);
        setTotal(found.total);
      },
      () => undefined,
    );
  });
  const waiting = unread[address];
  const counted = useRef({ address, waiting });
  useEffect(() => {
    const before = counted.current;
    counted.current = { address, waiting };
    if (before.address === address && before.waiting !== undefined && waiting !== undefined && waiting > before.waiting) renew();
  }, [address, waiting]);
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
    if (rows?.some((row) => row.uid === uid && row.unread)) oneRead(address);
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
        toast({ message: 'Boîte retirée.' });
        forgetUnread(address);
        setSetting(false);
        const next = accounts.find((account) => account.address !== address);
        if (next) leave(() => open(next.address), true);
        onRemoved(address);
      },
    });
  const account = accounts.find((known) => known.address === address);
  if (setting && account)
    return (
      <MailSettings
        owner={owner}
        account={account}
        onSaved={(next) => {
          onChanged(next);
          setSetting(false);
          toast({ message: 'Réglages de la boîte enregistrés.' });
          // Other servers may hold other messages.
          if (next.imap !== account.imap) open(address);
        }}
        onSigned={(next) => {
          onChanged(next);
          toast({ message: 'Signature enregistrée.' });
        }}
        onRemove={remove}
        onClose={() => setSetting(false)}
      />
    );
  return (
    <>
      <PageHeader
        title="Mes messageries"
        description={`${address}, visible de vous seul sur cet ordinateur`}
        actions={[
          { label: 'Actualiser', icon: 'refresh', iconOnly: true, loading: loading && rows !== null, onPress: () => (load(1), void countUnread(owner)) },
          { label: 'Réglages de la boîte', icon: 'sliders', iconOnly: true, onPress: () => leave(() => setSetting(true)) },
          { label: 'Rédiger', primary: true, kbd: 'N', onPress: () => setDraft((current) => current ?? BLANK) },
        ]}
      />
      {failure && rows && <Alerte tone="danger" title="Messages non relevés" text={failure} actionLabel="Réessayer" onAction={() => load(1)} />}
      <div data-panes="any" className={mail.window}>
        <div className={mail.panes}>
          <Places
            firm={firm && { ...firm, onOpen: () => leave(firm.onOpen) }}
            accounts={accounts}
            current={address}
            onOpen={(next) => next !== address && leave(() => open(next))}
            onAdd={accounts.length < MOST ? () => leave(onAdd) : undefined}
          />
          <section aria-label="Mes messages" className={`${layout.card} ${css.list}`}>
            {!rows ? (
              <EtatListe kind={failure ? 'error' : 'loading'} text={failure ?? undefined} onAction={failure ? () => load(1) : undefined} />
            ) : rows.length === 0 ? (
              <EtatListe title="Boîte vide" text="Aucun message pour le moment." />
            ) : (
              <>
                {byPeriod(rows).map((group) => (
                  <section key={`${group.period} ${String(group.rows[0]!.uid)}`} aria-label={group.period}>
                    <h2 className={css.period}>{group.period}</h2>
                    <ul>
                      {group.rows.map((row) => (
                        <li key={row.uid}>
                          <BoutonLibre
                            className={css.row}
                            aria-current={row.uid === selected && !draft}
                            data-unread={row.unread || undefined}
                            onClick={() => leave(() => read(row.uid))}
                          >
                            <span aria-hidden>
                              <Avatar title={row.from} initials={initialsOf(row.from)} size={32} tone="neutral" />
                            </span>
                            <span className={css.lines}>
                              <span className={css.head}>
                                <strong>
                                  {row.from}
                                  {row.unread && <span className={layout.hidden}> (non lu)</span>}
                                </strong>
                                <span className={layout.hint}>{when(row.date)}</span>
                              </span>
                              <span className={css.subject}>
                                {subjectOf(row.subject)}
                                {row.unread && <span aria-hidden className={css.dot} />}
                              </span>
                            </span>
                          </BoutonLibre>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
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
            <div className={`${layout.card} ${mail.blank}`}>{rows && rows.length > 0 && 'Choisissez un message pour le lire.'}</div>
          ) : (
            <Read key={`${address} ${String(selected)}`} owner={owner} address={address} uid={selected} onAnswer={(mail) => setDraft(answer(mail))} />
          )}
        </div>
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
      <div className={`${layout.card} ${css.reader}`}>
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
    <article className={`${layout.card} ${css.reader}`} aria-label={subjectOf(mail.subject)}>
      <header className={css.title}>
        <h2>{subjectOf(mail.subject)}</h2>
        <Bouton variant="secondary" size="sm" label="Répondre" onPress={() => onAnswer(mail)} />
      </header>
      <div className={css.sender}>
        <span aria-hidden>
          <Avatar title={mail.from} initials={initialsOf(mail.from)} size={40} tone="neutral" />
        </span>
        <p>
          <strong>{mail.from}</strong>
          {mail.address !== mail.from && <span className={layout.muted}>{mail.address}</span>}
        </p>
        {mail.date !== null && <time className={layout.hint}>{full.format(mail.date * 1000)}</time>}
      </div>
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
  const answering = draft.inReplyTo !== null || draft.text !== '';
  const signatureOf = (sender: string) =>
    signed(
      accounts.find((account) => account.address === sender),
      answering,
    );
  const [text, setText] = useState(() => signatureOf(address) + draft.text);
  const form = useRef<HTMLFormElement>(null);
  // Ready to type: whom to write to, or the top of the answer, over the signature and the message answered.
  useEffect(() => {
    const area = form.current?.querySelector('textarea');
    if (!answering) return form.current?.querySelector('input')?.focus();
    area?.focus();
    area?.setSelectionRange(0, 0);
    if (area) area.scrollTop = 0;
  }, [answering]);
  /** Another mailbox signs otherwise: its signature takes the place of the first one, unless that one was rewritten. */
  const sendFrom = (next: string) => {
    const [before, after] = [signatureOf(from), signatureOf(next)];
    setFrom(next);
    if (before && text.includes(before)) setText(text.replace(before, () => after));
    else if (!before && after && text.endsWith(draft.text)) setText(text.slice(0, text.length - draft.text.length) + after + draft.text);
  };
  const [failure, setFailure] = useState<{ sure: boolean; text: string } | null>(null);
  const sender = accounts.find((account) => account.address === from)!;
  /** With its colours, as long as its words are those of the signature. */
  const drawn = messageHtml(text, sender);
  const ready = !!providerOf(to) && !!subject.trim() && !!text.replace(signatureOf(from), '').trim();
  const send = () =>
    confirm({
      title: 'Envoyer ce message ?',
      body: 'Il part de votre propre boîte, pas de celle du cabinet. Il n’est lié à aucun dossier.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'De', v: from },
        { k: 'À', v: to.trim() },
        { k: 'Objet', v: subject },
      ],
      onConfirm: async () => {
        setFailure(null);
        try {
          await native.mailSend(owner, from, { to: to.trim(), subject: subject.trim(), text, html: drawn, inReplyTo: draft.inReplyTo });
        } catch (error) {
          setFailure({ sure: error !== 'FAILED', text: troubleText(error) });
          return;
        }
        toast({ message: 'Message envoyé depuis votre propre boîte.' });
        onSent();
      },
    });
  const change = (set: (value: string) => void) => (value: string) => {
    set(value);
    onTyped();
  };
  return (
    <form
      ref={form}
      className={`${layout.card} ${css.reader}`}
      aria-label="Nouveau message"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send();
      }}
    >
      <h2 className={css.heading}>{answering ? 'Répondre' : 'Nouveau message'}</h2>
      {accounts.length > 1 && <Champ label="De" type="select" value={from} options={accounts.map((account) => account.address)} onChange={sendFrom} />}
      <Champ label="Destinataire" type="email" required value={to} onChange={change(setTo)} autocomplete="off" />
      <Champ label="Objet" required value={subject} maxLength={250} onChange={change(setSubject)} />
      <Champ label="Message" type="textarea" rows={12} required value={text} onChange={change(setText)} />
      {sender.card && signatureOf(from) && (
        <p className={css.seen}>
          {drawn
            ? 'Votre signature partira avec ses couleurs.'
            : 'La signature a été modifiée ou retirée de ce message : il partira en texte simple, sans couleurs.'}
        </p>
      )}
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
