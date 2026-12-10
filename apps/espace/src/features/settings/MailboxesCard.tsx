import { emailText, fullName, issuedPassword, mailboxesData, newMailbox, redirectionTarget, type Mailbox } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Carte, Champ, EtatListe, Indicateur, Progression, Tableau, useConfirm, useToast } from '@legarec/ui';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './Settings.module.css';
import { problemText, refusalText } from './mailboxMessages';
import { EmailLink } from '../../app/EmailLink';

const SHARED = 'recouvrement@legarec.fr';
const DEFAULT_SIZE = 5000;
type Data = z.infer<typeof mailboxesData>;
const CONNECTION = {
  OK: ['Connectée', 'success'],
  PENDING: ['En cours chez OVH', 'info'],
  PASSWORD_NEEDED: ['Mot de passe à mettre à jour', 'warning'],
  ERROR: ['Connexion impossible', 'danger'],
  REMOVING: ['Suppression en cours', 'info'],
} as const;
/** Runs a confirmed change; a refusal of the API is said in French rather than « L’action n’a pas abouti ». */
type Attempt = (work: () => Promise<unknown>) => Promise<void>;
/** Share of the space used, and the tone of its bar: warned from 80 %, alarmed from 95 %. */
const used = (item: Mailbox) => (item.sizeMb ? Math.min(100, Math.round((item.usedMb / item.sizeMb) * 100)) : 0);
const spaceTone = (share: number) => (share >= 95 ? 'danger' : share >= 80 ? 'warning' : 'info');
/** What a mailbox needs from the Developer, if anything: a password to type again, a connection, some space. */
const trouble = (item: Mailbox) =>
  item.problem
    ? problemText(item.problem, item.removing)
    : item.connection === 'ERROR'
      ? 'connexion impossible'
      : item.connection === 'PASSWORD_NEEDED'
        ? 'mot de passe à mettre à jour'
        : used(item) >= 90
          ? `presque pleine (${used(item)} %)`
          : null;
const HISTORY_SHOWN = 10;
const size = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toLocaleString('fr-FR')} Go` : `${mb} Mo`);

/** OVH MX Plan mailboxes. Every password is drawn by the API and shown once, never kept in a cache. */
export function MailboxesCard({ canEdit }: { canEdit: boolean }) {
  const { data, error, refetch } = useApi(mailboxesData, '/mailboxes');
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ address: string; password: string } | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const [refused, setRefused] = useState('');
  const attempt: Attempt = async (work) => {
    setRefused('');
    try {
      await work();
    } catch (failure) {
      const text = refusalText(failure);
      if (text === null) throw failure;
      setRefused(text);
    }
  };
  if (!data)
    return (
      <div className={layout.card}>
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      </div>
    );
  const current = data.items.find((item) => item.id === openId);
  const attention = data.items.filter((item) => trouble(item));
  const history = allHistory ? data.history : data.history.slice(0, HISTORY_SHOWN);
  const figures = [
    { label: 'Boîtes', value: String(data.items.length), sub: `dont ${data.items.filter((item) => item.holder).length} nominatives` },
    {
      label: 'Connectées',
      value: `${data.items.filter((item) => item.connection === 'OK').length} / ${data.items.length}`,
      sub: 'SMTP et IMAP',
      tone: data.items.some((item) => item.connection === 'ERROR') ? ('danger' as const) : undefined,
    },
    {
      label: 'À traiter',
      value: String(attention.length + data.requests.length),
      sub: `${data.requests.length} demande${data.requests.length > 1 ? 's' : ''} de boîte`,
    },
  ];
  const create = (request: Data['requests'][number]) =>
    confirm({
      title: `Créer la boîte ${request.local}@legarec.fr ?`,
      body: 'La boîte est créée chez OVH avec un mot de passe généré par l’API, affiché une seule fois.',
      details: [
        { k: 'Collaborateur', v: fullName(request.holder) },
        { k: 'Demandée par', v: fullName(request.requestedBy) },
        { k: 'Taille', v: size(DEFAULT_SIZE) },
      ],
      confirmLabel: 'Créer la boîte',
      onConfirm: () =>
        attempt(async () => {
          setIssued({
            address: `${request.local}@legarec.fr`,
            ...(await change('/mailboxes', {
              body: { local: request.local, holderId: null, sizeMb: DEFAULT_SIZE, requestId: request.id },
              schema: issuedPassword,
            })),
          });
        }),
    });
  const refuse = (request: Data['requests'][number]) =>
    confirm({
      tone: 'danger',
      title: 'Refuser cette demande de boîte ?',
      body: 'Le compte du collaborateur n’est pas touché.',
      details: [
        { k: 'Collaborateur', v: fullName(request.holder) },
        { k: 'Adresse', v: `${request.local}@legarec.fr` },
      ],
      confirmLabel: 'Refuser la demande',
      onConfirm: () =>
        attempt(async () => {
          await change(`/mailboxes/requests/${request.id}`, { method: 'DELETE' });
          toast({ message: 'Demande refusée.' });
        }),
    });
  return (
    <>
      {refused && (
        <Alerte tone="danger" title="Action non faite" text={refused}>
          <Bouton variant="secondary" size="sm" label="Masquer ce message" onPress={() => setRefused('')} />
        </Alerte>
      )}
      {issued && (
        <Alerte
          tone="warning"
          title={`Mot de passe de ${issued.address}`}
          text="Il n’est affiché qu’une seule fois : transmettez-le au collaborateur, qui le met à jour dans sa messagerie."
        >
          <div className={layout.stack}>
            <code className={css.password} data-testid="issued-password">
              {issued.password}
            </code>
            <div className={layout.inline}>
              <Bouton
                variant="secondary"
                size="sm"
                icon="copy"
                label="Copier le mot de passe"
                onPress={() => void navigator.clipboard.writeText(issued.password).then(() => toast({ message: 'Mot de passe copié.' }))}
              />
              <Bouton size="sm" label="Masquer définitivement" onPress={() => setIssued(null)} />
            </div>
          </div>
        </Alerte>
      )}
      <section aria-label="Synthèse des boîtes" className={layout.card}>
        <div className={css.figures}>
          {figures.map((figure) => (
            <div key={figure.label} className={css.figure}>
              <Indicateur variant="cell" {...figure} />
            </div>
          ))}
        </div>
      </section>
      {attention.length > 0 && (
        <Alerte tone="warning" title={`${attention.length} boîte${attention.length > 1 ? 's' : ''} à surveiller`}>
          <ul className={layout.list}>
            {attention.map((item) => (
              <li key={item.id}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <span className={layout.strong}>{emailText(item.address)}</span>
                  <span className={layout.hint}>{trouble(item)}</span>
                </span>
                <Bouton
                  variant="secondary"
                  size="xs"
                  label="Gérer"
                  ariaLabel={`Gérer la boîte ${item.address}, à surveiller`}
                  onPress={() => setOpenId(item.id)}
                />
              </li>
            ))}
          </ul>
        </Alerte>
      )}
      {data.requests.length > 0 && (
        <Carte title="Demandes de boîte" description="Créées à l’invitation d’un collaborateur." padding="none">
          <ul className={layout.list}>
            {data.requests.map((request) => (
              <li key={request.id}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <span className={layout.strong}>{request.local}@legarec.fr</span>
                  <span className={layout.hint}>
                    {fullName(request.holder)} · demandée par {fullName(request.requestedBy)}
                  </span>
                </span>
                {canEdit && (
                  <>
                    <Bouton size="sm" label="Créer la boîte" ariaLabel={`Créer la boîte ${request.local}@legarec.fr`} onPress={() => create(request)} />
                    <Bouton variant="ghost" size="sm" label="Refuser" ariaLabel={`Refuser : ${request.local}@legarec.fr`} onPress={() => refuse(request)} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </Carte>
      )}
      <Carte
        title="Boîtes e-mail"
        description="Boîtes OVH MX Plan du domaine legarec.fr. Toute action est inscrite à l’historique."
        actionLabel={canEdit ? 'Créer une boîte' : undefined}
        actionIcon="plus"
        onAction={() => setCreating(true)}
        padding="none"
      >
        {creating && <CreateForm data={data} onClose={() => setCreating(false)} onIssued={setIssued} onRefused={setRefused} />}
        <Tableau
          caption="Boîtes e-mail"
          hideCaption
          bordered={false}
          // A short list: no inner scroll box, one card per row when narrow.
          sticky={false}
          narrowCards
          rows={data.items}
          rowId={(row) => row.id}
          activeRowId={current?.id}
          columns={[
            {
              key: 'address',
              label: 'Adresse',
              render: (row) => (
                <span className={layout.text}>
                  <EmailLink address={row.address} className={layout.strong} />
                  <span className={layout.hint}>
                    {row.kind === 'SHARED' ? 'Boîte partagée · réception seule' : row.holder ? fullName(row.holder) : 'Adresse de fonction'}
                  </span>
                </span>
              ),
            },
            {
              key: 'space',
              label: 'Espace utilisé',
              render: (row) => (
                <Progression value={used(row)} tone={spaceTone(used(row))} label={`${size(row.usedMb)} sur ${size(row.sizeMb)} (${used(row)} %)`} showValue />
              ),
            },
            { key: 'state', label: 'SMTP / IMAP', render: (row) => <Badge label={CONNECTION[row.connection][0]} tone={CONNECTION[row.connection][1]} /> },
            {
              key: 'manage',
              label: 'Actions',
              render: (row) => (
                <Bouton
                  variant="secondary"
                  size="xs"
                  label="Gérer"
                  ariaLabel={`Gérer : ${row.address}`}
                  expanded={row.id === openId}
                  onPress={() => setOpenId(row.id === openId ? null : row.id)}
                />
              ),
            },
          ]}
        />
      </Carte>
      {current && <Manage key={current.id} item={current} canEdit={canEdit} attempt={attempt} onIssued={setIssued} onClose={() => setOpenId(null)} />}
      {data.history.length > 0 && (
        <Carte title="Historique des boîtes" description={`${data.history.length} action${data.history.length > 1 ? 's' : ''}, la plus récente en premier.`}>
          <ul className={layout.list}>
            {history.map((item) => (
              <li key={item.id}>
                <span className={layout.text}>
                  <span className={layout.strong}>{item.what}</span>
                  <span className={layout.hint}>
                    {item.when} · {fullName(item.who)}
                    {item.onBehalfOf && `, pour le compte de ${fullName(item.onBehalfOf)}`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {data.history.length > HISTORY_SHOWN && (
            <Bouton
              variant="link"
              size="sm"
              label={allHistory ? 'Afficher les 10 dernières' : `Afficher tout l’historique (${data.history.length})`}
              onPress={() => setAllHistory(!allHistory)}
            />
          )}
        </Carte>
      )}
    </>
  );
}

type OnIssued = (value: { address: string; password: string }) => void;

function CreateForm({
  data,
  onClose,
  onIssued,
  onRefused,
}: {
  data: { sizes: number[]; holders: { id: string; name: string }[] };
  onClose: () => void;
  onIssued: OnIssued;
  onRefused: (text: string) => void;
}) {
  const change = useChange();
  const confirm = useConfirm();
  const [local, setLocal] = useState('');
  const [holderId, setHolderId] = useState('');
  const [sizeMb, setSizeMb] = useState(String(data.sizes.includes(DEFAULT_SIZE) ? DEFAULT_SIZE : (data.sizes[0] ?? DEFAULT_SIZE)));
  const [error, setError] = useState('');
  const submit = () => {
    const parsed = newMailbox.safeParse({ local: local.trim(), holderId: holderId || null, sizeMb: Number(sizeMb) });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? '');
    setError('');
    const address = `${parsed.data.local}@legarec.fr`;
    confirm({
      title: `Créer la boîte ${address} ?`,
      body: 'La boîte est créée chez OVH avec un mot de passe généré par l’API, affiché une seule fois.',
      details: [
        { k: 'Adresse', v: address },
        { k: 'Rattachée à', v: fullName(data.holders.find((item) => item.id === holderId)?.name) || 'Adresse de fonction' },
        { k: 'Taille', v: size(parsed.data.sizeMb) },
      ],
      confirmLabel: 'Créer la boîte',
      onConfirm: async () => {
        try {
          onIssued({ address, ...(await change('/mailboxes', { body: parsed.data, schema: issuedPassword })) });
          onClose();
        } catch (failure) {
          const text = refusalText(failure);
          if (text === null) throw failure;
          // What concerns the address is said under it; the rest above the card.
          const code = failure instanceof ApiError ? (failure.body as { code?: string; fields?: string[] } | undefined) : undefined;
          if (code?.code === 'ADDRESS_TAKEN' || code?.code === 'ADDRESS_OF_MEMBER' || code?.fields?.includes('local')) setError(text);
          else onRefused(text);
        }
      },
    });
  };
  return (
    <form
      className={`${layout.form} ${css.pad}`}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Champ label="Adresse" value={local} suffix="@legarec.fr" placeholder="initiales" error={error} autocomplete="off" onChange={setLocal} />
      <Champ
        label="Collaborateur"
        type="select"
        value={holderId}
        options={[{ value: '', label: 'Adresse de fonction' }, ...data.holders.map((item) => ({ value: item.id, label: fullName(item.name) }))]}
        onChange={setHolderId}
      />
      <Champ
        label="Taille"
        type="select"
        value={sizeMb}
        options={data.sizes.map((value) => ({ value: String(value), label: size(value) }))}
        onChange={setSizeMb}
      />
      <div className={layout.end}>
        <Bouton variant="secondary" size="sm" label="Annuler" onPress={onClose} />
        <Bouton type="submit" size="sm" label="Créer la boîte" />
      </div>
    </form>
  );
}

function Manage({ item, canEdit, attempt, onIssued, onClose }: { item: Mailbox; canEdit: boolean; attempt: Attempt; onIssued: OnIssued; onClose: () => void }) {
  const region = useRef<HTMLDivElement>(null);
  // The panel opens below the list: bring the eyes and the keyboard to it.
  useEffect(() => {
    region.current?.scrollIntoView?.({ block: 'start' });
    region.current?.focus();
  }, []);
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [to, setTo] = useState('');
  const [toError, setToError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [reply, setReply] = useState(item.autoReply?.text ?? '');
  const [until, setUntil] = useState(item.autoReply?.until ?? '');
  const [done, setDone] = useState<Record<string, boolean>>({});
  const recap = [
    { k: 'Boîte', v: emailText(item.address) },
    { k: 'Rattachée à', v: item.holder ? fullName(item.holder) : 'Adresse de fonction' },
  ];
  const changePassword = (after?: () => void) =>
    confirm({
      title: `Changer le mot de passe de ${item.address} ?`,
      body: 'Le nouveau mot de passe est généré par l’API, enregistré chiffré pour l’envoi des messages et affiché une seule fois. L’ancien cesse de fonctionner.',
      details: recap,
      confirmLabel: 'Changer le mot de passe',
      onConfirm: () =>
        attempt(async () => {
          onIssued({ address: item.address, ...(await change(`/mailboxes/${item.id}/password`, { schema: issuedPassword })) });
          after?.();
        }),
    });
  const redirect = (target: string, id: string | null, after?: () => void) => {
    const parsed = redirectionTarget.safeParse(target.trim());
    if (!parsed.success) return setToError(parsed.error.issues[0]?.message ?? '');
    setToError('');
    confirm({
      title: id ? 'Modifier cette redirection ?' : 'Créer cette redirection ?',
      body: 'Les messages reçus sont transmis à l’adresse de destination.',
      details: [...recap, { k: 'Destination', v: parsed.data }],
      confirmLabel: id ? 'Modifier la redirection' : 'Créer la redirection',
      onConfirm: () =>
        attempt(async () => {
          await change(`/mailboxes/${item.id}/redirections${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: { to: parsed.data } });
          setTo('');
          setEditing(null);
          toast({ message: 'Redirection enregistrée.' });
          after?.();
        }),
    });
  };
  const dropRedirection = (id: string, target: string) =>
    confirm({
      tone: 'danger',
      title: 'Supprimer cette redirection ?',
      body: 'Les prochains messages ne seront plus transmis.',
      details: [...recap, { k: 'Destination', v: target }],
      confirmLabel: 'Supprimer la redirection',
      onConfirm: () =>
        attempt(async () => {
          await change(`/mailboxes/${item.id}/redirections/${id}`, { method: 'DELETE' });
          toast({ message: 'Redirection supprimée.' });
        }),
    });
  const saveReply = (text: string, end: string, after?: () => void) =>
    confirm({
      title: 'Enregistrer cette réponse automatique ?',
      body: 'Elle est envoyée à chaque personne qui écrit à cette boîte.',
      details: [...recap, { k: 'Jusqu’au', v: end || 'Sans date de fin' }],
      confirmLabel: 'Enregistrer la réponse',
      onConfirm: () =>
        attempt(async () => {
          await change(`/mailboxes/${item.id}/auto-reply`, { method: 'PUT', body: { text, until: end || null } });
          toast({ message: 'Réponse automatique enregistrée.' });
          after?.();
        }),
    });
  const dropReply = () =>
    confirm({
      tone: 'danger',
      title: 'Supprimer la réponse automatique ?',
      body: 'Les personnes qui écrivent à cette boîte ne recevront plus de réponse automatique.',
      details: recap,
      confirmLabel: 'Supprimer la réponse',
      onConfirm: () =>
        attempt(async () => {
          await change(`/mailboxes/${item.id}/auto-reply`, { method: 'DELETE' });
          setReply('');
          setUntil('');
          toast({ message: 'Réponse automatique supprimée.' });
        }),
    });
  // « Supprimer la boîte » (10/12/2026): irreversible, its whole address typed again, the identity proved.
  const removeBox = () =>
    confirm({
      tone: 'danger',
      title: `Supprimer la boîte ${item.address} ?`,
      body: 'La boîte est supprimée chez OVH avec tous ses messages, effacés définitivement ; ses redirections et sa réponse automatique aussi. Son mot de passe est effacé tout de suite. Cette action est irréversible.',
      details: [...recap, { k: 'Espace utilisé', v: `${size(item.usedMb)} sur ${size(item.sizeMb)}` }],
      typeToConfirm: { label: 'Adresse complète de la boîte', expected: item.address },
      confirmLabel: 'Supprimer la boîte',
      onConfirm: () =>
        attempt(async () => {
          await change(`/mailboxes/${item.id}/remove`, { body: { address: item.address } });
          onClose();
          toast({ message: 'Suppression demandée à OVH.' });
        }),
    });
  const removing = item.connection === 'REMOVING';
  const departureText = 'Bonjour, je ne fais plus partie du cabinet. Votre message est transmis à recouvrement@legarec.fr. Legarec, 01 87 88 02 98.';
  const mark = (step: string) => () => setDone((current) => ({ ...current, [step]: true }));
  const steps = [
    { id: 'password', label: 'Changer le mot de passe', run: () => changePassword(mark('password')) },
    { id: 'reply', label: 'Activer la réponse automatique de départ', run: () => saveReply(departureText, '', mark('reply')) },
    { id: 'redirect', label: `Rediriger vers ${SHARED}`, run: () => redirect(SHARED, null, mark('redirect')) },
  ];
  return (
    <div ref={region} tabIndex={-1} role="region" aria-label={`Boîte ${item.address}`}>
      <Carte
        title={item.address}
        description={item.holder ? fullName(item.holder) : item.protected ? 'Boîte partagée' : 'Adresse de fonction'}
        actionLabel="Fermer"
        onAction={onClose}
      >
        <div className={layout.stack}>
          {item.protected && (
            <Alerte
              tone="info"
              icon="lock"
              text="Boîte protégée, en réception seule : ni changement de mot de passe, ni réponse automatique depuis l’application."
            />
          )}
          {!canEdit && <Alerte tone="neutral" icon="lock" text="Lecture seule." />}
          {item.problem && (
            <Alerte tone="danger" title={item.removing ? 'Suppression refusée par OVH' : 'Refusé par OVH'} text={problemText(item.problem, item.removing)} />
          )}
          {removing && <Alerte tone="info" text="Suppression en cours chez OVH : la boîte disparaît de la liste une fois supprimée." />}
          <h3 className={layout.ficheTitle}>Redirections</h3>
          {item.redirections.length === 0 && <p className={layout.muted}>Aucune redirection.</p>}
          <ul className={layout.list}>
            {item.redirections.map((entry) => (
              <li key={entry.id}>
                <span className={layout.grow}>
                  <EmailLink address={entry.to} className={layout.strong} />
                </span>
                {canEdit && (
                  <span className={layout.inline}>
                    <Bouton
                      variant="secondary"
                      size="xs"
                      label="Modifier"
                      ariaLabel={`Modifier : ${entry.to}`}
                      onPress={() => {
                        setEditing(entry.id);
                        setTo(entry.to);
                      }}
                    />
                    <Bouton
                      variant="danger-outline"
                      size="xs"
                      label="Supprimer"
                      ariaLabel={`Supprimer : ${entry.to}`}
                      onPress={() => dropRedirection(entry.id, entry.to)}
                    />
                  </span>
                )}
              </li>
            ))}
          </ul>
          {canEdit && (
            <form
              className={layout.form}
              onSubmit={(event) => {
                event.preventDefault();
                redirect(to, editing);
              }}
            >
              <Champ label={editing ? 'Nouvelle destination' : 'Rediriger vers'} type="email" value={to} error={toError} onChange={setTo} />
              <Bouton type="submit" variant="secondary" size="sm" label={editing ? 'Modifier la redirection' : 'Créer la redirection'} />
            </form>
          )}
          {!item.protected && (
            <>
              <h3 className={layout.ficheTitle}>Réponse automatique</h3>
              <Champ label="Texte de la réponse" type="textarea" value={reply} disabled={!canEdit} onChange={setReply} />
              <Champ label="Jusqu’au" type="date" optional value={until} disabled={!canEdit} onChange={setUntil} />
              {canEdit && (
                <div className={layout.inline}>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    label="Enregistrer la réponse automatique"
                    disabled={!reply.trim()}
                    onPress={() => saveReply(reply, until)}
                  />
                  {item.autoReply && <Bouton variant="danger-outline" size="sm" label="Supprimer la réponse automatique" onPress={dropReply} />}
                </div>
              )}
            </>
          )}
          {canEdit && !item.protected && !item.removing && (
            <>
              <h3 className={layout.ficheTitle}>Mot de passe</h3>
              <div>
                <Bouton variant="secondary" size="sm" icon="key" label="Changer le mot de passe" onPress={() => changePassword()} />
              </div>
              <h3 className={layout.ficheTitle}>Départ du collaborateur</h3>
              <p className={layout.muted}>Trois étapes, chacune confirmée. Le compte se désactive ensuite depuis Équipe.</p>
              <ol className={layout.list}>
                {steps.map((step, index) => (
                  <li key={step.id}>
                    <span className={`${layout.strong} ${layout.grow}`}>
                      {index + 1}. {step.label}
                    </span>
                    {done[step.id] ? (
                      <Badge label="Fait" tone="success" />
                    ) : (
                      <Bouton
                        variant="secondary"
                        size="xs"
                        label="Lancer l’étape"
                        ariaLabel={`Lancer l’étape : ${step.label}`}
                        disabled={steps.slice(0, index).some((entry) => !done[entry.id])}
                        onPress={step.run}
                      />
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
          {canEdit && !item.protected && !removing && (
            <>
              <h3 className={layout.ficheTitle}>Suppression</h3>
              {item.removable ? (
                <div>
                  <Bouton variant="danger-outline" size="sm" label="Supprimer la boîte" onPress={removeBox} />
                </div>
              ) : (
                <p className={layout.hint}>Le collaborateur de cette boîte est encore actif ou invité : désactivez d’abord son compte dans Équipe.</p>
              )}
            </>
          )}
        </div>
      </Carte>
    </div>
  );
}
