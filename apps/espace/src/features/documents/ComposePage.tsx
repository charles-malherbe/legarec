import {
  companyName,
  COMPOSE_CHANNELS,
  composeChannelOf,
  composedChannel,
  composedTemplate,
  composeData,
  formatCents,
  formatDate,
  fullName,
  LETTER_TEMPLATES,
  letterAmount,
  needsFirstLetter,
  templatesData,
  sendingOutcome,
  skippedText,
  type SendingOutcome,
  type LetterRecipient,
  type ComposedTemplate,
} from '@legarec/contracts';
import {
  Alerte,
  Bouton,
  Carte,
  Case,
  Champ,
  ChampChoix,
  EtatListe,
  Faits,
  Icone,
  Onglets,
  PageHeader,
  TexteIdentifiants,
  useConfirm,
  useToast,
  type IconName,
  BoutonLibre,
} from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import { registerLine, sireneQuery } from '../cases/RegisterCard';
import layout from '@legarec/ui/layout.module.css';
import { LetterPreview, refusalText, useLetter } from './LetterPreview';
import { debtorName, RecipientPicker, useRecipients } from './RecipientPicker';
import css from './Documents.module.css';

/** « M. Julien Ferrand » → « M. Julien FERRAND »; « Service comptabilité » as written. */
const contactName = (contact: string) => (/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(contact.trim()) ? fullName(contact) : contact);

type Data = z.infer<typeof composeData>;

const LOST = 'Le débiteur de ce dossier n’a pas été trouvé parmi vos dossiers en cours : choisissez-en un autre.';
/** The labels of the list « Envoi », in the order of the mock-up; the API reads their codes. */
const CHANNELS = composedChannel.options.map((id) => COMPOSE_CHANNELS[id]);
/** Each sending channel, with its icon and the line that tells it apart. */
const CHANNEL_CHOICES: { label: string; icon: IconName; hint: string }[] = [
  { label: COMPOSE_CHANNELS.EMAIL_PDF, icon: 'mail', hint: 'Part tout de suite, le PDF en pièce jointe' },
  { label: COMPOSE_CHANNELS.REGISTERED_LETTER, icon: 'lrar', hint: 'Preuve d’envoi et de réception, ne s’annule plus' },
  { label: COMPOSE_CHANNELS.LETTER, icon: 'file', hint: 'Imprimé et posté le jour ouvré suivant' },
  { label: COMPOSE_CHANNELS.DOWNLOAD, icon: 'download', hint: 'Rien ne part : le PDF est seulement généré' },
];
/** The icon of each model, in the cards of step 1. */
const TEMPLATE_ICONS: Record<ComposedTemplate, IconName> = {
  FRIENDLY: 'mail',
  FIRM: 'alert',
  FORMAL_NOTICE: 'gavel',
  CLEARANCE: 'check-circle',
};
/** Arrow keys move the choice within a radio group, as a native one does. */
const arrows = <T,>(event: KeyboardEvent<HTMLDivElement>, ids: readonly T[], current: T, pick: (next: T) => void) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const next = (ids.indexOf(current) + step + ids.length) % ids.length;
  pick(ids[next]!);
  event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
};

/** What a grouped sending left out, after what it did: « 2 non envoyés : … ». */
export const withSkipped = (outcome: SendingOutcome, done: string) => {
  const left = skippedText(outcome);
  return left ? `${done} ${left}.` : done;
};

export function ComposePage() {
  const [creditor, setCreditor] = useState('all');
  const [age, setAge] = useState('31-60');
  const { data, isPending, error, refetch } = useApi(composeData, `/documents/compose?creditor=${encodeURIComponent(creditor)}&age=${encodeURIComponent(age)}`);
  // The form stays in place while the API recounts the selection.
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const shown = data ?? last;
  const header = (
    <PageHeader
      title="Rédiger un courrier"
      description="Choisissez un modèle, puis un destinataire"
      actions={[{ label: 'Gérer les modèles', href: '/parametres/modeles' }]}
    />
  );
  if (!shown)
    return (
      <>
        {header}
        <Carte padding="none">
          <EtatListe kind={error ? 'error' : isPending ? 'loading' : 'empty'} onAction={() => void refetch()} />
        </Carte>
      </>
    );
  if (shown.recipients.length === 0)
    return (
      <>
        {header}
        <Carte padding="none">
          <EtatListe kind="empty" title="Aucun dossier à traiter" text="Les courriers se rédigent depuis les dossiers qui vous sont attribués." />
        </Carte>
      </>
    );
  return (
    <>
      {header}
      <Editor data={shown} filters={{ creditor, setCreditor, age, setAge, fresh: !!data, failed: !!error, retry: () => void refetch() }} />
    </>
  );
}

interface Filters {
  creditor: string;
  setCreditor: (value: string) => void;
  age: string;
  setAge: (value: string) => void;
  /** False while the API recounts: no batch may leave on an old count. */
  fresh: boolean;
  failed: boolean;
  retry: () => void;
}

function useSendKey(send: () => void) {
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter' || event.repeat || document.querySelector('[data-modal-open="true"]')) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

function StepTitle({ number, label }: { number: number; label: string }) {
  return (
    <h2 className={css.stepTitle}>
      <span aria-hidden className={css.stepNumber}>
        {number}
      </span>
      {label}
    </h2>
  );
}

function Editor({ data, filters }: { data: Data; filters: Filters }) {
  const change = useChange();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const [comparing, setComparing] = useState(false);
  const toast = useToast();
  const [params] = useSearchParams();
  /** The letter asked for by the page one comes from (« Attestation de solde » of Facturation, 28/12/2026): `?modele=attestation`. */
  const asked = composedTemplate.options.find((id) => LETTER_TEMPLATES[id].slug === params.get('modele'));
  const [template, setTemplate] = useState<ComposedTemplate>(asked ?? 'FORMAL_NOTICE');
  // A template hidden or removed in Paramètres › Modèles is no longer offered (05/12/2026); the formal notice always is.
  const list = useApi(templatesData, '/templates').data?.items;
  const offered = composedTemplate.options.filter(
    (id) => id === 'FORMAL_NOTICE' || !list || list.some((item) => item.id === LETTER_TEMPLATES[id].slug && !item.hidden),
  );
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  /** « Nouveau courrier » of a case (26/12/2026): its debtor is the one chosen. Absent from the list, nobody is in its place. */
  const from = params.get('dossier');
  const listed = data.recipients.find((item) => item.caseId === from);
  const sought = useRecipients(from && !listed ? { caseId: from } : null);
  const [picked, setPicked] = useState<LetterRecipient | null>(null);
  const [index, setIndex] = useState(0);
  const chosen = picked
    ? (data.recipients.find((item) => item.caseId === picked.caseId) ?? picked)
    : from
      ? (listed ?? sought.data?.items[0] ?? null)
      : // An attestation is for a case paid in full: the first one of the list, when it has one.
        ((asked === 'CLEARANCE' ? data.recipients.find((item) => item.settled) : undefined) ?? data.recipients[0]!);
  const lost = !chosen && mode === 'single';
  const seeking = lost && sought.isFetching;
  const reasons = useRef<HTMLDivElement>(null);
  const [channel, setChannel] = useState(LETTER_TEMPLATES[asked ?? 'FORMAL_NOTICE'].channel);
  const [delay, setDelay] = useState(8);
  const [marked, setMarked] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const batch = mode === 'batch' && data.batch;
  const creditorName = batch ? batch.creditors.find((item) => item.id === filters.creditor)?.name : undefined;
  // In a batch, the examples belong to the selection; the API counts all of it. A settled case is never part of one.
  const examples = batch ? data.recipients.filter((item) => !item.settled && (!creditorName || item.creditor === creditorName)) : data.recipients;
  const position = examples.length > 0 ? index % examples.length : 0;
  const recipient = (batch ? examples[position] : chosen) ?? data.recipients[0]!;
  const definition = LETTER_TEMPLATES[template];
  const reminder = template === 'FRIENDLY' || template === 'FIRM' || template === 'FORMAL_NOTICE';
  const notSettled = template === 'CLEARANCE' && (!!batch || !recipient.settled);
  /**
   * What waits for the first letter of the case, as the API judges it (question 83): the firm reminder and the formal
   * notice, whatever the channel, and anything by e-mail or plain letter before it. The PDF alone waits less.
   */
  const waits = (target: string) => needsFirstLetter(template, composeChannelOf(target));
  const missingFirstLetter = !batch && !recipient.firstLetter && waits(channel);
  const fileMissing = !batch && !recipient.firstLetter && waits(COMPOSE_CHANNELS.DOWNLOAD);
  /** In a batch, whoever has no first letter is left out of what waits for it: the API counts the same. */
  const excludedFor = (target: string) => (batch && waits(target) ? batch.withoutFirstLetter : 0);
  const excluded = excludedFor(channel);
  const fileExcluded = excludedFor(COMPOSE_CHANNELS.DOWNLOAD);
  const pick = (next: ComposedTemplate) => {
    setTemplate(next);
    setChannel(LETTER_TEMPLATES[next].channel);
    setDone(null);
  };
  const move = (event: KeyboardEvent<HTMLDivElement>) => arrows(event, offered, template, pick);
  const moveChannel = (event: KeyboardEvent<HTMLDivElement>) => arrows(event, CHANNELS, channel, setChannel);
  const count = batch ? batch.debtors - excluded : 1;
  const fileCount = batch ? batch.debtors - fileExcluded : 1;
  const downloadOnly = channel === COMPOSE_CHANNELS.DOWNLOAD;
  /** The letter itself, as the API writes it: what is on the right is what leaves (26/12/2026). */
  const letter = useLetter(
    lost || (batch && examples.length === 0) ? null : { template, caseId: recipient.caseId, channel: composeChannelOf(channel), delay, highlight: marked },
  );
  const seen = letter.isPlaceholderData || letter.error ? undefined : letter.data;
  /** A rule the case breaks, told by the API; an example of a batch stops nothing. */
  const refusal = !batch && !missingFirstLetter && !notSettled ? (seen?.refusal ?? null) : null;
  const amount = seen?.amount ?? letterAmount(template, recipient, true);
  const blocked = lost || !!refusal || missingFirstLetter || notSettled || (!!batch && (!filters.fresh || count <= 0));
  const stopped = lost || !!refusal || missingFirstLetter || notSettled || (!!batch && (filters.failed || (filters.fresh && count <= 0)));
  const fileBlocked = lost || !!refusal || fileMissing || notSettled || (!!batch && (!filters.fresh || fileCount <= 0));
  const AGES: Record<string, string> = { '31-60': '31 – 60 jours', '0-30': '0 – 30 jours', '60+': '+ 60 jours' };
  const selection = batch
    ? [
        { k: 'Créancier', v: batch.creditors.find((item) => item.id === filters.creditor)?.name ?? 'Tous' },
        { k: 'Ancienneté', v: AGES[filters.age] ?? filters.age },
      ]
    : [];
  const options = [...(reminder ? [{ k: 'Délai', v: `${delay} jours` }] : [])];
  const compose = (target: string) => ({
    template,
    caseIds: batch ? null : [recipient.caseId],
    filters: batch ? { creditor: filters.creditor, age: filters.age } : null,
    // The API refuses the batch if its own count differs from the one confirmed.
    expected: batch ? batch.debtors - excludedFor(target) : 1,
    channel: composeChannelOf(target),
    delay,
    // Read by nobody; a server not yet updated still asks for them.
    options: { table: true, pay: true, indemnity: true },
  });
  /**
   * A registered letter to one debtor compares the address of the case with the Sirene register (question 342, answered on
   * 07/12/2026), as on the case: read as soon as the letter is chosen, the SIRET alone leaving the browser. Information
   * only: nothing stops the letter. A grouped sending has no such line.
   */
  const registered = channel.startsWith('Lettre recommandée');
  const register = !batch && registered ? recipient.register : null;
  useQuery({ ...sireneQuery(register?.siret ?? ''), enabled: register !== null });
  const send = async () => {
    let compared: { k: string; v: string }[] = [];
    if (register) {
      setComparing(true);
      try {
        compared = [await registerLine(queryClient, register.siret, recipient.address.join(', '))];
      } finally {
        setComparing(false);
      }
    }
    confirm({
      title: downloadOnly
        ? `Générer ${batch ? `${count} documents` : 'ce document'} ?`
        : batch
          ? `Générer et envoyer ${count} documents ?`
          : `Envoyer ce document à ${debtorName(recipient)} ?`,
      body: `${channel.startsWith('Lettre recommandée') ? 'Une lettre recommandée ne peut plus être annulée une fois envoyée. Son coût reste à la charge du créancier.' : downloadOnly ? 'Rien n’est envoyé : le document est généré pour téléchargement.' : 'L’envoi part immédiatement.'} Chaque document est ajouté à l’historique du dossier et visible par le créancier.`,
      confirmLabel: downloadOnly ? 'Générer' : batch ? `Envoyer les ${count} documents` : 'Envoyer',
      tone: channel.startsWith('Lettre recommandée') ? 'danger' : 'primary',
      details: [
        { k: 'Modèle', v: definition.label },
        { k: 'Destinataire', v: batch ? `${count} débiteurs sélectionnés` : debtorName(recipient) },
        ...compared,
        ...selection,
        { k: 'Envoi', v: channel },
        ...(excluded > 0 ? [{ k: 'Exclus', v: `${excluded} débiteurs sans premier courrier` }] : []),
        ...options,
        ...(batch ? [] : [{ k: 'Montant', v: formatCents(amount) }]),
      ],
      onConfirm: async () => {
        const outcome = await change('/documents/compose', { body: compose(channel), schema: sendingOutcome });
        setDone(
          withSkipped(
            outcome,
            downloadOnly
              ? `${batch ? `${outcome.queued} documents générés` : 'Document généré'}, sans envoi.`
              : batch
                ? `${outcome.queued} documents générés et mis en file d’envoi.`
                : `Document généré et envoyé à ${debtorName(recipient)}.`,
          ),
        );
      },
    });
  };
  const generate = () =>
    confirm({
      title: `Générer ${batch ? `${fileCount} documents` : 'ce document'} ?`,
      body: 'Rien n’est envoyé : le document est généré pour téléchargement. Chaque document est ajouté à l’historique du dossier et visible par le créancier.',
      confirmLabel: 'Générer',
      details: [
        { k: 'Modèle', v: definition.label },
        { k: 'Destinataire', v: batch ? `${fileCount} débiteurs sélectionnés` : debtorName(recipient) },
        ...selection,
        ...(fileExcluded > 0 ? [{ k: 'Exclus', v: `${fileExcluded} débiteurs sans premier courrier` }] : []),
      ],
      onConfirm: async () => {
        const outcome = await change('/documents/compose', { body: compose(COMPOSE_CHANNELS.DOWNLOAD), schema: sendingOutcome });
        setDone(withSkipped(outcome, batch ? `${outcome.queued} documents générés, sans envoi.` : 'Document généré, sans envoi.'));
      },
    });
  const draft = async () => {
    try {
      await change('/documents/compose/draft', { body: { template, caseId: recipient.caseId } });
      toast({ message: 'Brouillon enregistré.' });
    } catch {
      toast({ message: 'Le brouillon n’a pas été enregistré. Réessayez.' });
    }
  };
  /** Ctrl+Entrée (⌘ on a Mac) opens the confirmation from any field: nothing leaves without it. */
  const press = () => {
    if (!blocked && !comparing) void send();
  };
  useSendKey(press);
  return (
    <>
      {done && (
        <Alerte tone="success" title={done} text="Le document est classé dans le dossier et dans la bibliothèque.">
          <span className={layout.inline}>
            <Link to="/documents" className={layout.link}>
              Voir dans la bibliothèque
            </Link>
            <Bouton variant="ghost" size="sm" label="Nouveau document" onPress={() => setDone(null)} />
          </span>
        </Alerte>
      )}
      <div data-panes="wide" className={css.compose}>
        <div className={layout.stack}>
          <Carte>
            <StepTitle number={1} label="Modèle" />
            <div className={layout.stack}>
              <div className={css.models}>
                <div role="radiogroup" aria-label="Modèle" className={css.choices} onKeyDown={move}>
                  {offered.map((id) => (
                    <BoutonLibre
                      key={id}
                      role="radio"
                      tabIndex={template === id ? 0 : -1}
                      aria-checked={template === id}
                      className={css.choice}
                      onClick={() => pick(id)}
                    >
                      <span className={css.choiceHead}>
                        <Icone icon={TEMPLATE_ICONS[id]} size={18} />
                        <strong>{LETTER_TEMPLATES[id].label}</strong>
                      </span>
                      <span className={layout.hint}>{LETTER_TEMPLATES[id].hint}</span>
                    </BoutonLibre>
                  ))}
                </div>
              </div>
              <Link to={`/parametres/modeles/${definition.slug}`} className={layout.link}>
                Voir le modèle et son fichier HBS →
              </Link>
            </div>
          </Carte>
          <Carte>
            <div className={css.stepHead}>
              <StepTitle number={2} label="Destinataire" />
              {data.batch && (
                <Onglets
                  label="Mode d'envoi"
                  items={[
                    {
                      label: 'Un débiteur',
                      selected: mode === 'single',
                      pick: () => {
                        setMode('single');
                        setDone(null);
                      },
                    },
                    {
                      label: 'Envoi groupé',
                      selected: mode === 'batch',
                      pick: () => {
                        setMode('batch');
                        setDone(null);
                      },
                    },
                  ]}
                />
              )}
            </div>
            <div className={layout.stack}>
              {batch ? (
                <>
                  <div className={layout.form}>
                    <ChampChoix
                      label="Créancier"
                      value={filters.creditor}
                      options={[{ value: 'all', label: 'Tous' }, ...batch.creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))]}
                      onChange={(value) => filters.setCreditor(value || 'all')}
                    />
                    <Champ
                      label="Ancienneté"
                      type="select"
                      value={filters.age}
                      options={[
                        { value: '31-60', label: '31 – 60 jours' },
                        { value: '0-30', label: '0 – 30 jours' },
                        { value: '60+', label: '+ 60 jours' },
                      ]}
                      onChange={filters.setAge}
                    />
                  </div>
                  <p className={layout.body}>
                    <strong>{batch.debtors} débiteurs</strong> correspondent ({batch.invoices} factures · {formatCents(batch.amount)}). Les litiges et les
                    promesses en cours sont exclus.
                  </p>
                </>
              ) : (
                <>
                  {lost && <Alerte tone={seeking ? 'info' : 'warning'} compact text={seeking ? 'Recherche du débiteur de ce dossier…' : LOST} />}
                  <RecipientPicker
                    recent={data.recipients}
                    chosen={chosen}
                    onChoose={(item) => {
                      setPicked(item);
                      setDone(null);
                    }}
                  />
                  <div hidden={lost} className={css.addressed}>
                    <Faits
                      label="Destinataire choisi"
                      items={[
                        ['Adressé à', [contactName(recipient.contact), ...recipient.address].filter(Boolean).join(', ') || 'Adresse non renseignée'],
                        [
                          'Premier courrier',
                          <TexteIdentifiants
                            key="premier"
                            text={
                              recipient.firstLetter ? `${recipient.firstLetter.reference} du ${formatDate(recipient.firstLetter.date)}` : 'Aucun enregistré'
                            }
                          />,
                        ],
                        ['Dernière relance', recipient.lastReminder ? formatDate(recipient.lastReminder) : 'Aucune'],
                      ]}
                    />
                  </div>
                </>
              )}
            </div>
          </Carte>
          <Carte>
            <StepTitle number={3} label="Options" />
            <div className={layout.stack}>
              <div role="radiogroup" aria-label="Envoi" className={css.channels} onKeyDown={moveChannel}>
                {CHANNEL_CHOICES.map((item) => (
                  <BoutonLibre
                    key={item.label}
                    role="radio"
                    tabIndex={channel === item.label ? 0 : -1}
                    aria-checked={channel === item.label}
                    className={`${css.choice} ${css.channel}`}
                    onClick={() => setChannel(item.label)}
                  >
                    <Icone icon={item.icon} size={18} />
                    <span className={layout.text}>
                      <strong>
                        {item.label}
                        {item.label === definition.channel && <span className={css.advised}> · conseillé</span>}
                      </strong>
                      <span className={layout.hint}>{item.hint}</span>
                    </span>
                  </BoutonLibre>
                ))}
              </div>
              {reminder && (
                <div className={layout.between}>
                  <span className={layout.muted}>Délai de paiement accordé</span>
                  <span role="group" aria-label="Délai de paiement accordé" className={css.segment}>
                    {[8, 15, 30].map((value) => (
                      <BoutonLibre key={value} aria-pressed={delay === value} onClick={() => setDelay(value)}>
                        {value} j
                      </BoutonLibre>
                    ))}
                  </span>
                </div>
              )}
              {/* What the letter holds is its published template (26/12/2026): no switch says otherwise. */}
              <p className={layout.hint}>
                Le détail des factures, les moyens de paiement et l’indemnité de 40 € suivent le modèle publié et le mandat du créancier : l’aperçu montre ce
                qui part.
              </p>
            </div>
          </Carte>
          <Carte>
            <StepTitle number={4} label="Vérifier et envoyer" />
            <div className={layout.stack}>
              <Faits
                label="Récapitulatif"
                items={[
                  { k: 'Modèle', v: definition.label },
                  { k: 'Destinataire', v: batch ? `${count} débiteurs sélectionnés` : lost ? 'À choisir' : debtorName(recipient) },
                  ...selection,
                  { k: 'Envoi', v: channel },
                  ...options,
                  ...(batch || lost ? [] : [{ k: 'Montant réclamé', v: formatCents(amount) }]),
                ].map((line) => [line.k, line.v] as const)}
              />
              <div ref={reasons} />
              {lost && !seeking && <Alerte tone="danger" compact text="Choisissez d’abord un débiteur." />}
              {refusal && <Alerte tone="danger" compact text={refusalText(refusal)} />}
              {batch && filters.failed && (
                <Alerte
                  tone="danger"
                  compact
                  text="La sélection n’a pas pu être recomptée : l’envoi est bloqué."
                  actionLabel="Réessayer"
                  onAction={filters.retry}
                />
              )}
              {batch && !filters.fresh && !filters.failed && (
                <p role="status" className={layout.hint}>
                  Comptage des débiteurs en cours…
                </p>
              )}
              {batch && filters.fresh && count <= 0 && <Alerte tone="info" compact text="Aucun débiteur ne correspond à cette sélection." />}
              {excluded > 0 && (
                <Alerte
                  tone="warning"
                  compact
                  text={
                    excluded > 1
                      ? `${excluded} débiteurs n’ont aucun premier courrier enregistré : ils sont exclus de cet envoi.`
                      : 'Un débiteur n’a aucun premier courrier enregistré : il est exclu de cet envoi.'
                  }
                />
              )}
              {notSettled && (
                <Alerte
                  tone="danger"
                  compact
                  text={
                    batch
                      ? 'L’attestation de solde ne s’envoie pas en groupe : choisissez un dossier soldé.'
                      : 'Ce dossier n’est pas soldé : l’attestation ne peut pas être envoyée.'
                  }
                />
              )}
              {missingFirstLetter && (
                <Alerte
                  tone="danger"
                  compact
                  text="Aucun premier courrier n’est enregistré pour ce dossier. Le premier courrier est toujours la relance amiable en lettre recommandée avec AR : rien ne part par e-mail ni par courrier simple avant lui, et chaque relance suivante rappelle sa référence et sa date."
                />
              )}
            </div>
          </Carte>
          {/* In sight whatever the step (26/12/2026): what leaves, to whom, and its buttons. */}
          <div role="region" aria-label="Envoi du courrier" className={css.sendBar}>
            <span className={layout.text}>
              <strong>
                {definition.label} · {batch ? `${count} débiteurs` : lost ? 'débiteur à choisir' : debtorName(recipient)}
              </strong>
              {stopped ? (
                <Bouton variant="link" size="sm" label="Pourquoi l’envoi est bloqué" onPress={() => reasons.current?.scrollIntoView({ block: 'center' })} />
              ) : (
                <span className={layout.hint}>
                  {channel}
                  {!batch && ` · ${formatCents(amount)}`}
                </span>
              )}
            </span>
            {!batch && !lost && <Bouton variant="link" size="sm" label="Enregistrer le brouillon" onPress={() => void draft()} />}
            <div className={css.actions}>
              {!downloadOnly && <Bouton variant="secondary" label="Générer" disabled={fileBlocked} onPress={generate} />}
              <Bouton
                label={downloadOnly ? 'Générer' : batch ? `Générer et envoyer (${count})` : 'Générer et envoyer'}
                disabled={blocked}
                loading={comparing}
                onPress={() => void send()}
              />
            </div>
          </div>
        </div>
        <section aria-label="Aperçu du document" className={css.preview}>
          <div className={css.previewHead}>
            <span className={layout.inline}>
              <strong>Aperçu</strong>
              {batch && examples.length > 0 && (
                <>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon="chevron-left"
                    iconOnly
                    label="Destinataire précédent"
                    onPress={() => setIndex((position + examples.length - 1) % examples.length)}
                  />
                  <span className={layout.hint}>
                    Exemple {position + 1} sur {examples.length}
                  </span>
                  <Bouton
                    variant="secondary"
                    size="sm"
                    icon="chevron-right"
                    iconOnly
                    label="Destinataire suivant"
                    onPress={() => setIndex((position + 1) % examples.length)}
                  />
                </>
              )}
            </span>
            <Case label="Surligner les champs remplis automatiquement" checked={marked} onToggle={setMarked} />
          </div>
          <div className={css.paper}>
            {examples.length === 0 || lost ? (
              <Alerte tone="info" compact text={lost ? 'Choisissez un débiteur pour voir son courrier.' : 'Aucun exemple à afficher pour cette sélection.'} />
            ) : (
              <LetterPreview letter={letter} title={`Courrier « ${definition.label} » à ${debtorName(recipient)}`} />
            )}
          </div>
          <p className={`${layout.hint} ${css.note}`}>Le code d’accès du débiteur et la signature du cabinet sont ajoutés à l’envoi seulement.</p>
        </section>
      </div>
    </>
  );
}
