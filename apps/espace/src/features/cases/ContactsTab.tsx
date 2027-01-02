import {
  checkCoordinate,
  contactSuggestions,
  coordinateSource,
  emailText,
  formatDate,
  formatPhone,
  fullName,
  guessContact,
  phoneText,
  SOURCE_LABELS,
  TYPED_SOURCES,
  type CaseDetail,
  type ContactSuggestions,
  type KnownPerson,
} from '@legarec/contracts';
import {
  Bouton,
  Carte,
  Case,
  Champ,
  ChampEmail,
  ChampTelephone,
  EtatListe,
  FenetreModale,
  Icone,
  LienTelephone,
  MenuActions,
  Statut,
  Tableau,
  useToast,
  ElementListe,
  ListeElements,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import { EmailLink } from '../../app/EmailLink';
import { checkEmail } from '../../app/emailCheck';
import { ready } from '../../app/features';
import { ContactAddress, ContactPerson } from './MainContact';
import { UseAnyway } from './UseAnyway';
import css from './ContactsTab.module.css';

type Contact = CaseDetail['contacts'][number];
/** A line of the list: an address set aside comes last, with why. */
type Row = Omit<Contact, 'source'> & { invalid?: CaseDetail['invalidEmails'][number] };
type Kind = Contact['kind'];
const NO_CONTACT = 'Aucun interlocuteur';
const LABELS = { PHONE: ['Mobile', 'Standard', 'Ligne directe', 'Comptabilité'], EMAIL: ['Comptabilité', 'Direction', 'Contact', 'Autre'] } as const;
const shown = (kind: Kind, value: string) => (kind === 'PHONE' ? phoneText(value) : emailText(value));
const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null);

/** The main contact of the case, then the managers the register names: an address that fits one of them is theirs. */
const peopleOf = (data: CaseDetail): KnownPerson[] => [
  ...(data.mainContact.name && data.mainContact.name !== NO_CONTACT ? [{ name: data.mainContact.name, role: data.mainContact.title }] : []),
  ...(data.company?.managers ?? []),
];

/** Who the address or the number seems to belong to: a name known or guessed, a service, or the label typed. No word on where it comes from (22/12/2026, asked by the user). */
function Who({ data, kind, value, label }: { data: CaseDetail; kind: Kind; value: string; label: string }) {
  const guess = kind === 'EMAIL' ? guessContact(value, peopleOf(data)) : { name: null, role: null };
  const role = guess.role ?? label;
  if (!guess.name && !role) return null;
  return (
    <span className={layout.text}>
      <strong>{guess.name ? fullName(guess.name) : role}</strong>
      {guess.name && role && <span className={layout.hint}>{role}</span>}
    </span>
  );
}

/**
 * The tab « Contacts » of a debtor (22/12/2026): the person to speak to and the postal address, then every e-mail and phone
 * of the case, with who it seems to belong to (one module with « Contact principal » since 23/12/2026); and what Société
 * Contacts finds for the company, added by a click only.
 */
export function ContactsTab({ data, writeEmail, call }: { data: CaseDetail; writeEmail: (address: string) => void; call: (phone: string) => void }) {
  const change = useChange();
  const toast = useToast();
  const [adding, setAdding] = useState<Kind | null>(null);
  const path = `/cases/${data.id}/coordinates`;
  const patch = async (contact: Row, body: { status?: string; primary?: boolean }, message: string) => {
    try {
      await change(`${path}/${contact.id}`, { method: 'PUT', body });
      toast({ message });
    } catch {
      toast({ tone: 'danger', message: 'Le contact n’a pas pu être modifié. Réessayez.' });
    }
  };
  const actionsOf = (contact: Row) => [
    ...(contact.primary ? [] : [{ label: 'Définir par défaut', onPress: () => void patch(contact, { primary: true }, 'Contact par défaut modifié.') }]),
    ...(contact.verified ? [] : [{ label: 'Marquer vérifié', onPress: () => void patch(contact, { status: 'VERIFIED' }, 'Contact vérifié.') }]),
    {
      label: 'Marquer invalide',
      onPress: () => void patch(contact, { status: 'INVALID', primary: false }, 'Contact marqué invalide : il ne sert plus aux relances.'),
    },
  ];
  const rows: Row[] = [
    ...data.contacts,
    ...data.invalidEmails.map((item) => ({
      id: item.id,
      kind: 'EMAIL' as const,
      value: item.value,
      verified: false,
      label: '',
      primary: false,
      invalid: item,
    })),
  ];
  return (
    <div className={layout.stack}>
      <Carte
        title="Contacts"
        padding="none"
        actionLabel={data.canAct ? 'Ajouter un contact' : undefined}
        onAction={data.canAct ? () => setAdding('EMAIL') : undefined}
      >
        <div className={css.main}>
          <ContactPerson data={data} />
          <ContactAddress data={data} />
        </div>
        {rows.length === 0 ? (
          <EtatListe kind="empty" title="Aucun contact" text="Aucune adresse e-mail ni aucun téléphone n’est enregistré pour ce débiteur." />
        ) : (
          <Tableau
            caption="Contacts du débiteur"
            hideCaption
            bordered={false}
            sticky={false}
            narrowCards="medium"
            tight="fit"
            rows={rows}
            rowId={(row) => row.id}
            columns={[
              { key: 'who', label: 'Contact', render: (row) => <Who data={data} kind={row.kind} value={row.value} label={row.label} /> },
              {
                key: 'value',
                label: 'E-mail ou téléphone',
                render: (row) => (
                  <span className={css.value}>
                    <Icone icon={row.kind === 'PHONE' ? 'phone' : 'mail'} size={14} />
                    {/* Wrong: never written to nor a link. « Appeler » and « Écrire » are at the end of the row; read only, the address itself is the link. */}
                    {row.invalid ? (
                      <span className={css.struck}>{shown(row.kind, row.value)}</span>
                    ) : data.canAct && (row.kind === 'PHONE' || ready('emails')) ? (
                      <span>{shown(row.kind, row.value)}</span>
                    ) : row.kind === 'PHONE' ? (
                      <LienTelephone number={row.value} className={layout.link} />
                    ) : (
                      <EmailLink address={row.value} className={layout.link} />
                    )}
                  </span>
                ),
              },
              {
                key: 'state',
                label: 'État',
                render: (row) =>
                  row.invalid ? (
                    <span className={layout.text}>
                      <Statut label="Adresse invalide" tone="danger" />
                      <span className={layout.hint}>{row.invalid.note.replace(/^./u, (first) => first.toUpperCase())}</span>
                    </span>
                  ) : (
                    <span className={layout.inline}>
                      <Statut label={row.verified ? 'Vérifié' : 'Non vérifié'} tone={row.verified ? 'success' : 'warning'} />
                      {row.primary && <Statut label="Par défaut" tone="neutral" />}
                    </span>
                  ),
              },
              ...(data.canAct
                ? [
                    {
                      key: 'actions',
                      label: 'Actions',
                      align: 'right' as const,
                      render: (row: Row) =>
                        row.invalid ? (
                          row.invalid.cause === 'CHECK' ? (
                            <UseAnyway caseId={data.id} address={row.invalid} />
                          ) : null
                        ) : (
                          <span className={css.actions}>
                            {row.kind === 'PHONE' ? (
                              <Bouton
                                variant="secondary"
                                size="sm"
                                label="Appeler"
                                ariaLabel={`Appeler ${phoneText(row.value)}`}
                                onPress={() => call(row.value)}
                              />
                            ) : (
                              ready('emails') && (
                                <Bouton
                                  variant="secondary"
                                  size="sm"
                                  label="Écrire"
                                  ariaLabel={`Écrire à ${emailText(row.value)}`}
                                  onPress={() => writeEmail(row.value)}
                                />
                              )
                            )}
                            <MenuActions size="sm" label="Modifier" items={actionsOf(row)} />
                          </span>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Carte>
      {data.canAct && data.status !== 'SETTLED' && data.status !== 'LOST' && <Suggestions data={data} />}
      {adding && <AddContact data={data} onClose={() => setAdding(null)} />}
    </div>
  );
}

/** The screen stops waiting for Société Contacts beyond: a search by SIRET visits the web, it takes longer. */
const WAIT_MS = 45_000;
const SEARCH_WAIT_MS = 600_000;
/** Why a search by SIRET failed, and what to do about it (24/12/2026). */
const FAILURES: Record<NonNullable<ContactSuggestions['failure']>, string> = {
  KEY: 'Société Contacts a refusé la clé du cabinet. Vérifiez-la dans Paramètres techniques › Secrets et clés.',
  SUBSCRIPTION: 'L’abonnement Société Contacts du cabinet n’est plus actif. Renouvelez-le chez Société Contacts.',
  QUOTA: 'Le quota de votre abonnement Société Contacts est atteint. Attendez son renouvellement, ou augmentez-le.',
  PROVIDER: 'La recherche par SIRET n’a pas abouti chez Société Contacts.',
  SLOW: 'Société Contacts n’a pas répondu en 24 heures.',
};

/**
 * « Contacts proposés »: asked by the application when the tab opens, at most once in thirty days for a company. The search
 * of its e-mails and phones by SIRET starts by itself too (23/12/2026, asked by the user): counted in the subscription, once
 * per SIRET in thirty days; one that failed is started again by a click only.
 */
function Suggestions({ data }: { data: CaseDetail }) {
  const change = useChange();
  const toast = useToast();
  const path = `/cases/${data.id}/contact-suggestions`;
  const sent = useRef(false);
  const searched = useRef(false);
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // Asked here, until the worker takes it: the search shown when the button was clicked, that a new one replaces.
  const [asked, setAsked] = useState<{ before: string | null } | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const isRunning = (read: ContactSuggestions | undefined) => !!read && (read.search === 'RUNNING' || (asked !== null && asked.before === read.searchedAt));
  const { data: found } = useQuery({
    queryKey: [path],
    queryFn: () => api(contactSuggestions, path, { background: true }),
    refetchInterval: (query) => {
      if (!late && query.state.data?.state === 'NEVER') return 2_000;
      return !tooLong && isRunning(query.state.data) ? 4_000 : false;
    },
  });
  const state = found?.state;
  const search = found?.search;
  const running = !tooLong && isRunning(found);
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setTimeout(() => setTooLong(true), SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [running]);
  useEffect(() => {
    if (state !== 'NEVER') return undefined;
    if (!sent.current) {
      sent.current = true;
      // Refused because somebody else has just asked: their answer comes all the same.
      change(path).catch(() => undefined);
    }
    const timer = window.setTimeout(() => setLate(true), WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [state, change, path]);

  const before = found?.searchedAt ?? null;
  useEffect(() => {
    if (search !== 'READY' || searched.current) return;
    searched.current = true;
    setAsked({ before });
    change(`${path}/search`).catch((error: unknown) => {
      // Somebody else has just asked: their answer comes all the same. Otherwise the button is offered.
      if (!(error instanceof ApiError && (error.status === 409 || error.status === 429))) setAsked(null);
    });
  }, [search, before, change, path]);

  if (!found) return null;
  if (state === 'NOT_A_COMPANY') {
    // An individual or a sole trader is never looked for. A company without a SIREN could be, once it is typed.
    if (data.isIndividual || data.correctable?.kind === 'SOLE_TRADER') return null;
    return (
      <Carte title="Contacts proposés">
        <p role="status" className={layout.muted}>
          La recherche ne concerne que les sociétés dont le SIRET est connu. Renseignez-le avec « Modifier le débiteur », puis rouvrez cet onglet.
        </p>
      </Carte>
    );
  }
  const lookFor = async () => {
    setAsked({ before });
    setTooLong(false);
    try {
      await change(`${path}/search`);
    } catch (error) {
      setAsked(null);
      toast({
        tone: 'danger',
        message:
          error instanceof ApiError && error.status === 429
            ? 'Une recherche vient d’être faite pour ce SIRET. Réessayez dans deux minutes.'
            : 'La recherche n’a pas pu être lancée. Réessayez.',
      });
    }
  };
  const add = async (kind: Kind, value: string) => {
    setBusy(value);
    try {
      const guess = kind === 'EMAIL' ? guessContact(value, peopleOf(data)) : null;
      await change(`/cases/${data.id}/coordinates`, {
        body: {
          kind,
          label: (guess?.role ?? (kind === 'PHONE' ? 'Standard' : 'Contact')).slice(0, 40),
          value,
          // The first one of its kind becomes the default; otherwise the choice of the firm stays.
          primary: !data.contacts.some((contact) => contact.kind === kind && contact.primary),
          replaces: null,
          source: 'DIRECTORY',
        },
      });
      toast({ message: 'Contact ajouté au dossier, à vérifier.' });
    } catch (error) {
      toast({
        tone: 'danger',
        message: codeOf(error) === 'COORDINATE_EXISTS' ? 'Ce contact est déjà dans le dossier.' : 'Le contact n’a pas pu être ajouté. Réessayez.',
      });
    } finally {
      setBusy(null);
    }
  };
  const rows = [
    ...found.emails.map((value, index) => ({ kind: 'EMAIL' as const, value, main: index === 0 })),
    ...found.phones.map((value, index) => ({ kind: 'PHONE' as const, value, main: index === 0 })),
  ];
  const searching = running || (state === 'NEVER' && !late);
  const text =
    state === 'OFF'
      ? 'Aucune proposition : la clé « Société Contacts » n’est pas saisie dans Paramètres techniques › Secrets et clés.'
      : searching
        ? 'Recherche des e-mails et téléphones par SIRET en cours. Elle peut prendre quelques minutes : vous pouvez quitter cette page.'
        : search === 'RUNNING' || state === 'NEVER'
          ? 'Société Contacts n’a pas encore répondu. La recherche continue sans vous : rouvrez cet onglet plus tard.'
          : rows.length === 0 && search !== 'FAILED'
            ? `Aucun nouvel e-mail ni téléphone trouvé pour ${search === 'NONE' ? 'cette société' : 'ce SIRET'}.`
            : null;
  return (
    <Carte title="Contacts proposés">
      <div className={layout.stack}>
        {rows.length > 0 && (
          <ListeElements framed dense label="Contacts proposés">
            {rows.map((row) => (
              <ElementListe
                key={row.value}
                icon={row.kind === 'PHONE' ? 'phone' : 'mail'}
                tone="info"
                title={<strong>{shown(row.kind, row.value)}</strong>}
                description={[
                  row.main && <Statut key="main" label="Suggéré par défaut" tone="info" />,
                  row.kind === 'EMAIL' && <Who key="who" data={data} kind="EMAIL" value={row.value} label="" />,
                ]}
                actions={
                  <Bouton
                    variant="secondary"
                    size="sm"
                    label="Ajouter"
                    ariaLabel={`Ajouter ${shown(row.kind, row.value)}`}
                    loading={busy === row.value}
                    onPress={() => void add(row.kind, row.value)}
                  />
                }
              />
            ))}
          </ListeElements>
        )}
        {text && (
          <p role="status" className={layout.muted}>
            {text}
          </p>
        )}
        {!searching && (search === 'READY' || search === 'FAILED') && (
          <div className={css.proposal}>
            <span className={layout.hint}>{FAILURES[found.failure ?? 'PROVIDER']} Chaque recherche est décomptée de votre abonnement.</span>
            <Bouton variant="secondary" size="sm" icon="refresh" label="Relancer la recherche" onPress={() => void lookFor()} />
          </div>
        )}
        {found.checkedAt && (
          <span className={layout.hint}>
            Source : Société Contacts, lu le {formatDate(found.checkedAt.slice(0, 10))}. À vérifier avant tout échange sur le dossier.
          </span>
        )}
      </div>
    </Carte>
  );
}

/** Also opened from the card « Contacts », for a debtor without an e-mail (02/01/2027). */
export function AddContact({ data, onClose }: { data: CaseDetail; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('EMAIL');
  const [value, setValue] = useState('');
  const [label, setLabel] = useState<string>(LABELS.EMAIL[0]);
  const [source, setSource] = useState<string>('CREDITOR');
  const [primary, setPrimary] = useState(false);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const known = data.contacts.filter((contact) => contact.kind === kind).map((contact) => ({ ...contact, status: 'NEW' as const, note: '' }));
  const error = checkCoordinate(kind, value, known, null);
  const guess = kind === 'EMAIL' && !error ? guessContact(value, peopleOf(data)) : null;
  const save = async () => {
    setTried(true);
    if (error) return;
    setSaving(true);
    try {
      await change(`/cases/${data.id}/coordinates`, {
        body: { kind, label, value: kind === 'PHONE' ? formatPhone(value).replace(/\s/gu, '') : value.trim(), primary, replaces: null, source },
      });
      toast({ message: 'Contact ajouté au dossier.' });
      onClose();
    } catch (failure) {
      toast({
        tone: 'danger',
        message: codeOf(failure) === 'COORDINATE_EXISTS' ? 'Ce contact est déjà dans le dossier.' : 'Le contact n’a pas pu être ajouté. Réessayez.',
      });
      setSaving(false);
    }
  };
  return (
    <FenetreModale open size="form" title="Ajouter un contact" onClose={onClose}>
      <div className={layout.stack}>
        <div className={layout.form}>
          <Champ
            label="Moyen de contact"
            type="select"
            value={kind}
            options={[
              { value: 'EMAIL', label: 'E-mail' },
              { value: 'PHONE', label: 'Téléphone' },
            ]}
            onChange={(next) => {
              setKind(next as Kind);
              setValue('');
              setLabel(LABELS[next as Kind][0]);
              setTried(false);
            }}
          />
          {kind === 'PHONE' ? (
            <ChampTelephone label="Numéro" countries={['fr']} value={value} error={tried && error ? error : undefined} onChange={setValue} />
          ) : (
            <ChampEmail
              label="Adresse e-mail"
              check={checkEmail}
              value={value}
              placeholder="nom@entreprise.fr"
              error={tried && error ? error : undefined}
              help={guess?.name ? `${guess.known ? 'Contact reconnu' : 'Nom supposé'} : ${guess.name}` : undefined}
              onChange={setValue}
            />
          )}
          <Champ label="Type" type="select" value={label} options={[...LABELS[kind]]} onChange={setLabel} />
          <Champ
            label="Origine"
            type="select"
            value={source}
            options={TYPED_SOURCES.map((id) => ({ value: id, label: SOURCE_LABELS[id] }))}
            onChange={(next) => setSource(coordinateSource.parse(next))}
          />
        </div>
        <Case label="En faire le contact par défaut" checked={primary} onToggle={setPrimary} />
        <div className={layout.end}>
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          <Bouton label="Ajouter" ariaLabel="Ajouter le contact" loading={saving} onPress={() => void save()} />
        </div>
      </div>
    </FenetreModale>
  );
}
