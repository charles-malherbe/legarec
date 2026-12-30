import {
  caseLabel,
  companyName,
  COMPOSE_CHANNELS,
  composeData,
  formatCents,
  formatDate,
  fullName,
  letterAmount,
  LETTER_TEMPLATES,
  needsFirstLetter,
  REMINDER_BATCH_MAX,
  REMINDER_GAP_DAYS,
  sendingOutcome,
  templatesData,
  type ComposedChannel,
  type ComposedTemplate,
  type LetterRecipient,
} from '@legarec/contracts';
import {
  Alerte,
  Badge,
  Bouton,
  BoutonLibre,
  Carte,
  Champ,
  ChampChoix,
  EtatListe,
  Faits,
  Onglets,
  PageHeader,
  TexteIdentifiants,
  useConfirm,
  useToast,
  type AlerteProps,
} from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import { useReminderEmail } from '../cases/ReminderEmail';
import { registerLine, sireneQuery } from '../cases/RegisterCard';
import css from './Compose.module.css';
import { ComposeChoices } from './ComposeChoices';
import { ComposePreview } from './ComposePreview';
import {
  advisedChannel,
  advisedModel,
  CHANNEL_CHOICES,
  channelsOf,
  heldText,
  isReminder,
  lacksFirstLetter,
  lastSendingText,
  MODEL_ICONS,
  modelsOf,
  priceLine,
  priceMark,
  withSkipped,
} from './composition';
import { refusalText, useLetter } from './LetterPreview';
import { debtorName, RecipientPicker, useRecipients } from './RecipientPicker';

type Data = z.infer<typeof composeData>;
type Reason = Pick<AlerteProps, 'tone' | 'text' | 'actionLabel' | 'onAction'>;

const AGES = [
  { value: '31-60', label: '31 – 60 jours' },
  { value: '0-30', label: '0 – 30 jours' },
  { value: '60+', label: '+ 60 jours' },
];
const DELAYS = [8, 15, 30];
const NO_FIRST_LETTER =
  'Aucun premier courrier n’est enregistré pour ce dossier. Le premier courrier est toujours la relance amiable en lettre recommandée avec AR : rien ne part par e-mail ni par courrier simple avant lui, et chaque relance suivante rappelle sa référence et sa date.';
/** « M. Julien Ferrand » → « M. Julien FERRAND »; « Service comptabilité » as written. */
const contactName = (contact: string) => (/^\p{Lu}\S*(?: \p{Lu}\S*)+$/u.test(contact.trim()) ? fullName(contact) : contact);

/**
 * « Rédaction », written again on 28/12/2026 (request of the user): one sheet — to whom, which template of « Modèles de
 * documents », how it leaves — beside the letter itself. Nobody is chosen for the user, and what stops a sending is said
 * above its buttons.
 */
export function ComposePage() {
  const [filters, setFilters] = useState({ creditor: 'all', age: '31-60' });
  const { data, isPending, error, refetch } = useApi(composeData, `/documents/compose?${new URLSearchParams(filters)}`);
  // The sheet stays in place while the API recounts the selection.
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const shown = data ?? last;
  return (
    <>
      <PageHeader title="Rédaction" description="Un débiteur, un modèle : l’aperçu montre ce qui part" />
      {shown && shown.recipients.length > 0 ? (
        <Sheet data={shown} filters={filters} onFilters={setFilters} count={{ fresh: !!data, failed: !!error, retry: () => void refetch() }} />
      ) : (
        <Carte padding="none">
          {shown ? (
            <EtatListe kind="empty" title="Aucun dossier à traiter" text="Les courriers se rédigent depuis les dossiers qui vous sont attribués." />
          ) : (
            <EtatListe kind={error ? 'error' : isPending ? 'loading' : 'empty'} onAction={() => void refetch()} />
          )}
        </Carte>
      )}
    </>
  );
}

/** Ctrl+Entrée (⌘ on a Mac) from any field; never over a window already open. */
function useSendKey(send: () => void) {
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter' || event.repeat || document.querySelector('[data-modal-open="true"]')) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

interface SheetProps {
  data: Data;
  filters: { creditor: string; age: string };
  onFilters: (filters: { creditor: string; age: string }) => void;
  /** `fresh`: false while the API recounts, and no batch leaves on an old count. */
  count: { fresh: boolean; failed: boolean; retry: () => void };
}

function Sheet({ data, filters, onFilters, count }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const queryClient = useQueryClient();
  const templates = useApi(templatesData, '/templates').data?.items;
  const [grouped, setGrouped] = useState(false);
  const batch = grouped ? data.batch : null;

  // To whom. Undefined: the case the address names (« Rédiger un courrier » of a debtor), or nobody yet.
  const from = useSearchParams()[0].get('dossier');
  const [picked, setPicked] = useState<LetterRecipient | null>();
  const listed = data.recipients.find((item) => item.caseId === from);
  const sought = useRecipients(from && !listed ? { caseId: from } : null);
  const named = from ? (listed ?? sought.data?.items[0] ?? null) : null;
  const chosen = picked === undefined ? named : picked && (data.recipients.find((item) => item.caseId === picked.caseId) ?? picked);
  const lost = picked === undefined && !!from && !named;
  const [index, setIndex] = useState(0);
  // The examples belong to the selection; the API counts all of it.
  const creditorName = batch?.creditors.find((item) => item.id === filters.creditor)?.name;
  const examples = creditorName ? data.recipients.filter((item) => item.creditor === creditorName) : data.recipients;
  const position = examples.length > 0 ? index % examples.length : 0;
  const recipient = batch ? (examples[position] ?? null) : chosen;

  // Which template, and how it leaves: what the case asks for, until someone picks.
  const models = modelsOf(templates, !!batch);
  const [wanted, setWanted] = useState<ComposedTemplate>();
  const [wantedChannel, setWantedChannel] = useState<ComposedChannel>();
  const model = models.find((item) => item.id === wanted) ?? advisedModel(models, batch ? null : chosen);
  const template = model?.id ?? 'FRIENDLY';
  const advised = advisedChannel(template, batch ? null : chosen);
  const channels = channelsOf(template);
  const channel = wantedChannel && channels.includes(wantedChannel) ? wantedChannel : advised;
  const [delay, setDelay] = useState(DELAYS[0]!);
  const [marked, setMarked] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);

  /** The letter itself, as the API writes it: what is shown is what leaves (26/12/2026). */
  const letter = useLetter(recipient && model ? { template, caseId: recipient.caseId, channel, delay, highlight: marked } : null);
  const seen = letter.isPlaceholderData || letter.error ? undefined : letter.data;
  /** « E-mail avec PDF joint »: the message of the same level, to the main address of the case. */
  const mailed = channel === 'EMAIL_PDF' && template !== 'CLEARANCE' ? template : null;
  const email = useReminderEmail(mailed && recipient ? { template: mailed, caseId: recipient.caseId } : null);
  const amount = recipient ? (seen?.amount ?? letterAmount(template, recipient, true)) : 0;

  /** In a batch, whoever has no first letter is left out of what waits for it: the API counts the same. */
  const excludedFor = (target: ComposedChannel) => (batch && needsFirstLetter(template, target) ? batch.withoutFirstLetter : 0);
  const countFor = (target: ComposedChannel) => (batch ? batch.debtors - excludedFor(target) : 1);
  /** What stops the letter by this channel; nothing: it may leave. */
  const reasonsFor = (target: ComposedChannel): Reason[] => {
    if (!model) return [{ tone: 'danger', text: 'Aucun modèle de courrier n’est proposé : ils sont tous masqués dans Paramètres › Modèles de documents.' }];
    if (batch) {
      if (count.failed)
        return [{ tone: 'danger', text: 'La sélection n’a pas pu être recomptée : l’envoi est bloqué.', actionLabel: 'Réessayer', onAction: count.retry }];
      if (!count.fresh) return [];
      if (countFor(target) <= 0) return [{ tone: 'info', text: 'Aucun débiteur ne correspond à cette sélection.' }];
      if (countFor(target) > REMINDER_BATCH_MAX)
        return [{ tone: 'danger', text: `Un envoi groupé prend ${REMINDER_BATCH_MAX} débiteurs au plus : choisissez un créancier ou une autre ancienneté.` }];
      return [];
    }
    if (!chosen) return [];
    if (template === 'CLEARANCE' && !chosen.settled) return [{ tone: 'danger', text: 'Ce dossier n’est pas soldé : l’attestation ne peut pas être envoyée.' }];
    if (lacksFirstLetter(chosen, template, target)) return [{ tone: 'danger', text: NO_FIRST_LETTER }];
    const held = heldText(chosen, template, target);
    if (held) return [{ tone: 'warning', text: held }];
    // A rule of the case, told by the API with the letter; before the first letter, the line above says it better.
    return seen?.refusal ? [{ tone: 'danger', text: refusalText(seen.refusal) }] : [];
  };
  const reasons = reasonsFor(channel);
  const blockedFor = (target: ComposedChannel) => (!batch && !chosen) || (!!batch && !count.fresh) || reasonsFor(target).length > 0;
  const blocked = blockedFor(channel);
  const excluded = excludedFor(channel);
  const downloadOnly = channel === 'DOWNLOAD';

  /**
   * A registered letter to one debtor compares the address of the case with the Sirene register (question 342), read as soon
   * as it is chosen, the SIRET alone leaving the browser. Information only: nothing stops the letter.
   */
  const register = !batch && chosen && channel === 'REGISTERED_LETTER' ? chosen.register : null;
  useQuery({ ...sireneQuery(register?.siret ?? ''), enabled: register !== null });

  const write = async (target: ComposedChannel) =>
    change('/documents/compose', {
      body: {
        template,
        caseIds: batch || !chosen ? null : [chosen.caseId],
        filters: batch ? filters : null,
        // The API refuses the batch if its own count differs from the one confirmed.
        expected: countFor(target),
        channel: target,
        delay,
        // Read by nobody; a server not yet updated still asks for them.
        options: { table: true, pay: true, indemnity: true },
      },
      schema: sendingOutcome,
    });
  /** What is asked before anything is written: the letter, whom it goes to, how, and how much it claims. */
  const ask = async (target: ComposedChannel) => {
    if (!model || (!batch && !chosen)) return;
    const total = countFor(target);
    const price = priceLine(target, data.postage, total);
    const only = target === 'DOWNLOAD';
    const registered = target === 'REGISTERED_LETTER';
    const name = chosen ? debtorName(chosen) : '';
    let compared: { k: string; v: string }[] = [];
    if (register && registered && chosen) {
      setComparing(true);
      try {
        compared = [await registerLine(queryClient, register.siret, chosen.address.join(', '))];
      } finally {
        setComparing(false);
      }
    }
    confirm({
      title: only
        ? `Générer ${batch ? `${total} documents` : 'ce document'} ?`
        : batch
          ? `Générer et envoyer ${total} documents ?`
          : `Envoyer ce document à ${name} ?`,
      body: `${
        registered
          ? 'Une lettre recommandée ne peut plus être annulée une fois envoyée. Son coût reste à la charge du créancier.'
          : only
            ? 'Rien n’est envoyé : le document est généré pour téléchargement.'
            : 'L’envoi part immédiatement.'
      } Chaque document est ajouté à l’historique du dossier et visible par le créancier.`,
      confirmLabel: only ? 'Générer' : batch ? `Envoyer les ${total} documents` : 'Envoyer',
      tone: registered ? 'danger' : 'primary',
      details: [
        { k: 'Modèle', v: model.name },
        { k: 'Destinataire', v: batch ? `${total} débiteurs sélectionnés` : name },
        ...compared,
        ...(batch
          ? [
              { k: 'Créancier', v: creditorName ?? 'Tous' },
              { k: 'Ancienneté', v: AGES.find((item) => item.value === filters.age)?.label ?? filters.age },
            ]
          : []),
        { k: 'Envoi', v: COMPOSE_CHANNELS[target] },
        ...(target === 'EMAIL_PDF' && !batch && email.data?.subject ? [{ k: 'Objet de l’e-mail', v: email.data.subject }] : []),
        ...(price ? [{ k: 'Prix de l’envoi', v: price }] : []),
        ...(!only && chosen && !batch ? [{ k: 'Dernier envoi', v: lastSendingText(chosen) }] : []),
        ...(!only && batch && isReminder(template)
          ? [{ k: 'Laissés de côté', v: `Les débiteurs qui ont reçu un envoi depuis moins de ${REMINDER_GAP_DAYS} jours` }]
          : []),
        ...(excludedFor(target) > 0 ? [{ k: 'Exclus', v: `${excludedFor(target)} débiteurs sans premier courrier` }] : []),
        ...(isReminder(template) ? [{ k: 'Délai', v: `${delay} jours` }] : []),
        ...(batch ? [] : [{ k: 'Montant', v: formatCents(amount) }]),
      ],
      onConfirm: async () => {
        const outcome = await write(target);
        setDone(
          withSkipped(
            outcome,
            only
              ? `${batch ? `${outcome.queued} documents générés` : 'Document généré'}, sans envoi.`
              : batch
                ? `${outcome.queued} documents générés et mis en file d’envoi.`
                : `Document généré et envoyé à ${name}.`,
          ),
        );
        // Sent: the sheet waits for the next debtor, so that the same letter never leaves twice by a second click.
        if (!only && !batch) restart();
      },
    });
  };
  const draft = async () => {
    if (!chosen) return;
    try {
      await change('/documents/compose/draft', { body: { template, caseId: chosen.caseId } });
      toast({ message: 'Brouillon enregistré.' });
    } catch {
      toast({ message: 'Le brouillon n’a pas été enregistré. Réessayez.' });
    }
  };
  const restart = () => {
    setPicked(null);
    setWanted(undefined);
    setWantedChannel(undefined);
  };
  useSendKey(() => {
    if (!blocked && !comparing) void ask(channel);
  });

  return (
    <>
      {done && (
        <Alerte tone="success" title={done} text="Le document est classé dans le dossier et dans la bibliothèque.">
          <span className={layout.inline}>
            <Link to="/documents" className={layout.link}>
              Voir dans la bibliothèque
            </Link>
            <Bouton variant="ghost" size="sm" label="Fermer" onPress={() => setDone(null)} />
          </span>
        </Alerte>
      )}
      <div data-panes="wide" className={css.compose}>
        <div className={css.column}>
          <Carte padding="none">
            <section aria-labelledby="redaction-destinataire" className={css.part}>
              <div className={css.partHead}>
                <h2 id="redaction-destinataire">Destinataire</h2>
                {data.batch && (
                  <Onglets
                    label="Mode d'envoi"
                    items={[
                      { label: 'Un débiteur', selected: !grouped },
                      { label: 'Envoi groupé', selected: grouped },
                    ].map((item, at) => ({
                      ...item,
                      pick: () => {
                        setGrouped(at === 1);
                        setDone(null);
                      },
                    }))}
                  />
                )}
              </div>
              {batch ? (
                <Selection batch={batch} filters={filters} onFilters={onFilters} fresh={count.fresh} />
              ) : (
                <>
                  {lost && (
                    <Alerte
                      tone={sought.isFetching ? 'info' : 'warning'}
                      compact
                      text={
                        sought.isFetching
                          ? 'Recherche du débiteur de ce dossier…'
                          : 'Le débiteur de ce dossier n’a pas été trouvé parmi vos dossiers en cours : choisissez-en un autre.'
                      }
                    />
                  )}
                  <Whom
                    recent={data.recipients}
                    chosen={chosen}
                    onChoose={(item) => {
                      setPicked(item);
                      setDone(null);
                    }}
                  />
                </>
              )}
            </section>
            <section aria-labelledby="redaction-modele" className={css.part}>
              <h2 id="redaction-modele">Modèle</h2>
              <ComposeChoices
                label="Modèle"
                value={model?.id}
                items={models.map((item) => ({
                  id: item.id,
                  icon: MODEL_ICONS[item.id],
                  label: item.name,
                  hint: item.hint,
                  mark: item.kind && <Badge label={item.kind} tone={item.kind === 'LRAR' ? 'danger' : 'warning'} />,
                }))}
                onPick={(id) => {
                  setWanted(id);
                  setWantedChannel(undefined);
                  setDone(null);
                }}
              />
            </section>
            <section aria-labelledby="redaction-envoi" className={css.part}>
              <h2 id="redaction-envoi">Envoi</h2>
              <ComposeChoices
                label="Envoi"
                value={channel}
                items={channels.map((id) => ({
                  id,
                  ...CHANNEL_CHOICES[id],
                  label: COMPOSE_CHANNELS[id],
                  mark: (
                    <>
                      {id === advised && <span className={css.advised}>conseillé</span>}
                      {priceMark(id, data.postage) && <span className={css.price}>{priceMark(id, data.postage)}</span>}
                    </>
                  ),
                }))}
                onPick={setWantedChannel}
              />
              {isReminder(template) && (
                <div className={layout.between}>
                  <span className={layout.muted}>Délai de paiement accordé</span>
                  <span role="group" aria-label="Délai de paiement accordé" className={css.segment}>
                    {DELAYS.map((value) => (
                      <BoutonLibre key={value} aria-pressed={delay === value} onClick={() => setDelay(value)}>
                        {value} j
                      </BoutonLibre>
                    ))}
                  </span>
                </div>
              )}
            </section>
          </Carte>
          {/* In sight whatever the scroll: what leaves, what stops it, and the buttons. */}
          <div role="region" aria-label="Envoi du courrier" className={css.sendBar}>
            {reasons.map((reason) => (
              <Alerte key={reason.text} compact {...reason} />
            ))}
            {batch && excluded > 0 && reasons.length === 0 && (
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
            <div className={css.sendLine}>
              <span className={layout.text}>
                <strong>
                  {model?.name ?? LETTER_TEMPLATES[template].label} ·{' '}
                  {batch ? `${countFor(channel)} débiteurs` : chosen ? debtorName(chosen) : 'débiteur à choisir'}
                </strong>
                <span className={layout.hint}>
                  {COMPOSE_CHANNELS[channel]}
                  {!batch && chosen && ` · ${formatCents(amount, { decimals: 'never' })}`}
                </span>
              </span>
              {!batch && chosen && <Bouton variant="link" size="sm" label="Enregistrer le brouillon" onPress={() => void draft()} />}
            </div>
            <div className={css.actions}>
              {!downloadOnly && <Bouton variant="secondary" label="Générer" disabled={blockedFor('DOWNLOAD')} onPress={() => void ask('DOWNLOAD')} />}
              <Bouton
                label={downloadOnly ? 'Générer' : batch ? `Générer et envoyer (${countFor(channel)})` : 'Générer et envoyer'}
                disabled={blocked}
                loading={comparing}
                onPress={() => void ask(channel)}
              />
            </div>
          </div>
        </div>
        <ComposePreview
          model={model}
          name={recipient && debtorName(recipient)}
          letter={letter}
          email={mailed && email}
          examples={batch ? { position, total: examples.length, onMove: (step) => setIndex((position + step + examples.length) % examples.length) } : null}
          marked={marked}
          onMark={setMarked}
        />
      </div>
    </>
  );
}

/** The debtor chosen, in a few lines, and « Changer »; else whom to choose. The focus follows from one to the other. */
function Whom({ recent, chosen, onChoose }: { recent: LetterRecipient[]; chosen: LetterRecipient | null; onChoose: (item: LetterRecipient) => void }) {
  const [changing, setChanging] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const open = changing || !chosen;
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    (place.current?.querySelector<HTMLElement>('input[type=search]') ?? place.current)?.focus();
  }, [open]);
  return (
    <div ref={place} tabIndex={-1} className={css.whom}>
      {open ? (
        <RecipientPicker
          recent={recent}
          chosen={chosen}
          onChoose={(item) => {
            moved.current = true;
            setChanging(false);
            onChoose(item);
          }}
        />
      ) : (
        <>
          <div className={css.chosen}>
            <span className={layout.text}>
              <strong>{debtorName(chosen)}</strong>
              <span className={layout.hint}>
                {companyName(chosen.creditor)} · <TexteIdentifiants text={caseLabel(chosen.register?.siret, chosen.reference)} />
              </span>
            </span>
            <Bouton
              variant="secondary"
              size="sm"
              label="Changer"
              ariaLabel="Changer de débiteur"
              onPress={() => {
                moved.current = true;
                setChanging(true);
              }}
            />
          </div>
          <Faits
            label="Destinataire choisi"
            items={[
              ['Adressé à', [contactName(chosen.contact), ...chosen.address].filter(Boolean).join(', ') || 'Adresse non renseignée'],
              [
                'Premier courrier',
                <TexteIdentifiants
                  key="premier"
                  text={chosen.firstLetter ? `${chosen.firstLetter.reference} du ${formatDate(chosen.firstLetter.date)}` : 'Aucun enregistré'}
                />,
              ],
              ['Dernier envoi', lastSendingText(chosen)],
            ]}
          />
        </>
      )}
    </div>
  );
}

/** Whom a grouped sending goes to: a creditor or all, and how late their oldest invoice is. */
function Selection({
  batch,
  filters,
  onFilters,
  fresh,
}: {
  batch: NonNullable<Data['batch']>;
  filters: SheetProps['filters'];
  onFilters: SheetProps['onFilters'];
  fresh: boolean;
}) {
  return (
    <>
      <div className={layout.form}>
        <ChampChoix
          label="Créancier"
          value={filters.creditor}
          options={[{ value: 'all', label: 'Tous' }, ...batch.creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))]}
          onChange={(value) => onFilters({ ...filters, creditor: value || 'all' })}
        />
        <Champ label="Ancienneté" type="select" value={filters.age} options={AGES} onChange={(age) => onFilters({ ...filters, age })} />
      </div>
      <p className={layout.body}>
        <strong>{batch.debtors} débiteurs</strong> correspondent ({batch.invoices} factures · {formatCents(batch.amount, { decimals: 'never' })}). Les litiges
        et les promesses en cours sont exclus.
      </p>
      {!fresh && (
        <p role="status" className={layout.hint}>
          Comptage des débiteurs en cours…
        </p>
      )}
    </>
  );
}
