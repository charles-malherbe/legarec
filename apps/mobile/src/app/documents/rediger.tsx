import {
  companyName,
  COMPOSE_CHANNELS,
  composeChannelOf,
  composeData,
  fixedIndemnity,
  formatCents,
  formatDate,
  LETTER_TEMPLATES,
  letterAmount,
  composedChannel,
  composedTemplate,
  letterTotals,
  needsFirstLetter,
  sendingOutcome,
  skippedText,
  templatesData,
  type ComposeChannel,
  type LetterRecipient,
  type ComposedChannel,
  type ComposedTemplate,
  type SendingOutcome,
} from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { z } from 'zod';
import { openCase } from '../../features/cases/open';
import { contactName, letterText, recipientName } from '../../features/documents/letter';
import { useApi, useChange } from '../../lib/data';
import { registerLine } from '../../lib/register';
import { matches } from '../../lib/text';
import { Sheet, failureText, useConfirm, useToast } from '../../ui/feedback';
import { FormPage } from '../../ui/FormPage';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, Chips, css, Empty, Fact, Failure, Notice, PageOutline, Row, SearchField, Txt } from '../../ui/kit';

type Data = z.infer<typeof composeData>;
const HINTS: Record<ComposedChannel, string> = {
  EMAIL_PDF: 'Part tout de suite, le PDF en pièce jointe',
  REGISTERED_LETTER: 'Preuve d’envoi et de réception, ne s’annule plus',
  LETTER: 'Imprimé et posté le jour ouvré suivant',
  DOWNLOAD: 'Rien ne part : le PDF est seulement généré',
};
const AGES = [
  { value: '31-60', label: '31 – 60 jours' },
  { value: '0-30', label: '0 – 30 jours' },
  { value: '60+', label: '+ 60 jours' },
];
const SHOWN = 6;
/** What a sending left out, after what it did: « 2 non envoyés : … ». */
const withSkipped = (outcome: SendingOutcome, done: string) => [done, skippedText(outcome) && `${skippedText(outcome)}.`].filter(Boolean).join(' ');

/** « Rédiger un courrier »: a template, a debtor or a group, then how it leaves (ComposePage.tsx of the web portal). */
export default function Compose() {
  // Opened from a reminder of the agenda: on its debtor (27/12/2026).
  const { dossier } = useLocalSearchParams<{ dossier?: string }>();
  const [group, setGroup] = useState({ creditor: 'all', age: '31-60' });
  const { data, error, refetch } = useApi(composeData, `/documents/compose?${new URLSearchParams(group).toString()}`);
  // The form stays in place while the API recounts the selection.
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const shown = data ?? last;
  if (!shown) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  if (!shown.recipients.length)
    return <Empty icon="file" title="Aucun dossier à traiter" text="Les courriers se rédigent depuis les dossiers qui vous sont attribués." />;
  // The list stops at fifty debtors: never another one in its place.
  if (dossier && !shown.recipients.some((item) => item.caseId === dossier))
    return (
      <Empty icon="file" title="Ce débiteur n’est pas dans la liste" text="Le courrier recommandé s’envoie aussi depuis sa fiche.">
        <Button label="Ouvrir la fiche" onPress={() => openCase(dossier, { remind: 'REGISTERED_LETTER' })} />
      </Empty>
    );
  return <Editor data={shown} asked={dossier ?? null} group={group} onGroup={setGroup} fresh={!!data} failed={!!error} retry={() => void refetch()} />;
}

function Editor(props: {
  data: Data;
  /** The case whose debtor is chosen on opening. */
  asked: string | null;
  group: { creditor: string; age: string };
  onGroup: (group: { creditor: string; age: string }) => void;
  /** False while the API recounts: no batch may leave on an old count. */
  fresh: boolean;
  failed: boolean;
  retry: () => void;
}) {
  const { data, asked, group, onGroup, fresh, failed, retry } = props;
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [template, setTemplate] = useState<ComposedTemplate>('FORMAL_NOTICE');
  // A template hidden in Paramètres › Modèles is no longer offered (05/12/2026); the formal notice always is.
  const list = useApi(templatesData, '/templates').data?.items;
  const offered = composedTemplate.options.filter(
    (id) => id === 'FORMAL_NOTICE' || !list || list.some((item) => item.id === LETTER_TEMPLATES[id].slug && !item.hidden),
  );
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [chosen, setChosen] = useState(asked);
  const [query, setQuery] = useState('');
  const [channel, setChannel] = useState<ComposedChannel>('REGISTERED_LETTER');
  const [delay, setDelay] = useState('8');
  const [table, setTable] = useState(true);
  const [pay, setPay] = useState(true);
  const [indemnity, setIndemnity] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const batch = mode === 'batch' ? data.batch : null;
  const recipient = data.recipients.find((item) => item.caseId === chosen) ?? data.recipients[0]!;
  const found = data.recipients.filter((item) =>
    matches(query, [item.name, item.creditor, item.reference, ...item.invoices.map((one) => one.number)].join(' ')),
  );
  const definition = LETTER_TEMPLATES[template];
  const reminder = template === 'FRIENDLY' || template === 'FIRM' || template === 'FORMAL_NOTICE';
  const allowsIndemnity = (template === 'FIRM' || template === 'FORMAL_NOTICE') && (!!batch || fixedIndemnity(recipient) > 0);
  const withIndemnity = indemnity && allowsIndemnity;
  const notSettled = template === 'CLEARANCE' && (!!batch || !recipient.settled);
  /** What waits for the first letter of the case, as the API judges it (question 83). */
  const waits = (target: ComposeChannel) => needsFirstLetter(template, target);
  const missing = (target: ComposeChannel) => !batch && !recipient.firstLetter && waits(target);
  const excluded = (target: ComposeChannel) => (batch && waits(target) ? batch.withoutFirstLetter : 0);
  const countFor = (target: ComposeChannel) => (batch ? batch.debtors - excluded(target) : 1);
  const blocked = (target: ComposeChannel) => missing(target) || notSettled || (!!batch && (!fresh || countFor(target) <= 0));
  const amount = formatCents(letterAmount(template, recipient, withIndemnity));
  const selection = batch
    ? [
        { k: 'Créancier', v: companyName(batch.creditors.find((item) => item.id === group.creditor)?.name ?? 'Tous') },
        { k: 'Ancienneté', v: AGES.find((item) => item.value === group.age)!.label },
      ]
    : [];
  const options = [
    ...(reminder ? [{ k: 'Délai', v: `${delay} jours` }] : []),
    ...(allowsIndemnity ? [{ k: 'Indemnité de 40 €', v: indemnity ? (batch ? 'Oui, professionnels seulement' : 'Oui') : 'Non' }] : []),
  ];
  const pick = (next: ComposedTemplate) => {
    setTemplate(next);
    setChannel(composedChannel.parse(composeChannelOf(LETTER_TEMPLATES[next].channel)));
    setDone(null);
  };
  const compose = async (target: ComposeChannel) => {
    const file = target === 'DOWNLOAD';
    const several = countFor(target);
    const post = target === 'REGISTERED_LETTER';
    let compared: { k: string; v: string }[] = [];
    if (post && !batch && recipient.register) {
      setComparing(true);
      compared = [await registerLine(recipient.register.siret, recipient.address.join(', '))];
      setComparing(false);
    }
    const what = batch ? `${several} documents` : 'ce document';
    confirm({
      title: file ? `Générer ${what} ?` : batch ? `Générer et envoyer ${what} ?` : `Envoyer ce document à ${recipientName(recipient)} ?`,
      body: `${
        post
          ? 'Une lettre recommandée ne peut plus être annulée une fois envoyée. Son coût reste à la charge du créancier.'
          : file
            ? 'Rien n’est envoyé : le document est généré, puis s’ouvre depuis Documents.'
            : 'L’envoi part immédiatement.'
      } Chaque document est ajouté à l’historique du dossier et visible par le créancier.`,
      confirmLabel: file ? 'Générer' : batch ? `Envoyer les ${several} documents` : 'Envoyer',
      tone: post ? 'danger' : 'primary',
      details: [
        { k: 'Modèle', v: definition.label },
        { k: 'Destinataire', v: batch ? `${several} débiteurs sélectionnés` : recipientName(recipient) },
        ...compared,
        ...selection,
        { k: 'Envoi', v: COMPOSE_CHANNELS[target] },
        ...(excluded(target) ? [{ k: 'Exclus', v: `${excluded(target)} débiteurs sans premier courrier` }] : []),
        ...options,
        ...(batch ? [] : [{ k: 'Montant', v: amount }]),
      ],
      onConfirm: async () => {
        const outcome = await change('/documents/compose', {
          schema: sendingOutcome,
          body: {
            template,
            caseIds: batch ? null : [recipient.caseId],
            filters: batch ? group : null,
            // The API refuses the batch if its own count differs from the one confirmed.
            expected: several,
            channel: target,
            delay: Number(delay),
            options: { table, pay, indemnity: withIndemnity },
          },
        });
        const made = batch ? `${outcome.queued} documents générés` : outcome.queued ? 'Document généré' : 'Aucun document généré';
        setDone(
          withSkipped(
            outcome,
            file || !outcome.queued ? `${made}, sans envoi.` : batch ? `${made} et mis en file d’envoi.` : `${made} et envoyé à ${recipientName(recipient)}.`,
          ),
        );
      },
    });
  };
  const draft = async () => {
    try {
      await change('/documents/compose/draft', { body: { template, caseId: recipient.caseId } });
      toast({ message: 'Brouillon enregistré.' });
    } catch (error) {
      toast({ tone: 'danger', message: failureText(error) });
    }
  };
  return (
    <FormPage
      foot={
        done ? (
          <>
            <Notice tone="success" text={done} />
            <Button label="Voir dans Documents" onPress={() => router.back()} />
            <Button look="secondary" label="Nouveau document" onPress={() => setDone(null)} />
          </>
        ) : (
          <>
            <Button
              label={channel === 'DOWNLOAD' ? 'Générer le PDF' : batch ? `Générer et envoyer (${Math.max(0, countFor(channel))})` : 'Générer et envoyer'}
              busy={comparing}
              disabled={blocked(channel)}
              onPress={() => void compose(channel)}
            />
            <Button look="secondary" label="Voir le texte" onPress={() => setPreviewing(true)} />
          </>
        )
      }
    >
      <Card title="1. Modèle">
        <Select
          label="Modèle"
          value={template}
          options={offered.map((id) => ({ value: id, label: LETTER_TEMPLATES[id].label, hint: LETTER_TEMPLATES[id].hint }))}
          onChange={pick}
        />
      </Card>
      <Card title="2. Destinataire">
        {data.batch && (
          <Select
            label="Mode d’envoi"
            value={mode}
            options={[
              { value: 'single', label: 'Un débiteur' },
              { value: 'batch', label: 'Envoi groupé' },
            ]}
            onChange={(next) => {
              setMode(next);
              setDone(null);
            }}
          />
        )}
        {batch ? (
          <>
            <Select
              label="Créancier"
              value={group.creditor}
              options={[{ value: 'all', label: 'Tous' }, ...batch.creditors.map((item) => ({ value: item.id, label: companyName(item.name) }))]}
              onChange={(creditor) => onGroup({ ...group, creditor })}
            />
            <Select label="Ancienneté" value={group.age} options={AGES} onChange={(age) => onGroup({ ...group, age })} />
            <Txt>
              {batch.debtors} débiteurs correspondent ({batch.invoices} factures · {formatCents(batch.amount)}). Les litiges et les promesses en cours sont
              exclus.
            </Txt>
            {!fresh && !failed && <Txt kind="small">Comptage des débiteurs en cours…</Txt>}
            {failed && (
              <>
                <Notice tone="danger" text="La sélection n’a pas pu être recomptée : l’envoi est bloqué." />
                <Button look="secondary" label="Réessayer" onPress={retry} />
              </>
            )}
          </>
        ) : (
          <Recipients
            query={query}
            onQuery={setQuery}
            found={found}
            current={recipient}
            onPick={(id) => {
              setChosen(id);
              setQuery('');
              setDone(null);
            }}
          />
        )}
      </Card>
      <Card title="3. Options">
        <Select
          label="Envoi"
          value={channel}
          options={composedChannel.options.map((id) => ({
            value: id,
            label: `${COMPOSE_CHANNELS[id]}${COMPOSE_CHANNELS[id] === definition.channel ? ' · conseillé' : ''}`,
            hint: HINTS[id],
          }))}
          onChange={setChannel}
        />
        <Toggle label="Joindre le détail des factures" value={table} onChange={setTable} />
        <Toggle label="Ajouter les moyens de paiement" value={pay} onChange={setPay} />
        {allowsIndemnity && <Toggle label="Ajouter l’indemnité forfaitaire (40 € / facture)" value={indemnity} onChange={setIndemnity} />}
        {!batch && recipient.isIndividual && reminder && <Txt kind="small">Particulier : pas d’indemnité forfaitaire de 40 €.</Txt>}
      </Card>
      {reminder && (
        <View style={{ marginHorizontal: -16, gap: 6 }}>
          <Txt kind="label" color="text-2" style={{ paddingHorizontal: 16 }}>
            Délai de paiement accordé
          </Txt>
          <Chips
            label="Délai de paiement accordé"
            value={delay}
            onChange={setDelay}
            choices={['8', '15', '30'].map((value) => ({ value, label: `${value} jours` }))}
          />
        </View>
      )}
      {(excluded(channel) > 0 || notSettled || missing(channel) || (batch && fresh && countFor(channel) <= 0)) && (
        <View style={{ gap: 8 }}>
          {excluded(channel) > 0 && (
            <Notice
              tone="warning"
              text={`${excluded(channel)} débiteur${excluded(channel) > 1 ? 's' : ''} sans premier courrier enregistré : exclu${excluded(channel) > 1 ? 's' : ''} de cet envoi.`}
            />
          )}
          {batch && fresh && countFor(channel) <= 0 && <Notice tone="info" text="Aucun débiteur ne correspond à cette sélection." />}
          {notSettled && (
            <Notice
              tone="danger"
              text={
                batch
                  ? 'L’attestation de solde ne s’envoie pas en groupe : choisissez un dossier soldé.'
                  : 'Ce dossier n’est pas soldé : l’attestation ne peut pas être envoyée.'
              }
            />
          )}
          {missing(channel) && (
            <Notice
              tone="danger"
              text="Aucun premier courrier n’est enregistré pour ce dossier. Le premier courrier est toujours la relance amiable en lettre recommandée avec AR : rien ne part par e-mail ni par courrier simple avant lui."
            />
          )}
        </View>
      )}
      <View style={css.wrap}>
        {!batch && <Button look="secondary" label="Enregistrer le brouillon" style={css.grow} onPress={() => void draft()} />}
        {channel !== 'DOWNLOAD' && (
          <Button look="secondary" label="PDF seulement" style={css.grow} disabled={blocked('DOWNLOAD')} onPress={() => void compose('DOWNLOAD')} />
        )}
      </View>
      {previewing && (
        <Preview
          recipient={recipient}
          choices={{ template, delay: Number(delay), indemnity: withIndemnity && fixedIndemnity(recipient) > 0 }}
          table={table}
          onClose={() => setPreviewing(false)}
        />
      )}
    </FormPage>
  );
}

function Recipients(props: {
  query: string;
  onQuery: (value: string) => void;
  found: LetterRecipient[];
  current: LetterRecipient;
  onPick: (id: string) => void;
}) {
  const { query, onQuery, found, current, onPick } = props;
  const shown = query.trim() ? found.slice(0, SHOWN) : [];
  return (
    <>
      <SearchField value={query} onChange={onQuery} placeholder="Débiteur, créancier, facture…" />
      {!!query.trim() && !found.length && <Txt color="text-2">Aucun débiteur ne correspond à cette recherche.</Txt>}
      {shown.map((item, index) => (
        <Row key={item.caseId} last={index === shown.length - 1} label={`Choisir ${recipientName(item)}`} onPress={() => onPick(item.caseId)}>
          <Txt kind="strong">{recipientName(item)}</Txt>
          <Txt kind="small">
            {companyName(item.creditor)} · {item.reference} · {formatCents(letterTotals(item, false).principal)}
          </Txt>
        </Row>
      ))}
      {found.length > SHOWN && !!query.trim() && <Txt kind="small">{found.length} débiteurs : précisez la recherche pour voir les autres.</Txt>}
      <Txt kind="heading">{recipientName(current)}</Txt>
      <Fact label="Adressé à" value={[contactName(current.contact), ...current.address].filter(Boolean).join(', ') || 'Adresse non renseignée'} />
      <Fact label="Créancier" value={companyName(current.creditor)} />
      <Fact label="Dossier" value={current.reference} />
      <Fact
        label="Premier courrier"
        value={current.firstLetter ? `${current.firstLetter.reference} du ${formatDate(current.firstLetter.date)}` : 'Aucun enregistré'}
      />
      <Fact label="Dernière relance" value={current.lastReminder ? formatDate(current.lastReminder) : 'Aucune'} />
    </>
  );
}

function Preview(props: { recipient: LetterRecipient; choices: Parameters<typeof letterText>[1]; table: boolean; onClose: () => void }) {
  const { recipient, choices, table, onClose } = props;
  const { subject, paragraphs, lines, total } = letterText(recipient, choices);
  return (
    <Sheet title={subject} description={`Exemple pour ${recipientName(recipient)}`} onClose={onClose}>
      <Txt>Madame, Monsieur,</Txt>
      {paragraphs.map((text) => (
        <Txt key={text}>{text}</Txt>
      ))}
      {table && lines.map((line) => <Fact key={line.label} {...line} />)}
      <Fact strong {...total} />
      <Txt kind="small">Le PDF ajoute l’en-tête, l’adresse, les moyens de paiement, la signature et les mentions légales du modèle.</Txt>
    </Sheet>
  );
}
